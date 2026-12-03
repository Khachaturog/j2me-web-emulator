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

export type ScreenSizeMode = 'physical' | 'adaptive';

export interface EmulatorConfig {
  width: number;
  height: number;
  diagonalInches: number;
  screenSizeMode: ScreenSizeMode;
  fpsLimit: number;
  phoneProfile: PhoneProfile;
  soundEnabled: boolean;
  lcdFilter: boolean;
}

export const DEFAULT_EMULATOR_CONFIG: EmulatorConfig = {
  width: 240,
  height: 320,
  diagonalInches: 2.0, // Nokia 5300 XpressMusic
  screenSizeMode: 'physical',
  fpsLimit: 60,
  phoneProfile: 'nokia',
  soundEnabled: true,
  lcdFilter: false,
};

export interface PhoneScreenPreset {
  id: string;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  diagonalInches: number;
  phoneProfile: PhoneProfile;
}

export const RESOLUTION_PRESETS: PhoneScreenPreset[] = [
  {
    id: 'nokia-5300-portrait',
    label: 'Nokia 5300 XpressMusic • 2.0" (240×320)',
    shortLabel: 'Nokia 5300 (2.0" 240×320)',
    width: 240,
    height: 320,
    diagonalInches: 2.0,
    phoneProfile: 'nokia',
  },
  {
    id: 'nokia-5300-landscape',
    label: 'Nokia 5300 (Альбомный) • 2.0" (320×240)',
    shortLabel: 'Nokia 5300 (2.0" 320×240)',
    width: 320,
    height: 240,
    diagonalInches: 2.0,
    phoneProfile: 'nokia',
  },
  {
    id: 'se-k750i',
    label: 'Sony Ericsson K750i / W800i • 1.8" (176×220)',
    shortLabel: 'SE K750i (1.8" 176×220)',
    width: 176,
    height: 220,
    diagonalInches: 1.8,
    phoneProfile: 'sony-ericsson',
  },
  {
    id: 'nokia-s40',
    label: 'Nokia 3110c / 6230i • 1.8" (128×160)',
    shortLabel: 'Nokia S40 (1.8" 128×160)',
    width: 128,
    height: 160,
    diagonalInches: 1.8,
    phoneProfile: 'nokia',
  },
  {
    id: 'nokia-n70',
    label: 'Nokia N70 / 6600 (S60) • 2.1" (176×208)',
    shortLabel: 'Nokia N70 (2.1" 176×208)',
    width: 176,
    height: 208,
    diagonalInches: 2.1,
    phoneProfile: 'nokia',
  },
  {
    id: 'nokia-n73',
    label: 'Nokia N73 / SE K800i • 2.4" (240×320)',
    shortLabel: 'Nokia N73 (2.4" 240×320)',
    width: 240,
    height: 320,
    diagonalInches: 2.4,
    phoneProfile: 'nokia',
  },
];

/**
 * Computes physical screen width and height in millimeters from resolution & diagonal in inches.
 */
export function getPhysicalSizeMm(
  width: number,
  height: number,
  diagonalInches: number
): { widthMm: number; heightMm: number } {
  const diagPx = Math.hypot(width, height);
  const diagMm = diagonalInches * 25.4;
  return {
    widthMm: (diagMm * width) / diagPx,
    heightMm: (diagMm * height) / diagPx,
  };
}

/**
 * Estimates real CSS pixels per physical millimeter for the current device.
 * Standard CSS defines 1mm = 3.78px (96dpi), whereas modern smartphones (iPhone/Android)
 * typically sit around ~5.4–6.1 CSS px/mm and Retina laptops around ~4.8–5.2 CSS px/mm.
 */
export function estimateDefaultPxPerMm(): number {
  if (typeof window === 'undefined') return 3.78;
  const dpr = window.devicePixelRatio || 1;
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (isCoarsePointer) {
    if (dpr >= 3) return 5.95; // Modern iPhone / high-DPI Android (~450-460 PPI @ 3x)
    if (dpr >= 2) return 5.25; // Standard Retina mobile (~326 PPI @ 2x)
    return 4.4;
  }
  if (dpr >= 2) return 4.9; // MacBook / HiDPI laptop
  return 3.78; // Standard 96-DPI desktop display
}

export interface GameRecord {
  id: string; // SHA-256 hex of jar bytes (or "builtin-demo-bricks")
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
