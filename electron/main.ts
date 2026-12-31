// PadBerth — made by : Badr Al-Daghir
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  protocol,
  screen,
  shell,
  Tray,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppMode,
  AppSettings,
  GameEntry,
  GameLaunchStatePayload,
  SystemStatus,
} from '../shared/types';
import { ALL_ROM_EXTENSIONS, EMULATOR_PRESETS } from '../shared/emulators';
import { db } from './services/database';
import { mediaManager, MEDIA_SCHEME } from './services/mediaManager';
import { detectHdmiAndDisplays } from './services/hdmiDetector';
import { runFullGameScan, scanSingleFolder } from './services/gameScanner';
import { gameLauncher } from './services/gameLauncher';
import { controllerWakeService } from './services/controllerWake';
import {
  downloadMissingArtworkForLibrary,
  fetchOnlineArtworkForGame,
} from './services/artworkDownloader';
import { runBackgroundAppBoost } from './services/systemBooster';
import {
  forceFocusWindowNative,
  signalCurtainClose,
  spawnGameExitWatchdog,
} from './services/gameWatchdog';

// Allow calm startup ambient music to begin immediately on app launch without requiring a click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Must be called before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const isDev = process.env.NODE_ENV === 'development';
const VITE_DEV_URL = 'http://localhost:5173';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let currentMode: AppMode = 'console';
let isQuitting = false;
let isWindowHiddenInTray = false;
let registeredShortcut: string | null = null;
let isArtworkJobRunning = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    void enterConsoleMode();
  });
}

/**
 * Loads the PadBerth app icon from bundled resources (or dev build-resources),
 * falling back to a generated bitmap if unavailable.
 */
function loadAppIcon(): Electron.NativeImage {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(process.resourcesPath || '', 'icon.ico'),
    path.join(__dirname, '../build-resources/icon.png'),
    path.join(__dirname, '../build-resources/icon.ico'),
  ];
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) return img;
      }
    } catch {
      // try next candidate
    }
  }

  // Fallback programmatic icon
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;
      if (dist <= 15) {
        buf[idx] = 28;
        buf[idx + 1] = 15;
        buf[idx + 2] = 10;
        buf[idx + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

/**
 * Creates a crisp 32x32 icon for the Windows System Tray using the PadBerth logo.
 */
function createTrayIcon(): Electron.NativeImage {
  const img = loadAppIcon();
  if (!img.isEmpty()) {
    return img.resize({ width: 32, height: 32, quality: 'best' });
  }
  return img;
}

function sendToRenderer(channel: string, payload?: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function emitGameState(payload: GameLaunchStatePayload): void {
  sendToRenderer('event:gameStateChanged', payload);
}

function syncControllerWake(): void {
  const settings = db.getSettings();
  const runningGame = gameLauncher.getRunningGame();
  const shouldListen =
    settings.enableControllerWake &&
    !runningGame.id &&
    (isWindowHiddenInTray || !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible());

  if (shouldListen) {
    controllerWakeService.start(() => {
      void enterConsoleMode();
    });
  } else {
    controllerWakeService.stop();
  }
}

function syncStartupLoginItem(settings: AppSettings): void {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  try {
    const exePath =
      process.platform === 'win32' && process.execPath.includes(' ')
        ? `"${process.execPath}"`
        : process.execPath;
    app.setLoginItemSettings({
      openAtLogin: settings.startWithWindows,
      path: exePath,
      args: ['--startup-launch'],
    });
  } catch (err) {
    console.error('[Startup] Failed updating login item:', err);
  }
}

function registerGlobalToggleShortcut(accelerator: string): void {
  if (registeredShortcut) {
    globalShortcut.unregister(registeredShortcut);
    registeredShortcut = null;
  }
  if (!accelerator) return;
  try {
    const ok = globalShortcut.register(accelerator, () => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        mainWindow.isVisible() &&
        currentMode === 'console'
      ) {
        minimizeToTray();
      } else {
        void enterConsoleMode();
      }
    });
    if (ok) {
      registeredShortcut = accelerator;
    }
  } catch (err) {
    console.error('[Shortcut] Failed registering shortcut:', err);
  }
}

function resolveTargetDisplayBoundsFast(): Electron.Rectangle {
  const settings = db.getSettings();
  const primary = screen.getPrimaryDisplay();
  if (settings.preferredDisplay === 'primary') {
    return primary.bounds;
  }
  const external = screen.getAllDisplays().find((d) => !d.internal);
  return external ? external.bounds : primary.bounds;
}

async function resolveTargetDisplayBounds(): Promise<Electron.Rectangle> {
  const settings = db.getSettings();
  const primary = screen.getPrimaryDisplay();

  if (settings.preferredDisplay === 'primary') {
    return primary.bounds;
  }

  try {
    const report = await detectHdmiAndDisplays();
    if (report.recommendedConsoleDisplayId !== undefined) {
      const match = screen
        .getAllDisplays()
        .find((d) => d.id === report.recommendedConsoleDisplayId);
      if (match) return match.bounds;
    }
  } catch {
    // fallback to primary
  }

  const external = screen.getAllDisplays().find((d) => !d.internal);
  return external ? external.bounds : primary.bounds;
}

async function triggerBackgroundArtworkSync(silent = false): Promise<void> {
  if (isArtworkJobRunning) return;
  isArtworkJobRunning = true;
  try {
    const res = await downloadMissingArtworkForLibrary((updatedGames) => {
      sendToRenderer('event:gamesUpdated', updatedGames);
    });
    if (!silent && res.downloaded > 0) {
      sendToRenderer('event:notification', {
        title: 'Covers & Descriptions Updated',
        subtitle: `Fetched artwork & info for ${res.downloaded} game${res.downloaded === 1 ? '' : 's'}`,
        kind: 'info',
      });
    }
  } finally {
    isArtworkJobRunning = false;
  }
}

function getWindowHwndBigInt(win: BrowserWindow): bigint | null {
  if (process.platform !== 'win32' || !win || win.isDestroyed()) return null;
  try {
    const buf = win.getNativeWindowHandle();
    if (buf.length >= 8) return buf.readBigInt64LE(0);
    if (buf.length >= 4) return BigInt(buf.readInt32LE(0));
  } catch {
    // ignore
  }
  return null;
}

/**
 * Ensures BOTH the OS BrowserWindow AND the inner Chromium webContents have active input focus,
 * so keyboard arrows and the Web Gamepad API work immediately with zero mouse click required.
 */
function focusRendererInput(win: BrowserWindow, useNativeFallback = false): void {
  if (!win || win.isDestroyed()) return;
  app.focus({ steal: true });
  win.focus();
  win.webContents.focus();
  try {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 8, y: 8 });
  } catch {
    // ignore if webContents not ready yet
  }
  void win.webContents
    .executeJavaScript('try{window.focus();document.body&&document.body.focus();}catch{}', true)
    .catch(() => {});

  if (useNativeFallback) {
    const hwnd = getWindowHwndBigInt(win);
    if (hwnd && hwnd > 0n) {
      forceFocusWindowNative(hwnd);
    }
  }
}

function enforceConsoleFullscreenOverlay(win: BrowserWindow, extraRetries = false): void {
  if (!win || win.isDestroyed()) return;
  // Temporarily elevate above the Windows taskbar ('screen-saver' Z-order), assert fullscreen,
  // steal foreground activation & webContents focus, then settle cleanly so BOTH the taskbar stays
  // hidden AND controller/keyboard input work immediately with ZERO clicks required.
  const applyOverlay = () => {
    if (!win || win.isDestroyed() || currentMode !== 'console') return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setFullScreen(true);
    win.show();
    win.moveTop();
    focusRendererInput(win, false);
  };

  applyOverlay();

  setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    if (currentMode === 'console') {
      win.setAlwaysOnTop(false);
      win.setFullScreen(true);
      win.moveTop();
      focusRendererInput(win, true);
    } else {
      win.setAlwaysOnTop(false);
    }
  }, 240);

  // Follow-up focus verification after ConsoleCurtain exits or game window finishes teardown
  setTimeout(() => {
    if (!win || win.isDestroyed() || isWindowHiddenInTray || currentMode !== 'console') return;
    focusRendererInput(win, !win.isFocused());
  }, 620);

  setTimeout(() => {
    if (!win || win.isDestroyed() || isWindowHiddenInTray || currentMode !== 'console') return;
    focusRendererInput(win, !win.isFocused());
  }, 1100);

  // On Windows boot, Explorer / OneDrive / Edge can steal focus 2-4s after login.
  // Gently re-assert fullscreen foreground once startup settles if still in Console Mode.
  if (extraRetries) {
    setTimeout(() => {
      if (win && !win.isDestroyed() && !isWindowHiddenInTray && currentMode === 'console') {
        applyOverlay();
        setTimeout(() => {
          if (win && !win.isDestroyed()) {
            win.setAlwaysOnTop(false);
            if (currentMode === 'console') focusRendererInput(win, true);
          }
        }, 280);
      }
    }, 2400);
  }
}

function createWindow(mode: AppMode, startupBoot = false): BrowserWindow {
  currentMode = mode;
  isWindowHiddenInTray = false;

  const isConsole = mode === 'console';
  const win = new BrowserWindow({
    width: isConsole ? 1920 : 1280,
    height: isConsole ? 1080 : 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#06080d',
    frame: !isConsole,
    fullscreen: isConsole,
    autoHideMenuBar: true,
    show: false,
    title: 'PadBerth',
    icon: loadAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  win.setMenuBarVisibility(false);

  win.on('focus', () => {
    if (!win.isDestroyed()) {
      win.webContents.focus();
    }
  });

  win.on('show', () => {
    if (!win.isDestroyed()) {
      win.webContents.focus();
    }
  });

  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      minimizeToTray();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
    syncControllerWake();
  });

  let isReadyToShow = false;
  let didFinishLoad = false;
  let curtainSignaled = false;

  const maybeSignalCurtain = () => {
    if (curtainSignaled || !isReadyToShow || !didFinishLoad) return;
    curtainSignaled = true;
    // Signal native ConsoleCurtain only after React + useGamepad have mounted & painted,
    // then immediately reinforce webContents focus once ConsoleCurtain hands over foreground.
    setTimeout(() => {
      signalCurtainClose();
      setTimeout(() => focusRendererInput(win, !win.isFocused()), 260);
    }, 60);
  };

  win.webContents.once('did-finish-load', () => {
    didFinishLoad = true;
    focusRendererInput(win, false);
    maybeSignalCurtain();
  });

  win.once('ready-to-show', () => {
    isReadyToShow = true;
    if (currentMode === 'console') {
      enforceConsoleFullscreenOverlay(win, startupBoot);
    } else {
      win.show();
      focusRendererInput(win, false);
    }
    sendToRenderer('event:modeChanged', currentMode);
    maybeSignalCurtain();
  });

  if (isDev) {
    void win.loadURL(VITE_DEV_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow = win;
  syncControllerWake();
  return win;
}

async function enterConsoleMode(fast = false, startupBoot = false): Promise<void> {
  currentMode = 'console';
  isWindowHiddenInTray = false;
  const targetBounds = fast
    ? resolveTargetDisplayBoundsFast()
    : await resolveTargetDisplayBounds();

  if (!mainWindow || mainWindow.isDestroyed()) {
    const win = createWindow('console', startupBoot);
    win.setBounds(targetBounds);
    win.setFullScreen(true);
    updateTrayMenu();
    return;
  }

  mainWindow.setFullScreen(false);
  mainWindow.setBounds(targetBounds);
  enforceConsoleFullscreenOverlay(mainWindow, startupBoot);
  sendToRenderer('event:modeChanged', 'console');
  syncControllerWake();
  updateTrayMenu();
}

function exitConsoleMode(): void {
  currentMode = 'desktop';
  isWindowHiddenInTray = false;

  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow('desktop');
    updateTrayMenu();
    return;
  }

  mainWindow.setFullScreen(false);
  mainWindow.setSize(1280, 800);
  mainWindow.center();
  mainWindow.show();
  mainWindow.focus();
  sendToRenderer('event:modeChanged', 'desktop');
  syncControllerWake();
  updateTrayMenu();
}

function minimizeToTray(): void {
  const settings = db.getSettings();
  isWindowHiddenInTray = true;

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (settings.ultraLowPowerTrayMode) {
      const win = mainWindow;
      mainWindow = null;
      win.removeAllListeners('close');
      win.destroy();
    } else {
      mainWindow.setFullScreen(false);
      mainWindow.hide();
    }
  }

  syncControllerWake();
  updateTrayMenu();
}

function updateTrayMenu(): void {
  if (!tray) return;
  const settings = db.getSettings();
  const running = gameLauncher.getRunningGame();

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: running.title ? `Playing: ${running.title}` : 'PadBerth',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Enter Console Mode (Fullscreen)',
      accelerator: settings.globalShortcut,
      click: () => void enterConsoleMode(),
    },
    {
      label: 'Open Desktop Library & Settings',
      click: () => exitConsoleMode(),
    },
    {
      label: 'Rescan Installed Games',
      click: async () => {
        const res = await runFullGameScan();
        sendToRenderer('event:gamesUpdated', res.games);
        sendToRenderer('event:notification', {
          title: 'Library Scan Complete',
          subtitle: `${res.report.added} added · ${res.report.total} total games`,
          kind: 'info',
        });
        if (db.getSettings().autoDownloadArtwork) {
          void triggerBackgroundArtworkSync(false);
        }
      },
    },
    {
      label: 'Download Missing Covers',
      click: () => void triggerBackgroundArtworkSync(false),
    },
    {
      label: 'Minimize to Tray (Low Power)',
      click: () => minimizeToTray(),
    },
    { type: 'separator' },
    {
      label: 'Quit PadBerth',
      click: () => {
        isQuitting = true;
        controllerWakeService.stop();
        app.quit();
      },
    },
  ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray(): void {
  if (tray) return;
  tray = new Tray(createTrayIcon());
  tray.setToolTip('PadBerth — Double-click to enter Fullscreen Console Mode');
  tray.on('double-click', () => void enterConsoleMode());
  updateTrayMenu();
}

function registerIpcHandlers(): void {
  // Library
  ipcMain.handle('library:getGames', () => db.getGames());

  ipcMain.handle(
    'library:saveGame',
    (_e, game: Partial<GameEntry> & { title: string; executablePath: string }) => {
      const saved = db.upsertGame(game, { markCustomEdited: true });
      sendToRenderer('event:gamesUpdated', db.getGames());
      return saved;
    }
  );

  ipcMain.handle('library:deleteGame', (_e, id: string) => {
    const ok = db.deleteGame(id);
    if (ok) sendToRenderer('event:gamesUpdated', db.getGames());
    return ok;
  });

  ipcMain.handle('library:scanGames', async () => {
    const result = await runFullGameScan();
    sendToRenderer('event:gamesUpdated', result.games);
    if (db.getSettings().autoDownloadArtwork) {
      void triggerBackgroundArtworkSync(false);
    }
    return result;
  });

  ipcMain.handle('library:scanSpecificFolder', async (_e, folderPath?: string) => {
    let targetFolder = folderPath;
    if (!targetFolder) {
      const dialogOpts: Electron.OpenDialogOptions = {
        title: 'Choose Folder to Detect Games',
        properties: ['openDirectory'],
      };
      const res =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);
      if (res.canceled || !res.filePaths[0]) {
        return { canceled: true, games: db.getGames() };
      }
      targetFolder = res.filePaths[0];
    }

    const result = await scanSingleFolder(targetFolder);
    sendToRenderer('event:gamesUpdated', result.games);
    if (db.getSettings().autoDownloadArtwork && result.report.added > 0) {
      void triggerBackgroundArtworkSync(false);
    }
    return { canceled: false, ...result };
  });

  ipcMain.handle('system:runBackgroundBoost', async () => {
    return runBackgroundAppBoost();
  });

  ipcMain.handle('library:cancelLaunchOverlay', () => {
    gameLauncher.cancelOverlayOnly();
    emitGameState({ phase: 'idle', gameId: null, gameTitle: null });
    updateTrayMenu();
  });

  ipcMain.handle('library:launchGame', async (_e, id: string) => {
    return gameLauncher.launch(id, {
      onGameLaunching: (game) => {
        // Stay fullscreen inside Console Mode displaying the in-app loading screen!
        // Never flash the desktop while the game is still starting up.
        emitGameState({
          phase: 'launching',
          gameId: game.id,
          gameTitle: game.title,
          statusText: 'Starting game…',
        });
        updateTrayMenu();
        controllerWakeService.stop();
      },
      onGameWindowReady: (game, info, afterHide) => {
        // The game's own window is now visible on screen — free RAM immediately!
        emitGameState({
          phase: 'running',
          gameId: game.id,
          gameTitle: game.title,
          statusText: 'Running',
        });

        const settings = db.getSettings();
        // Capture physical monitor bounds for native ConsoleCurtain before destroying window
        const targetDisplay = screen.getDisplayMatching(
          mainWindow && !mainWindow.isDestroyed()
            ? mainWindow.getBounds()
            : resolveTargetDisplayBoundsFast()
        );
        const physicalBounds = {
          x: Math.round(targetDisplay.bounds.x * targetDisplay.scaleFactor),
          y: Math.round(targetDisplay.bounds.y * targetDisplay.scaleFactor),
          width: Math.round(targetDisplay.bounds.width * targetDisplay.scaleFactor),
          height: Math.round(targetDisplay.bounds.height * targetDisplay.scaleFactor),
        };

        // Always destroy the heavy Chromium BrowserWindow immediately to free ~350MB GPU/renderer RAM
        if (mainWindow && !mainWindow.isDestroyed()) {
          const win = mainWindow;
          mainWindow = null;
          win.removeAllListeners('close');
          win.setFullScreen(false);
          win.hide();
          win.destroy();
        }
        isWindowHiddenInTray = true;
        afterHide?.();
        updateTrayMenu();

        // 0-MB RAM mode (default ON): hand off to native Win32 ConsoleCurtain.exe (~6MB RAM, 75ms reaction)
        // which instantly covers the screen on game exit (zero desktop flash!) and relaunches Console Mode.
        if (settings.exitAppDuringGameplay && process.platform === 'win32') {
          const spawned = spawnGameExitWatchdog({
            gameId: game.id,
            gameTitle: game.title,
            pid: info.pid,
            hwnd: info.hwnd,
            processNames: info.processNames,
            startedAtMs: info.startedAtMs,
            restoreAfterExit: settings.restoreAfterGameExit,
            displayBounds: physicalBounds,
          });
          if (spawned) {
            setTimeout(() => {
              isQuitting = true;
              controllerWakeService.stop();
              app.exit(0);
            }, 350);
          }
        }
      },
      onGameExited: (game, durationMinutes) => {
        emitGameState({
          phase: 'idle',
          gameId: null,
          gameTitle: null,
        });
        sendToRenderer('event:gamesUpdated', db.getGames());
        updateTrayMenu();

        const settings = db.getSettings();
        if (settings.restoreAfterGameExit) {
          void enterConsoleMode().then(() => {
            sendToRenderer('event:notification', {
              title: `Returned from ${game.title}`,
              subtitle:
                durationMinutes > 0
                  ? `Session tracked: ${durationMinutes} min`
                  : 'Welcome back to PadBerth',
              kind: 'game',
            });
          });
        } else {
          syncControllerWake();
        }
      },
    });
  });

  // Online Artwork Downloader
  ipcMain.handle(
    'artwork:fetchForTitle',
    async (_e, title: string, externalId?: string, executablePath?: string) => {
      return fetchOnlineArtworkForGame(title, externalId, executablePath);
    }
  );

  ipcMain.handle('artwork:downloadMissing', async () => {
    isArtworkJobRunning = true;
    try {
      const res = await downloadMissingArtworkForLibrary((updatedGames) => {
        sendToRenderer('event:gamesUpdated', updatedGames);
      });
      return res;
    } finally {
      isArtworkJobRunning = false;
    }
  });

  // File Pickers & Media
  ipcMain.handle('dialog:pickExecutable', async () => {
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Game Executable or Shortcut',
      properties: ['openFile'],
      filters: [
        { name: 'Executables & Scripts', extensions: ['exe', 'bat', 'cmd', 'lnk', 'url'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    };
    const res =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, opts)
        : await dialog.showOpenDialog(opts);
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pickRomFile', async (_e, extensions?: string[]) => {
    const exts = extensions && extensions.length > 0 ? extensions : ALL_ROM_EXTENSIONS;
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Console / Emulator Game File (ROM)',
      properties: ['openFile'],
      filters: [
        { name: 'Game ROMs & Images', extensions: exts },
        { name: 'All Files', extensions: ['*'] },
      ],
    };
    const res =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, opts)
        : await dialog.showOpenDialog(opts);
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('emulator:detectInstalled', () => {
    const saved = db.getSettings().emulatorPaths || {};
    const found: Record<string, string> = {};

    // 1. Keep valid user-saved emulator paths
    for (const [id, p] of Object.entries(saved)) {
      if (p && fs.existsSync(p)) found[id] = p;
    }

    // 2. Auto-search common install locations (Downloads, Games, Emulators, LocalAppData)
    const searchRoots = [
      app.getPath('downloads'),
      'C:\\Games',
      'D:\\Games',
      'C:\\Emulators',
      'D:\\Emulators',
      process.env.LOCALAPPDATA || '',
    ].filter((r) => r && fs.existsSync(r));

    const hintLookup = new Map<string, string>();
    for (const preset of EMULATOR_PRESETS) {
      if (found[preset.id]) continue;
      for (const h of preset.exeHints) {
        hintLookup.set(h.toLowerCase(), preset.id);
      }
    }

    if (hintLookup.size > 0) {
      const walk = (dir: string, depth: number) => {
        if (depth > 3 || hintLookup.size === 0) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (/^(windows|node_modules|\.git|temp|cache|microsoft|packages|google|nvidia|amd)$/i.test(e.name)) {
              continue;
            }
            walk(full, depth + 1);
          } else if (e.name.toLowerCase().endsWith('.exe')) {
            const presetId = hintLookup.get(e.name.toLowerCase());
            if (presetId && !found[presetId]) {
              found[presetId] = full;
              hintLookup.delete(e.name.toLowerCase());
            }
          }
        }
      };

      for (const root of searchRoots) {
        walk(root, 0);
      }
    }

    return found;
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Local Games Folder',
      properties: ['openDirectory'],
    };
    const res =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, opts)
        : await dialog.showOpenDialog(opts);
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('media:pickAndImportImage', async (_e, kind: 'cover' | 'hero') => {
    const opts: Electron.OpenDialogOptions = {
      title: kind === 'cover' ? 'Select Cover Art Image' : 'Select Background Hero Wallpaper',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'] }],
    };
    const res =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, opts)
        : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return null;
    return mediaManager.importImage(res.filePaths[0], kind);
  });

  ipcMain.handle('media:importImagePath', (_e, filePath: string, kind: 'cover' | 'hero') => {
    return mediaManager.importImage(filePath, kind);
  });

  // Settings
  ipcMain.handle('settings:get', () => db.getSettings());

  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const updated = db.updateSettings(patch);
    if ('startWithWindows' in patch) {
      syncStartupLoginItem(updated);
    }
    if ('globalShortcut' in patch) {
      registerGlobalToggleShortcut(updated.globalShortcut);
    }
    if ('enableControllerWake' in patch) {
      syncControllerWake();
    }
    updateTrayMenu();
    return updated;
  });

  // HDMI & Displays
  ipcMain.handle('display:detect', () => detectHdmiAndDisplays());

  // Window / Mode Control
  ipcMain.handle('window:enterConsoleMode', () => enterConsoleMode());
  ipcMain.handle('window:exitConsoleMode', () => exitConsoleMode());
  ipcMain.handle('window:minimizeToTray', () => minimizeToTray());
  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    controllerWakeService.stop();
    app.quit();
  });

  ipcMain.handle('system:getStatus', (): SystemStatus => {
    const running = gameLauncher.getRunningGame();
    let isCharging: boolean | null = null;
    try {
      isCharging = !powerMonitor.isOnBatteryPower();
    } catch {
      isCharging = null;
    }
    return {
      batteryPercent: null,
      isCharging,
      mode: currentMode,
      runningGameId: running.id,
      runningGameTitle: running.title,
      launchPhase: running.phase,
      platform: process.platform,
      appVersion: app.getVersion(),
      dataDir: db.getDataDir(),
    };
  });

  ipcMain.handle('system:openDataFolder', async () => {
    await shell.openPath(db.getDataDir());
  });
}

function shouldTriggerHdmiConsole(
  report: Awaited<ReturnType<typeof detectHdmiAndDisplays>>,
  settings: AppSettings
): boolean {
  return (
    report.hasExternalHdmi ||
    (settings.treatAnyExternalAsConsole && report.hasAnyExternalDisplay)
  );
}

function watchDisplayChanges(): void {
  let displayCheckTimer: NodeJS.Timeout | null = null;

  const onDisplayAdded = () => {
    if (displayCheckTimer) clearTimeout(displayCheckTimer);
    // Give Windows ~900ms after display-added to complete EDID/HDMI handshake
    displayCheckTimer = setTimeout(async () => {
      const report = await detectHdmiAndDisplays();
      sendToRenderer('event:displayChanged', report);
      const settings = db.getSettings();
      const running = gameLauncher.getRunningGame();

      if (shouldTriggerHdmiConsole(report, settings) && !running.id) {
        const hdmiName =
          report.displays.find((d) => d.isHdmi)?.friendlyName ||
          report.displays.find((d) => d.isExternal)?.friendlyName ||
          'External HDMI';

        // If auto-open on HDMI connect is enabled and app is currently in background tray,
        // automatically open Fullscreen Console Mode on the connected HDMI TV!
        if (
          settings.autoOpenOnHdmiConnect !== false &&
          (isWindowHiddenInTray || !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible())
        ) {
          await enterConsoleMode(false, true);
          setTimeout(() => {
            sendToRenderer('event:notification', {
              title: 'HDMI Display Connected',
              subtitle: hdmiName,
              kind: 'hdmi',
            });
          }, 700);
        } else {
          sendToRenderer('event:notification', {
            title: 'HDMI Display Connected',
            subtitle: hdmiName,
            kind: 'hdmi',
          });
        }
      }
    }, 900);
  };

  const onDisplayRemoved = async () => {
    const report = await detectHdmiAndDisplays();
    sendToRenderer('event:displayChanged', report);
  };

  screen.on('display-added', onDisplayAdded);
  screen.on('display-removed', () => void onDisplayRemoved());
}

app.whenReady().then(async () => {
  db.init();
  mediaManager.init();
  mediaManager.registerProtocol();
  registerIpcHandlers();
  createTray();
  watchDisplayChanges();

  const settings = db.getSettings();
  syncStartupLoginItem(settings);
  registerGlobalToggleShortcut(settings.globalShortcut);

  const isStartupLaunch = process.argv.includes('--startup-launch');
  const forceTray = process.argv.includes('--tray');

  // Check if relaunched automatically by our lightweight watchdog after a game exited
  const returnedArg = process.argv.find((a) => a.startsWith('--game-returned='));
  const elapsedArg = process.argv.find((a) => a.startsWith('--elapsed='));
  const returnedGameId = returnedArg ? returnedArg.slice('--game-returned='.length).replace(/^"|"$/g, '') : null;
  const elapsedMin = elapsedArg ? Math.max(0, Number(elapsedArg.slice('--elapsed='.length)) || 0) : 0;

  if (returnedGameId) {
    if (elapsedMin > 0) {
      db.addPlaytime(returnedGameId, elapsedMin);
    }
    const returnedGame = db.getGameById(returnedGameId);
    // Ultra-fast path: skip PowerShell HDMI query on critical path so Console Mode replaces the curtain immediately
    await enterConsoleMode(true);
    if (returnedGame) {
      setTimeout(() => {
        sendToRenderer('event:notification', {
          title: `Returned from ${returnedGame.title}`,
          subtitle:
            elapsedMin > 0
              ? `Session tracked: ${elapsedMin} min · Welcome back!`
              : 'Welcome back to PadBerth',
          kind: 'game',
        });
      }, 900);
    }
    return;
  }

  // First-run background scan + automatic online cover download (deferred after fast return check)
  if (!settings.hasCompletedInitialScan) {
    void runFullGameScan().then((res) => {
      sendToRenderer('event:gamesUpdated', res.games);
      if (db.getSettings().autoDownloadArtwork) {
        void triggerBackgroundArtworkSync(true);
      }
    });
  } else if (settings.autoDownloadArtwork) {
    void triggerBackgroundArtworkSync(true);
  }

  if (forceTray) {
    isWindowHiddenInTray = true;
    syncControllerWake();
    return;
  }

  const maybeRunStartupBoost = () => {
    if (!db.getSettings().closeBackgroundAppsOnStart) return;
    setTimeout(() => {
      void runBackgroundAppBoost().then((res) => {
        if (res.closedCount > 0) {
          sendToRenderer('event:notification', {
            title: 'Game Boost Active',
            subtitle: `Closed ${res.closedCount} background process${
              res.closedCount === 1 ? '' : 'es'
            } · Freed ~${res.freedMemoryMb} MB RAM`,
            kind: 'info',
          });
        }
      });
    }, 1500);
  };

  if (isStartupLaunch) {
    const behavior = settings.startupBehavior || (settings.autoConsoleOnHdmiOnly ? 'hdmi-only' : 'always-fullscreen');

    if (behavior === 'tray') {
      isWindowHiddenInTray = true;
      syncControllerWake();
    } else if (behavior === 'hdmi-only') {
      // On Windows boot, GPU/TV HDMI HDCP handshakes can take 2–8 seconds after login.
      // Check immediately, and retry up to 3 times before concluding no HDMI TV is connected.
      let entered = false;
      const retryDelaysMs = [0, 2500, 3000, 3500];
      for (const delay of retryDelaysMs) {
        if (delay > 0) {
          await new Promise((r) => setTimeout(r, delay));
        }
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
          entered = true;
          break;
        }
        const report = await detectHdmiAndDisplays();
        if (shouldTriggerHdmiConsole(report, db.getSettings())) {
          await enterConsoleMode(false, true);
          maybeRunStartupBoost();
          entered = true;
          break;
        }
      }

      if (!entered) {
        isWindowHiddenInTray = true;
        syncControllerWake();
      }
    } else {
      // 'always-fullscreen': open Fullscreen Console Mode immediately on Windows startup!
      await enterConsoleMode(true, true);
      maybeRunStartupBoost();
    }
  } else {
    await enterConsoleMode();
    maybeRunStartupBoost();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  controllerWakeService.stop();
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    app.quit();
  }
});
