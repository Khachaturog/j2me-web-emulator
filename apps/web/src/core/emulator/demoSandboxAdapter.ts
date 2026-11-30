import { strToU8, strFromU8 } from 'fflate';
import type {
  EmulatorConfig,
  EmulatorCore,
  EmulatorStatusEvent,
  J2MEKeyCode,
  RmsFileMap,
} from './types';

interface SavedProgress {
  level: number;
  score: number;
  highScore: number;
  lives: number;
  unlockedLevel: number;
  savedAt: number;
}

interface Brick {
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  color: string;
}

/**
 * Built-in playable J2ME-style retro MIDlet ("Кирпичи 2005") + Input Diagnostic sandbox.
 * Validates the entire pipeline (Canvas rendering, Gamepad, Touch + web-haptics, WebRTC remote,
 * and authentic RMS Save Vault persistence) even offline without CheerpJ / freej2me.jar.
 */
export class DemoSandboxAdapter implements EmulatorCore {
  readonly id = 'sandbox-demo' as const;
  readonly displayName = 'Demo Sandbox (Встроенный MIDlet)';
  readonly supportsRealJar = false;

  onStatusChange?: (status: EmulatorStatusEvent) => void;
  onRmsChanged?: (gameId: string, files: RmsFileMap) => void;

  private container: HTMLElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private audioCtx: AudioContext | null = null;

  private gameId = 'builtin-demo-bricks';
  private config: EmulatorConfig = {
    width: 240,
    height: 320,
    fpsLimit: 60,
    phoneProfile: 'nokia',
    soundEnabled: true,
    lcdFilter: false,
  };

  private pressedKeys = new Set<J2MEKeyCode>();
  private lastKeyLabel = '—';
  private showDiagnostics = false;
  private paused = false;
  private screen: 'menu' | 'playing' | 'level_clear' | 'game_over' = 'menu';
  private menuIndex = 0;
  private toastText = '';
  private toastUntil = 0;

  // Game state
  private level = 1;
  private unlockedLevel = 1;
  private score = 0;
  private highScore = 0;
  private lives = 3;
  private paddleX = 95;
  private paddleW = 50;
  private ballX = 120;
  private ballY = 230;
  private ballVX = 1.9;
  private ballVY = -2.1;
  private ballStuck = true;
  private bricks: Brick[] = [];
  private lastFrameTime = 0;

  async init(container: HTMLElement): Promise<void> {
    this.container = container;
    this.onStatusChange?.({ state: 'idle', message: 'Demo Sandbox готов' });
  }

  async loadGame(
    _jarBytes: Uint8Array,
    gameId: string,
    config: EmulatorConfig,
    initialRms?: RmsFileMap
  ): Promise<void> {
    if (!this.container) throw new Error('Container not initialized');
    this.gameId = gameId;
    this.config = { ...config };
    this.paused = false;

    this.container.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.width = config.width;
    canvas.height = config.height;
    canvas.className = 'pixelated w-full h-full object-contain block';
    this.container.appendChild(canvas);
    this.ctx = canvas.getContext('2d');

    // Restore authentic RMS save if it exists in Save Vault
    this.restoreFromRms(initialRms);
    this.screen = 'menu';
    this.menuIndex = 0;
    this.setupLevel(this.level);

    this.onStatusChange?.({ state: 'running', message: 'Demo MIDlet запущен' });
    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
  }

  private restoreFromRms(rms?: RmsFileMap) {
    if (!rms || !rms['progress.rms']) {
      this.level = 1;
      this.unlockedLevel = 1;
      this.score = 0;
      this.highScore = 0;
      this.lives = 3;
      return;
    }
    try {
      const parsed = JSON.parse(strFromU8(rms['progress.rms'])) as Partial<SavedProgress>;
      this.level = Math.max(1, parsed.level ?? 1);
      this.unlockedLevel = Math.max(this.level, parsed.unlockedLevel ?? 1);
      this.score = parsed.score ?? 0;
      this.highScore = parsed.highScore ?? 0;
      this.lives = Math.max(1, parsed.lives ?? 3);
      this.showToast(`RMS загружен: Ур.${this.level}`);
    } catch {
      // Fallback to defaults if RMS was corrupted
    }
  }

  private serializeRms(): RmsFileMap {
    const data: SavedProgress = {
      level: this.level,
      score: this.score,
      highScore: Math.max(this.highScore, this.score),
      lives: this.lives,
      unlockedLevel: Math.max(this.unlockedLevel, this.level),
      savedAt: Date.now(),
    };
    return {
      'progress.rms': strToU8(JSON.stringify(data)),
    };
  }

  private commitRmsSave(label = 'Прогресс сохранён в RMS!') {
    this.highScore = Math.max(this.highScore, this.score);
    this.unlockedLevel = Math.max(this.unlockedLevel, this.level);
    const files = this.serializeRms();
    this.onRmsChanged?.(this.gameId, files);
    this.showToast(label);
    this.beep(880, 0.06);
    setTimeout(() => this.beep(1174, 0.08), 65);
  }

  private showToast(msg: string) {
    this.toastText = msg;
    this.toastUntil = performance.now() + 2200;
  }

  private beep(freq: number, durationSec: number) {
    if (!this.config.soundEnabled) return;
    try {
      if (!this.audioCtx) {
        const AudioCtor =
          window.AudioContext ||
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (window as any).webkitAudioContext;
        if (AudioCtor) this.audioCtx = new AudioCtor();
      }
      if (!this.audioCtx || this.audioCtx.state === 'suspended') {
        void this.audioCtx?.resume();
      }
      if (!this.audioCtx) return;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);
      gain.gain.setValueAtTime(0.05, this.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + durationSec);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start();
      osc.stop(this.audioCtx.currentTime + durationSec);
    } catch {
      // Audio blocked before user interaction
    }
  }

  private setupLevel(lvl: number) {
    const W = this.config.width;
    const H = this.config.height;
    this.paddleW = Math.max(36, Math.round(W * 0.22));
    this.paddleX = Math.round((W - this.paddleW) / 2);
    this.ballStuck = true;
    this.ballX = W / 2;
    this.ballY = H - 46;
    const speed = 1.7 + Math.min(lvl * 0.2, 1.8);
    this.ballVX = (Math.random() > 0.5 ? 1 : -1) * speed;
    this.ballVY = -speed;

    const cols = 6;
    const rows = Math.min(3 + lvl, 6);
    const padX = 8;
    const gap = 4;
    const brickW = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols);
    const brickH = 14;
    const palette = ['#34d399', '#38bdf8', '#fbbf24', '#f87171', '#c084fc', '#fb923c'];

    this.bricks = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Simple per-level pattern
        if (lvl % 2 === 0 && (r + c) % 3 === 0) continue;
        this.bricks.push({
          x: padX + c * (brickW + gap),
          y: 34 + r * (brickH + gap),
          w: brickW,
          h: brickH,
          hp: r === 0 && lvl >= 2 ? 2 : 1,
          color: palette[(r + lvl - 1) % palette.length],
        });
      }
    }
  }

  sendKeyDown(code: J2MEKeyCode): void {
    this.pressedKeys.add(code);
    this.lastKeyLabel = code;

    if (code === 'STAR') {
      this.showDiagnostics = !this.showDiagnostics;
      this.beep(660, 0.04);
      return;
    }

    if (this.paused) {
      if (code === 'SOFT_LEFT' || code === 'FIRE') {
        this.resume();
      }
      return;
    }

    if (this.screen === 'menu') {
      if (code === 'UP' || code === 'NUM_2') {
        this.menuIndex = (this.menuIndex + 2) % 3;
        this.beep(520, 0.04);
      } else if (code === 'DOWN' || code === 'NUM_8') {
        this.menuIndex = (this.menuIndex + 1) % 3;
        this.beep(520, 0.04);
      } else if (code === 'FIRE' || code === 'NUM_5' || code === 'SOFT_LEFT') {
        this.beep(780, 0.06);
        if (this.menuIndex === 0) {
          this.setupLevel(this.level);
          this.screen = 'playing';
        } else if (this.menuIndex === 1) {
          this.level = 1;
          this.score = 0;
          this.lives = 3;
          this.setupLevel(1);
          this.screen = 'playing';
        } else {
          this.commitRmsSave('Ручное сохранение RMS');
        }
      } else if (code === 'SOFT_RIGHT') {
        this.commitRmsSave('Сохранено в RMS');
      }
      return;
    }

    if (this.screen === 'playing') {
      if (code === 'FIRE' || code === 'NUM_5' || code === 'UP' || code === 'NUM_2') {
        if (this.ballStuck) {
          this.ballStuck = false;
          this.beep(640, 0.05);
        }
      } else if (code === 'SOFT_LEFT') {
        this.screen = 'menu';
        this.beep(440, 0.05);
      } else if (code === 'SOFT_RIGHT') {
        // Manual authentic save from in-game menu/softkey
        this.commitRmsSave('Сохранено (RMS)');
      } else if (code === 'POUND') {
        // Shortcut to test level completion quickly
        this.bricks = [];
      }
      return;
    }

    if (this.screen === 'level_clear') {
      if (code === 'FIRE' || code === 'NUM_5' || code === 'SOFT_LEFT') {
        this.setupLevel(this.level);
        this.screen = 'playing';
        this.beep(740, 0.06);
      } else if (code === 'SOFT_RIGHT') {
        this.screen = 'menu';
      }
      return;
    }

    if (this.screen === 'game_over') {
      if (code === 'FIRE' || code === 'NUM_5' || code === 'SOFT_LEFT') {
        this.lives = 3;
        this.setupLevel(this.level);
        this.screen = 'playing';
      } else if (code === 'SOFT_RIGHT') {
        this.screen = 'menu';
      }
    }
  }

  sendKeyUp(code: J2MEKeyCode): void {
    this.pressedKeys.delete(code);
  }

  pause(): void {
    this.paused = true;
    this.onStatusChange?.({ state: 'paused', message: 'Пауза' });
  }

  resume(): void {
    this.paused = false;
    this.lastFrameTime = performance.now();
    this.onStatusChange?.({ state: 'running', message: 'Demo MIDlet запущен' });
  }

  async stop(): Promise<void> {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.pressedKeys.clear();
    if (this.container) this.container.innerHTML = '';
    this.onStatusChange?.({ state: 'idle' });
  }

  async exportRms(_gameId: string): Promise<RmsFileMap> {
    return this.serializeRms();
  }

  private loop = (now: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min((now - this.lastFrameTime) / 16.666, 2.5);
    this.lastFrameTime = now;

    if (!this.paused && this.screen === 'playing') {
      this.updateGame(dt);
    }
    this.render(now);
  };

  private updateGame(dt: number) {
    const W = this.config.width;
    const H = this.config.height;
    const moveSpeed = 3.8 * dt;

    if (this.pressedKeys.has('LEFT') || this.pressedKeys.has('NUM_4')) {
      this.paddleX = Math.max(4, this.paddleX - moveSpeed);
    }
    if (this.pressedKeys.has('RIGHT') || this.pressedKeys.has('NUM_6')) {
      this.paddleX = Math.min(W - this.paddleW - 4, this.paddleX + moveSpeed);
    }

    const paddleY = H - 38;
    if (this.ballStuck) {
      this.ballX = this.paddleX + this.paddleW / 2;
      this.ballY = paddleY - 6;
      return;
    }

    this.ballX += this.ballVX * dt;
    this.ballY += this.ballVY * dt;

    if (this.ballX <= 5) {
      this.ballX = 5;
      this.ballVX = Math.abs(this.ballVX);
      this.beep(320, 0.03);
    } else if (this.ballX >= W - 5) {
      this.ballX = W - 5;
      this.ballVX = -Math.abs(this.ballVX);
      this.beep(320, 0.03);
    }

    if (this.ballY <= 24) {
      this.ballY = 24;
      this.ballVY = Math.abs(this.ballVY);
      this.beep(360, 0.03);
    }

    // Paddle bounce
    if (
      this.ballVY > 0 &&
      this.ballY >= paddleY - 5 &&
      this.ballY <= paddleY + 8 &&
      this.ballX >= this.paddleX - 4 &&
      this.ballX <= this.paddleX + this.paddleW + 4
    ) {
      const hitPos = (this.ballX - (this.paddleX + this.paddleW / 2)) / (this.paddleW / 2);
      const speed = Math.hypot(this.ballVX, this.ballVY);
      this.ballVX = hitPos * speed * 0.92;
      this.ballVY = -Math.max(1.2, Math.sqrt(Math.max(0.5, speed * speed - this.ballVX * this.ballVX)));
      this.beep(480, 0.04);
    }

    // Brick collisions
    for (let i = this.bricks.length - 1; i >= 0; i--) {
      const b = this.bricks[i];
      if (
        this.ballX + 4 >= b.x &&
        this.ballX - 4 <= b.x + b.w &&
        this.ballY + 4 >= b.y &&
        this.ballY - 4 <= b.y + b.h
      ) {
        this.ballVY = -this.ballVY;
        b.hp -= 1;
        this.score += 100;
        if (b.hp <= 0) {
          this.bricks.splice(i, 1);
          this.beep(720, 0.04);
        } else {
          b.color = '#e2e8f0';
          this.beep(580, 0.03);
        }
        break;
      }
    }

    // Level cleared -> authentic auto-save RMS!
    if (this.bricks.length === 0) {
      this.level += 1;
      this.score += 500;
      this.commitRmsSave(`Уровень пройден! RMS → Ур.${this.level}`);
      this.screen = 'level_clear';
      return;
    }

    // Missed ball
    if (this.ballY > H - 18) {
      this.lives -= 1;
      this.beep(180, 0.16);
      if (this.lives <= 0) {
        this.highScore = Math.max(this.highScore, this.score);
        this.commitRmsSave('Рекорд записан в RMS');
        this.screen = 'game_over';
      } else {
        this.ballStuck = true;
      }
    }
  }

  private render(now: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const W = this.config.width;
    const H = this.config.height;

    // Background
    ctx.fillStyle = '#09111a';
    ctx.fillRect(0, 0, W, H);

    // Top J2ME status bar
    ctx.fillStyle = '#102032';
    ctx.fillRect(0, 0, W, 20);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`УР:${this.level}  СЧЁТ:${this.score}`, 6, 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f87171';
    ctx.fillText('♥'.repeat(Math.max(0, this.lives)), W - 6, 13);

    if (this.screen === 'menu') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('КИРПИЧИ 2005', W / 2, H * 0.24);
      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.fillText('J2ME MIDP 2.0 • DEMO RMS', W / 2, H * 0.31);

      const items = [
        `Продолжить (Ур. ${this.level})`,
        'Новая игра (Ур. 1)',
        'Сохранить в RMS',
      ];
      items.forEach((label, idx) => {
        const y = H * 0.46 + idx * 28;
        if (idx === this.menuIndex) {
          ctx.fillStyle = '#065f46';
          ctx.fillRect(22, y - 14, W - 44, 22);
          ctx.strokeStyle = '#34d399';
          ctx.strokeRect(22, y - 14, W - 44, 22);
          ctx.fillStyle = '#ecfdf5';
        } else {
          ctx.fillStyle = '#cbd5e1';
        }
        ctx.font = 'bold 12px monospace';
        ctx.fillText(label, W / 2, y);
      });

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px monospace';
      ctx.fillText(`Рекорд: ${this.highScore}`, W / 2, H * 0.8);
      ctx.fillStyle = '#475569';
      ctx.fillText('[*] тест кнопок  [#] след. ур.', W / 2, H * 0.87);
    } else if (this.screen === 'playing') {
      // Bricks
      for (const b of this.bricks) {
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(b.x, b.y, b.w, 3);
      }

      // Paddle
      const paddleY = H - 38;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(this.paddleX, paddleY, this.paddleW, 8);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(this.paddleX + 2, paddleY + 1, this.paddleW - 4, 2);

      // Ball
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(this.ballX, this.ballY, 4.5, 0, Math.PI * 2);
      ctx.fill();

      if (this.ballStuck) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '10px monospace';
        ctx.fillText('Нажмите OK / 5 для запуска', W / 2, H * 0.68);
      }
    } else if (this.screen === 'level_clear') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('УРОВЕНЬ ПРОЙДЕН!', W / 2, H * 0.42);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11px monospace';
      ctx.fillText(`Прогресс сохранён (Ур. ${this.level})`, W / 2, H * 0.52);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Нажмите OK для продолжения', W / 2, H * 0.62);
    } else if (this.screen === 'game_over') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('ИГРА ОКОНЧЕНА', W / 2, H * 0.42);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11px monospace';
      ctx.fillText(`Счёт: ${this.score} • Рекорд: ${this.highScore}`, W / 2, H * 0.52);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('OK — повторить уровень', W / 2, H * 0.62);
    }

    // Bottom classic J2ME softkey bar
    ctx.fillStyle = '#102032';
    ctx.fillRect(0, H - 20, W, 20);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(this.screen === 'menu' ? 'Выбор' : 'Меню', 6, H - 6);
    ctx.textAlign = 'right';
    ctx.fillText(this.screen === 'playing' ? 'Сохр.' : 'Назад', W - 6, H - 6);

    // Pause overlay
    if (this.paused) {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 15px monospace';
      ctx.fillText('ПАУЗА', W / 2, H / 2);
    }

    // RMS Toast notification inside LCD
    if (now < this.toastUntil && this.toastText) {
      ctx.fillStyle = 'rgba(6, 78, 59, 0.94)';
      ctx.fillRect(10, 24, W - 20, 20);
      ctx.strokeStyle = '#34d399';
      ctx.strokeRect(10, 24, W - 20, 20);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ecfdf5';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(this.toastText, W / 2, 37);
    }

    // Input diagnostic HUD (toggle with *)
    if (this.showDiagnostics) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fillRect(6, H - 62, W - 12, 38);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(6, H - 62, W - 12, 38);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '9px monospace';
      ctx.fillText(`KEY TEST • Last: ${this.lastKeyLabel}`, 12, H - 48);
      ctx.fillStyle = '#e2e8f0';
      const active = Array.from(this.pressedKeys).join(', ') || '(нет)';
      ctx.fillText(`Active: ${active}`, 12, H - 34);
    }
  }
}
