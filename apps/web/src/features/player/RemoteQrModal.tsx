import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Smartphone, Wifi, X } from 'lucide-react';
import type { RemoteConnectionStatus } from '../../core/remote/remoteTransport';

interface RemoteQrModalProps {
  remoteUrl: string;
  roomId: string;
  status: RemoteConnectionStatus;
  detail?: string;
  onClose: () => void;
}

export const RemoteQrModal: React.FC<RemoteQrModalProps> = ({
  remoteUrl,
  roomId,
  status,
  detail,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void QRCode.toDataURL(remoteUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then(setQrDataUrl);
  }, [remoteUrl]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(remoteUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = remoteUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const isConnected = status === 'connected-p2p' || status === 'connected-relay';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Телефон как пульт</h3>
              <p className="text-xs text-slate-400">Комната: {roomId}</p>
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

        <div className="flex flex-col items-center gap-4 p-5 text-center">
          <div className="rounded-2xl bg-white p-3 shadow-lg">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="QR код для подключения телефона" className="h-52 w-52" />
            ) : (
              <div className="flex h-52 w-52 items-center justify-center text-xs text-slate-500">
                Генерация QR...
              </div>
            )}
          </div>

          <div
            className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${
              isConnected
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : status === 'error'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
            }`}
          >
            <Wifi className="h-3.5 w-3.5" />
            <span>{detail ?? status}</span>
          </div>

          <p className="text-xs leading-relaxed text-slate-400">
            Отсканируйте QR-код камерой телефона в той же Wi-Fi сети. На экране телефона откроется
            клавиатура с тактильным откликом <span className="text-slate-200">web-haptics</span>.
          </p>

          <button
            type="button"
            onClick={handleCopy}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                Ссылка скопирована
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Скопировать ссылку для телефона
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
