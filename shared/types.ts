export type GameSource = 'steam' | 'epic' | 'gog' | 'xbox' | 'local' | 'manual';

export type AppLanguage = 'en' | 'ar' | 'pl' | 'fr' | 'de' | 'pt' | 'cs' | 'it' | 'es';

export interface GameEntry {
  id: string;
  title: string;
  description: string;
  developer: string;
  genre: string;
  source: GameSource;
  /** External store ID (e.g., Steam AppID, Epic AppName, GOG ProductID, Xbox AppUserModelId) */
  externalId?: string;
  /** Executable path OR URI protocol (e.g., steam://rungameid/123) */
  executablePath: string;
  /** Optional launch arguments (space-separated or custom flags for emulators/ROMs) */
  launchArgs: string;
  /** Optional working directory */
  workingDir?: string;
  /** Cached media URL (console-media://local/...) */
  coverImage?: string;
  /** Cached media URL (console-media://local/...) */
  heroImage?: string;
  /** Total playtime tracked in minutes */
  playtimeMinutes: number;
  /** ISO timestamp of last launch */
  lastPlayed?: string;
  /** ISO timestamp when added */
  addedAt: string;
  /** If true, scanner will not overwrite custom title/description/images on rescan */
  isCustomEdited?: boolean;
  /** Hide from carousel without permanently deleting */
  hidden?: boolean;
  /** Accent tint extracted or chosen for subtle glow */
  accentColor?: string;
}

export type StartupBehavior = 'always-fullscreen' | 'hdmi-only' | 'tray';

export interface AppSettings {
  /** UI language */
  language: AppLanguage;
  /** Launch app on Windows login */
  startWithWindows: boolean;
  /** What Console Mode does when Windows starts */
  startupBehavior: StartupBehavior;
  /** Automatically open Fullscreen Console Mode whenever an external HDMI display is plugged in */
  autoOpenOnHdmiConnect: boolean;
  /** Legacy flag synced with startupBehavior === 'hdmi-only' */
  autoConsoleOnHdmiOnly: boolean;
  /** Also treat external DisplayPort / USB-C / DVI TVs/monitors as external display */
  treatAnyExternalAsConsole: boolean;
  /** Return to Console Mode when a launched game process exits */
  restoreAfterGameExit: boolean;
  /** Completely quit Console Mode (0 MB RAM) while a game runs and auto-relaunch when it exits */
  exitAppDuringGameplay: boolean;
  /** Play subtle UI navigation sound effects */
  enableSoundEffects: boolean;
  /** Master UI SFX volume (0.0 to 1.0) */
  sfxVolume: number;
  /** Play calm ambient background music in Console Mode */
  enableAmbientMusic: boolean;
  /** Ambient background music volume (0.0 to 1.0) */
  musicVolume: number;
  /** Automatically download missing covers, hero wallpapers & descriptions from the internet */
  autoDownloadArtwork: boolean;
  /** Optional Game Boost: close non-essential background apps when Console Mode opens */
  closeBackgroundAppsOnStart: boolean;
  /** Also keep Discord/chat apps open during Game Boost */
  boostKeepCommunicationApps: boolean;
  /** Global shortcut to toggle Console Mode */
  globalShortcut: string;
  /** Enable background XInput/DirectInput combo listener while minimized to tray */
  enableControllerWake: boolean;
  /** Preferred display target when entering Console Mode: 'external-hdmi' | 'primary' */
  preferredDisplay: 'external-hdmi' | 'primary';
  /** Extra local folders to scan for games */
  customScanFolders: string[];
  /** Remembered emulator .exe paths keyed by emulator preset id (e.g. eden, ryujinx) */
  emulatorPaths?: Record<string, string>;
  /** Show clock/battery/controller HUD in top right */
  showSystemHud: boolean;
  /** Whether initial first-run scan has completed */
  hasCompletedInitialScan: boolean;
  /** Keep background memory minimal by destroying renderer window when minimized to tray */
  ultraLowPowerTrayMode: boolean;
}

export interface DatabaseSchema {
  version: number;
  games: GameEntry[];
  settings: AppSettings;
}

export interface DisplayDeviceInfo {
  id: string;
  friendlyName: string;
  devicePath?: string;
  connectionType:
    | 'HDMI'
    | 'Internal (eDP/LVDS)'
    | 'DisplayPort (External)'
    | 'DVI'
    | 'VGA'
    | 'Composite/S-Video'
    | 'Miracast/Wireless'
    | 'Unknown';
  rawTechnologyCode: number;
  isInternal: boolean;
  isExternal: boolean;
  isHdmi: boolean;
  isActive: boolean;
  isPrimary: boolean;
  resolution?: string;
  refreshRateHz?: number;
  source: 'QueryDisplayConfig' | 'WMI' | 'ElectronScreen';
}

export interface HdmiDetectionReport {
  timestamp: string;
  hasExternalHdmi: boolean;
  hasAnyExternalDisplay: boolean;
  internalDisplayCount: number;
  externalDisplayCount: number;
  recommendedConsoleDisplayId?: number;
  displays: DisplayDeviceInfo[];
  electronDisplays: Array<{
    id: number;
    label: string;
    bounds: { x: number; y: number; width: number; height: number };
    internal: boolean;
    scaleFactor: number;
    isPrimary: boolean;
  }>;
  diagnosticNotes: string[];
}

export type AppMode = 'console' | 'desktop';

export interface ScanProgressResult {
  added: number;
  updated: number;
  total: number;
  sources: Record<GameSource, number>;
  errors: string[];
  scannedFolder?: string;
}

export interface ArtworkDownloadResult {
  coverImage?: string;
  heroImage?: string;
  description?: string;
  developer?: string;
  genre?: string;
  matchedTitle?: string;
  source?: string;
}

export interface BulkArtworkResult {
  attempted: number;
  downloaded: number;
  games: GameEntry[];
}

export interface BoostCleanupResult {
  closedCount: number;
  freedMemoryMb: number;
  closedApps: string[];
  skippedReason?: string;
}

export interface LaunchResult {
  success: boolean;
  pid?: number;
  error?: string;
}

export interface GameLaunchStatePayload {
  phase: 'idle' | 'launching' | 'running';
  gameId: string | null;
  gameTitle: string | null;
  statusText?: string;
}

export interface SystemStatus {
  batteryPercent: number | null;
  isCharging: boolean | null;
  mode: AppMode;
  runningGameId: string | null;
  runningGameTitle: string | null;
  launchPhase: 'idle' | 'launching' | 'running';
  platform: string;
  appVersion: string;
  dataDir: string;
}

export type ControllerBrand = 'playstation' | 'xbox' | 'generic';

export interface ConsoleApi {
  // Library
  getGames: () => Promise<GameEntry[]>;
  saveGame: (game: Partial<GameEntry> & { title: string; executablePath: string }) => Promise<GameEntry>;
  deleteGame: (id: string) => Promise<boolean>;
  scanGames: () => Promise<{ games: GameEntry[]; report: ScanProgressResult }>;
  scanSpecificFolder: (folderPath?: string) => Promise<{
    canceled?: boolean;
    games: GameEntry[];
    report?: ScanProgressResult;
  }>;
  launchGame: (id: string) => Promise<LaunchResult>;
  cancelLaunchOverlay: () => Promise<void>;

  // Online Artwork & Metadata Downloader
  fetchArtworkForTitle: (
    title: string,
    externalId?: string,
    executablePath?: string
  ) => Promise<ArtworkDownloadResult>;
  downloadMissingArtwork: () => Promise<BulkArtworkResult>;

  // Performance / Background App Boost
  runBackgroundBoost: () => Promise<BoostCleanupResult>;

  // Media & File Pickers
  pickExecutable: () => Promise<string | null>;
  pickRomFile: (extensions?: string[]) => Promise<string | null>;
  detectInstalledEmulators: () => Promise<Record<string, string>>;
  pickFolder: () => Promise<string | null>;
  pickAndImportImage: (kind: 'cover' | 'hero') => Promise<{ url: string; fileName: string } | null>;
  importImagePath: (filePath: string, kind: 'cover' | 'hero') => Promise<{ url: string; fileName: string } | null>;

  // Settings
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;

  // HDMI & Displays
  detectDisplays: () => Promise<HdmiDetectionReport>;

  // Window / Mode Control
  enterConsoleMode: () => Promise<void>;
  exitConsoleMode: () => Promise<void>;
  minimizeToTray: () => Promise<void>;
  quitApp: () => Promise<void>;
  getSystemStatus: () => Promise<SystemStatus>;
  openDataFolder: () => Promise<void>;

  // Events from Main -> Renderer
  onModeChanged: (cb: (mode: AppMode) => void) => () => void;
  onGameStateChanged: (cb: (payload: GameLaunchStatePayload) => void) => () => void;
  onGamesUpdated: (cb: (games: GameEntry[]) => void) => () => void;
  onNotification: (cb: (payload: { title: string; subtitle?: string; kind?: 'info' | 'controller' | 'hdmi' | 'game' }) => void) => () => void;
  onDisplayChanged: (cb: (report: HdmiDetectionReport) => void) => () => void;
}
