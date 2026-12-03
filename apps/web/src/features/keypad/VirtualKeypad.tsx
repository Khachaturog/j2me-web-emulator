import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useWebHaptics } from 'web-haptics/react';
import type { J2MEKeyCode } from '../../core/emulator/types';

interface VirtualKeypadProps {
  onKeyDown: (code: J2MEKeyCode) => void;
  onKeyUp: (code: J2MEKeyCode) => void;
  hapticsEnabled: boolean;
  layout: 'portrait' | 'landscape';
}

const T9_ROWS: Array<Array<{ code: J2MEKeyCode; label: string; sub: string }>> = [
  [
    { code: 'NUM_1', label: '1', sub: '.,!' },
    { code: 'NUM_2', label: '2', sub: 'ABC' },
    { code: 'NUM_3', label: '3', sub: 'DEF' },
  ],
  [
    { code: 'NUM_4', label: '4', sub: 'GHI' },
    { code: 'NUM_5', label: '5', sub: 'JKL' },
    { code: 'NUM_6', label: '6', sub: 'MNO' },
  ],
  [
    { code: 'NUM_7', label: '7', sub: 'PQRS' },
    { code: 'NUM_8', label: '8', sub: 'TUV' },
    { code: 'NUM_9', label: '9', sub: 'WXYZ' },
  ],
  [
    { code: 'STAR', label: '*', sub: 'ТЕСТ' },
    { code: 'NUM_0', label: '0', sub: '␣' },
    { code: 'POUND', label: '#', sub: '⇧' },
  ],
];

export const VirtualKeypad: React.FC<VirtualKeypadProps> = ({
  onKeyDown,
  onKeyUp,
  hapticsEnabled,
  layout,
}) => {
  const { trigger, isSupported } = useWebHaptics();
  const pointerToKey = useRef<Map<number, J2MEKeyCode>>(new Map());
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const [activeKeys, setActiveKeys] = useState<Set<J2MEKeyCode>>(() => new Set());

  const fireHaptic = useCallback(
    (strength: 'light' | 'medium') => {
      if (!hapticsEnabled) return;
      try {
        void trigger(strength === 'light' ? 'selection' : 'medium');
      } catch {
        // Ignore on unsupported contexts
      }
    },
    [hapticsEnabled, trigger]
  );

  const syncVisualActive = useCallback(() => {
    setActiveKeys(new Set(pointerToKey.current.values()));
  }, []);

  const pressPointerKey = useCallback(
    (pointerId: number, code: J2MEKeyCode, strength: 'light' | 'medium' = 'light') => {
      const prev = pointerToKey.current.get(pointerId);
      if (prev === code) return;

      if (prev) {
        pointerToKey.current.delete(pointerId);
        const stillHeld = Array.from(pointerToKey.current.values()).includes(prev);
        if (!stillHeld) onKeyUp(prev);
      }

      const alreadyHeld = Array.from(pointerToKey.current.values()).includes(code);
      pointerToKey.current.set(pointerId, code);
      if (!alreadyHeld) {
        onKeyDown(code);
        // On Android (Vibration API), fire immediately on pointerdown.
        // On iOS Safari, web-haptics uses a hidden <input type="checkbox" switch> click
        // which MUST execute inside a trusted native `onClick` event (no preventDefault on pointerdown).
        if (isSupported) {
          fireHaptic(strength);
        }
      }
      syncVisualActive();
    },
    [fireHaptic, isSupported, onKeyDown, onKeyUp, syncVisualActive]
  );

  const releasePointer = useCallback(
    (pointerId: number) => {
      const prev = pointerToKey.current.get(pointerId);
      if (!prev) return;
      pointerToKey.current.delete(pointerId);
      const stillHeld = Array.from(pointerToKey.current.values()).includes(prev);
      if (!stillHeld) onKeyUp(prev);
      syncVisualActive();
    },
    [onKeyUp, syncVisualActive]
  );

  // Release any stuck keys on unmount
  useEffect(() => {
    const map = pointerToKey.current;
    return () => {
      for (const code of new Set(map.values())) {
        onKeyUp(code);
      }
      map.clear();
    };
  }, [onKeyUp]);

  /**
   * Sliding thumb D-Pad resolution: lets players glide across Up/Down/Left/Right/Center seamlessly.
   */
  const resolveDpadKey = (clientX: number, clientY: number): J2MEKeyCode => {
    const el = dpadRef.current;
    if (!el) return 'FIRE';
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < rect.width * 0.2) return 'FIRE';
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx < 0 ? 'LEFT' : 'RIGHT';
    }
    return dy < 0 ? 'UP' : 'DOWN';
  };

  const handleDpadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Do NOT call e.preventDefault() here so iOS Safari still fires trusted `onClick` for web-haptics
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    const key = resolveDpadKey(e.clientX, e.clientY);
    pressPointerKey(e.pointerId, key, key === 'FIRE' ? 'medium' : 'light');
  };

  const handleDpadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerToKey.current.has(e.pointerId)) return;
    e.preventDefault();
    const key = resolveDpadKey(e.clientX, e.clientY);
    pressPointerKey(e.pointerId, key, key === 'FIRE' ? 'medium' : 'light');
  };

  const handleDpadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    releasePointer(e.pointerId);
  };

  const handleDpadClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isSupported) {
      const key = resolveDpadKey(e.clientX, e.clientY);
      fireHaptic(key === 'FIRE' ? 'medium' : 'light');
    }
  };

  const makeKeyHandlers = (code: J2MEKeyCode, strength: 'light' | 'medium' = 'light') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      // No e.preventDefault() and no setPointerCapture on regular buttons —
      // CSS touch-action: none handles scroll/zoom while preserving pure native iOS `click`
      // events required by web-haptics' hidden <input type="checkbox" switch> Taptic Engine trigger.
      pressPointerKey(e.pointerId, code, strength);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      releasePointer(e.pointerId);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => {
      releasePointer(e.pointerId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      releasePointer(e.pointerId);
    },
    onClick: () => {
      if (!isSupported) {
        fireHaptic(strength);
      }
    },
  });

  const btnClass = (code: J2MEKeyCode, extra = '') =>
    `keypad-surface select-none transition-transform duration-75 active:scale-95 ${
      activeKeys.has(code)
        ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
        : 'bg-slate-800/90 border-slate-700/80 text-slate-100 hover:bg-slate-700/80'
    } ${extra}`;

  const dpadWidget = (
    <div
      ref={dpadRef}
      onPointerDown={handleDpadDown}
      onPointerMove={handleDpadMove}
      onPointerUp={handleDpadUp}
      onPointerCancel={handleDpadUp}
      onClick={handleDpadClick}
      className="keypad-surface relative mx-auto h-28 w-28 sm:h-32 sm:w-32 rounded-full border-2 border-slate-700/90 bg-gradient-to-b from-slate-800 to-slate-900 shadow-inner"
      aria-label="Крестовина D-Pad"
      role="group"
    >
      {/* Directional indicators */}
      <div
        className={`pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 text-[11px] font-bold ${
          activeKeys.has('UP') ? 'text-emerald-400 scale-125' : 'text-slate-400'
        }`}
      >
        ▲
      </div>
      <div
        className={`pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[11px] font-bold ${
          activeKeys.has('DOWN') ? 'text-emerald-400 scale-125' : 'text-slate-400'
        }`}
      >
        ▼
      </div>
      <div
        className={`pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold ${
          activeKeys.has('LEFT') ? 'text-emerald-400 scale-125' : 'text-slate-400'
        }`}
      >
        ◀
      </div>
      <div
        className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold ${
          activeKeys.has('RIGHT') ? 'text-emerald-400 scale-125' : 'text-slate-400'
        }`}
      >
        ▶
      </div>

      {/* Center OK / FIRE button */}
      <div
        className={`pointer-events-none absolute left-1/2 top-1/2 flex h-10 w-10 sm:h-11 sm:w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[11px] font-bold ${
          activeKeys.has('FIRE')
            ? 'border-emerald-400 bg-emerald-500/35 text-emerald-100'
            : 'border-slate-600 bg-slate-950/90 text-slate-200'
        }`}
      >
        OK
      </div>
    </div>
  );

  if (layout === 'landscape') {
    return (
      <div className="keypad-surface mx-auto grid w-full max-w-3xl grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-2">
        {/* Left side: Soft Left + D-Pad */}
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            {...makeKeyHandlers('SOFT_LEFT', 'medium')}
            className={btnClass('SOFT_LEFT', 'w-24 rounded-lg border px-2 py-1 text-[11px] font-semibold')}
          >
            Левый софт
          </button>
          {dpadWidget}
        </div>

        {/* Center mini quick-keys */}
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            {...makeKeyHandlers('STAR', 'light')}
            className={btnClass('STAR', 'h-9 w-9 rounded-lg border text-sm font-bold')}
          >
            *
          </button>
          <button
            type="button"
            {...makeKeyHandlers('NUM_0', 'light')}
            className={btnClass('NUM_0', 'h-9 w-9 rounded-lg border text-sm font-bold')}
          >
            0
          </button>
          <button
            type="button"
            {...makeKeyHandlers('POUND', 'light')}
            className={btnClass('POUND', 'h-9 w-9 rounded-lg border text-sm font-bold')}
          >
            #
          </button>
        </div>

        {/* Right side: Soft Right + Action + 1-9 */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              {...makeKeyHandlers('FIRE', 'medium')}
              className={btnClass(
                'FIRE',
                'w-16 rounded-lg border px-2 py-1 text-[11px] font-bold text-emerald-300'
              )}
            >
              Огонь
            </button>
            <button
              type="button"
              {...makeKeyHandlers('SOFT_RIGHT', 'medium')}
              className={btnClass('SOFT_RIGHT', 'w-24 rounded-lg border px-2 py-1 text-[11px] font-semibold')}
            >
              Правый софт
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {T9_ROWS.slice(0, 3)
              .flat()
              .map((k) => (
                <button
                  key={k.code}
                  type="button"
                  {...makeKeyHandlers(k.code, 'light')}
                  className={btnClass(
                    k.code,
                    'flex h-9 w-12 flex-col items-center justify-center rounded-lg border leading-none'
                  )}
                >
                  <span className="text-xs font-bold">{k.label}</span>
                  <span className="text-[8px] text-slate-400">{k.sub}</span>
                </button>
              ))}
          </div>
        </div>
      </div>
    );
  }

  // Classic Portrait Phone Keypad (compact so buttons ALWAYS fit first in browser & PWA)
  return (
    <div className="keypad-surface mx-auto w-full max-w-[340px] rounded-2xl border border-slate-800 bg-slate-900/95 p-2.5 shadow-2xl">
      {/* Top cluster: Soft Left — D-Pad — Soft Right */}
      <div className="mb-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex flex-col gap-1">
          <button
            type="button"
            {...makeKeyHandlers('SOFT_LEFT', 'medium')}
            className={btnClass(
              'SOFT_LEFT',
              'flex h-10 items-center justify-center rounded-xl border text-xs font-semibold'
            )}
          >
            —
          </button>
          <span className="text-center text-[10px] leading-none text-slate-500">Меню / Выб.</span>
        </div>

        {dpadWidget}

        <div className="flex flex-col gap-1">
          <button
            type="button"
            {...makeKeyHandlers('SOFT_RIGHT', 'medium')}
            className={btnClass(
              'SOFT_RIGHT',
              'flex h-10 items-center justify-center rounded-xl border text-xs font-semibold'
            )}
          >
            —
          </button>
          <span className="text-center text-[10px] leading-none text-slate-500">Сохр. / Назад</span>
        </div>
      </div>

      {/* Classic 3x4 T9 Grid */}
      <div className="grid grid-cols-3 gap-1.5">
        {T9_ROWS.flat().map((k) => (
          <button
            key={k.code}
            type="button"
            {...makeKeyHandlers(k.code, 'light')}
            className={btnClass(
              k.code,
              'flex h-10 sm:h-11 items-baseline justify-center gap-1 rounded-xl border px-2'
            )}
          >
            <span className="text-sm font-bold">{k.label}</span>
            <span className="text-[9px] tracking-wider text-slate-400">{k.sub}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
