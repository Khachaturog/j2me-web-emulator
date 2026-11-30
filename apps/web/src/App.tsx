import React, { useEffect, useMemo } from 'react';
import { useAppStore } from './store/useAppStore';
import { GameLibrary } from './features/library/GameLibrary';
import { EmulatorPlayer } from './features/player/EmulatorPlayer';
import { RemoteControllerPage } from './features/controller-mode/RemoteControllerPage';

export const App: React.FC = () => {
  const ready = useAppStore((s) => s.ready);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const games = useAppStore((s) => s.games);
  const activeGameId = useAppStore((s) => s.activeGameId);
  const toastMessage = useAppStore((s) => s.toastMessage);

  // Check if opened as wireless Phone Controller via QR code (?mode=remote&room=...)
  const remoteParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'remote' && params.get('room')) {
      return {
        roomId: params.get('room')!,
        signalingUrl: params.get('sig') ?? undefined,
      };
    }
    return null;
  }, []);

  useEffect(() => {
    if (!remoteParams) {
      void bootstrap();
    }
  }, [bootstrap, remoteParams]);

  if (remoteParams) {
    return (
      <RemoteControllerPage
        roomId={remoteParams.roomId}
        signalingUrl={remoteParams.signalingUrl}
      />
    );
  }

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0b0f17] text-sm text-slate-400">
        Инициализация PocketJava...
      </div>
    );
  }

  const activeGame = games.find((g) => g.id === activeGameId) ?? null;

  return (
    <div className="min-h-full bg-[#0b0f17]">
      {activeGame ? <EmulatorPlayer game={activeGame} /> : <GameLibrary />}

      {toastMessage && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-emerald-500/40 bg-slate-900/95 px-4 py-2 text-xs font-medium text-emerald-200 shadow-2xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export default App;
