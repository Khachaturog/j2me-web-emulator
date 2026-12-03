import type {
  EmulatorConfig,
  EmulatorCore,
  EmulatorStatusEvent,
  J2MEKeyCode,
  RmsFileMap,
} from './types';

declare global {
  interface Window {
    cheerpjInit?: (options?: {
      version?: number;
      status?: 'default' | 'splash' | 'none';
      disableScaling?: boolean;
      javaProperties?: string[];
    }) => Promise<void>;
    cheerpjCreateDisplay?: (width: number, height: number, parent?: HTMLElement) => HTMLElement;
    cheerpjRunJar?: (jarPath: string, ...args: string[]) => Promise<number>;
    cheerpOSAddStringFile?: (path: string, content: string | Uint8Array) => void;
    cjFileBlob?: (path: string) => Promise<Blob | null>;
  }
}

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;
// In production, load CheerpJ via our same-origin reverse proxy (/java/cheerpj/loader.js)
// so iOS Safari ITP & mobile carriers never block cjrtnc.leaningtech.com or its c.html iframe.
const CHEERPJ_LOADER_URL = import.meta.env.PROD
  ? `${BASE_URL}cheerpj/loader.js`
  : 'https://cjrtnc.leaningtech.com/4.2/loader.js';
const FREEJ2ME_JAR_URL = `${BASE_URL}emulators/freej2me/freej2me.jar`;

const KEY_TO_AWT: Record<J2MEKeyCode, { key: string; code: string; keyCode: number }> = {
  UP: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  DOWN: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  LEFT: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  RIGHT: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  FIRE: { key: 'Enter', code: 'Enter', keyCode: 13 },
  SOFT_LEFT: { key: 'q', code: 'KeyQ', keyCode: 81 },
  SOFT_RIGHT: { key: 'w', code: 'KeyW', keyCode: 87 },
  STAR: { key: 'e', code: 'KeyE', keyCode: 69 },
  POUND: { key: 'r', code: 'KeyR', keyCode: 82 },
  NUM_0: { key: '0', code: 'Digit0', keyCode: 48 },
  NUM_1: { key: '1', code: 'Digit1', keyCode: 49 },
  NUM_2: { key: '2', code: 'Digit2', keyCode: 50 },
  NUM_3: { key: '3', code: 'Digit3', keyCode: 51 },
  NUM_4: { key: '4', code: 'Digit4', keyCode: 52 },
  NUM_5: { key: '5', code: 'Digit5', keyCode: 53 },
  NUM_6: { key: '6', code: 'Digit6', keyCode: 54 },
  NUM_7: { key: '7', code: 'Digit7', keyCode: 55 },
  NUM_8: { key: '8', code: 'Digit8', keyCode: 56 },
  NUM_9: { key: '9', code: 'Digit9', keyCode: 57 },
};

let cheerpjScriptPromise: Promise<void> | null = null;
let cheerpjInitPromise: Promise<void> | null = null;
let sharedDisplayEl: HTMLElement | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function loadCheerpJScript(): Promise<void> {
  if (typeof window.cheerpjInit === 'function') return Promise.resolve();
  if (cheerpjScriptPromise) return cheerpjScriptPromise;

  cheerpjScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${CHEERPJ_LOADER_URL}"]`);
    if (existing && typeof window.cheerpjInit === 'function') {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = CHEERPJ_LOADER_URL;
    script.async = true;
    script.onload = () => {
      if (typeof window.cheerpjInit === 'function') {
        resolve();
      } else {
        cheerpjScriptPromise = null;
        reject(new Error('CheerpJ loader загружен, но cheerpjInit недоступен'));
      }
    };
    script.onerror = () => {
      cheerpjScriptPromise = null;
      reject(new Error('Не удалось загрузить CheerpJ CDN (cjrtnc.leaningtech.com)'));
    };
    document.head.appendChild(script);
  });

  return cheerpjScriptPromise;
}

function ensureCheerpJInitialized(): Promise<void> {
  if (cheerpjInitPromise) return cheerpjInitPromise;

  cheerpjInitPromise = (async () => {
    await withTimeout(
      loadCheerpJScript(),
      15_000,
      'Таймаут загрузки CheerpJ loader.js (проверьте сеть/VPN)'
    );
    if (!window.cheerpjInit) {
      throw new Error('window.cheerpjInit не определён');
    }
    try {
      await withTimeout(
        window.cheerpjInit({
          version: 8,
          status: 'none',
          // FreeJ2ME-Plus requires ISO_8859_1; otherwise it tries to fork /bin/java to restart itself
          javaProperties: ['file.encoding=ISO_8859_1'],
        }),
        45_000,
        'Таймаут инициализации CheerpJ WASM JVM (45 сек). Попробуйте обновить страницу.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // If CheerpJ was already initialized in this window, treat as ready
      if (!msg.toLowerCase().includes('already initialized')) {
        cheerpjInitPromise = null;
        throw err;
      }
    }
  })();

  return cheerpjInitPromise;
}

export async function checkFreeJ2MEJarAvailable(): Promise<boolean> {
  try {
    const resp = await fetch(FREEJ2ME_JAR_URL, { method: 'HEAD' });
    const contentType = resp.headers.get('content-type') ?? '';
    return resp.ok && !contentType.includes('text/html');
  } catch {
    return false;
  }
}

export class FreeJ2MEAdapter implements EmulatorCore {
  readonly id = 'freej2me-cheerpj' as const;
  readonly displayName = 'FreeJ2ME-Plus (CheerpJ WASM)';
  readonly supportsRealJar = true;

  onStatusChange?: (status: EmulatorStatusEvent) => void;
  onRmsChanged?: (gameId: string, files: RmsFileMap) => void;

  private container: HTMLElement | null = null;
  private displayEl: HTMLElement | null = null;
  private currentGameId: string | null = null;
  private rmsPollTimer: number | null = null;
  private paused = false;

  private emitStatus(status: EmulatorStatusEvent) {
    this.onStatusChange?.(status);
  }

  async init(container: HTMLElement): Promise<void> {
    this.container = container;
    this.emitStatus({
      state: 'initializing',
      message: '1/3 Проверка FreeJ2ME-Plus...',
      progress: 15,
    });

    const hasFreeJ2ME = await checkFreeJ2MEJarAvailable();
    if (!hasFreeJ2ME) {
      this.emitStatus({
        state: 'error',
        message:
          'Не найден файл public/emulators/freej2me/freej2me.jar. Поместите FreeJ2ME-Plus JAR или переключитесь на Demo Sandbox.',
      });
      throw new Error('FREEJ2ME_JAR_MISSING');
    }

    this.emitStatus({
      state: 'initializing',
      message: '2/3 Инициализация Java WASM (CheerpJ 4.2)...',
      progress: 45,
    });

    await ensureCheerpJInitialized();

    this.emitStatus({
      state: 'idle',
      message: 'CheerpJ готов к запуску игры',
      progress: 100,
    });
  }

  async loadGame(
    jarBytes: Uint8Array,
    gameId: string,
    config: EmulatorConfig,
    initialRms?: RmsFileMap
  ): Promise<void> {
    if (!this.container) throw new Error('Container not initialized');
    this.currentGameId = gameId;
    this.paused = false;

    this.emitStatus({
      state: 'loading',
      message: '3/3 Запуск FreeJ2ME-Plus и загрузка .jar...',
      progress: 80,
    });

    this.container.innerHTML = '';
    const host = document.createElement('div');
    host.className = 'w-full h-full flex items-center justify-center relative overflow-hidden';
    this.container.appendChild(host);

    const existingDisplay =
      sharedDisplayEl ?? (document.getElementById('cheerpjDisplay') as HTMLElement | null);
    if (existingDisplay) {
      host.appendChild(existingDisplay);
      this.displayEl = existingDisplay;
    } else if (window.cheerpjCreateDisplay) {
      this.displayEl = window.cheerpjCreateDisplay(-1, -1, host);
      sharedDisplayEl = this.displayEl;
    }

    const virtualJarPath = `/str/${gameId}.jar`;
    window.cheerpOSAddStringFile?.(virtualJarPath, jarBytes);

    if (initialRms && window.cheerpOSAddStringFile) {
      for (const [relPath, bytes] of Object.entries(initialRms)) {
        window.cheerpOSAddStringFile(`/str/rms_${gameId}_${relPath}`, bytes);
      }
    }

    this.emitStatus({
      state: 'running',
      message: 'FreeJ2ME-Plus запущен',
      progress: 100,
    });

    if (window.cheerpjRunJar) {
      void window
        .cheerpjRunJar(
          `/app${FREEJ2ME_JAR_URL}`,
          `file://${virtualJarPath}`,
          '1',
          String(config.width),
          String(config.height),
          '1'
        )
        .then(async () => {
          const rms = await this.exportRms(gameId);
          if (Object.keys(rms).length > 0) {
            this.onRmsChanged?.(gameId, rms);
          }
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          this.emitStatus({ state: 'error', message: `Ошибка FreeJ2ME: ${msg}` });
        });
    }

    this.startRmsSyncWatcher(gameId);
  }

  private startRmsSyncWatcher(gameId: string) {
    if (this.rmsPollTimer !== null) {
      window.clearInterval(this.rmsPollTimer);
    }
    this.rmsPollTimer = window.setInterval(async () => {
      if (this.paused) return;
      const rms = await this.exportRms(gameId);
      if (Object.keys(rms).length > 0) {
        this.onRmsChanged?.(gameId, rms);
      }
    }, 15_000);
  }

  private dispatchSyntheticKey(type: 'keydown' | 'keyup', code: J2MEKeyCode) {
    if (this.paused) return;
    const mapping = KEY_TO_AWT[code];
    if (!mapping) return;

    const target =
      this.displayEl?.querySelector('canvas') ??
      this.displayEl ??
      document.activeElement ??
      window;

    const evt = new KeyboardEvent(type, {
      key: mapping.key,
      code: mapping.code,
      keyCode: mapping.keyCode,
      which: mapping.keyCode,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(evt);
  }

  sendKeyDown(code: J2MEKeyCode): void {
    this.dispatchSyntheticKey('keydown', code);
  }

  sendKeyUp(code: J2MEKeyCode): void {
    this.dispatchSyntheticKey('keyup', code);
  }

  pause(): void {
    this.paused = true;
    this.emitStatus({ state: 'paused', message: 'Пауза' });
  }

  resume(): void {
    this.paused = false;
    this.emitStatus({ state: 'running', message: 'FreeJ2ME-Plus запущен' });
  }

  async stop(): Promise<void> {
    if (this.rmsPollTimer !== null) {
      window.clearInterval(this.rmsPollTimer);
      this.rmsPollTimer = null;
    }
    if (this.currentGameId) {
      const rms = await this.exportRms(this.currentGameId);
      if (Object.keys(rms).length > 0) {
        this.onRmsChanged?.(this.currentGameId, rms);
      }
    }
    if (sharedDisplayEl && sharedDisplayEl.parentElement) {
      sharedDisplayEl.parentElement.removeChild(sharedDisplayEl);
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.displayEl = null;
    this.currentGameId = null;
    this.emitStatus({ state: 'idle' });
  }

  async exportRms(gameId: string): Promise<RmsFileMap> {
    const result: RmsFileMap = {};
    if (!window.cjFileBlob) return result;
    const candidates = [
      `/files/rms/${gameId}/rms.dat`,
      `/files/config/${gameId}/game.conf`,
    ];
    for (const path of candidates) {
      try {
        const blob = await window.cjFileBlob(path);
        if (blob && blob.size > 0) {
          const buf = await blob.arrayBuffer();
          result[path.replace(/^\/files\//, '')] = new Uint8Array(buf);
        }
      } catch {
        // File does not exist yet
      }
    }
    return result;
  }
}
