import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import type { RmsFileMap, RmsSnapshot } from '../emulator/types';
import { getDb, listGames } from './db';
import { sha256Hex } from './jarParser';

const MAX_SNAPSHOTS_PER_GAME = 3;

export interface StorageHealthInfo {
  persisted: boolean;
  supported: boolean;
  isSafariLike: boolean;
  isStandalonePwa: boolean;
  usageBytes: number;
  quotaBytes: number;
}

export async function computeRmsHash(files: RmsFileMap): Promise<string> {
  const keys = Object.keys(files).sort();
  let totalLen = 0;
  const encodedParts: Uint8Array[] = [];
  for (const key of keys) {
    const keyBytes = strToU8(`${key}\0`);
    const data = files[key];
    encodedParts.push(keyBytes, data);
    totalLen += keyBytes.byteLength + data.byteLength;
  }
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of encodedParts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return sha256Hex(merged);
}

export function totalRmsBytes(files: RmsFileMap): number {
  return Object.values(files).reduce((acc, arr) => acc + arr.byteLength, 0);
}

export async function getGameSnapshots(gameId: string): Promise<RmsSnapshot[]> {
  const db = await getDb();
  const list = await db.getAllFromIndex('rmsSnapshots', 'by-game', gameId);
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getLatestRms(gameId: string): Promise<RmsFileMap | undefined> {
  const snapshots = await getGameSnapshots(gameId);
  return snapshots[0]?.files;
}

/**
 * Saves RMS files into IndexedDB with deduplication and rolling 3-version history.
 */
export async function saveRmsSnapshot(
  gameId: string,
  files: RmsFileMap,
  reason: RmsSnapshot['reason'] = 'auto'
): Promise<{ saved: boolean; snapshot: RmsSnapshot }> {
  const hash = await computeRmsHash(files);
  const existing = await getGameSnapshots(gameId);

  if (existing[0] && existing[0].hash === hash) {
    return { saved: false, snapshot: existing[0] };
  }

  // Deep-copy Uint8Arrays so external mutations cannot corrupt stored snapshot
  const clonedFiles: RmsFileMap = {};
  for (const [k, v] of Object.entries(files)) {
    clonedFiles[k] = new Uint8Array(v);
  }

  const snapshot: RmsSnapshot = {
    snapshotId: `${gameId}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
    gameId,
    createdAt: Date.now(),
    reason,
    hash,
    totalBytes: totalRmsBytes(clonedFiles),
    files: clonedFiles,
  };

  const db = await getDb();
  const tx = db.transaction('rmsSnapshots', 'readwrite');
  await tx.store.put(snapshot);

  // Prune older snapshots beyond MAX_SNAPSHOTS_PER_GAME
  const allAfter = [snapshot, ...existing];
  if (allAfter.length > MAX_SNAPSHOTS_PER_GAME) {
    const toRemove = allAfter.slice(MAX_SNAPSHOTS_PER_GAME);
    for (const old of toRemove) {
      await tx.store.delete(old.snapshotId);
    }
  }
  await tx.done;

  return { saved: true, snapshot };
}

export async function rollbackToSnapshot(
  gameId: string,
  snapshotId: string
): Promise<RmsSnapshot | null> {
  const snapshots = await getGameSnapshots(gameId);
  const target = snapshots.find((s) => s.snapshotId === snapshotId);
  if (!target) return null;
  const { snapshot } = await saveRmsSnapshot(gameId, target.files, 'manual');
  return snapshot;
}

export async function requestStoragePersistence(): Promise<StorageHealthInfo> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isSafariLike = /Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua);
  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Boolean((navigator as any).standalone));

  let persisted = false;
  let supported = false;
  let usageBytes = 0;
  let quotaBytes = 0;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    if (typeof navigator.storage.persisted === 'function') {
      supported = true;
      persisted = await navigator.storage.persisted();
      if (!persisted && typeof navigator.storage.persist === 'function') {
        try {
          persisted = await navigator.storage.persist();
        } catch {
          // Some browsers decline silently
        }
      }
    }
    if (typeof navigator.storage.estimate === 'function') {
      try {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage ?? 0;
        quotaBytes = est.quota ?? 0;
      } catch {
        // Ignore
      }
    }
  }

  return {
    persisted,
    supported,
    isSafariLike,
    isStandalonePwa,
    usageBytes,
    quotaBytes,
  };
}

interface BackupManifest {
  format: 'pocketjava-rms-backup-v1';
  exportedAt: number;
  games: Array<{
    gameId: string;
    name: string;
    fileCount: number;
  }>;
}

/**
 * Exports RMS saves for a single game or all games into a `.j2mesave` ZIP archive.
 */
export async function exportRmsBackup(gameId?: string): Promise<Uint8Array> {
  const games = await listGames();
  const targetGames = gameId ? games.filter((g) => g.id === gameId) : games;

  const archive: Record<string, Uint8Array> = {};
  const manifest: BackupManifest = {
    format: 'pocketjava-rms-backup-v1',
    exportedAt: Date.now(),
    games: [],
  };

  for (const g of targetGames) {
    const latest = await getLatestRms(g.id);
    if (!latest || Object.keys(latest).length === 0) continue;
    const entries = Object.entries(latest);
    manifest.games.push({
      gameId: g.id,
      name: g.name,
      fileCount: entries.length,
    });
    for (const [relPath, bytes] of entries) {
      const cleanPath = relPath.replace(/^\/+/, '');
      archive[`rms/${g.id}/${cleanPath}`] = bytes;
    }
  }

  archive['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  return zipSync(archive, { level: 6 });
}

/**
 * Imports a `.j2mesave` ZIP archive back into IndexedDB Save Vault.
 */
export async function importRmsBackup(
  zipBytes: Uint8Array
): Promise<{ importedGames: number; importedFiles: number }> {
  const entries = unzipSync(zipBytes);
  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) {
    throw new Error('Файл не содержит manifest.json (неверный формат .j2mesave)');
  }

  const manifest = JSON.parse(strFromU8(manifestBytes)) as BackupManifest;
  if (manifest.format !== 'pocketjava-rms-backup-v1') {
    throw new Error('Неподдерживаемая версия бэкапа');
  }

  const grouped: Record<string, RmsFileMap> = {};
  let importedFiles = 0;

  for (const [path, bytes] of Object.entries(entries)) {
    if (!path.startsWith('rms/')) continue;
    const rest = path.slice('rms/'.length);
    const slash = rest.indexOf('/');
    if (slash <= 0) continue;
    const gId = rest.slice(0, slash);
    const filePath = rest.slice(slash + 1);
    if (!filePath) continue;
    grouped[gId] = grouped[gId] ?? {};
    grouped[gId][filePath] = bytes;
    importedFiles += 1;
  }

  const gameIds = Object.keys(grouped);
  for (const gId of gameIds) {
    await saveRmsSnapshot(gId, grouped[gId], 'import');
  }

  return { importedGames: gameIds.length, importedFiles };
}
