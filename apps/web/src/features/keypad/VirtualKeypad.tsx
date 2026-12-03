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

/**
 * Invisible native Safari <input type="checkbox" switch> overlay.
 * Kept rendered (opacity: 0.001, NOT display: none) directly inside each keypad <label>
 * so physical finger taps on iOS Safari / PWA directly toggle the native switch and fire Taptic Engine.
 */
const IosHapticSwitch: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  if (!enabled) return null;
  return (
    <input
      type="checkbox"
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error Safari native switch attribute
      switch=""
      tabIndex={-1}
      aria-hidden="true"
      className="ios-haptic-switch"
      onChange={() => {
        // Native switch toggle fires Taptic Engine automatically on iOS
      }}
    />
  );
};

export const VirtualKeypad: React.FC<VirtualKeypadProps> = ({
  onKeyDown,
  onKeyUp,
  hapticsEnabled,
  layout,
}) => {
  const { trigger, isSupported } = useWebHaptics();
  const pointerToKey = useRef<Map<number, J2MEKeyCode>>(new Map());
  const dpadRef = useRef<HTMLLabelElement | null>(null);
  const [activeKeys, setActiveKeys] = useState<Set<J2MEKeyCode>>(() => new Set());

  // Use native switch overlay on iOS/WebKit (when Vibration API is unsupported)
  const useIosNativeSwitch = hapticsEnabled && !isSupported;

  const fireAndroidHaptic = useCallback(
    (strength: 'light' | 'medium') => {
      if (!hapticsEnabled || !isSupported) return;
      try {
        void trigger(strength === 'light' ? 'selection' : 'medium');
      } catch {
        // Ignore
      }
    },
    [hapticsEnabled, isSupported, trigger]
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
        fireAndroidHaptic(strength);
      }
      syncVisualActive();
    },
    [fireAndroidHaptic, onKeyDown, onKeyUp, syncVisualActive]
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

  useEffect(() => {
    const map = pointerToKey.current;
    return () => {
      for (const code of new Set(map.values())) {
        onKeyUp(code);
      }
      map.clear();
    };
  }, [onKeyUp]);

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

  const handleDpadDown = (e: React.PointerEvent<HTMLLabelElement>) => {
    const key = resolveDpadKey(e.clientX, e.clientY);
    pressPointerKey(e.pointerId, key, key === 'FIRE' ? 'medium' : 'light');
  };

  const handleDpadMove = (e: React.PointerEvent<HTMLLabelElement>) => {
    if (!pointerToKey.current.has(e.pointerId)) return;
    e.preventDefault();
    const key = resolveDpadKey(e.clientX, e.clientY);
    pressPointerKey(e.pointerId, key, key === 'FIRE' ? 'medium' : 'light');
  };

  const handleDpadUp = (e: React.PointerEvent<HTMLLabelElement>) => {
    releasePointer(e.pointerId);
  };

  const makeKeyHandlers = (code: J2MEKeyCode, strength: 'light' | 'medium' = 'light') => ({
    onPointerDown: (e: React.PointerEvent<HTMLLabelElement>) => {
      pressPointerKey(e.pointerId, code, strength);
    },
    onPointerUp: (e: React.PointerEvent<HTMLLabelElement>) => {
      releasePointer(e.pointerId);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLLabelElement>) => {
      releasePointer(e.pointerId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLLabelElement>) => {
      releasePointer(e.pointerId);
    },
  });

  const keyClass = (code: J2MEKeyCode, extra = '') =>
    `keypad-surface relative cursor-pointer overflow-hidden select-none transition-transform duration-75 active:scale-95 ${
      activeKeys.has(code)
        ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
        : 'bg-slate-800/90 border-slate-700/80 text-slate-100 hover:bg-slate-700/80'
    } ${extra}`;

  const dpadWidget = (
    <label
      ref={dpadRef}
      onPointerDown={handleDpadDown}
      onPointerMove={handleDpadMove}
      onPointerUp={handleDpadUp}
      onPointerLeave={handleDpadUp}
      onPointerCancel={handleDpadUp}
      className="keypad-surface relative mx-auto block h-28 w-28 sm:h-32 sm:w-32 cursor-pointer overflow-hidden rounded-full border-2 border-slate-700/90 bg-gradient-to-b from-slate-800 to-slate-900 shadow-inner"
      aria-label="Крестовина D-Pad"
    >
      <IosHapticSwitch enabled={useIosNativeSwitch} />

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

      <div
        className={`pointer-events-none absolute left-1/2 top-1/2 flex h-10 w-10 sm:h-11 sm:w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[11px] font-bold ${
          activeKeys.has('FIRE')
            ? 'border-emerald-400 bg-emerald-500/35 text-emerald-100'
            : 'border-slate-600 bg-slate-950/90 text-slate-200'
        }`}
      >
        OK
      </div>
    </label>
  );

  if (layout === 'landscape') {
    return (
      <div className="keypad-surface mx-auto grid w-full max-w-3xl grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-2">
        <div className="flex flex-col items-center gap-1.5">
          <label
            {...makeKeyHandlers('SOFT_LEFT', 'medium')}
            className={keyClass(
              'SOFT_LEFT',
              'flex w-24 items-center justify-center rounded-lg border px-2 py-1 text-[11px] font-semibold'
            )}
          >
            <IosHapticSwitch enabled={useIosNativeSwitch} />
            <span className="pointer-events-none">Левый софт</span>
          </label>
          {dpadWidget}
        </div>

        <div className="flex flex-col gap-1.5">
          {(['STAR', 'NUM_0', 'POUND'] as const).map((code, idx) => (
            <label
              key={code}
              {...makeKeyHandlers(code, 'light')}
              className={keyClass(
                code,
                'flex h-9 w-9 items-center justify-center rounded-lg border text-sm font-bold'
              )}
            >
              <IosHapticSwitch enabled={useIosNativeSwitch} />
              <span className="pointer-events-none">{idx === 0 ? '*' : idx === 1 ? '0' : '#'}</span>
            </label>
          ))}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="flex gap-1.5">
            <label
              {...makeKeyHandlers('FIRE', 'medium')}
              className={keyClass(
                'FIRE',
                'flex w-16 items-center justify-center rounded-lg border px-2 py-1 text-[11px] font-bold text-emerald-300'
              )}
            >
              <IosHapticSwitch enabled={useIosNativeSwitch} />
              <span className="pointer-events-none">Огонь</span>
            </label>
            <label
              {...makeKeyHandlers('SOFT_RIGHT', 'medium')}
              className={keyClass(
                'SOFT_RIGHT',
                'flex w-24 items-center justify-center rounded-lg border px-2 py-1 text-[11px] font-semibold'
              )}
            >
              <IosHapticSwitch enabled={useIosNativeSwitch} />
              <span className="pointer-events-none">Правый софт</span>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {T9_ROWS.slice(0, 3)
              .flat()
              .map((k) => (
                <label
                  key={k.code}
                  {...makeKeyHandlers(k.code, 'light')}
                  className={keyClass(
                    k.code,
                    'flex h-9 w-12 flex-col items-center justify-center rounded-lg border leading-none'
                  )}
                >
                  <IosHapticSwitch enabled={useIosNativeSwitch} />
                  <span className="pointer-events-none text-xs font-bold">{k.label}</span>
                  <span className="pointer-events-none text-[8px] text-slate-400">{k.sub}</span>
                </label>
              ))}
          </div>
        </div>
      </div>
    );
  }

  // Classic Portrait Phone Keypad
  return (
    <div className="keypad-surface mx-auto w-full max-w-[340px] rounded-2xl border border-slate-800 bg-slate-900/95 p-2.5 shadow-2xl">
      <div className="mb-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex flex-col gap-1">
          <label
            {...makeKeyHandlers('SOFT_LEFT', 'medium')}
            className={keyClass(
              'SOFT_LEFT',
              'flex h-10 items-center justify-center rounded-xl border text-xs font-semibold'
            )}
          >
            <IosHapticSwitch enabled={useIosNativeSwitch} />
            <span className="pointer-events-none">—</span>
          </label>
          <span className="text-center text-[10px] leading-none text-slate-500">Меню / Выб.</span>
        </div>

        {dpadWidget}

        <div className="flex flex-col gap-1">
          <label
            {...makeKeyHandlers('SOFT_RIGHT', 'medium')}
            className={keyClass(
              'SOFT_RIGHT',
              'flex h-10 items-center justify-center rounded-xl border text-xs font-semibold'
            )}
          >
            <IosHapticSwitch enabled={useIosNativeSwitch} />
            <span className="pointer-events-none">—</span>
          </label>
          <span className="text-center text-[10px] leading-none text-slate-500">Сохр. / Назад</span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {T9_ROWS.flat().map((k) => (
          <label
            key={k.code}
            {...makeKeyHandlers(k.code, 'light')}
            className={keyClass(
              k.code,
              'flex h-10 sm:h-11 items-baseline justify-center gap-1 rounded-xl border px-2 pt-2'
            )}
          >
            <IosHapticSwitch enabled={useIosNativeSwitch} />
            <span className="pointer-events-none text-sm font-bold">{k.label}</span>
            <span className="pointer-events-none text-[9px] tracking-wider text-slate-400">
              {k.sub}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
};
