// Tipi condivisi tra processo main, preload e renderer.

export interface TrackInfo {
  /** Token opaco: il renderer non conosce mai il percorso reale del file. */
  token: string;
  title: string;
  artist: string;
  album: string;
  fileName: string;
  durationSec: number;
  bitrateKbps: number;
  sampleRateHz: number;
}

export const EQ_BANDS_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

export interface Settings {
  volume: number; // 0..1
  balance: number; // -1..1
  eqEnabled: boolean;
  eqPreampDb: number;
  eqGainsDb: number[]; // 10 valori
  skinId: string; // "default" o id di una skin installata
  onlineCovers: boolean;
  visualizer: string; // "bars" | "scope" | "off" | "plugin:<id>"
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  alwaysOnTop: boolean;
  enabledPlugins: string[];
  checkUpdates: boolean; // controlla gli aggiornamenti all'avvio
  tray: boolean; // icona nell'area di notifica (accanto all'orologio)
  closeToTray: boolean; // la X nasconde nella tray invece di chiudere
  miniMode: boolean; // mini-player
  language: Language;
}

export type Language = 'auto' | 'it' | 'en';

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.8,
  balance: 0,
  eqEnabled: true,
  eqPreampDb: 0,
  eqGainsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  skinId: 'default',
  onlineCovers: true,
  visualizer: 'bars',
  shuffle: false,
  repeat: 'off',
  alwaysOnTop: false,
  enabledPlugins: [],
  checkUpdates: true,
  tray: true,
  closeToTray: false,
  miniMode: false,
  language: 'auto',
};

/** Colori che una skin può definire. Tutti validati come #rrggbb o #rrggbbaa. */
export const SKIN_COLOR_KEYS = [
  'panel',
  'panelEdge',
  'text',
  'textDim',
  'lcdBg',
  'lcdText',
  'accent',
  'accent2',
  'button',
  'buttonText',
  'playlistBg',
  'playlistText',
  'playlistSelected',
  'vizBar',
  'vizPeak',
  'vizBg',
] as const;
export type SkinColorKey = (typeof SKIN_COLOR_KEYS)[number];

export const SKIN_FONTS = ['pixel', 'mono', 'sans', 'serif'] as const;
export type SkinFont = (typeof SKIN_FONTS)[number];

export const SKIN_IMAGE_KEYS = ['panelTexture', 'lcdTexture', 'logo'] as const;
export type SkinImageKey = (typeof SKIN_IMAGE_KEYS)[number];

export interface SkinData {
  id: string;
  name: string;
  author: string;
  version: string;
  font: SkinFont;
  colors: Partial<Record<SkinColorKey, string>>;
  /** Immagini già validate e ricodificate dal main, come data URL PNG. */
  images: Partial<Record<SkinImageKey, string>>;
}

export interface SkinSummary {
  id: string;
  name: string;
  author: string;
  version: string;
}

export interface PluginSummary {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  type: 'visualizer';
  enabled: boolean;
}

/** Bozza prodotta dall'editor di skin. Il main la ri-valida completamente prima di usarla. */
export interface SkinDraft {
  id: string;
  name: string;
  author: string;
  version: string;
  font: SkinFont;
  colors: Partial<Record<SkinColorKey, string>>;
  images: Partial<Record<SkinImageKey, string>>; // data URL PNG
}

export interface StationInfo {
  name: string;
  url: string;
  country: string;
  codec: string;
  bitrate: number;
  tags: string;
}

export interface RadioInfo {
  token: string;
  name: string;
  url: string;
  secure: boolean;
  bitrateKbps: number;
  codec: string;
}

export type UpdateCheckResult =
  | { status: 'none'; current: string }
  | { status: 'error'; current: string }
  | { status: 'available'; version: string; notes: string; canInstall: boolean; kind: 'nsis' | 'portable' | 'mac' | 'other' };

export type PlayerCommand = 'toggle' | 'stop' | 'next' | 'prev' | 'mini';

export interface PlayerState {
  title: string;
  playing: boolean;
}

export interface NastroApi {
  openFiles(): Promise<TrackInfo[]>;
  openFolder(): Promise<TrackInfo[]>;
  addDroppedFiles(files: File[]): Promise<TrackInfo[]>;
  mediaUrl(token: string): string;
  getCover(token: string, allowOnline: boolean): Promise<string | null>;
  savePlaylist(tokens: string[]): Promise<boolean>;
  loadPlaylist(): Promise<TrackInfo[]>;
  restoreSession(): Promise<TrackInfo[]>;
  rememberSession(tokens: string[]): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<Settings>;
  listSkins(): Promise<SkinSummary[]>;
  getSkin(id: string): Promise<SkinData | null>;
  installSkin(): Promise<SkinSummary | null>;
  removeSkin(id: string): Promise<boolean>;
  editorPickImage(): Promise<string | null>;
  editorSave(draft: SkinDraft, mode: 'install' | 'export'): Promise<SkinSummary | boolean | null>;
  listPlugins(): Promise<PluginSummary[]>;
  installPlugin(): Promise<PluginSummary | null>;
  setPluginEnabled(id: string, enabled: boolean): Promise<boolean>;
  getPluginCode(id: string): Promise<string | null>;
  removePlugin(id: string): Promise<boolean>;
  radioOpen(url: string, name?: string): Promise<RadioInfo | { error: string }>;
  radioStreamUrl(token: string): string;
  radioStop(): void;
  radioSearch(query: string, countryCode: string): Promise<StationInfo[] | { error: string }>;
  radioFavorites(): Promise<StationInfo[]>;
  radioSaveFavorites(list: StationInfo[]): Promise<StationInfo[]>;
  onRadioTitle(cb: (token: string, title: string) => void): void;
  windowMinimize(): void;
  windowClose(): void;
  setAlwaysOnTop(on: boolean): void;
  showError(message: string): void;
  checkUpdate(): Promise<UpdateCheckResult>;
  installUpdate(): Promise<string | null>;
  openReleasePage(): void;
  onUpdateProgress(cb: (pct: number) => void): void;
  setMiniMode(on: boolean): void;
  onPlayerCommand(cb: (cmd: PlayerCommand) => void): void;
  reportPlayerState(state: PlayerState): void;
}
