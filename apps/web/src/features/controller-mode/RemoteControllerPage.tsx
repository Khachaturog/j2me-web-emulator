import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw, Smartphone, Vibrate, Wifi } from 'lucide-react';
import type { J2MEKeyCode } from '../../core/emulator/types';
import {
  getDefaultSignalingUrl,
  PhoneRemoteSender,
  type RemoteConnectionStatus,
} from '../../core/remote/remoteTransport';
import { VirtualKeypad } from '../keypad/VirtualKeypad';

interface RemoteControllerPageProps {
  roomId: string;
  signalingUrl?: string;
}

export const RemoteControllerPage: React.FC<RemoteControllerPageProps> = ({
  roomId,
  signalingUrl,
}) => {
  const senderRef = useRef<PhoneRemoteSender | null>(null);
  const [status, setStatus] = useState<RemoteConnectionStatus>('connecting');
  const [detail, setDetail] = useState('Подключение к ПК...');
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [layout, setLayout] = useState<'portrait' | 'landscape'>('portrait');

  useEffect(() => {
    const sender = new PhoneRemoteSender(
      roomId,
      signalingUrl || getDefaultSignalingUrl(),
      (st, det) => {
        setStatus(st);
        if (det) setDetail(det);
      }
    );
    senderRef.current = sender;
    sender.connect();

    // Request Screen Wake Lock so the phone stays awake while used as a controller
    let wakeLock: { release: () => Promise<void> } | null = null;
    if ('wakeLock' in navigator) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void (navigator as any).wakeLock
        .request('screen')
        .then((lock: { release: () => Promise<void> }) => {
          wakeLock = lock;
        })
        .catch(() => {});
    }

    return () => {
      sender.disconnect();
      senderRef.current = null;
      void wakeLock?.release();
    };
  }, [roomId, signalingUrl]);

  const handleKeyDown = useCallback((code: J2MEKeyCode) => {
    senderRef.current?.sendKey(code, true);
  }, []);

  const handleKeyUp = useCallback((code: J2MEKeyCode) => {
    senderRef.current?.sendKey(code, false);
  }, []);

  const isConnected = status === 'connected-p2p' || status === 'connected-relay';

  return (
    <div className="keypad-surface flex h-[100dvh] w-full flex-col items-center justify-between overflow-hidden bg-[#0b0f17] px-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      {/* Status Header */}
      <div className="flex w-full max-w-md items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-emerald-400" />
          <div>
            <p className="text-xs font-semibold text-white">Пульт PocketJava</p>
            <p className="text-[10px] text-slate-400">Комната {roomId}</p>
          </div>
        </div>
        <div
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${
            isConnected
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : status === 'error'
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
              : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
          }`}
        >
          <Wifi className="h-3 w-3" />
          <span>{detail}</span>
        </div>
      </div>

      {/* Virtual Keypad */}
      <div className="my-auto w-full py-4">
        <VirtualKeypad
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          hapticsEnabled={hapticsEnabled}
          layout={layout}
        />
      </div>

      {/* Bottom toggles */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setHapticsEnabled((v) => !v)}
          className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs ${
            hapticsEnabled
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 bg-slate-900 text-slate-400'
          }`}
        >
          <Vibrate className="h-3.5 w-3.5" />
          Отклик {hapticsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
        </button>
        <button
          type="button"
          onClick={() => setLayout((l) => (l === 'portrait' ? 'landscape' : 'portrait'))}
          className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300"
        >
          <RotateCw className="h-3.5 w-3.5" />
          {layout === 'portrait' ? 'Режим: Телефон' : 'Режим: Геймпад'}
        </button>
      </div>
    </div>
  );
};
