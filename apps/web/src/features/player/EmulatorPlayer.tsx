import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Gamepad2,
  Grid2x2,
  HardDrive,
  Keyboard,
  Pause,
  Play,
  QrCode,
  RotateCw,
  Save,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  RESOLUTION_PRESETS,
  type EmulatorCore,
  type EmulatorStatusEvent,
  type GameRecord,
  type J2MEKeyCode,
} from '../../core/emulator/types';
import { createEmulatorCore } from '../../core/emulator/factory';
import { InputManager } from '../../core/input/inputManager';
import { getLatestRms, saveRmsSnapshot } from '../../core/storage/saveVault';
import {
  HostRemoteReceiver,
  type RemoteConnectionStatus,
} from '../../core/remote/remoteTransport';
import { useAppStore } from '../../store/useAppStore';
import { VirtualKeypad } from '../keypad/VirtualKeypad';
import { SaveVaultModal } from '../saves/SaveVaultModal';
import { GamepadRemapModal } from './GamepadRemapModal';
import { RemoteQrModal } from './RemoteQrModal';

interface EmulatorPlayerProps {
  game: GameRecord;
}

export const EmulatorPlayer: React.FC<EmulatorPlayerProps> = ({ game }) => {
  const selectedCore = useAppStore((s) => s.selectedCore);
  const closeGame = useAppStore((s) => s.closeGame);
  const updateGameConfig = useAppStore((s) => s.updateGameConfig);
  const storageHealth = useAppStore((s) => s.storageHealth);
  const connectedGamepads = useAppStore((s) => s.connectedGamepads);
  const setConnectedGamepads = useAppStore((s) => s.setConnectedGamepads);
  const gamepadMap = useAppStore((s) => s.gamepadMap);
  const hapticsEnabled = useAppStore((s) => s.hapticsEnabled);
  const setHapticsEnabled = useAppStore((s) => s.setHapticsEnabled);
  const keypadLayout = useAppStore((s) => s.keypadLayout);
  const setKeypadLayout = useAppStore((s) => s.setKeypadLayout);
  const showToast = useAppStore((s) => s.showToast);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<EmulatorCore | null>(null);
  const inputRef = useRef<InputManager | null>(null);
  const remoteRef = useRef<HostRemoteReceiver | null>(null);

  const [status, setStatus] = useState<EmulatorStatusEvent>({ state: 'initializing' });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [showKeypad, setShowKeypad] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900 : true
  );
  const [showVault, setShowVault] = useState(false);
  const [showGamepadModal, setShowGamepadModal] = useState(false);
  const [showRemoteModal, setShowRemoteModal] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<RemoteConnectionStatus>('disconnected');
  const [remoteDetail, setRemoteDetail] = useState<string | undefined>();
  const [remoteInfo, setRemoteInfo] = useState<{ url: string; roomId: string } | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const effectiveCoreId = game.isBuiltInDemo ? 'sandbox-demo' : selectedCore;

  // Create InputManager once per player mount
  const inputManager = useMemo(() => {
    const mgr = new InputManager();
    return mgr;
  }, []);

  useEffect(() => {
    inputRef.current = inputManager;
    inputManager.setGamepadListener(setConnectedGamepads);
    inputManager.start();
    return () => {
      inputManager.stop();
      inputRef.current = null;
    };
  }, [inputManager, setConnectedGamepads]);

  // Keep gamepad mapping synced into InputManager
  useEffect(() => {
    inputManager.setGamepadMap(gamepadMap);
  }, [gamepadMap, inputManager]);

  // Flush RMS helper
  const flushRms = useCallback(
    async (reason: 'auto' | 'manual' | 'exit') => {
      const core = coreRef.current;
      if (!core) return;
      try {
        const files = await core.exportRms(game.id);
        if (Object.keys(files).length > 0) {
          const { saved } = await saveRmsSnapshot(game.id, files, reason);
          if (saved || reason === 'manual') {
            setLastSavedAt(Date.now());
            if (reason === 'manual') showToast('RMS-прогресс синхронизирован в хранилище');
          }
        }
      } catch {
        // Ignore transient export failure
      }
    },
    [game.id, showToast]
  );

  // Boot emulator core whenever game / core / resolution / reload changes
  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container) return;

    let cancelled = false;
    const core = createEmulatorCore(effectiveCoreId);
    coreRef.current = core;

    core.onStatusChange = (ev) => {
      if (!cancelled) setStatus(ev);
    };

    core.onRmsChanged = (gameId, files) => {
      void saveRmsSnapshot(gameId, files, 'auto').then(({ saved }) => {
        if (saved && !cancelled) {
          setLastSavedAt(Date.now());
        }
      });
    };

    inputManager.setSink({
      onKeyDown: (code) => core.sendKeyDown(code),
      onKeyUp: (code) => core.sendKeyUp(code),
    });

    (async () => {
      try {
        await core.init(container);
        if (cancelled) return;
        const initialRms = await getLatestRms(game.id);
        if (cancelled) return;
        await core.loadGame(game.jarBytes, game.id, game.config, initialRms);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg !== 'FREEJ2ME_JAR_MISSING') {
            setStatus({ state: 'error', message: msg });
          }
        }
      }
    })();

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushRms('exit');
      }
    };
    const handlePageHide = () => {
      void flushRms('exit');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      inputManager.setSink(null);
      void core.stop();
      if (coreRef.current === core) coreRef.current = null;
    };
  }, [
    effectiveCoreId,
    game.id,
    game.config.width,
    game.config.height,
    game.config.soundEnabled,
    game.config.phoneProfile,
    reloadNonce,
    inputManager,
    flushRms,
  ]);

  // Cleanup remote session on unmount
  useEffect(() => {
    return () => {
      remoteRef.current?.stop();
      remoteRef.current = null;
    };
  }, []);

  const openRemoteModal = () => {
    if (!remoteRef.current) {
      const receiver = new HostRemoteReceiver(
        (code, pressed) => {
          if (pressed) inputManager.press(code, 'remote');
          else inputManager.release(code, 'remote');
        },
        (st, detail) => {
          setRemoteStatus(st);
          setRemoteDetail(detail);
        }
      );
      remoteRef.current = receiver;
      setRemoteInfo({ url: receiver.getRemoteUrl(), roomId: receiver.roomId });
      receiver.start();
    }
    setShowRemoteModal(true);
  };

  const handleBack = async () => {
    await flushRms('exit');
    closeGame();
  };

  const handleTogglePause = () => {
    const core = coreRef.current;
    if (!core) return;
    if (status.state === 'paused') core.resume();
    else core.pause();
  };

  const handleTouchKeyDown = useCallback(
    (code: J2MEKeyCode) => inputManager.press(code, 'touch'),
    [inputManager]
  );
  const handleTouchKeyUp = useCallback(
    (code: J2MEKeyCode) => inputManager.release(code, 'touch'),
    [inputManager]
  );

  const aspectRatio = `${game.config.width} / ${game.config.height}`;

  return (
    <div className="flex min-h-full flex-col bg-[#0b0f17]">
      {/* Top Toolbar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/90 px-3 py-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Библиотека</span>
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white">{game.name}</h2>
            <div className="flex items-center gap-2 text-[10px] text-slate-400">
              <span>{effectiveCoreId === 'sandbox-demo' ? 'Demo Sandbox' : 'FreeJ2ME'}</span>
              {lastSavedAt && (
                <span className="text-emerald-400">
                  • RMS {new Date(lastSavedAt).toLocaleTimeString('ru-RU')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Resolution preset */}
          <select
            value={`${game.config.width}x${game.config.height}`}
            onChange={(e) => {
              const [w, h] = e.target.value.split('x').map(Number);
              void updateGameConfig(game.id, { width: w, height: h });
            }}
            className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-200"
            title="Разрешение экрана телефона"
          >
            {RESOLUTION_PRESETS.map((p) => (
              <option key={p.label} value={`${p.width}x${p.height}`}>
                {p.width}×{p.height}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleTogglePause}
            title={status.state === 'paused' ? 'Продолжить' : 'Пауза'}
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-200 hover:bg-slate-800"
          >
            {status.state === 'paused' ? (
              <Play className="h-4 w-4 text-emerald-400" />
            ) : (
              <Pause className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateGameConfig(game.id, { soundEnabled: !game.config.soundEnabled })
            }
            title="Звук"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-200 hover:bg-slate-800"
          >
            {game.config.soundEnabled ? (
              <Volume2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateGameConfig(game.id, { lcdFilter: !game.config.lcdFilter })
            }
            title="LCD-сетка"
            className={`rounded-lg border p-1.5 ${
              game.config.lcdFilter
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Grid2x2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => void flushRms('manual')}
            title="Синхронизировать RMS сейчас"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-emerald-400 hover:bg-slate-800"
          >
            <Save className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowVault(true)}
            title="Хранилище прогресса и бэкапы"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-200 hover:bg-slate-800"
          >
            <HardDrive className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowGamepadModal(true)}
            title="Настройка геймпада"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs ${
              connectedGamepads.length > 0
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Gamepad2 className="h-4 w-4" />
            {connectedGamepads.length > 0 && <span className="hidden sm:inline">OK</span>}
          </button>

          <button
            type="button"
            onClick={openRemoteModal}
            title="Подключить телефон как пульт (QR)"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs ${
              remoteStatus === 'connected-p2p' || remoteStatus === 'connected-relay'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <QrCode className="h-4 w-4" />
            <span className="hidden md:inline">Телефон-пульт</span>
          </button>

          <button
            type="button"
            onClick={() => setShowKeypad((v) => !v)}
            title="Показать/скрыть экранную клавиатуру"
            className={`rounded-lg border p-1.5 ${
              showKeypad
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Play Stage */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-4 px-3 py-4">
        {/* Phone Display Frame */}
        <div className="relative flex w-full max-w-[420px] flex-col items-center">
          <div
            style={{ aspectRatio }}
            className="relative w-full max-h-[54vh] overflow-hidden rounded-2xl border-4 border-slate-800 bg-black shadow-[0_0_40px_rgba(0,0,0,0.7)]"
          >
            {/* Imperative emulator container — React never renders children inside */}
            <div ref={canvasHostRef} className="h-full w-full" />

            {/* Optional subtle LCD pixel grid */}
            {game.config.lcdFilter && (
              <div className="lcd-grid pointer-events-none absolute inset-0" />
            )}

            {/* Status / Error Overlay */}
            {(status.state === 'initializing' ||
              status.state === 'loading' ||
              status.state === 'error') && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 p-5 text-center backdrop-blur-sm">
                {status.state === 'error' ? (
                  <>
                    <p className="text-sm font-semibold text-rose-400">Не удалось запустить ядро</p>
                    <p className="text-xs leading-relaxed text-slate-300">{status.message}</p>
                    <button
                      type="button"
                      onClick={() => setReloadNonce((n) => n + 1)}
                      className="mt-1 rounded-xl bg-slate-800 px-4 py-2 text-xs font-medium text-white hover:bg-slate-700"
                    >
                      Повторить
                    </button>
                  </>
                ) : (
                  <>
                    <div className="h-7 w-7 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                    <p className="text-xs text-slate-200">{status.message ?? 'Загрузка...'}</p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Desktop keyboard quick hint */}
          <p className="mt-2 hidden text-center text-[11px] text-slate-500 sm:block">
            Клавиатура: Стрелки / WASD • Enter / Space = OK • Q / E = Софт-клавиши • 0–9 • - / = (* / #)
          </p>
        </div>

        {/* Virtual Phone Keypad */}
        {showKeypad && (
          <div className="flex w-full flex-col items-center gap-2">
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <button
                type="button"
                onClick={() => setHapticsEnabled(!hapticsEnabled)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 ${
                  hapticsEnabled
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-800 bg-slate-900 text-slate-500'
                }`}
              >
                <Vibrate className="h-3.5 w-3.5" />
                Отклик {hapticsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setKeypadLayout(keypadLayout === 'portrait' ? 'landscape' : 'portrait')
                }
                className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {keypadLayout === 'portrait' ? 'Вид: Телефон' : 'Вид: Геймпад'}
              </button>
            </div>

            <VirtualKeypad
              onKeyDown={handleTouchKeyDown}
              onKeyUp={handleTouchKeyUp}
              hapticsEnabled={hapticsEnabled}
              layout={keypadLayout}
            />
          </div>
        )}
      </main>

      {showVault && (
        <SaveVaultModal
          gameId={game.id}
          gameName={game.name}
          storageHealth={storageHealth}
          onClose={() => setShowVault(false)}
          onRestored={() => setReloadNonce((n) => n + 1)}
        />
      )}

      {showGamepadModal && (
        <GamepadRemapModal
          inputManager={inputManager}
          onClose={() => setShowGamepadModal(false)}
        />
      )}

      {showRemoteModal && remoteInfo && (
        <RemoteQrModal
          remoteUrl={remoteInfo.url}
          roomId={remoteInfo.roomId}
          status={remoteStatus}
          detail={remoteDetail}
          onClose={() => setShowRemoteModal(false)}
        />
      )}
    </div>
  );
};
