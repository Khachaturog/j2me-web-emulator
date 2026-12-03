import React from 'react';
import { RotateCcw, Ruler, X } from 'lucide-react';
import { getPhysicalSizeMm } from '../../core/emulator/types';
import { useAppStore } from '../../store/useAppStore';

interface ScreenCalibrationModalProps {
  width: number;
  height: number;
  diagonalInches: number;
  onChangeDiagonal: (diag: number) => void;
  onClose: () => void;
}

const DIAGONAL_PRESETS = [
  { label: '1.8" (SE K750i / S40)', value: 1.8 },
  { label: '2.0" (Nokia 5300 XpressMusic)', value: 2.0 },
  { label: '2.1" (Nokia N70)', value: 2.1 },
  { label: '2.4" (Nokia N73 / K800i)', value: 2.4 },
];

export const ScreenCalibrationModal: React.FC<ScreenCalibrationModalProps> = ({
  width,
  height,
  diagonalInches,
  onChangeDiagonal,
  onClose,
}) => {
  const physicalPxPerMm = useAppStore((s) => s.physicalPxPerMm);
  const setPhysicalPxPerMm = useAppStore((s) => s.setPhysicalPxPerMm);
  const resetPhysicalPxPerMm = useAppStore((s) => s.resetPhysicalPxPerMm);

  const { widthMm, heightMm } = getPhysicalSizeMm(width, height, diagonalInches);
  const ruler50mmPx = Math.round(50 * physicalPxPerMm);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Ruler className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Физический размер экрана (1:1)</h3>
              <p className="text-xs text-slate-400">
                Сейчас: {diagonalInches.toFixed(1)}&quot; ({widthMm.toFixed(1)} × {heightMm.toFixed(1)} мм)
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

        <div className="space-y-4 p-5">
          {/* Diagonal quick presets */}
          <div>
            <p className="mb-2 text-xs font-medium text-slate-300">Диагональ классического телефона</p>
            <div className="grid grid-cols-2 gap-1.5">
              {DIAGONAL_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => onChangeDiagonal(p.value)}
                  className={`rounded-xl border px-2.5 py-2 text-left text-[11px] font-medium transition ${
                    Math.abs(diagonalInches - p.value) < 0.05
                      ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Real-world 50mm ruler calibration */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">Калибровка по линейке (50 мм / 5 см)</span>
              <span className="font-mono text-emerald-400">{physicalPxPerMm.toFixed(2)} px/мм</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Приложите линейку к полосе ниже и подгоните ползунок так, чтобы её ширина была ровно 5 см
              (или ширина короткой стороны банковской карты = 5.4 см).
            </p>

            <div className="mt-3 flex flex-col items-center overflow-hidden rounded-lg border border-slate-800 bg-slate-900 py-3">
              <div
                style={{ width: `${ruler50mmPx}px` }}
                className="relative h-6 max-w-full rounded bg-emerald-500/25 border-x-2 border-emerald-400 flex items-center justify-center text-[10px] font-mono font-bold text-emerald-200"
              >
                50 мм (5 см)
              </div>
            </div>

            <input
              type="range"
              min={300}
              max={850}
              value={Math.round(physicalPxPerMm * 100)}
              onChange={(e) => setPhysicalPxPerMm(Number(e.target.value) / 100)}
              className="mt-3 w-full accent-emerald-500"
            />
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={resetPhysicalPxPerMm}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Автоопределение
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
