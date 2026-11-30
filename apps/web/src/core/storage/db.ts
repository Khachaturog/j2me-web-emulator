import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { GameRecord, RmsSnapshot } from '../emulator/types';

interface PocketJavaSchema extends DBSchema {
  games: {
    key: string;
    value: GameRecord;
    indexes: { 'by-added': number };
  };
  rmsSnapshots: {
    key: string;
    value: RmsSnapshot;
    indexes: { 'by-game': string };
  };
  meta: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<PocketJavaSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<PocketJavaSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<PocketJavaSchema>('pocket-java-db', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('games')) {
          const gamesStore = db.createObjectStore('games', { keyPath: 'id' });
          gamesStore.createIndex('by-added', 'addedAt');
        }
        if (!db.objectStoreNames.contains('rmsSnapshots')) {
          const rmsStore = db.createObjectStore('rmsSnapshots', { keyPath: 'snapshotId' });
          rmsStore.createIndex('by-game', 'gameId');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export async function listGames(): Promise<GameRecord[]> {
  const db = await getDb();
  const games = await db.getAll('games');
  return games.sort((a, b) => (b.lastPlayedAt ?? b.addedAt) - (a.lastPlayedAt ?? a.addedAt));
}

export async function getGame(id: string): Promise<GameRecord | undefined> {
  const db = await getDb();
  return db.get('games', id);
}

export async function putGame(game: GameRecord): Promise<void> {
  const db = await getDb();
  await db.put('games', game);
}

export async function deleteGame(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('games', id);
}
