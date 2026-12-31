// PadBerth — made by : Badr Al-Daghir
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import type {
  AppMode,
  AppSettings,
  GameEntry,
  HdmiDetectionReport,
} from '../shared/types';
import { HeroBackdrop } from './components/HeroBackdrop';
import { TopHud } from './components/TopHud';
import { GameCarousel } from './components/GameCarousel';
import { SelectedGameHero } from './components/SelectedGameHero';
import { GameEditorModal, type GameEditorModalHandle } from './components/GameEditorModal';
import { SettingsModal, type SettingsModalHandle } from './components/SettingsModal';
import {
  buildQuickMenuItems,
  QuickMenuOverlay,
} from './components/QuickMenuOverlay';
import { ToastOverlay, type ToastItem } from './components/ToastOverlay';
import { LaunchingOverlay } from './components/LaunchingOverlay';
import { useGamepad, type GamepadAction } from './hooks/useGamepad';
import { soundEngine } from './utils/soundEngine';
import { ambientMusic } from './utils/ambientMusic';
import { getTranslations, isRtlLanguage } from './i18n/translations';

const FALLBACK_SETTINGS: AppSettings = {
  language: 'en',
  startWithWindows: false,
  startupBehavior: 'always-fullscreen',
  autoOpenOnHdmiConnect: true,
  autoConsoleOnHdmiOnly: false,
  treatAnyExternalAsConsole: false,
  restoreAfterGameExit: true,
  exitAppDuringGameplay: true,
  enableSoundEffects: true,
  sfxVolume: 0.45,
  enableAmbientMusic: true,
  musicVolume: 0.35,
  autoDownloadArtwork: true,
  closeBackgroundAppsOnStart: false,
  boostKeepCommunicationApps: true,
  globalShortcut: 'CommandOrControl+Alt+G',
  enableControllerWake: true,
  preferredDisplay: 'external-hdmi',
  customScanFolders: ['C:\\Games', 'D:\\Games'],
  emulatorPaths: {},
  showSystemHud: true,
  hasCompletedInitialScan: false,
  ultraLowPowerTrayMode: true,
};

type ActiveOverlay = 'none' | 'quickMenu' | 'settings' | 'editor';
type HomeFocusZone = 'topBar' | 'carousel' | 'heroActions';

const TOP_BAR_ACTION_COUNT = 8;
const HERO_ACTION_COUNT = 3;

export function App() {
  const [games, setGames] = useState<GameEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [mode, setMode] = useState<AppMode>('console');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [focusZone, setFocusZone] = useState<HomeFocusZone>('carousel');
  const [topBarIdx, setTopBarIdx] = useState(0);
  const [heroActionIdx, setHeroActionIdx] = useState(0);
  const [isCursorHidden, setIsCursorHidden] = useState(false);
  const [overlay, setOverlay] = useState<ActiveOverlay>('none');
  const settingsRef = useRef<SettingsModalHandle | null>(null);
  const editorRef = useRef<GameEditorModalHandle | null>(null);
  const cursorIdleTimerRef = useRef<number | null>(null);
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const [editingGame, setEditingGame] = useState<GameEntry | null>(null);
  const [quickMenuIdx, setQuickMenuIdx] = useState(0);
  const [hdmiReport, setHdmiReport] = useState<HdmiDetectionReport | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isDownloadingArt, setIsDownloadingArt] = useState(false);
  const [launchPhase, setLaunchPhase] = useState<'idle' | 'launching' | 'running'>('idle');
  const [launchingGame, setLaunchingGame] = useState<GameEntry | null>(null);
  const [runningGameTitle, setRunningGameTitle] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const t = useMemo(() => getTranslations(settings.language), [settings.language]);

  // Apply RTL layout automatically for Arabic while keeping LTR for all other languages
  useEffect(() => {
    const rtl = isRtlLanguage(settings.language);
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    document.documentElement.lang = settings.language || 'en';
  }, [settings.language]);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    soundEngine.playToast();
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  // Ensure ambient music resumes cleanly on first interaction if suspended by OS audio policy
  useEffect(() => {
    const wakeAudio = () => ambientMusic.resumeIfNeeded();
    window.addEventListener('pointerdown', wakeAudio, { once: true });
    window.addEventListener('keydown', wakeAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', wakeAudio);
      window.removeEventListener('keydown', wakeAudio);
    };
  }, []);

  // Duck calm ambient music while launching/playing a game or when window hides
  useEffect(() => {
    const handleVisibility = () => {
      ambientMusic.setDucked(document.hidden || launchPhase !== 'idle');
    };
    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [launchPhase]);

  // Initial hydration from Electron Main IPC
  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      try {
        const [loadedGames, loadedSettings, status, displays] = await Promise.all([
          window.consoleApi.getGames(),
          window.consoleApi.getSettings(),
          window.consoleApi.getSystemStatus(),
          window.consoleApi.detectDisplays(),
        ]);
        if (!mounted) return;
        setGames(loadedGames);
        setSettings(loadedSettings);
        setMode(status.mode);
        setRunningGameTitle(status.runningGameTitle);
        setLaunchPhase(status.launchPhase);
        setHdmiReport(displays);
        soundEngine.configure(loadedSettings.enableSoundEffects, loadedSettings.sfxVolume);
        ambientMusic.configure(loadedSettings.enableAmbientMusic, loadedSettings.musicVolume);
      } catch (err) {
        console.error('[App] Bootstrap error:', err);
      }
    };
    void bootstrap();

    const unsubMode = window.consoleApi.onModeChanged((nextMode) => {
      setMode(nextMode);
    });
    const unsubGames = window.consoleApi.onGamesUpdated((updated) => {
      setGames(updated);
    });
    const unsubGameState = window.consoleApi.onGameStateChanged((st) => {
      setLaunchPhase(st.phase);
      setRunningGameTitle(st.gameTitle);
      if (st.phase === 'idle') {
        setLaunchingGame(null);
        ambientMusic.setDucked(false);
      } else {
        ambientMusic.setDucked(true);
      }
    });
    const unsubNotif = window.consoleApi.onNotification((n) => {
      pushToast(n);
    });
    const unsubDisplay = window.consoleApi.onDisplayChanged((rep) => {
      setHdmiReport(rep);
    });

    return () => {
      mounted = false;
      ambientMusic.stop();
      unsubMode();
      unsubGames();
      unsubGameState();
      unsubNotif();
      unsubDisplay();
    };
  }, [pushToast]);

  // Keep selectedIndex within bounds (0 .. games.length where games.length = Add Game card)
  useEffect(() => {
    if (selectedIndex > games.length) {
      setSelectedIndex(Math.max(0, games.length));
    }
  }, [games.length, selectedIndex]);

  const focusedGame = selectedIndex < games.length ? games[selectedIndex] : null;
  const isAddCardFocused = selectedIndex === games.length;

  const handleUpdateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const updated = await window.consoleApi.updateSettings(patch);
    setSettings(updated);
    soundEngine.configure(updated.enableSoundEffects, updated.sfxVolume);
    ambientMusic.configure(updated.enableAmbientMusic, updated.musicVolume);
  }, []);

  const handleToggleMusic = useCallback(() => {
    soundEngine.playSelect();
    const next = !settings.enableAmbientMusic;
    ambientMusic.configure(next, settings.musicVolume);
    void handleUpdateSettings({ enableAmbientMusic: next });
  }, [settings.enableAmbientMusic, settings.musicVolume, handleUpdateSettings]);

  const handleRescan = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    soundEngine.playSelect();
    try {
      const res = await window.consoleApi.scanGames();
      setGames(res.games);
      pushToast({
        title: 'Library Scan Complete',
        subtitle: `${res.report.added} new · ${res.report.total} total games found`,
        kind: 'info',
      });
    } finally {
      setIsScanning(false);
    }
  }, [isScanning, pushToast]);

  const handleScanSpecificFolder = useCallback(
    async (folderPath?: string) => {
      if (isScanning) return;
      setIsScanning(true);
      soundEngine.playSelect();
      try {
        const res = await window.consoleApi.scanSpecificFolder(folderPath);
        if (res.canceled) return;
        setGames(res.games);
        const added = res.report?.added ?? 0;
        const found = res.report?.sources.local ?? 0;
        pushToast({
          title: found > 0 ? 'Folder Scan Complete' : 'No Game Executables Found',
          subtitle:
            found > 0
              ? added > 0
                ? `${added} new game${added === 1 ? '' : 's'} added from ${res.report?.scannedFolder ?? 'selected folder'}`
                : `Found ${found} game${found === 1 ? '' : 's'} (all already in your library)`
              : 'Try selecting a folder containing game subfolders, .lnk shortcuts, or a game .exe',
          kind: 'info',
        });
      } finally {
        setIsScanning(false);
      }
    },
    [isScanning, pushToast]
  );

  const handleRunBoost = useCallback(async () => {
    soundEngine.playSelect();
    const res = await window.consoleApi.runBackgroundBoost();
    pushToast({
      title: res.closedCount > 0 ? 'Game Boost Complete' : 'Background Already Clean',
      subtitle:
        res.closedCount > 0
          ? `Closed ${res.closedCount} background process${res.closedCount === 1 ? '' : 'es'} · Freed ~${res.freedMemoryMb} MB RAM`
          : 'No heavy background desktop apps were running',
      kind: 'info',
    });
    return res;
  }, [pushToast]);

  const handleDownloadMissingArtwork = useCallback(async () => {
    if (isDownloadingArt) return;
    setIsDownloadingArt(true);
    soundEngine.playSelect();
    pushToast({
      title: 'Fetching Covers & Descriptions…',
      subtitle: 'Downloading high-res covers, wallpapers & game descriptions online',
      kind: 'info',
    });
    try {
      const res = await window.consoleApi.downloadMissingArtwork();
      setGames(res.games);
      pushToast({
        title: 'Covers & Descriptions Updated',
        subtitle:
          res.attempted === 0
            ? 'All games already have covers and descriptions'
            : `Updated ${res.downloaded} of ${res.attempted} games`,
        kind: 'info',
      });
    } finally {
      setIsDownloadingArt(false);
    }
  }, [isDownloadingArt, pushToast]);

  const handleLaunchGame = useCallback(
    async (game: GameEntry) => {
      if (launchPhase === 'launching') return;
      // Show in-app loading screen immediately before spawning the game process (no desktop flash!)
      setLaunchingGame(game);
      setLaunchPhase('launching');
      ambientMusic.setDucked(true);
      soundEngine.playLaunch();

      const res = await window.consoleApi.launchGame(game.id);
      if (!res.success) {
        setLaunchingGame(null);
        setLaunchPhase('idle');
        ambientMusic.setDucked(false);
        pushToast({
          title: `Could not launch ${game.title}`,
          subtitle: res.error || 'Check executable path in Edit Game.',
          kind: 'info',
        });
      }
    },
    [launchPhase, pushToast]
  );

  const handleCancelLaunchOverlay = useCallback(() => {
    soundEngine.playBack();
    setLaunchingGame(null);
    setLaunchPhase('idle');
    ambientMusic.setDucked(false);
    void window.consoleApi.cancelLaunchOverlay();
  }, []);

  const handleToggleMode = useCallback(() => {
    soundEngine.playSelect();
    setOverlay('none');
    if (mode === 'console') {
      void window.consoleApi.exitConsoleMode();
    } else {
      void window.consoleApi.enterConsoleMode();
    }
  }, [mode]);

  const handleMinimizeToTray = useCallback(() => {
    soundEngine.playBack();
    setOverlay('none');
    void window.consoleApi.minimizeToTray();
  }, []);

  const handleOpenAddGame = useCallback(() => {
    soundEngine.playSelect();
    setEditingGame(null);
    setOverlay('editor');
  }, []);

  const handleOpenEditGame = useCallback((game: GameEntry) => {
    soundEngine.playSelect();
    setEditingGame(game);
    setOverlay('editor');
  }, []);

  const handleOpenSettings = useCallback(() => {
    soundEngine.playSelect();
    setOverlay('settings');
    void window.consoleApi.detectDisplays().then(setHdmiReport);
  }, []);

  const quickMenuItems = useMemo(
    () =>
      buildQuickMenuItems(t, {
        mode,
        onToggleMode: handleToggleMode,
        onMinimizeToTray: handleMinimizeToTray,
        onAddGame: handleOpenAddGame,
        onScanFolder: () => {
          setOverlay('none');
          void handleScanSpecificFolder();
        },
        onRescan: () => {
          setOverlay('none');
          void handleRescan();
        },
        onDownloadArtwork: () => {
          setOverlay('none');
          void handleDownloadMissingArtwork();
        },
        onRunBoost: () => {
          setOverlay('none');
          void handleRunBoost();
        },
        onOpenSettings: handleOpenSettings,
        onQuit: () => void window.consoleApi.quitApp(),
      }),
    [
      t,
      mode,
      handleToggleMode,
      handleMinimizeToTray,
      handleOpenAddGame,
      handleScanSpecificFolder,
      handleRescan,
      handleDownloadMissingArtwork,
      handleRunBoost,
      handleOpenSettings,
    ]
  );

  // Sync hide-cursor CSS class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('hide-cursor', isCursorHidden);
    return () => {
      document.documentElement.classList.remove('hide-cursor');
    };
  }, [isCursorHidden]);

  const executeTopBarAction = useCallback(
    (idx: number) => {
      switch (idx) {
        case 0:
          handleOpenAddGame();
          break;
        case 1:
          void handleScanSpecificFolder();
          break;
        case 2:
          void handleRescan();
          break;
        case 3:
          void handleDownloadMissingArtwork();
          break;
        case 4:
          handleToggleMusic();
          break;
        case 5:
          handleOpenSettings();
          break;
        case 6:
          handleToggleMode();
          break;
        case 7:
          soundEngine.playSelect();
          setQuickMenuIdx(0);
          setOverlay('quickMenu');
          break;
        default:
          break;
      }
    },
    [
      handleOpenAddGame,
      handleScanSpecificFolder,
      handleRescan,
      handleDownloadMissingArtwork,
      handleToggleMusic,
      handleOpenSettings,
      handleToggleMode,
    ]
  );

  const executeHeroAction = useCallback(
    (idx: number) => {
      if (isAddCardFocused) {
        if (idx === 0) handleOpenAddGame();
        else if (idx === 1) void handleScanSpecificFolder();
        else if (idx === 2) void handleRescan();
      } else if (focusedGame) {
        if (idx === 0) void handleLaunchGame(focusedGame);
        else if (idx === 1) handleOpenEditGame(focusedGame);
        else if (idx === 2) {
          soundEngine.playSelect();
          setQuickMenuIdx(0);
          setOverlay('quickMenu');
        }
      }
    },
    [
      isAddCardFocused,
      focusedGame,
      handleOpenAddGame,
      handleScanSpecificFolder,
      handleRescan,
      handleLaunchGame,
      handleOpenEditGame,
    ]
  );

  // Unified Controller & Keyboard Action Dispatcher (Full Up / Down / Left / Right!)
  const handleInputAction = useCallback(
    (action: GamepadAction, fromGamepad = false) => {
      ambientMusic.resumeIfNeeded();
      if (fromGamepad) {
        setIsCursorHidden(true);
      }

      if (launchPhase === 'launching') {
        if (action === 'back') {
          handleCancelLaunchOverlay();
        }
        return;
      }

      if (overlay === 'editor') {
        editorRef.current?.handleNavAction(action);
        return;
      }

      if (overlay === 'settings') {
        settingsRef.current?.handleNavAction(action);
        return;
      }

      if (overlay === 'quickMenu') {
        if (action === 'up') {
          soundEngine.playNavigate();
          setQuickMenuIdx((prev) => (prev - 1 + quickMenuItems.length) % quickMenuItems.length);
        } else if (action === 'down') {
          soundEngine.playNavigate();
          setQuickMenuIdx((prev) => (prev + 1) % quickMenuItems.length);
        } else if (action === 'confirm') {
          quickMenuItems[quickMenuIdx]?.action();
        } else if (action === 'back' || action === 'menu') {
          soundEngine.playBack();
          setOverlay('none');
        }
        return;
      }

      // Main Console Home Screen — 3-Zone Vertical Navigation (topBar <-> carousel <-> heroActions)
      if (action === 'menu') {
        soundEngine.playSelect();
        setQuickMenuIdx(0);
        setOverlay('quickMenu');
        return;
      }

      if (action === 'edit') {
        if (focusedGame) handleOpenEditGame(focusedGame);
        else handleOpenAddGame();
        return;
      }

      if (focusZone === 'topBar') {
        if (action === 'left') {
          soundEngine.playNavigate();
          setTopBarIdx((prev) => (prev - 1 + TOP_BAR_ACTION_COUNT) % TOP_BAR_ACTION_COUNT);
        } else if (action === 'right') {
          soundEngine.playNavigate();
          setTopBarIdx((prev) => (prev + 1) % TOP_BAR_ACTION_COUNT);
        } else if (action === 'down' || action === 'back') {
          soundEngine.playNavigate();
          setFocusZone('carousel');
        } else if (action === 'confirm') {
          executeTopBarAction(topBarIdx);
        }
        return;
      }

      if (focusZone === 'heroActions') {
        if (action === 'left') {
          soundEngine.playNavigate();
          setHeroActionIdx((prev) => (prev - 1 + HERO_ACTION_COUNT) % HERO_ACTION_COUNT);
        } else if (action === 'right') {
          soundEngine.playNavigate();
          setHeroActionIdx((prev) => (prev + 1) % HERO_ACTION_COUNT);
        } else if (action === 'up' || action === 'back') {
          soundEngine.playNavigate();
          setFocusZone('carousel');
        } else if (action === 'confirm') {
          executeHeroAction(heroActionIdx);
        }
        return;
      }

      // focusZone === 'carousel'
      const totalCards = games.length + 1;
      switch (action) {
        case 'left':
          if (selectedIndex > 0) {
            soundEngine.playNavigate();
            setSelectedIndex((prev) => Math.max(0, prev - 1));
          }
          break;
        case 'right':
          if (selectedIndex < totalCards - 1) {
            soundEngine.playNavigate();
            setSelectedIndex((prev) => Math.min(totalCards - 1, prev + 1));
          }
          break;
        case 'up':
          soundEngine.playNavigate();
          setFocusZone('topBar');
          break;
        case 'down':
          soundEngine.playNavigate();
          setHeroActionIdx(0);
          setFocusZone('heroActions');
          break;
        case 'confirm':
          if (isAddCardFocused) {
            handleOpenAddGame();
          } else if (focusedGame) {
            void handleLaunchGame(focusedGame);
          }
          break;
        case 'back':
          soundEngine.playSelect();
          setQuickMenuIdx(0);
          setOverlay('quickMenu');
          break;
        default:
          break;
      }
    },
    [
      launchPhase,
      handleCancelLaunchOverlay,
      overlay,
      quickMenuItems,
      quickMenuIdx,
      focusZone,
      topBarIdx,
      heroActionIdx,
      executeTopBarAction,
      executeHeroAction,
      games.length,
      selectedIndex,
      isAddCardFocused,
      focusedGame,
      handleOpenAddGame,
      handleLaunchGame,
      handleOpenEditGame,
    ]
  );

  // Automatic Controller Polling + Hot-Plug Toasts + Automatic Cursor Hiding
  const { controllers, primaryBrand, lastActiveButton } = useGamepad({
    onAction: (action) => handleInputAction(action, true),
    disabled: false,
    trackLastButton: overlay === 'settings',
    onControllerEvent: (type, info) => {
      if (type === 'connected') {
        setIsCursorHidden(true);
      }
      pushToast({
        title: type === 'connected' ? t.controllerConnected : t.controllerDisconnected,
        subtitle: info.displayName,
        kind: 'controller',
      });
    },
  });

  // Hide mouse cursor automatically whenever a controller is connected;
  // briefly reveal only on deliberate mouse movement (>16px) and auto-hide again after 2.5s
  useEffect(() => {
    const hasPad = controllers.length > 0;
    if (hasPad) {
      setIsCursorHidden(true);
    } else {
      setIsCursorHidden(false);
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!hasPad) return;
      const last = lastMousePosRef.current;
      lastMousePosRef.current = { x: e.clientX, y: e.clientY };
      if (!last) return;

      const dist = Math.hypot(e.clientX - last.x, e.clientY - last.y);
      if (dist < 16) return; // Ignore tiny accidental table vibrations

      setIsCursorHidden(false);
      if (cursorIdleTimerRef.current) {
        window.clearTimeout(cursorIdleTimerRef.current);
      }
      cursorIdleTimerRef.current = window.setTimeout(() => {
        setIsCursorHidden(true);
      }, 2500);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      if (cursorIdleTimerRef.current) {
        window.clearTimeout(cursorIdleTimerRef.current);
        cursorIdleTimerRef.current = null;
      }
    };
  }, [controllers.length]);

  // Seamless Keyboard Fallback (Arrows / Home / End / Enter / Esc / E / Tab)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTyping) {
        if (e.key === 'Escape') {
          e.preventDefault();
          target.blur();
          handleInputAction('back');
        }
        return;
      }

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          handleInputAction('left');
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleInputAction('right');
          break;
        case 'Home':
          if (overlay === 'none' && launchPhase === 'idle' && selectedIndex !== 0) {
            e.preventDefault();
            soundEngine.playNavigate();
            setSelectedIndex(0);
          }
          break;
        case 'End':
          if (overlay === 'none' && launchPhase === 'idle') {
            e.preventDefault();
            soundEngine.playNavigate();
            setSelectedIndex(games.length);
          }
          break;
        case 'ArrowUp':
          e.preventDefault();
          handleInputAction('up');
          break;
        case 'ArrowDown':
          e.preventDefault();
          handleInputAction('down');
          break;
        case 'Enter':
          e.preventDefault();
          handleInputAction('confirm');
          break;
        case 'Escape':
          e.preventDefault();
          handleInputAction('back');
          break;
        case 'e':
        case 'E':
        case 'F2':
          if (overlay === 'none' && launchPhase === 'idle') {
            e.preventDefault();
            handleInputAction('edit');
          }
          break;
        case 'm':
        case 'M':
        case 'Tab':
          if ((overlay === 'none' || overlay === 'quickMenu') && launchPhase === 'idle') {
            e.preventDefault();
            handleInputAction('menu');
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleInputAction, overlay, launchPhase, selectedIndex, games.length]);

  const activeLaunchingGame =
    launchingGame || (launchPhase === 'launching' ? focusedGame : null);

  return (
    <div className="relative w-screen h-screen flex flex-col overflow-hidden select-none">
      {/* Dynamic Crossfading Hero Wallpaper */}
      <HeroBackdrop game={isAddCardFocused ? null : focusedGame} />

      {/* Top Status Bar & Quick Actions */}
      <TopHud
        t={t}
        mode={mode}
        showSystemHud={settings.showSystemHud}
        musicEnabled={settings.enableAmbientMusic}
        controllers={controllers}
        hdmiReport={hdmiReport}
        isScanning={isScanning}
        isDownloadingArt={isDownloadingArt}
        gameCount={games.length}
        runningGameTitle={launchPhase === 'running' ? runningGameTitle : null}
        focusedActionIndex={overlay === 'none' && focusZone === 'topBar' ? topBarIdx : null}
        onFocusActionIndex={(idx) => {
          setFocusZone('topBar');
          setTopBarIdx(idx);
        }}
        onAddGame={handleOpenAddGame}
        onScanFolder={() => void handleScanSpecificFolder()}
        onRescan={() => void handleRescan()}
        onDownloadArtwork={() => void handleDownloadMissingArtwork()}
        onToggleMusic={handleToggleMusic}
        onOpenSettings={handleOpenSettings}
        onOpenQuickMenu={() => {
          soundEngine.playSelect();
          setQuickMenuIdx(0);
          setOverlay('quickMenu');
        }}
        onToggleMode={handleToggleMode}
        onMinimizeToTray={handleMinimizeToTray}
      />

      {/* Horizontal GPU-Accelerated Game Tile Carousel */}
      <section className="pt-2">
        <GameCarousel
          t={t}
          games={games}
          selectedIndex={selectedIndex}
          isActiveZone={overlay === 'none' && focusZone === 'carousel'}
          ignoreMouseHover={isCursorHidden}
          onSelectIndex={(idx) => {
            setFocusZone('carousel');
            if (idx !== selectedIndex) {
              soundEngine.playNavigate();
              setSelectedIndex(idx);
            }
          }}
          onLaunchGame={(game) => void handleLaunchGame(game)}
          onAddGame={handleOpenAddGame}
        />
      </section>

      {/* Selected Game Title, Metadata & Prominent Play CTA */}
      <SelectedGameHero
        t={t}
        game={focusedGame}
        isAddCardFocused={isAddCardFocused}
        isLaunching={launchPhase === 'launching'}
        brand={primaryBrand}
        focusedActionIndex={overlay === 'none' && focusZone === 'heroActions' ? heroActionIdx : null}
        onFocusActionIndex={(idx) => {
          setFocusZone('heroActions');
          setHeroActionIdx(idx);
        }}
        onPlay={() => focusedGame && void handleLaunchGame(focusedGame)}
        onEdit={() => focusedGame && handleOpenEditGame(focusedGame)}
        onOpenQuickMenu={() => {
          soundEngine.playSelect();
          setQuickMenuIdx(0);
          setOverlay('quickMenu');
        }}
        onAddGame={handleOpenAddGame}
        onScanFolder={() => void handleScanSpecificFolder()}
        onRescan={() => void handleRescan()}
      />

      {/* Floating Notification Toasts (Controller Hot-Plug, HDMI, Scans, Covers) */}
      <ToastOverlay toasts={toasts} />

      {/* Fullscreen In-App Game Launching Screen (prevents desktop flash before game appears) */}
      <AnimatePresence>
        {launchPhase === 'launching' && activeLaunchingGame && (
          <LaunchingOverlay
            t={t}
            game={activeLaunchingGame}
            brand={primaryBrand}
            onCancel={handleCancelLaunchOverlay}
          />
        )}
      </AnimatePresence>

      {/* Modals & Control Center Drawer */}
      <AnimatePresence>
        {overlay === 'quickMenu' && (
          <QuickMenuOverlay
            t={t}
            mode={mode}
            brand={primaryBrand}
            focusedIdx={quickMenuIdx}
            ignoreMouseHover={isCursorHidden}
            items={quickMenuItems}
            onFocusIdx={setQuickMenuIdx}
            onClose={() => {
              soundEngine.playBack();
              setOverlay('none');
            }}
          />
        )}

        {overlay === 'editor' && (
          <GameEditorModal
            ref={editorRef}
            t={t}
            game={editingGame}
            brand={primaryBrand}
            onClose={() => {
              soundEngine.playBack();
              setOverlay('none');
            }}
            onSaved={(saved) => {
              soundEngine.playSelect();
              setOverlay('none');
              setGames((prev) => {
                const idx = prev.findIndex((g) => g.id === saved.id);
                if (idx >= 0) {
                  const copy = [...prev];
                  copy[idx] = saved;
                  return copy;
                }
                return [saved, ...prev];
              });
              setSelectedIndex(0);
              pushToast({
                title: editingGame ? 'Game Updated' : 'Game Added to Library',
                subtitle: saved.title,
                kind: 'game',
              });
            }}
            onDeleted={(id) => {
              soundEngine.playBack();
              setOverlay('none');
              setGames((prev) => prev.filter((g) => g.id !== id));
              pushToast({
                title: 'Removed from Library',
                kind: 'info',
              });
            }}
          />
        )}

        {overlay === 'settings' && (
          <SettingsModal
            ref={settingsRef}
            t={t}
            settings={settings}
            hdmiReport={hdmiReport}
            controllers={controllers}
            lastActiveButton={lastActiveButton}
            onUpdateSettings={handleUpdateSettings}
            onRefreshDisplays={async () => {
              const rep = await window.consoleApi.detectDisplays();
              setHdmiReport(rep);
              return rep;
            }}
            onRescanGames={handleRescan}
            onScanSpecificFolder={handleScanSpecificFolder}
            onDownloadMissingArtwork={handleDownloadMissingArtwork}
            onRunBoost={handleRunBoost}
            onClose={() => {
              soundEngine.playBack();
              setOverlay('none');
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
