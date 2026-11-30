export type J2MEKeyCode =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'FIRE'
  | 'SOFT_LEFT'
  | 'SOFT_RIGHT'
  | 'NUM_0'
  | 'NUM_1'
  | 'NUM_2'
  | 'NUM_3'
  | 'NUM_4'
  | 'NUM_5'
  | 'NUM_6'
  | 'NUM_7'
  | 'NUM_8'
  | 'NUM_9'
  | 'STAR'
  | 'POUND';

export const ALL_J2ME_KEYS: J2MEKeyCode[] = [
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'FIRE',
  'SOFT_LEFT',
  'SOFT_RIGHT',
  'NUM_1',
  'NUM_2',
  'NUM_3',
  'NUM_4',
  'NUM_5',
  'NUM_6',
  'NUM_7',
  'NUM_8',
  'NUM_9',
  'STAR',
  'NUM_0',
  'POUND',
];

export const J2ME_KEY_LABELS: Record<J2MEKeyCode, string> = {
  UP: 'Вверх',
  DOWN: 'Вниз',
  LEFT: 'Влево',
  RIGHT: 'Вправо',
  FIRE: 'OK / Огонь',
  SOFT_LEFT: 'Левый софт',
  SOFT_RIGHT: 'Правый софт',
  NUM_0: '0',
  NUM_1: '1',
  NUM_2: '2',
  NUM_3: '3',
  NUM_4: '4',
  NUM_5: '5',
  NUM_6: '6',
  NUM_7: '7',
  NUM_8: '8',
  NUM_9: '9',
  STAR: '*',
  POUND: '#',
};

export type EmulatorCoreId = 'freej2me-cheerpj' | 'sandbox-demo';

export type PhoneProfile =
  | 'standard'
  | 'nokia'
  | 'sony-ericsson'
  | 'siemens'
  | 'motorola';

export interface EmulatorConfig {
  width: number;
  height: number;
  fpsLimit: number;
  phoneProfile: PhoneProfile;
  soundEnabled: boolean;
  lcdFilter: boolean;
}

export const DEFAULT_EMULATOR_CONFIG: EmulatorConfig = {
  width: 240,
  height: 320,
  fpsLimit: 60,
  phoneProfile: 'nokia',
  soundEnabled: true,
  lcdFilter: false,
};

export const RESOLUTION_PRESETS: Array<{ label: string; width: number; height: number }> = [
  { label: '128×160 (Nokia S40 / K310)', width: 128, height: 160 },
  { label: '176×208 (Nokia S60)', width: 176, height: 208 },
  { label: '176×220 (Sony Ericsson K750)', width: 176, height: 220 },
  { label: '240×320 (Классика QVGA)', width: 240, height: 320 },
  { label: '320×240 (Горизонтальный)', width: 320, height: 240 },
];

export interface GameRecord {
  id: string; // SHA-256 hex of jar bytes (or "builtin-demo-snake")
  name: string;
  vendor: string;
  version: string;
  fileName: string;
  sizeBytes: number;
  iconDataUrl?: string;
  addedAt: number;
  lastPlayedAt?: number;
  isBuiltInDemo?: boolean;
  jarBytes: Uint8Array;
  config: EmulatorConfig;
}

export type RmsFileMap = Record<string, Uint8Array>;

export interface RmsSnapshot {
  snapshotId: string;
  gameId: string;
  createdAt: number;
  reason: 'auto' | 'manual' | 'exit' | 'import';
  hash: string;
  totalBytes: number;
  files: RmsFileMap;
}

export interface EmulatorStatusEvent {
  state: 'idle' | 'initializing' | 'loading' | 'running' | 'paused' | 'error';
  message?: string;
  progress?: number;
}

export interface EmulatorCore {
  readonly id: EmulatorCoreId;
  readonly displayName: string;
  readonly supportsRealJar: boolean;
  onStatusChange?: (status: EmulatorStatusEvent) => void;
  onRmsChanged?: (gameId: string, files: RmsFileMap) => void;

  init(container: HTMLElement): Promise<void>;
  loadGame(
    jarBytes: Uint8Array,
    gameId: string,
    config: EmulatorConfig,
    initialRms?: RmsFileMap
  ): Promise<void>;
  sendKeyDown(code: J2MEKeyCode): void;
  sendKeyUp(code: J2MEKeyCode): void;
  pause(): void;
  resume(): void;
  stop(): Promise<void>;
  exportRms(gameId: string): Promise<RmsFileMap>;
}
