import { create } from 'zustand';
import {
  DEFAULT_EMULATOR_CONFIG,
  estimateDefaultPxPerMm,
  type EmulatorConfig,
  type EmulatorCoreId,
  type GameRecord,
  type J2MEKeyCode,
} from '../core/emulator/types';
import { deleteGame, listGames, putGame } from '../core/storage/db';
import { parseJarFile } from '../core/storage/jarParser';
import {
  requestStoragePersistence,
  type StorageHealthInfo,
} from '../core/storage/saveVault';
import { checkFreeJ2MEJarAvailable } from '../core/emulator/freej2meAdapter';
import {
  DEFAULT_GAMEPAD_MAP,
  type GamepadBindingMap,
} from '../core/input/inputManager';

const GAMEPAD_STORAGE_KEY = 'pocketjava:gamepad-map:v1';
const HAPTICS_STORAGE_KEY = 'pocketjava:haptics:v1';
const PX_PER_MM_STORAGE_KEY = 'pocketjava:px-per-mm:v1';

function loadSavedGamepadMap(): GamepadBindingMap {
  try {
    const raw = localStorage.getItem(GAMEPAD_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as GamepadBindingMap;
  } catch {
    // Ignore
  }
  return {
    deadzone: DEFAULT_GAMEPAD_MAP.deadzone,
    buttons: { ...DEFAULT_GAMEPAD_MAP.buttons },
  };
}

function loadSavedHaptics(): boolean {
  try {
    const raw = localStorage.getItem(HAPTICS_STORAGE_KEY);
    if (raw !== null) return raw === 'true';
  } catch {
    // Ignore
  }
  return true;
}

function loadSavedPxPerMm(): number {
  try {
    const raw = localStorage.getItem(PX_PER_MM_STORAGE_KEY);
    if (raw) {
      const num = Number(raw);
      if (Number.isFinite(num) && num >= 2.5 && num <= 10) return num;
    }
  } catch {
    // Ignore
  }
  return estimateDefaultPxPerMm();
}

function normalizeGameConfig(game: GameRecord): GameRecord {
  return {
    ...game,
    config: {
      ...DEFAULT_EMULATOR_CONFIG,
      ...game.config,
    },
  };
}

const BUILTIN_DEMO_GAME: GameRecord = {
  id: 'builtin-demo-bricks',
  name: 'Кирпичи 2005 (Demo)',
  vendor: 'PocketJava Built-in MIDlet',
  version: '1.0',
  fileName: 'bricks-2005-demo.jar',
  sizeBytes: 12288,
  addedAt: 1,
  isBuiltInDemo: true,
  jarBytes: new Uint8Array(0),
  config: { ...DEFAULT_EMULATOR_CONFIG },
};

interface AppState {
  ready: boolean;
  games: GameRecord[];
  activeGameId: string | null;
  selectedCore: EmulatorCoreId;
  freeJ2meAvailable: boolean;
  storageHealth: StorageHealthInfo | null;
  connectedGamepads: string[];
  gamepadMap: GamepadBindingMap;
  hapticsEnabled: boolean;
  keypadLayout: 'portrait' | 'landscape';
  physicalPxPerMm: number;
  toastMessage: string | null;

  bootstrap: () => Promise<void>;
  refreshGames: () => Promise<void>;
  addJarFiles: (files: FileList | File[]) => Promise<number>;
  removeGame: (id: string) => Promise<void>;
  updateGameConfig: (id: string, patch: Partial<EmulatorConfig>) => Promise<void>;
  openGame: (id: string) => Promise<void>;
  closeGame: () => void;
  setSelectedCore: (core: EmulatorCoreId) => void;
  setConnectedGamepads: (names: string[]) => void;
  setGamepadButton: (buttonIndex: number, key: J2MEKeyCode) => void;
  setGamepadDeadzone: (deadzone: number) => void;
  resetGamepadMap: () => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setKeypadLayout: (layout: 'portrait' | 'landscape') => void;
  setPhysicalPxPerMm: (pxPerMm: number) => void;
  resetPhysicalPxPerMm: () => void;
  showToast: (msg: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  ready: false,
  games: [],
  activeGameId: null,
  selectedCore: 'sandbox-demo',
  freeJ2meAvailable: false,
  storageHealth: null,
  connectedGamepads: [],
  gamepadMap: loadSavedGamepadMap(),
  hapticsEnabled: loadSavedHaptics(),
  keypadLayout: 'portrait',
  physicalPxPerMm: loadSavedPxPerMm(),
  toastMessage: null,

  bootstrap: async () => {
    const [existingGames, health, hasFreeJ2me] = await Promise.all([
      listGames(),
      requestStoragePersistence(),
      checkFreeJ2MEJarAvailable(),
    ]);

    let games = existingGames.map(normalizeGameConfig);
    if (!games.some((g) => g.id === BUILTIN_DEMO_GAME.id)) {
      await putGame(BUILTIN_DEMO_GAME);
      games = (await listGames()).map(normalizeGameConfig);
    }

    set({
      ready: true,
      games,
      storageHealth: health,
      freeJ2meAvailable: hasFreeJ2me,
      selectedCore: hasFreeJ2me ? 'freej2me-cheerpj' : 'sandbox-demo',
    });
  },

  refreshGames: async () => {
    const games = (await listGames()).map(normalizeGameConfig);
    set({ games });
  },

  addJarFiles: async (files) => {
    const arr = Array.from(files);
    let added = 0;
    for (const file of arr) {
      if (!file.name.toLowerCase().endsWith('.jar')) continue;
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = await parseJarFile(file.name, buf);
      await putGame(parsed);
      added += 1;
    }
    if (added > 0) {
      const games = (await listGames()).map(normalizeGameConfig);
      set({ games });
      get().showToast(`Добавлено игр: ${added}`);
    }
    return added;
  },

  removeGame: async (id) => {
    await deleteGame(id);
    const games = (await listGames()).map(normalizeGameConfig);
    set((s) => ({
      games,
      activeGameId: s.activeGameId === id ? null : s.activeGameId,
    }));
  },

  updateGameConfig: async (id, patch) => {
    const target = get().games.find((g) => g.id === id);
    if (!target) return;
    const updated: GameRecord = {
      ...target,
      config: { ...DEFAULT_EMULATOR_CONFIG, ...target.config, ...patch },
    };
    await putGame(updated);
    const games = (await listGames()).map(normalizeGameConfig);
    set({ games });
  },

  openGame: async (id) => {
    const target = get().games.find((g) => g.id === id);
    if (!target) return;
    const updated: GameRecord = { ...target, lastPlayedAt: Date.now() };
    await putGame(updated);
    const games = (await listGames()).map(normalizeGameConfig);
    const nextCore: EmulatorCoreId = target.isBuiltInDemo
      ? 'sandbox-demo'
      : get().freeJ2meAvailable
      ? 'freej2me-cheerpj'
      : get().selectedCore;
    set({ games, activeGameId: id, selectedCore: nextCore });
  },

  closeGame: () => set({ activeGameId: null }),

  setSelectedCore: (core) => set({ selectedCore: core }),

  setConnectedGamepads: (names) => set({ connectedGamepads: names }),

  setGamepadButton: (buttonIndex, key) => {
    const next: GamepadBindingMap = {
      ...get().gamepadMap,
      buttons: { ...get().gamepadMap.buttons, [buttonIndex]: key },
    };
    localStorage.setItem(GAMEPAD_STORAGE_KEY, JSON.stringify(next));
    set({ gamepadMap: next });
  },

  setGamepadDeadzone: (deadzone) => {
    const next: GamepadBindingMap = { ...get().gamepadMap, deadzone };
    localStorage.setItem(GAMEPAD_STORAGE_KEY, JSON.stringify(next));
    set({ gamepadMap: next });
  },

  resetGamepadMap: () => {
    const next: GamepadBindingMap = {
      deadzone: DEFAULT_GAMEPAD_MAP.deadzone,
      buttons: { ...DEFAULT_GAMEPAD_MAP.buttons },
    };
    localStorage.setItem(GAMEPAD_STORAGE_KEY, JSON.stringify(next));
    set({ gamepadMap: next });
  },

  setHapticsEnabled: (enabled) => {
    localStorage.setItem(HAPTICS_STORAGE_KEY, String(enabled));
    set({ hapticsEnabled: enabled });
  },

  setKeypadLayout: (layout) => set({ keypadLayout: layout }),

  setPhysicalPxPerMm: (pxPerMm) => {
    const clamped = Math.max(2.5, Math.min(10, pxPerMm));
    localStorage.setItem(PX_PER_MM_STORAGE_KEY, String(clamped));
    set({ physicalPxPerMm: clamped });
  },

  resetPhysicalPxPerMm: () => {
    localStorage.removeItem(PX_PER_MM_STORAGE_KEY);
    set({ physicalPxPerMm: estimateDefaultPxPerMm() });
  },

  showToast: (msg) => {
    set({ toastMessage: msg });
    window.setTimeout(() => {
      if (get().toastMessage === msg) {
        set({ toastMessage: null });
      }
    }, 3000);
  },
}));
