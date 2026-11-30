import type { J2MEKeyCode } from '../emulator/types';

export type InputSource = 'keyboard' | 'gamepad' | 'touch' | 'remote';

export type KeyboardMap = Record<string, J2MEKeyCode>; // KeyboardEvent.code -> J2MEKeyCode

export interface GamepadBindingMap {
  buttons: Record<number, J2MEKeyCode>; // Standard Gamepad button index -> J2MEKeyCode
  deadzone: number;
}

export const DEFAULT_KEYBOARD_MAP: KeyboardMap = {
  ArrowUp: 'UP',
  KeyW: 'UP',
  ArrowDown: 'DOWN',
  KeyS: 'DOWN',
  ArrowLeft: 'LEFT',
  KeyA: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyD: 'RIGHT',
  Enter: 'FIRE',
  Space: 'FIRE',
  KeyQ: 'SOFT_LEFT',
  F1: 'SOFT_LEFT',
  KeyE: 'SOFT_RIGHT',
  F2: 'SOFT_RIGHT',
  Digit0: 'NUM_0',
  Numpad0: 'NUM_0',
  Digit1: 'NUM_1',
  Numpad7: 'NUM_1',
  Digit2: 'NUM_2',
  Numpad8: 'NUM_2',
  Digit3: 'NUM_3',
  Numpad9: 'NUM_3',
  Digit4: 'NUM_4',
  Numpad4: 'NUM_4',
  Digit5: 'NUM_5',
  Numpad5: 'NUM_5',
  Digit6: 'NUM_6',
  Numpad6: 'NUM_6',
  Digit7: 'NUM_7',
  Numpad1: 'NUM_7',
  Digit8: 'NUM_8',
  Numpad2: 'NUM_8',
  Digit9: 'NUM_9',
  Numpad3: 'NUM_9',
  Minus: 'STAR',
  NumpadMultiply: 'STAR',
  Equal: 'POUND',
  NumpadDivide: 'POUND',
};

/**
 * Standard W3C Gamepad mapping (Xbox / DualShock / DualSense / Switch Pro):
 * 0=A/Cross, 1=B/Circle, 2=X/Square, 3=Y/Triangle, 4=LB, 5=RB, 8=Back/Share, 9=Start,
 * 12=Up, 13=Down, 14=Left, 15=Right
 */
export const DEFAULT_GAMEPAD_MAP: GamepadBindingMap = {
  deadzone: 0.35,
  buttons: {
    0: 'FIRE',
    1: 'SOFT_RIGHT',
    2: 'NUM_5',
    3: 'NUM_0',
    4: 'SOFT_LEFT',
    5: 'SOFT_RIGHT',
    6: 'STAR',
    7: 'POUND',
    8: 'SOFT_LEFT',
    9: 'SOFT_RIGHT',
    12: 'UP',
    13: 'DOWN',
    14: 'LEFT',
    15: 'RIGHT',
  },
};

export interface InputSink {
  onKeyDown(code: J2MEKeyCode): void;
  onKeyUp(code: J2MEKeyCode): void;
}

export class InputManager {
  private sink: InputSink | null = null;
  private activeSources = new Map<J2MEKeyCode, Set<InputSource>>();
  private keyboardMap: KeyboardMap;
  private gamepadMap: GamepadBindingMap;
  private keyboardAttached = false;
  private gamepadRafId: number | null = null;
  private prevGamepadKeys = new Set<J2MEKeyCode>();
  private onGamepadInfo?: (names: string[]) => void;
  private lastGamepadSignature = '';
  private captureNextGamepadButton: ((btnIndex: number) => void) | null = null;
  private prevRawButtons = new Set<number>();

  constructor(
    keyboardMap: KeyboardMap = DEFAULT_KEYBOARD_MAP,
    gamepadMap: GamepadBindingMap = DEFAULT_GAMEPAD_MAP
  ) {
    this.keyboardMap = { ...keyboardMap };
    this.gamepadMap = {
      deadzone: gamepadMap.deadzone,
      buttons: { ...gamepadMap.buttons },
    };
  }

  setSink(sink: InputSink | null) {
    this.releaseAll();
    this.sink = sink;
  }

  setKeyboardMap(map: KeyboardMap) {
    this.keyboardMap = { ...map };
  }

  setGamepadMap(map: GamepadBindingMap) {
    this.gamepadMap = {
      deadzone: map.deadzone,
      buttons: { ...map.buttons },
    };
  }

  setGamepadListener(cb: (names: string[]) => void) {
    this.onGamepadInfo = cb;
  }

  /**
   * Used by the remapping UI to capture the next physical gamepad button press.
   */
  waitForNextGamepadButton(cb: (btnIndex: number) => void) {
    this.captureNextGamepadButton = cb;
  }

  cancelGamepadCapture() {
    this.captureNextGamepadButton = null;
  }

  press(code: J2MEKeyCode, source: InputSource) {
    let sources = this.activeSources.get(code);
    if (!sources) {
      sources = new Set();
      this.activeSources.set(code, sources);
    }
    const wasEmpty = sources.size === 0;
    sources.add(source);
    if (wasEmpty) {
      this.sink?.onKeyDown(code);
    }
  }

  release(code: J2MEKeyCode, source: InputSource) {
    const sources = this.activeSources.get(code);
    if (!sources || !sources.has(source)) return;
    sources.delete(source);
    if (sources.size === 0) {
      this.activeSources.delete(code);
      this.sink?.onKeyUp(code);
    }
  }

  releaseSource(source: InputSource) {
    for (const code of Array.from(this.activeSources.keys())) {
      this.release(code, source);
    }
  }

  releaseAll() {
    for (const code of Array.from(this.activeSources.keys())) {
      this.activeSources.delete(code);
      this.sink?.onKeyUp(code);
    }
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const mapped = this.keyboardMap[e.code];
    if (!mapped) return;
    e.preventDefault();
    if (!e.repeat) {
      this.press(mapped, 'keyboard');
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const mapped = this.keyboardMap[e.code];
    if (!mapped) return;
    e.preventDefault();
    this.release(mapped, 'keyboard');
  };

  private handleWindowBlur = () => {
    this.releaseSource('keyboard');
  };

  start() {
    if (!this.keyboardAttached) {
      window.addEventListener('keydown', this.handleKeyDown, { passive: false });
      window.addEventListener('keyup', this.handleKeyUp, { passive: false });
      window.addEventListener('blur', this.handleWindowBlur);
      this.keyboardAttached = true;
    }
    if (this.gamepadRafId === null) {
      this.pollGamepads();
    }
  }

  stop() {
    if (this.keyboardAttached) {
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
      window.removeEventListener('blur', this.handleWindowBlur);
      this.keyboardAttached = false;
    }
    if (this.gamepadRafId !== null) {
      cancelAnimationFrame(this.gamepadRafId);
      this.gamepadRafId = null;
    }
    this.releaseAll();
  }

  private pollGamepads = () => {
    this.gamepadRafId = requestAnimationFrame(this.pollGamepads);
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;

    const pads = navigator.getGamepads();
    const connectedNames: string[] = [];
    const nextKeys = new Set<J2MEKeyCode>();
    const rawPressedNow = new Set<number>();

    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      connectedNames.push(pad.id);

      // Buttons
      pad.buttons.forEach((btn, idx) => {
        if (btn.pressed || btn.value > 0.5) {
          rawPressedNow.add(idx);
          if (this.captureNextGamepadButton && !this.prevRawButtons.has(idx)) {
            const cb = this.captureNextGamepadButton;
            this.captureNextGamepadButton = null;
            cb(idx);
            return;
          }
          const mapped = this.gamepadMap.buttons[idx];
          if (mapped) nextKeys.add(mapped);
        }
      });

      // Left stick -> directional keys
      const dz = this.gamepadMap.deadzone;
      const axX = pad.axes[0] ?? 0;
      const axY = pad.axes[1] ?? 0;
      if (axX < -dz) nextKeys.add('LEFT');
      if (axX > dz) nextKeys.add('RIGHT');
      if (axY < -dz) nextKeys.add('UP');
      if (axY > dz) nextKeys.add('DOWN');
    }

    this.prevRawButtons = rawPressedNow;

    const sig = connectedNames.join('|');
    if (sig !== this.lastGamepadSignature) {
      this.lastGamepadSignature = sig;
      this.onGamepadInfo?.(connectedNames);
    }

    if (!this.captureNextGamepadButton) {
      for (const k of nextKeys) {
        if (!this.prevGamepadKeys.has(k)) {
          this.press(k, 'gamepad');
        }
      }
      for (const k of this.prevGamepadKeys) {
        if (!nextKeys.has(k)) {
          this.release(k, 'gamepad');
        }
      }
      this.prevGamepadKeys = nextKeys;
    }
  };
}
