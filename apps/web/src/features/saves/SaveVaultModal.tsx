import React, { useEffect, useState } from 'react';
import {
  Download,
  History,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { RmsSnapshot } from '../../core/emulator/types';
import {
  exportRmsBackup,
  getGameSnapshots,
  importRmsBackup,
  rollbackToSnapshot,
  type StorageHealthInfo,
} from '../../core/storage/saveVault';

interface SaveVaultModalProps {
  gameId: string;
  gameName: string;
  storageHealth: StorageHealthInfo | null;
  onClose: () => void;
  onRestored: () => void;
}

const REASON_LABELS: Record<RmsSnapshot['reason'], string> = {
  auto: 'Автосохранение RMS',
  manual: 'Ручное сохранение / откат',
  exit: 'Сохранено при выходе',
  import: 'Импорт из бэкапа',
};

export const SaveVaultModal: React.FC<SaveVaultModalProps> = ({
  gameId,
  gameName,
  storageHealth,
  onClose,
  onRestored,
}) => {
  const [snapshots, setSnapshots] = useState<RmsSnapshot[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    const list = await getGameSnapshots(gameId);
    setSnapshots(list);
  };

  useEffect(() => {
    void load();
  }, [gameId]);

  const handleExport = async () => {
    setBusy(true);
    try {
      const zip = await exportRmsBackup(gameId);
      const copy = new Uint8Array(zip.byteLength);
      copy.set(zip);
      const blob = new Blob([copy.buffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${gameName.replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_')}.j2mesave`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('Файл бэкапа (.j2mesave) скачан.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await importRmsBackup(bytes);
      await load();
      onRestored();
      setStatusMsg(
        `Импортировано: игр ${res.importedGames}, файлов RMS ${res.importedFiles}. Перезапустите игру для применения.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleRollback = async (snapshotId: string) => {
    setBusy(true);
    try {
      await rollbackToSnapshot(gameId, snapshotId);
      await load();
      onRestored();
      setStatusMsg('Откат выполнен! Перезапустите игру, чтобы загрузить восстановленный RMS.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-white">Хранилище прогресса (RMS)</h3>
            <p className="text-xs text-slate-400">{gameName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Persistence health */}
          {storageHealth && (
            <div
              className={`flex items-start gap-3 rounded-xl border p-3 text-xs ${
                storageHealth.persisted
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              }`}
            >
              {storageHealth.persisted ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              )}
              <div>
                <p className="font-medium">
                  {storageHealth.persisted
                    ? 'Хранилище защищено от автоочистки браузером'
                    : 'Браузер не выдал постоянную квоту (Persistent Storage)'}
                </p>
                {storageHealth.isSafariLike && !storageHealth.isStandalonePwa && (
                  <p className="mt-1 text-amber-200/80">
                    Safari может удалять данные сайта через 7 дней неактивности. Добавьте сайт на
                    экран «Домой» (PWA) или периодически скачивайте бэкап.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Export / Import */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy || snapshots.length === 0}
              onClick={handleExport}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40"
            >
              <Download className="h-4 w-4 text-emerald-400" />
              Скачать бэкап (.j2mesave)
            </button>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-medium text-slate-100 hover:bg-slate-700">
              <Upload className="h-4 w-4 text-sky-400" />
              Восстановить из файла
              <input
                type="file"
                accept=".j2mesave,.zip"
                onChange={handleImport}
                className="hidden"
              />
            </label>
          </div>

          {statusMsg && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              {statusMsg}
            </div>
          )}

          {/* Rolling history */}
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-300">
              <History className="h-4 w-4 text-slate-400" />
              История RMS-версий (кольцевой авто-бэкап, до 3 копий)
            </div>

            {snapshots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                Сохранений пока нет. Пройдите уровень или сохранитесь внутри игры — данные RMS
                автоматически попадут сюда.
              </div>
            ) : (
              <div className="space-y-2">
                {snapshots.map((snap, idx) => (
                  <div
                    key={snap.snapshotId}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-100">
                          {idx === 0 ? 'Актуальное сохранение' : `Резервная копия #${idx}`}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                          {snap.totalBytes} Б
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {new Date(snap.createdAt).toLocaleString('ru-RU')} •{' '}
                        {REASON_LABELS[snap.reason]}
                      </p>
                    </div>
                    {idx > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRollback(snap.snapshotId)}
                        className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Откатить
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
