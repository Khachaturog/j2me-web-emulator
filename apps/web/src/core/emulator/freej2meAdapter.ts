import type {
  EmulatorConfig,
  EmulatorCore,
  EmulatorStatusEvent,
  J2MEKeyCode,
  RmsFileMap,
} from './types';

declare global {
  interface Window {
    cheerpjInit?: (options?: { version?: number; status?: 'default' | 'splash' | 'none' }) => Promise<void>;
    cheerpjCreateDisplay?: (width: number, height: number, parent?: HTMLElement) => HTMLElement;
    cheerpjRunJar?: (jarPath: string, ...args: string[]) => Promise<number>;
    cheerpOSAddStringFile?: (path: string, content: string | Uint8Array) => void;
    cjFileBlob?: (path: string) => Promise<Blob | null>;
  }
}

const CHEERPJ_LOADER_URL = 'https://cjrtnc.leaningtech.com/5.0/loader.js';
const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;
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

let cheerpjInitialized = false;
let cheerpjLoadingPromise: Promise<void> | null = null;

function loadCheerpJScript(): Promise<void> {
  if (cheerpjInitialized && window.cheerpjInit) return Promise.resolve();
  if (cheerpjLoadingPromise) return cheerpjLoadingPromise;

  cheerpjLoadingPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${CHEERPJ_LOADER_URL}"]`);
    if (existing && window.cheerpjInit) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = CHEERPJ_LOADER_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Не удалось загрузить CheerpJ CDN (проверьте интернет-соединение)'));
    document.head.appendChild(script);
  });

  return cheerpjLoadingPromise;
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
  readonly displayName = 'FreeJ2ME (CheerpJ WASM)';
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
      message: 'Проверка наличия freej2me.jar...',
      progress: 10,
    });

    const hasFreeJ2ME = await checkFreeJ2MEJarAvailable();
    if (!hasFreeJ2ME) {
      this.emitStatus({
        state: 'error',
        message:
          'Не найден файл public/emulators/freej2me/freej2me.jar. Поместите собранный freej2me.jar в apps/web/public/emulators/freej2me/ или переключитесь на встроенный движок «Demo Sandbox» в настройках.',
      });
      throw new Error('FREEJ2ME_JAR_MISSING');
    }

    this.emitStatus({
      state: 'initializing',
      message: 'Загрузка WebAssembly JVM (CheerpJ 5.0)...',
      progress: 35,
    });

    await loadCheerpJScript();
    if (!cheerpjInitialized && window.cheerpjInit) {
      await window.cheerpjInit({ version: 8, status: 'none' });
      cheerpjInitialized = true;
    }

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
      message: 'Монтирование .jar и подготовка экрана...',
      progress: 65,
    });

    this.container.innerHTML = '';
    const host = document.createElement('div');
    host.className = 'w-full h-full flex items-center justify-center relative';
    this.container.appendChild(host);

    if (window.cheerpjCreateDisplay) {
      this.displayEl = window.cheerpjCreateDisplay(config.width, config.height, host);
    }

    const virtualJarPath = `/str/${gameId}.jar`;
    window.cheerpOSAddStringFile?.(virtualJarPath, jarBytes);

    // Pre-seed known RMS files if provided
    if (initialRms && window.cheerpOSAddStringFile) {
      for (const [relPath, bytes] of Object.entries(initialRms)) {
        window.cheerpOSAddStringFile(`/str/rms_${gameId}_${relPath}`, bytes);
      }
    }

    this.emitStatus({
      state: 'running',
      message: 'FreeJ2ME запущен',
      progress: 100,
    });

    // Launch FreeJ2ME asynchronously (cheerpjRunJar resolves when JVM exits)
    if (window.cheerpjRunJar) {
      void window
        .cheerpjRunJar(
          `/app${FREEJ2ME_JAR_URL}`,
          `file://${virtualJarPath}`,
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
    this.emitStatus({ state: 'running', message: 'FreeJ2ME запущен' });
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
    // CheerpJ persists FreeJ2ME's `/files/rms/<game>` into IndexedDB.
    // Attempt reading standard FreeJ2ME config/RMS files if present.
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
