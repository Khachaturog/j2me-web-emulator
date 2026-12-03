import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Gamepad2,
  Grid2x2,
  HardDrive,
  Keyboard,
  Maximize2,
  Pause,
  Play,
  QrCode,
  RotateCw,
  Ruler,
  Save,
  Smartphone,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useWebHaptics } from 'web-haptics/react';
import {
  getPhysicalSizeMm,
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
import { ScreenCalibrationModal } from './ScreenCalibrationModal';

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
  const physicalPxPerMm = useAppStore((s) => s.physicalPxPerMm);
  const showToast = useAppStore((s) => s.showToast);

  const { trigger: triggerTestHaptic } = useWebHaptics();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<EmulatorCore | null>(null);
  const inputRef = useRef<InputManager | null>(null);
  const remoteRef = useRef<HostRemoteReceiver | null>(null);

  const [stageBounds, setStageBounds] = useState<{ w: number; h: number }>({ w: 320, h: 320 });
  const [status, setStatus] = useState<EmulatorStatusEvent>({ state: 'initializing' });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [showKeypad, setShowKeypad] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900
      : true
  );
  const [showVault, setShowVault] = useState(false);
  const [showGamepadModal, setShowGamepadModal] = useState(false);
  const [showRemoteModal, setShowRemoteModal] = useState(false);
  const [showCalibrationModal, setShowCalibrationModal] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<RemoteConnectionStatus>('disconnected');
  const [remoteDetail, setRemoteDetail] = useState<string | undefined>();
  const [remoteInfo, setRemoteInfo] = useState<{ url: string; roomId: string } | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const effectiveCoreId = game.isBuiltInDemo ? 'sandbox-demo' : selectedCore;
  const diagonalInches = game.config.diagonalInches ?? 2.0;
  const screenSizeMode = game.config.screenSizeMode ?? 'physical';

  // Measure the remaining space AFTER header + keypad have claimed their height (buttons-first!)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      // Reserve small breathing room for frame border & bezel caption
      const availW = Math.max(80, Math.floor(rect.width - 16));
      const availH = Math.max(80, Math.floor(rect.height - 28));
      setStageBounds({ w: availW, h: availH });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('orientationchange', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', update);
    };
  }, [showKeypad, keypadLayout]);

  // Compute exact display box dimensions (either true physical mm 1:1 or adaptive max fit)
  const displayBox = useMemo(() => {
    const aspect = game.config.width / game.config.height;
    const maxW = stageBounds.w;
    const maxH = stageBounds.h;

    if (screenSizeMode === 'physical') {
      const { widthMm, heightMm } = getPhysicalSizeMm(
        game.config.width,
        game.config.height,
        diagonalInches
      );
      let targetW = widthMm * physicalPxPerMm;
      let targetH = heightMm * physicalPxPerMm;

      // Clamp proportionally only if the physical size exceeds the available space above keypad
      if (targetW > maxW || targetH > maxH) {
        const scale = Math.min(maxW / targetW, maxH / targetH);
        targetW *= scale;
        targetH *= scale;
      }
      return {
        width: Math.max(64, Math.round(targetW)),
        height: Math.max(64, Math.round(targetH)),
        widthMm,
        heightMm,
      };
    }

    // Adaptive mode: fill the remaining area above buttons while keeping exact aspect ratio
    let fitW = maxW;
    let fitH = fitW / aspect;
    if (fitH > maxH) {
      fitH = maxH;
      fitW = fitH * aspect;
    }
    return {
      width: Math.max(64, Math.round(fitW)),
      height: Math.max(64, Math.round(fitH)),
      widthMm: 0,
      heightMm: 0,
    };
  }, [
    game.config.width,
    game.config.height,
    diagonalInches,
    screenSizeMode,
    physicalPxPerMm,
    stageBounds,
  ]);

  // Create InputManager once per player mount
  const inputManager = useMemo(() => new InputManager(), []);

  useEffect(() => {
    inputRef.current = inputManager;
    inputManager.setGamepadListener(setConnectedGamepads);
    inputManager.start();
    return () => {
      inputManager.stop();
      inputRef.current = null;
    };
  }, [inputManager, setConnectedGamepads]);

  useEffect(() => {
    inputManager.setGamepadMap(gamepadMap);
  }, [gamepadMap, inputManager]);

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

  const selectedPresetId =
    RESOLUTION_PRESETS.find(
      (p) =>
        p.width === game.config.width &&
        p.height === game.config.height &&
        Math.abs(p.diagonalInches - diagonalInches) < 0.05
    )?.id ?? RESOLUTION_PRESETS[0].id;

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0b0f17] pt-[env(safe-area-inset-top)]">
      {/* Compact Top Toolbar (shrink-0) */}
      <header className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-800/80 bg-slate-950/95 px-2.5 py-1.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Игры</span>
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-xs font-semibold text-white sm:text-sm">{game.name}</h2>
            <div className="flex items-center gap-1.5 text-[10px] leading-none text-slate-400">
              <span>{effectiveCoreId === 'sandbox-demo' ? 'Demo' : 'FreeJ2ME'}</span>
              {lastSavedAt && (
                <span className="text-emerald-400">
                  • RMS {new Date(lastSavedAt).toLocaleTimeString('ru-RU')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-1">
          {/* Phone Preset Selector */}
          <select
            value={selectedPresetId}
            onChange={(e) => {
              const preset = RESOLUTION_PRESETS.find((p) => p.id === e.target.value);
              if (preset) {
                void updateGameConfig(game.id, {
                  width: preset.width,
                  height: preset.height,
                  diagonalInches: preset.diagonalInches,
                  phoneProfile: preset.phoneProfile,
                });
              }
            }}
            className="max-w-[135px] sm:max-w-none rounded-lg border border-slate-800 bg-slate-900 px-1.5 py-1 text-[11px] text-slate-200"
            title="Модель телефона и разрешение"
          >
            {RESOLUTION_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.shortLabel}
              </option>
            ))}
          </select>

          {/* Toggle Physical 1:1 (2.0") vs Adaptive Fit */}
          <button
            type="button"
            onClick={() =>
              void updateGameConfig(game.id, {
                screenSizeMode: screenSizeMode === 'physical' ? 'adaptive' : 'physical',
              })
            }
            title="Переключить: реальный физический размер (1:1) или адаптивный"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
              screenSizeMode === 'physical'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
            }`}
          >
            {screenSizeMode === 'physical' ? (
              <>
                <Smartphone className="h-3.5 w-3.5" />
                <span>{diagonalInches.toFixed(1)}&quot; 1:1</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Адаптив</span>
              </>
            )}
          </button>

          {screenSizeMode === 'physical' && (
            <button
              type="button"
              onClick={() => setShowCalibrationModal(true)}
              title="Калибровка физического размера экрана (мм)"
              className="rounded-lg border border-slate-800 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800"
            >
              <Ruler className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleTogglePause}
            title={status.state === 'paused' ? 'Продолжить' : 'Пауза'}
            className="rounded-lg border border-slate-800 bg-slate-900 p-1 text-slate-200 hover:bg-slate-800"
          >
            {status.state === 'paused' ? (
              <Play className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Pause className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateGameConfig(game.id, { soundEnabled: !game.config.soundEnabled })
            }
            title="Звук"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1 text-slate-200 hover:bg-slate-800"
          >
            {game.config.soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateGameConfig(game.id, { lcdFilter: !game.config.lcdFilter })
            }
            title="LCD-сетка"
            className={`hidden sm:block rounded-lg border p-1 ${
              game.config.lcdFilter
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Grid2x2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void flushRms('manual')}
            title="Синхронизировать RMS сейчас"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1 text-emerald-400 hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowVault(true)}
            title="Хранилище прогресса и бэкапы"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1 text-slate-200 hover:bg-slate-800"
          >
            <HardDrive className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowGamepadModal(true)}
            title="Настройка геймпада"
            className={`hidden sm:flex items-center gap-1 rounded-lg border px-1.5 py-1 text-xs ${
              connectedGamepads.length > 0
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={openRemoteModal}
            title="Подключить телефон как пульт (QR)"
            className={`rounded-lg border p-1 ${
              remoteStatus === 'connected-p2p' || remoteStatus === 'connected-relay'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowKeypad((v) => !v)}
            title="Показать/скрыть экранную клавиатуру"
            className={`rounded-lg border p-1 ${
              showKeypad
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/*
        BUTTONS-FIRST VIEWPORT LAYOUT:
        1. Screen stage gets flex-1 min-h-0 (fills strictly the remaining space ABOVE buttons).
        2. VirtualKeypad gets shrink-0 at the bottom so all device controls ALWAYS fit first
           in both mobile browser (100dvh) and standalone PWA (safe-area-inset-bottom).
      */}
      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-2 py-1.5"
      >
        <div
          style={{
            width: `${displayBox.width}px`,
            height: `${displayBox.height}px`,
          }}
          className="relative shrink-0 overflow-hidden rounded-xl border-[3px] border-slate-700/90 bg-black shadow-[0_0_32px_rgba(0,0,0,0.75)]"
        >
          {/* Imperative emulator container — React never renders children inside */}
          <div ref={canvasHostRef} className="emulator-screen-host h-full w-full" />

          {/* Optional subtle LCD pixel grid */}
          {game.config.lcdFilter && (
            <div className="lcd-grid pointer-events-none absolute inset-0" />
          )}

          {/* Status / Error Overlay */}
          {(status.state === 'initializing' ||
            status.state === 'loading' ||
            status.state === 'error') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 p-3 text-center backdrop-blur-sm">
              {status.state === 'error' ? (
                <>
                  <p className="text-xs font-semibold text-rose-400">Ошибка запуска ядра</p>
                  <p className="text-[11px] leading-snug text-slate-300">{status.message}</p>
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="mt-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                  >
                    Повторить
                  </button>
                </>
              ) : (
                <>
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                  <p className="text-[11px] text-slate-200">{status.message ?? 'Загрузка...'}</p>
                </>
              )}
            </div>
          )}
        </div>

        <p className="mt-1 shrink-0 text-center text-[10px] leading-none text-slate-500">
          {screenSizeMode === 'physical'
            ? `${diagonalInches.toFixed(1)}" (${displayBox.widthMm.toFixed(0)}×${displayBox.heightMm.toFixed(0)} мм) • ${game.config.width}×${game.config.height}`
            : `Адаптивный • ${game.config.width}×${game.config.height}`}
        </p>
      </div>

      {/* Virtual Phone Keypad — ALWAYS prioritized (shrink-0) */}
      {showKeypad && (
        <div className="shrink-0 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1">
          <div className="mb-1.5 flex items-center justify-center gap-2 text-[10px] text-slate-400">
            <button
              type="button"
              onClick={() => {
                const next = !hapticsEnabled;
                setHapticsEnabled(next);
                if (next) void triggerTestHaptic('medium');
              }}
              className={`flex items-center gap-1 rounded-lg border px-2 py-0.5 ${
                hapticsEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Vibrate className="h-3 w-3" />
              Вибро {hapticsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
            </button>
            <button
              type="button"
              onClick={() =>
                setKeypadLayout(keypadLayout === 'portrait' ? 'landscape' : 'portrait')
              }
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-0.5 text-slate-300 hover:bg-slate-800"
            >
              <RotateCw className="h-3 w-3" />
              {keypadLayout === 'portrait' ? 'Телефон' : 'Геймпад'}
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

      {showCalibrationModal && (
        <ScreenCalibrationModal
          width={game.config.width}
          height={game.config.height}
          diagonalInches={diagonalInches}
          onChangeDiagonal={(diag) => void updateGameConfig(game.id, { diagonalInches: diag })}
          onClose={() => setShowCalibrationModal(false)}
        />
      )}
    </div>
  );
};
