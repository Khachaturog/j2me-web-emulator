import React, { useEffect, useState } from 'react';
import {
  Cpu,
  Download,
  Gamepad2,
  HardDrive,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  exportRmsBackup,
  getGameSnapshots,
  importRmsBackup,
} from '../../core/storage/saveVault';
import { SaveVaultModal } from '../saves/SaveVaultModal';

export const GameLibrary: React.FC = () => {
  const games = useAppStore((s) => s.games);
  const storageHealth = useAppStore((s) => s.storageHealth);
  const freeJ2meAvailable = useAppStore((s) => s.freeJ2meAvailable);
  const selectedCore = useAppStore((s) => s.selectedCore);
  const setSelectedCore = useAppStore((s) => s.setSelectedCore);
  const addJarFiles = useAppStore((s) => s.addJarFiles);
  const removeGame = useAppStore((s) => s.removeGame);
  const openGame = useAppStore((s) => s.openGame);
  const showToast = useAppStore((s) => s.showToast);

  const [isDragging, setIsDragging] = useState(false);
  const [snapshotCounts, setSnapshotCounts] = useState<Record<string, number>>({});
  const [vaultGameId, setVaultGameId] = useState<string | null>(null);

  const refreshCounts = async () => {
    const counts: Record<string, number> = {};
    for (const g of games) {
      const snaps = await getGameSnapshots(g.id);
      counts[g.id] = snaps.length;
    }
    setSnapshotCounts(counts);
  };

  useEffect(() => {
    void refreshCounts();
  }, [games]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      await addJarFiles(e.dataTransfer.files);
    }
  };

  const handleExportAll = async () => {
    const zip = await exportRmsBackup();
    const copy = new Uint8Array(zip.byteLength);
    copy.set(zip);
    const blob = new Blob([copy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pocketjava-all-saves-${new Date().toISOString().slice(0, 10)}.j2mesave`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Полный бэкап сохранений скачан');
  };

  const handleImportAll = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await importRmsBackup(bytes);
      await refreshCounts();
      showToast(`Восстановлено сохранений: ${res.importedGames} игр`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка импорта');
    } finally {
      e.target.value = '';
    }
  };

  const vaultGame = games.find((g) => g.id === vaultGameId);

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-lg shadow-emerald-500/10">
            <Smartphone className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">PocketJava</h1>
            <p className="text-xs text-slate-400">
              Веб-эмулятор J2ME • RMS сохранения • Геймпад • Телефон-пульт
            </p>
          </div>
        </div>

        {/* Core switcher pill */}
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
          <button
            type="button"
            onClick={() => setSelectedCore('freej2me-cheerpj')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              selectedCore === 'freej2me-cheerpj'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            FreeJ2ME (CheerpJ)
          </button>
          <button
            type="button"
            onClick={() => setSelectedCore('sandbox-demo')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              selectedCore === 'sandbox-demo'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            Demo Sandbox
          </button>
        </div>
      </header>

      {/* Storage protection + FreeJ2ME setup notices */}
      <div className="grid gap-3 md:grid-cols-2">
        {storageHealth && (
          <div
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
              storageHealth.persisted
                ? 'border-emerald-500/25 bg-emerald-500/5'
                : 'border-amber-500/25 bg-amber-500/5'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {storageHealth.persisted ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              )}
              <div>
                <p className="text-xs font-semibold text-slate-100">
                  {storageHealth.persisted
                    ? 'Прогресс RMS защищён локально'
                    : 'Рекомендуем бэкап или установку PWA'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  IndexedDB + 3 авто-копии на игру
                </p>
              </div>
            </div>

            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                onClick={handleExportAll}
                title="Скачать все сохранения (.j2mesave)"
                className="rounded-lg border border-slate-700 bg-slate-800/90 p-2 text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <label
                title="Импортировать бэкап (.j2mesave)"
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/90 p-2 text-slate-200 hover:bg-slate-700"
              >
                <Upload className="h-3.5 w-3.5" />
                <input
                  type="file"
                  accept=".j2mesave,.zip"
                  onChange={handleImportAll}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        )}

        <div
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 ${
            freeJ2meAvailable
              ? 'border-emerald-500/25 bg-emerald-500/5'
              : 'border-sky-500/25 bg-sky-500/5'
          }`}
        >
          <Cpu
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              freeJ2meAvailable ? 'text-emerald-400' : 'text-sky-400'
            }`}
          />
          <div className="text-xs">
            <p className="font-semibold text-slate-100">
              {freeJ2meAvailable
                ? 'Ядро FreeJ2ME подключено'
                : 'Подключите freej2me.jar для любых .jar игр'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {freeJ2meAvailable
                ? 'Можно запускать загруженные MIDP 2.0 игры через CheerpJ WASM.'
                : 'Поместите freej2me.jar в apps/web/public/emulators/freej2me/ — а встроенный Demo MIDlet работает уже сейчас.'}
            </p>
          </div>
        </div>
      </div>

      {/* Dropzone */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-7 text-center transition ${
          isDragging
            ? 'border-emerald-400 bg-emerald-500/10'
            : 'border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900/80'
        }`}
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-800 text-emerald-400">
          <Plus className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-100">
            Перетащите .jar файлы сюда или нажмите для выбора
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Название, издатель и иконка автоматически извлекутся из META-INF/MANIFEST.MF
          </p>
        </div>
        <input
          type="file"
          accept=".jar"
          multiple
          onChange={(e) => {
            if (e.target.files?.length) void addJarFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </label>

      {/* Games Grid */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">
            Библиотека ({games.length})
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {games.map((game) => {
            const snapCount = snapshotCounts[game.id] ?? 0;
            return (
              <div
                key={game.id}
                className="group flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/80 p-4 transition hover:border-emerald-500/40"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
                    {game.iconDataUrl ? (
                      <img
                        src={game.iconDataUrl}
                        alt={game.name}
                        className="pixelated h-9 w-9 object-contain"
                      />
                    ) : (
                      <Gamepad2 className="h-6 w-6 text-emerald-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3 className="truncate text-sm font-semibold text-white">{game.name}</h3>
                      {game.isBuiltInDemo && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          DEMO
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-400">{game.vendor}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono">
                        {game.config.width}×{game.config.height}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5">
                        {(game.sizeBytes / 1024).toFixed(0)} КБ
                      </span>
                      {snapCount > 0 && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                          RMS: {snapCount} копий
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openGame(game.id)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Играть
                  </button>
                  <button
                    type="button"
                    onClick={() => setVaultGameId(game.id)}
                    title="Сохранения RMS и бэкапы"
                    className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:bg-slate-700 hover:text-white"
                  >
                    <HardDrive className="h-4 w-4" />
                  </button>
                  {!game.isBuiltInDemo && (
                    <button
                      type="button"
                      onClick={() => void removeGame(game.id)}
                      title="Удалить игру"
                      className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {vaultGame && (
        <SaveVaultModal
          gameId={vaultGame.id}
          gameName={vaultGame.name}
          storageHealth={storageHealth}
          onClose={() => setVaultGameId(null)}
          onRestored={() => void refreshCounts()}
        />
      )}
    </div>
  );
};
