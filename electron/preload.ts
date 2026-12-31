import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppMode,
  ConsoleApi,
  GameEntry,
  GameLaunchStatePayload,
  HdmiDetectionReport,
} from '../shared/types';

const api: ConsoleApi = {
  // Library
  getGames: () => ipcRenderer.invoke('library:getGames'),
  saveGame: (game) => ipcRenderer.invoke('library:saveGame', game),
  deleteGame: (id) => ipcRenderer.invoke('library:deleteGame', id),
  scanGames: () => ipcRenderer.invoke('library:scanGames'),
  scanSpecificFolder: (folderPath) => ipcRenderer.invoke('library:scanSpecificFolder', folderPath),
  launchGame: (id) => ipcRenderer.invoke('library:launchGame', id),
  cancelLaunchOverlay: () => ipcRenderer.invoke('library:cancelLaunchOverlay'),

  // Online Artwork & Metadata Downloader
  fetchArtworkForTitle: (title, externalId, executablePath) =>
    ipcRenderer.invoke('artwork:fetchForTitle', title, externalId, executablePath),
  downloadMissingArtwork: () => ipcRenderer.invoke('artwork:downloadMissing'),

  // Performance / Background App Boost
  runBackgroundBoost: () => ipcRenderer.invoke('system:runBackgroundBoost'),

  // Media & Pickers
  pickExecutable: () => ipcRenderer.invoke('dialog:pickExecutable'),
  pickRomFile: (extensions) => ipcRenderer.invoke('dialog:pickRomFile', extensions),
  detectInstalledEmulators: () => ipcRenderer.invoke('emulator:detectInstalled'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  pickAndImportImage: (kind) => ipcRenderer.invoke('media:pickAndImportImage', kind),
  importImagePath: (filePath, kind) => ipcRenderer.invoke('media:importImagePath', filePath, kind),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

  // HDMI & Displays
  detectDisplays: () => ipcRenderer.invoke('display:detect'),

  // Window / Mode Control
  enterConsoleMode: () => ipcRenderer.invoke('window:enterConsoleMode'),
  exitConsoleMode: () => ipcRenderer.invoke('window:exitConsoleMode'),
  minimizeToTray: () => ipcRenderer.invoke('window:minimizeToTray'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  getSystemStatus: () => ipcRenderer.invoke('system:getStatus'),
  openDataFolder: () => ipcRenderer.invoke('system:openDataFolder'),

  // Events
  onModeChanged: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, mode: AppMode) => cb(mode);
    ipcRenderer.on('event:modeChanged', handler);
    return () => ipcRenderer.removeListener('event:modeChanged', handler);
  },
  onGameStateChanged: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: GameLaunchStatePayload) => cb(payload);
    ipcRenderer.on('event:gameStateChanged', handler);
    return () => ipcRenderer.removeListener('event:gameStateChanged', handler);
  },
  onGamesUpdated: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, games: GameEntry[]) => cb(games);
    ipcRenderer.on('event:gamesUpdated', handler);
    return () => ipcRenderer.removeListener('event:gamesUpdated', handler);
  },
  onNotification: (cb) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      payload: { title: string; subtitle?: string; kind?: 'info' | 'controller' | 'hdmi' | 'game' }
    ) => cb(payload);
    ipcRenderer.on('event:notification', handler);
    return () => ipcRenderer.removeListener('event:notification', handler);
  },
  onDisplayChanged: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, report: HdmiDetectionReport) => cb(report);
    ipcRenderer.on('event:displayChanged', handler);
    return () => ipcRenderer.removeListener('event:displayChanged', handler);
  },
};

contextBridge.exposeInMainWorld('consoleApi', api);
