import React, { useEffect, useState } from 'react';
import {
  Battery,
  BatteryCharging,
  CloudDownload,
  FolderSearch,
  Gamepad2,
  Maximize2,
  Minimize2,
  Monitor,
  Music,
  VolumeX,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import type { AppMode, HdmiDetectionReport } from '../../shared/types';
import type { ConnectedControllerInfo } from '../hooks/useGamepad';
import type { TranslationStrings } from '../i18n/translations';

interface TopHudProps {
  t: TranslationStrings;
  mode: AppMode;
  showSystemHud: boolean;
  musicEnabled: boolean;
  controllers: ConnectedControllerInfo[];
  hdmiReport: HdmiDetectionReport | null;
  isScanning: boolean;
  isDownloadingArt: boolean;
  gameCount: number;
  runningGameTitle: string | null;
  /** Index of focused top-bar action when user navigates UP into Top HUD (null when not in topBar zone) */
  focusedActionIndex: number | null;
  onFocusActionIndex: (idx: number) => void;
  onAddGame: () => void;
  onScanFolder: () => void;
  onRescan: () => void;
  onDownloadArtwork: () => void;
  onToggleMusic: () => void;
  onOpenSettings: () => void;
  onOpenQuickMenu: () => void;
  onToggleMode: () => void;
  onMinimizeToTray: () => void;
}

export const TopHud: React.FC<TopHudProps> = ({
  t,
  mode,
  showSystemHud,
  musicEnabled,
  controllers,
  hdmiReport,
  isScanning,
  isDownloadingArt,
  gameCount,
  runningGameTitle,
  focusedActionIndex,
  onFocusActionIndex,
  onAddGame,
  onScanFolder,
  onRescan,
  onDownloadArtwork,
  onToggleMusic,
  onOpenSettings,
  onOpenQuickMenu,
  onToggleMode,
  onMinimizeToTray,
}) => {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (e: string, cb: () => void) => void;
        removeEventListener: (e: string, cb: () => void) => void;
      }>;
    };
    if (!nav.getBattery) return;

    let mounted = true;
    let batRef: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const sync = () => {
      if (mounted && batRef) {
        setBattery({
          level: Math.round(batRef.level * 100),
          charging: batRef.charging,
        });
      }
    };

    nav.getBattery()
      .then((b) => {
        batRef = b;
        sync();
        b.addEventListener('levelchange', sync);
        b.addEventListener('chargingchange', sync);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (batRef) {
        batRef.removeEventListener('levelchange', sync);
        batRef.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  const pillClass = (idx: number, extra = '') => {
    const isFocused = focusedActionIndex === idx;
    return `console-pill transition duration-150 ${extra} ${
      isFocused
        ? 'ring-2 ring-white bg-white/25 text-white scale-105 shadow-[0_0_24px_rgba(56,189,248,0.5)]'
        : 'hover:bg-white/15 hover:border-white/25'
    }`;
  };

  return (
    <header className="relative z-20 flex items-center justify-between px-12 pt-7 pb-2">
      {/* Left: Section Title + Live Status */}
      <div className="flex items-center gap-6">
        <span className="text-xl font-semibold tracking-tight text-white">
          {t.games}
          <span className="mx-2 text-xs font-medium text-slate-400 align-middle">
            {gameCount}
          </span>
        </span>

        {hdmiReport?.hasExternalHdmi && (
          <button
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-medium hover:bg-emerald-500/25 transition"
            title={t.hdmiConnected}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>{t.hdmiConnected}</span>
          </button>
        )}

        {runningGameTitle && (
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-200 text-xs font-medium animate-pulse">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            <span>
              {t.playing}: {runningGameTitle}
            </span>
          </div>
        )}
      </div>

      {/* Right: Quick Action Pills + Hardware HUD */}
      <div className="flex items-center gap-2.5">
        <button
          onClick={onAddGame}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(0)}
          className={pillClass(0, 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-slate-100')}
          title={t.addGameEmulatorSub}
        >
          <Plus className="w-3.5 h-3.5 text-sky-300" />
          <span>{t.addGame}</span>
        </button>

        <button
          onClick={onScanFolder}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(1)}
          disabled={isScanning}
          className={pillClass(1, 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-slate-100 disabled:opacity-50')}
          title={t.detectInFolderSub}
        >
          <FolderSearch className="w-3.5 h-3.5 text-sky-300" />
          <span className="hidden md:inline">{t.scanFolder}</span>
        </button>

        <button
          onClick={onRescan}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(2)}
          disabled={isScanning}
          className={pillClass(2, 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-slate-100 disabled:opacity-50')}
          title={t.rescanAllGamesSub}
        >
          <RefreshCw className={`w-3.5 h-3.5 text-sky-300 ${isScanning ? 'animate-spin' : ''}`} />
          <span>{isScanning ? t.scanning : t.rescan}</span>
        </button>

        <button
          onClick={onDownloadArtwork}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(3)}
          disabled={isDownloadingArt}
          className={pillClass(3, 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-slate-100 disabled:opacity-50')}
          title={t.downloadCoversDescSub}
        >
          <CloudDownload
            className={`w-3.5 h-3.5 text-sky-300 ${isDownloadingArt ? 'animate-bounce' : ''}`}
          />
          <span className="hidden xl:inline">
            {isDownloadingArt ? t.fetching : t.getCoversAndInfo}
          </span>
        </button>

        <button
          onClick={onToggleMusic}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(4)}
          className={pillClass(
            4,
            `p-2.5 rounded-full ${musicEnabled ? 'text-sky-300' : 'text-slate-400 hover:text-white'}`
          )}
          title={musicEnabled ? 'Mute Calm Background Music' : 'Enable Calm Background Music'}
        >
          {musicEnabled ? <Music className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>

        <button
          onClick={onOpenSettings}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(5)}
          className={pillClass(5, 'p-2.5 rounded-full text-slate-200 hover:text-white')}
          title="Settings & HDMI Diagnostics"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          onClick={onToggleMode}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(6)}
          className={pillClass(6, 'p-2.5 rounded-full text-slate-200 hover:text-white')}
          title={
            mode === 'console'
              ? 'Exit Console Mode (Windowed Desktop)'
              : 'Enter Fullscreen Console Mode'
          }
        >
          {mode === 'console' ? (
            <Minimize2 className="w-4 h-4" />
          ) : (
            <Maximize2 className="w-4 h-4 text-sky-300" />
          )}
        </button>

        <button
          onClick={onOpenQuickMenu}
          onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(7)}
          className={pillClass(7, 'p-2.5 rounded-full text-slate-200 hover:text-white')}
          title="Quick Menu (Start / Options)"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        {showSystemHud && (
          <div className="flex items-center gap-3.5 pl-4 ml-1 border-l border-white/10">
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                controllers.length > 0 ? 'text-sky-300' : 'text-slate-500'
              }`}
              title={
                controllers.length > 0
                  ? controllers.map((c) => c.displayName).join(', ')
                  : 'No controller connected — plug in USB or pair Bluetooth'
              }
            >
              <Gamepad2 className="w-4 h-4" />
              {controllers.length > 0 && (
                <span className="max-w-[120px] truncate hidden xl:inline">
                  {controllers.length === 1
                    ? controllers[0].displayName
                    : `${controllers.length} Pads`}
                </span>
              )}
            </div>

            {battery && (
              <div className="inline-flex items-center gap-1 text-xs text-slate-300 font-medium">
                {battery.charging ? (
                  <BatteryCharging className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Battery className="w-4 h-4 text-slate-300" />
                )}
                <span>{battery.level}%</span>
              </div>
            )}

            <button
              onClick={onMinimizeToTray}
              className="text-base font-medium tracking-tight text-white/95 hover:text-sky-300 transition tabular-nums"
              title="Click to minimize to system tray"
            >
              {clock}
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
