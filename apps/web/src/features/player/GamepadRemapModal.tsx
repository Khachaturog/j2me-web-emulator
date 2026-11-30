import React, { useEffect, useState } from 'react';
import { Gamepad2, RotateCcw, X } from 'lucide-react';
import { J2ME_KEY_LABELS, type J2MEKeyCode } from '../../core/emulator/types';
import type { InputManager } from '../../core/input/inputManager';
import { useAppStore } from '../../store/useAppStore';

interface GamepadRemapModalProps {
  inputManager: InputManager;
  onClose: () => void;
}

const REMAPPABLE_KEYS: J2MEKeyCode[] = [
  'FIRE',
  'SOFT_LEFT',
  'SOFT_RIGHT',
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'NUM_5',
  'NUM_0',
  'STAR',
  'POUND',
];

export const GamepadRemapModal: React.FC<GamepadRemapModalProps> = ({
  inputManager,
  onClose,
}) => {
  const connectedGamepads = useAppStore((s) => s.connectedGamepads);
  const gamepadMap = useAppStore((s) => s.gamepadMap);
  const setGamepadButton = useAppStore((s) => s.setGamepadButton);
  const setGamepadDeadzone = useAppStore((s) => s.setGamepadDeadzone);
  const resetGamepadMap = useAppStore((s) => s.resetGamepadMap);

  const [listeningKey, setListeningKey] = useState<J2MEKeyCode | null>(null);

  useEffect(() => {
    return () => {
      inputManager.cancelGamepadCapture();
    };
  }, [inputManager]);

  const startCapture = (key: J2MEKeyCode) => {
    setListeningKey(key);
    inputManager.waitForNextGamepadButton((btnIndex) => {
      setGamepadButton(btnIndex, key);
      setListeningKey(null);
    });
  };

  const getButtonsForKey = (key: J2MEKeyCode): string => {
    const indices = Object.entries(gamepadMap.buttons)
      .filter(([, mapped]) => mapped === key)
      .map(([idx]) => `Btn ${idx}`);
    return indices.length > 0 ? indices.join(', ') : 'Не назначено';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Gamepad2 className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Настройка геймпада</h3>
              <p className="text-xs text-slate-400">
                {connectedGamepads.length > 0
                  ? connectedGamepads[0]
                  : 'Нажмите любую кнопку на подключённом джойстике'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto p-5">
          {/* Deadzone slider */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Мёртвая зона стика (Deadzone)</span>
              <span className="font-mono text-emerald-400">
                {Math.round(gamepadMap.deadzone * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={65}
              value={Math.round(gamepadMap.deadzone * 100)}
              onChange={(e) => setGamepadDeadzone(Number(e.target.value) / 100)}
              className="mt-2 w-full accent-emerald-500"
            />
          </div>

          {/* Mapping rows */}
          <div className="space-y-1.5">
            {REMAPPABLE_KEYS.map((key) => {
              const isListening = listeningKey === key;
              return (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 px-3.5 py-2"
                >
                  <span className="text-xs font-medium text-slate-200">
                    {J2ME_KEY_LABELS[key]}
                  </span>
                  <button
                    type="button"
                    onClick={() => startCapture(key)}
                    className={`rounded-lg border px-3 py-1 text-xs font-mono ${
                      isListening
                        ? 'animate-pulse border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {isListening ? 'Нажмите кнопку...' : getButtonsForKey(key)}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={resetGamepadMap}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить по умолчанию
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Готово
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
