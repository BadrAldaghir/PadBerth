import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  CloudDownload,
  FolderOpen,
  FolderSearch,
  Gamepad2,
  Globe,
  HardDrive,
  Laptop,
  Monitor,
  Music,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Tv,
  Volume2,
  X,
  Zap,
  AlertCircle,
} from 'lucide-react';
import type { AppSettings, BoostCleanupResult, HdmiDetectionReport } from '../../shared/types';
import type { ConnectedControllerInfo, GamepadAction } from '../hooks/useGamepad';
import { SUPPORTED_LANGUAGES, type TranslationStrings } from '../i18n/translations';
import { soundEngine } from '../utils/soundEngine';
import { ambientMusic } from '../utils/ambientMusic';

export interface SettingsModalHandle {
  handleNavAction: (action: GamepadAction) => void;
}

interface SettingsModalProps {
  t: TranslationStrings;
  settings: AppSettings;
  hdmiReport: HdmiDetectionReport | null;
  controllers: ConnectedControllerInfo[];
  lastActiveButton: string | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshDisplays: () => Promise<HdmiDetectionReport>;
  onRescanGames: () => Promise<void>;
  onScanSpecificFolder: (folderPath?: string) => Promise<void>;
  onDownloadMissingArtwork: () => Promise<void>;
  onRunBoost: () => Promise<BoostCleanupResult>;
  onClose: () => void;
}

type SettingsTab = 'hdmi' | 'controller' | 'library' | 'boost' | 'audio' | 'language';

const ToggleRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}> = ({ title, description, checked, onChange }) => (
  <div className="flex items-start justify-between gap-4 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
    <div className="space-y-1">
      <div className="text-sm font-semibold text-white">{title}</div>
      <div className="text-xs text-slate-400 leading-relaxed">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-12 h-7 rounded-full transition-colors duration-200 ${
        checked ? 'bg-sky-500' : 'bg-white/15'
      }`}
    >
      <span
        className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);

export const SettingsModal = forwardRef<SettingsModalHandle, SettingsModalProps>(({
  t,
  settings,
  hdmiReport,
  controllers,
  lastActiveButton,
  onUpdateSettings,
  onRefreshDisplays,
  onRescanGames,
  onScanSpecificFolder,
  onDownloadMissingArtwork,
  onRunBoost,
  onClose,
}, ref) => {
  const [tab, setTab] = useState<SettingsTab>('hdmi');
  const [navArea, setNavArea] = useState<'sidebar' | 'content'>('sidebar');
  const [contentIdx, setContentIdx] = useState(0);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [testingHdmi, setTestingHdmi] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [downloadingArt, setDownloadingArt] = useState(false);
  const [boosting, setBoosting] = useState(false);
  const [lastBoostResult, setLastBoostResult] = useState<BoostCleanupResult | null>(null);

  const tabOrder: SettingsTab[] = ['hdmi', 'controller', 'library', 'boost', 'audio', 'language'];

  // Highlight and scroll the focused interactive control inside the active tab
  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;
    const focusables = Array.from(
      container.querySelectorAll<HTMLElement>('button:not(:disabled), input[type="range"]')
    );
    focusables.forEach((el) => {
      el.classList.remove('ring-2', 'ring-sky-400', 'ring-offset-2', 'ring-offset-[#0a0e17]');
    });

    if (navArea === 'content' && focusables.length > 0) {
      const clamped = Math.max(0, Math.min(contentIdx, focusables.length - 1));
      if (clamped !== contentIdx) setContentIdx(clamped);
      const target = focusables[clamped];
      if (target) {
        target.classList.add('ring-2', 'ring-sky-400', 'ring-offset-2', 'ring-offset-[#0a0e17]');
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [navArea, contentIdx, tab, settings, hdmiReport, lastBoostResult]);

  useImperativeHandle(
    ref,
    () => ({
      handleNavAction(action: GamepadAction) {
        const currentTabIdx = tabOrder.indexOf(tab);

        if (action === 'shoulderLeft') {
          soundEngine.playNavigate();
          const prev = tabOrder[(currentTabIdx - 1 + tabOrder.length) % tabOrder.length];
          setTab(prev);
          setContentIdx(0);
          return;
        }
        if (action === 'shoulderRight') {
          soundEngine.playNavigate();
          const next = tabOrder[(currentTabIdx + 1) % tabOrder.length];
          setTab(next);
          setContentIdx(0);
          return;
        }

        if (action === 'back') {
          if (navArea === 'content') {
            soundEngine.playBack();
            setNavArea('sidebar');
          } else {
            soundEngine.playBack();
            onClose();
          }
          return;
        }

        if (navArea === 'sidebar') {
          if (action === 'up') {
            soundEngine.playNavigate();
            const prev = tabOrder[(currentTabIdx - 1 + tabOrder.length) % tabOrder.length];
            setTab(prev);
            setContentIdx(0);
          } else if (action === 'down') {
            soundEngine.playNavigate();
            const next = tabOrder[(currentTabIdx + 1) % tabOrder.length];
            setTab(next);
            setContentIdx(0);
          } else if (action === 'right' || action === 'confirm') {
            soundEngine.playSelect();
            setNavArea('content');
            setContentIdx(0);
          }
          return;
        }

        // Navigating inside active tab content
        const container = contentRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>('button:not(:disabled), input[type="range"]')
        );
        if (focusables.length === 0) {
          if (action === 'left') setNavArea('sidebar');
          return;
        }

        const clamped = Math.max(0, Math.min(contentIdx, focusables.length - 1));
        const activeEl = focusables[clamped];

        if (action === 'up') {
          soundEngine.playNavigate();
          setContentIdx((prev) => (prev > 0 ? prev - 1 : focusables.length - 1));
        } else if (action === 'down') {
          soundEngine.playNavigate();
          setContentIdx((prev) => (prev + 1) % focusables.length);
        } else if (action === 'left' || action === 'right') {
          if (activeEl instanceof HTMLInputElement && activeEl.type === 'range') {
            const cur = Number(activeEl.value);
            const delta = action === 'right' ? 5 : -5;
            const nextVal = Math.max(0, Math.min(100, cur + delta));
            const nativeSetter = Object.getOwnPropertyDescriptor(
              window.HTMLInputElement.prototype,
              'value'
            )?.set;
            nativeSetter?.call(activeEl, String(nextVal));
            activeEl.dispatchEvent(new Event('input', { bubbles: true }));
            activeEl.dispatchEvent(new Event('change', { bubbles: true }));
            soundEngine.playNavigate();
          } else if (activeEl) {
            // Support horizontal navigation across same-row button groups (e.g., Startup Modes, Language Grid)
            const curRect = activeEl.getBoundingClientRect();
            const curCy = curRect.top + curRect.height / 2;
            let bestIdx = -1;
            let bestDist = Infinity;

            for (let i = 0; i < focusables.length; i++) {
              if (i === clamped) continue;
              const r = focusables[i].getBoundingClientRect();
              const cy = r.top + r.height / 2;
              if (Math.abs(cy - curCy) > 36) continue;
              const dx = r.left - curRect.left;
              if (action === 'right' && dx > 10 && dx < bestDist) {
                bestDist = dx;
                bestIdx = i;
              } else if (action === 'left' && dx < -10 && -dx < bestDist) {
                bestDist = -dx;
                bestIdx = i;
              }
            }

            if (bestIdx >= 0) {
              soundEngine.playNavigate();
              setContentIdx(bestIdx);
            } else if (action === 'left') {
              soundEngine.playNavigate();
              setNavArea('sidebar');
            }
          }
        } else if (action === 'confirm') {
          soundEngine.playSelect();
          activeEl?.click();
        }
      },
    }),
    [tab, navArea, contentIdx, onClose]
  );

  const handleTestDisplays = async () => {
    setTestingHdmi(true);
    try {
      await onRefreshDisplays();
      soundEngine.playSelect();
    } finally {
      setTestingHdmi(false);
    }
  };

  const handleAddScanFolder = async () => {
    const folder = await window.consoleApi.pickFolder();
    if (!folder) return;
    const next = [...new Set([...(settings.customScanFolders || []), folder])];
    await onUpdateSettings({ customScanFolders: next });
    // Immediately scan the newly added folder so games appear right away!
    setScanning(true);
    try {
      await onScanSpecificFolder(folder);
    } finally {
      setScanning(false);
    }
  };

  const handleRemoveScanFolder = async (folder: string) => {
    const next = (settings.customScanFolders || []).filter((f) => f !== folder);
    await onUpdateSettings({ customScanFolders: next });
  };

  const willAutoEnterOnStartup =
    settings.startupBehavior === 'always-fullscreen' ||
    (settings.startupBehavior === 'hdmi-only' &&
      Boolean(
        hdmiReport &&
          (hdmiReport.hasExternalHdmi ||
            (settings.treatAnyExternalAsConsole && hdmiReport.hasAnyExternalDisplay))
      ));

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'hdmi', label: t.tabHdmi, icon: <Tv className="w-4 h-4" /> },
    { id: 'controller', label: t.tabController, icon: <Gamepad2 className="w-4 h-4" /> },
    { id: 'library', label: t.tabLibrary, icon: <HardDrive className="w-4 h-4" /> },
    { id: 'boost', label: t.tabBoost, icon: <Zap className="w-4 h-4" /> },
    { id: 'audio', label: t.tabAudio, icon: <Volume2 className="w-4 h-4" /> },
    { id: 'language', label: t.tabLanguage, icon: <Globe className="w-4 h-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.2 }}
        className="console-glass w-full max-w-4xl h-[85vh] rounded-3xl shadow-console-glass flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-7 py-5 border-b border-white/10">
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight">{t.consoleSettings}</h2>
            <p className="text-xs text-slate-400 mt-0.5">{t.consoleSettingsSub}</p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Layout */}
        <div className="flex-1 flex min-h-0">
          {/* Sidebar Tabs */}
          <aside className="w-56 shrink-0 border-r border-white/10 p-4 space-y-1.5">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  soundEngine.playNavigate();
                  setTab(t.id);
                  setContentIdx(0);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition ${
                  tab === t.id
                    ? navArea === 'sidebar'
                      ? 'bg-white text-[#070a12] font-semibold shadow ring-2 ring-sky-400'
                      : 'bg-white/90 text-[#070a12] font-semibold shadow'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </aside>

          {/* Tab Panel */}
          <div ref={contentRef} className="flex-1 overflow-y-auto console-scroll p-6 space-y-5">
            {tab === 'hdmi' && (
              <>
                <ToggleRow
                  title={t.startWithWindows}
                  description={t.startWithWindowsDesc}
                  checked={settings.startWithWindows}
                  onChange={(v) => void onUpdateSettings({ startWithWindows: v })}
                />

                {/* Clear 3-Way Startup Behavior Selector */}
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      When Windows Starts
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Choose whether Console Mode opens fullscreen immediately on every boot, or only when an external HDMI TV is plugged in.
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'always-fullscreen',
                          title: 'Always Fullscreen',
                          sub: 'Open fullscreen on every PC boot',
                        },
                        {
                          id: 'hdmi-only',
                          title: 'Only if HDMI TV',
                          sub: 'Fullscreen if HDMI connected, else tray',
                        },
                        {
                          id: 'tray',
                          title: 'System Tray',
                          sub: 'Start silently in background tray',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = (settings.startupBehavior || 'always-fullscreen') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            soundEngine.playSelect();
                            void onUpdateSettings({
                              startupBehavior: opt.id,
                              autoConsoleOnHdmiOnly: opt.id === 'hdmi-only',
                            });
                          }}
                          className={`p-3 rounded-xl border text-left transition ${
                            active
                              ? 'bg-sky-500/25 border-sky-400 text-white shadow'
                              : 'bg-black/30 border-white/10 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <div className="text-xs font-bold">{opt.title}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                            {opt.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ToggleRow
                  title="Auto-Open Fullscreen Whenever an HDMI TV Is Plugged In"
                  description="When Console Mode is sitting in the System Tray and you plug in an external HDMI TV/monitor, it immediately opens Fullscreen Console Mode on that TV."
                  checked={settings.autoOpenOnHdmiConnect !== false}
                  onChange={(v) => void onUpdateSettings({ autoOpenOnHdmiConnect: v })}
                />

                <ToggleRow
                  title={t.treatAnyExternalTv}
                  description={t.treatAnyExternalTvDesc}
                  checked={settings.treatAnyExternalAsConsole}
                  onChange={(v) => void onUpdateSettings({ treatAnyExternalAsConsole: v })}
                />

                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">{t.preferredDisplay}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{t.preferredDisplayDesc}</div>
                  </div>
                  <div className="flex gap-2">
                    {(
                      [
                        { id: 'external-hdmi', label: t.externalHdmiTv },
                        { id: 'primary', label: t.primaryDisplay },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => void onUpdateSettings({ preferredDisplay: opt.id })}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                          settings.preferredDisplay === opt.id
                            ? 'bg-sky-500 text-white'
                            : 'bg-white/10 text-slate-300 hover:bg-white/15'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live HDMI & Display Diagnostics Box */}
                <div className="p-5 rounded-2xl bg-black/40 border border-white/15 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <Monitor className="w-4 h-4 text-sky-400" />
                        {t.liveDisplayDiag}
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">{t.liveDisplayDiagSub}</p>
                    </div>
                    <button
                      onClick={() => void handleTestDisplays()}
                      disabled={testingHdmi}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#070a12] text-xs font-bold hover:scale-[1.02] transition disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${testingHdmi ? 'animate-spin' : ''}`} />
                      {testingHdmi ? t.detecting : t.testDisplayDetection}
                    </button>
                  </div>

                  {hdmiReport && (
                    <div
                      className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs ${
                        willAutoEnterOnStartup
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : 'bg-amber-500/10 border-amber-400/30 text-amber-200'
                      }`}
                    >
                      {willAutoEnterOnStartup ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      )}
                      <div>
                        <div className="font-semibold">
                          {willAutoEnterOnStartup ? t.startupWillConsole : t.startupWillTray}
                        </div>
                        <div className="opacity-85 mt-0.5">
                          Internal displays: {hdmiReport.internalDisplayCount} · External displays:{' '}
                          {hdmiReport.externalDisplayCount} · HDMI detected:{' '}
                          {hdmiReport.hasExternalHdmi ? 'YES' : 'NO'}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {hdmiReport?.displays.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.04] border border-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              d.isHdmi
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                : d.isInternal
                                  ? 'bg-slate-500/20 text-slate-300 border border-white/10'
                                  : 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                            }`}
                          >
                            {d.isInternal ? <Laptop className="w-4 h-4" /> : <Tv className="w-4 h-4" />}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {d.friendlyName}
                            </div>
                            <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="font-mono text-sky-300">{d.connectionType}</span>
                              {d.resolution && <span>• {d.resolution}</span>}
                              {d.refreshRateHz ? <span>@ {d.refreshRateHz}Hz</span> : null}
                              <span className="text-slate-500">
                                ({d.source}, code {d.rawTechnologyCode})
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              d.isHdmi
                                ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                                : d.isInternal
                                  ? 'bg-white/10 text-slate-300'
                                  : 'bg-sky-500/25 text-sky-200'
                            }`}
                          >
                            {d.isHdmi ? 'External HDMI' : d.isInternal ? 'Internal Panel' : 'External'}
                          </span>
                          {d.isPrimary && (
                            <span className="px-2 py-1 rounded-full text-[10px] font-semibold bg-white/10 text-white">
                              Primary
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {hdmiReport?.diagnosticNotes && hdmiReport.diagnosticNotes.length > 0 && (
                    <div className="text-[11px] text-slate-400 space-y-1 pt-1 border-t border-white/10">
                      {hdmiReport.diagnosticNotes.map((note, idx) => (
                        <div key={idx}>• {note}</div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'controller' && (
              <>
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Gamepad2 className="w-4 h-4 text-sky-400" />
                      {t.connectedControllers} ({controllers.length})
                    </h3>
                    {lastActiveButton && (
                      <span className="px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200 text-xs font-mono">
                        {lastActiveButton}
                      </span>
                    )}
                  </div>

                  {controllers.length === 0 ? (
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t.noControllerConnected}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {controllers.map((c) => (
                        <div
                          key={c.index}
                          className="flex items-center justify-between p-3 rounded-xl bg-black/35 border border-white/10"
                        >
                          <div>
                            <div className="text-xs font-semibold text-white">{c.displayName}</div>
                            <div className="text-[11px] text-slate-400 font-mono truncate max-w-md">
                              Slot #{c.index + 1} · {c.id}
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase">
                            {c.brand}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <ToggleRow
                  title={t.bgControllerWake}
                  description={t.bgControllerWakeDesc}
                  checked={settings.enableControllerWake}
                  onChange={(v) => void onUpdateSettings({ enableControllerWake: v })}
                />

                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">{t.globalShortcut}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{t.globalShortcutDesc}</div>
                  </div>
                  <div className="flex gap-2">
                    {['CommandOrControl+Alt+G', 'CommandOrControl+Shift+G', 'Alt+F12'].map((sc) => (
                      <button
                        key={sc}
                        onClick={() => void onUpdateSettings({ globalShortcut: sc })}
                        className={`px-3 py-1.5 rounded-xl text-xs font-mono transition ${
                          settings.globalShortcut === sc
                            ? 'bg-sky-500 text-white font-semibold'
                            : 'bg-white/10 text-slate-300 hover:bg-white/15'
                        }`}
                      >
                        {sc.replace('CommandOrControl', 'Ctrl')}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-black/30 border border-white/10 text-xs text-slate-300 space-y-1.5">
                  <div className="font-semibold text-white">Controller Mapping Reference</div>
                  <div className="grid grid-cols-2 gap-y-1 text-slate-400">
                    <span>D-Pad / Left Stick</span>
                    <span className="text-slate-200">Navigate Games & Menus</span>
                    <span>A / Cross (✕)</span>
                    <span className="text-slate-200">Select / Launch Game</span>
                    <span>B / Circle (○)</span>
                    <span className="text-slate-200">Back / Close / Quick Menu</span>
                    <span>X / Square (□)</span>
                    <span className="text-slate-200">Edit Focused Game Info</span>
                    <span>Start / Options</span>
                    <span className="text-slate-200">Open Quick Menu</span>
                  </div>
                </div>
              </>
            )}

            {tab === 'library' && (
              <>
                <ToggleRow
                  title={t.autoDownloadCoversTitle}
                  description={t.autoDownloadCoversDesc}
                  checked={settings.autoDownloadArtwork}
                  onChange={(v) => void onUpdateSettings({ autoDownloadArtwork: v })}
                />

                <ToggleRow
                  title={t.returnAfterExitTitle}
                  description={t.returnAfterExitDesc}
                  checked={settings.restoreAfterGameExit}
                  onChange={(v) => void onUpdateSettings({ restoreAfterGameExit: v })}
                />

                <ToggleRow
                  title={t.ultraLowPowerTrayTitle}
                  description={t.ultraLowPowerTrayDesc}
                  checked={settings.ultraLowPowerTrayMode}
                  onChange={(v) => void onUpdateSettings({ ultraLowPowerTrayMode: v })}
                />

                {/* Custom Local Scan Folders */}
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-white">{t.localScanFolders}</div>
                      <div className="text-xs text-slate-400">{t.localScanFoldersDesc}</div>
                    </div>
                    <button
                      onClick={() => void handleAddScanFolder()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t.addFolder}
                    </button>
                  </div>

                  <div className="space-y-2">
                    {(settings.customScanFolders || []).map((folder) => (
                      <div
                        key={folder}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/10"
                      >
                        <span className="text-xs font-mono text-slate-200 truncate">{folder}</span>
                        <button
                          onClick={() => void handleRemoveScanFolder(folder)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      onClick={async () => {
                        setScanning(true);
                        try {
                          await onScanSpecificFolder();
                        } finally {
                          setScanning(false);
                        }
                      }}
                      disabled={scanning}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-xs font-bold transition disabled:opacity-50"
                    >
                      <FolderSearch className="w-3.5 h-3.5" />
                      {t.detectInFolder}
                    </button>

                    <button
                      onClick={async () => {
                        setScanning(true);
                        try {
                          await onRescanGames();
                        } finally {
                          setScanning(false);
                        }
                      }}
                      disabled={scanning}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#070a12] text-xs font-bold hover:scale-[1.02] transition disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                      {scanning ? t.scanning : t.rescanAllGames}
                    </button>

                    <button
                      onClick={async () => {
                        setDownloadingArt(true);
                        try {
                          await onDownloadMissingArtwork();
                        } finally {
                          setDownloadingArt(false);
                        }
                      }}
                      disabled={downloadingArt}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-bold transition disabled:opacity-50"
                    >
                      <CloudDownload
                        className={`w-3.5 h-3.5 ${downloadingArt ? 'animate-bounce' : ''}`}
                      />
                      {downloadingArt ? t.fetching : t.downloadCoversDesc}
                    </button>

                    <button
                      onClick={() => void window.consoleApi.openDataFolder()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 transition"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-sky-300" />
                      {t.openMediaFolder}
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === 'boost' && (
              <>
                <ToggleRow
                  title={t.closeAppDuringGameTitle}
                  description={t.closeAppDuringGameDesc}
                  checked={settings.exitAppDuringGameplay}
                  onChange={(v) => void onUpdateSettings({ exitAppDuringGameplay: v })}
                />

                <ToggleRow
                  title={t.closeBgAppsOnStartTitle}
                  description={t.closeBgAppsOnStartDesc}
                  checked={settings.closeBackgroundAppsOnStart}
                  onChange={(v) => void onUpdateSettings({ closeBackgroundAppsOnStart: v })}
                />

                <ToggleRow
                  title={t.keepDiscordOpenTitle}
                  description={t.keepDiscordOpenDesc}
                  checked={settings.boostKeepCommunicationApps}
                  onChange={(v) => void onUpdateSettings({ boostKeepCommunicationApps: v })}
                />

                <div className="p-5 rounded-2xl bg-black/40 border border-white/15 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        {t.safeSystemProtection}
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        {t.safeSystemProtectionDesc}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      onClick={async () => {
                        setBoosting(true);
                        try {
                          const res = await onRunBoost();
                          setLastBoostResult(res);
                        } finally {
                          setBoosting(false);
                        }
                      }}
                      disabled={boosting}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#070a12] text-xs font-bold hover:scale-[1.02] transition disabled:opacity-50"
                    >
                      <Zap className={`w-3.5 h-3.5 ${boosting ? 'animate-pulse' : ''}`} />
                      {boosting ? t.cleaningBgApps : t.boostNow}
                    </button>
                  </div>

                  {lastBoostResult && (
                    <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200 space-y-1">
                      <div className="font-semibold">
                        {lastBoostResult.closedCount > 0
                          ? `Closed ${lastBoostResult.closedCount} process${
                              lastBoostResult.closedCount === 1 ? '' : 'es'
                            } · ~${lastBoostResult.freedMemoryMb} MB RAM`
                          : t.bgAlreadyClean}
                      </div>
                      {lastBoostResult.closedApps.length > 0 && (
                        <div className="text-[11px] text-emerald-200/80">
                          {lastBoostResult.closedApps.join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'audio' && (
              <>
                <ToggleRow
                  title={t.calmMusicTitle}
                  description={t.calmMusicDesc}
                  checked={settings.enableAmbientMusic}
                  onChange={(v) => {
                    ambientMusic.configure(v, settings.musicVolume);
                    void onUpdateSettings({ enableAmbientMusic: v });
                  }}
                />

                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white flex items-center gap-2">
                      <Music className="w-4 h-4 text-sky-400" />
                      {t.ambientMusicVolume}
                    </span>
                    <span className="text-xs font-mono text-sky-300">
                      {Math.round(settings.musicVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(settings.musicVolume * 100)}
                    onChange={(e) => {
                      const vol = Number(e.target.value) / 100;
                      ambientMusic.configure(settings.enableAmbientMusic, vol);
                      void onUpdateSettings({ musicVolume: vol });
                    }}
                    className="w-full accent-sky-400"
                  />
                </div>

                <ToggleRow
                  title={t.uiSfxTitle}
                  description={t.uiSfxDesc}
                  checked={settings.enableSoundEffects}
                  onChange={(v) => {
                    void onUpdateSettings({ enableSoundEffects: v });
                    if (v) {
                      soundEngine.configure(true, settings.sfxVolume);
                      soundEngine.playSelect();
                    }
                  }}
                />

                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">{t.sfxVolume}</span>
                    <span className="text-xs font-mono text-sky-300">
                      {Math.round(settings.sfxVolume * 100)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(settings.sfxVolume * 100)}
                      onChange={(e) => {
                        const vol = Number(e.target.value) / 100;
                        soundEngine.configure(settings.enableSoundEffects, vol);
                        void onUpdateSettings({ sfxVolume: vol });
                      }}
                      className="flex-1 accent-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => soundEngine.playLaunch()}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition"
                    >
                      {t.preview}
                    </button>
                  </div>
                </div>

                <ToggleRow
                  title={t.showHudTitle}
                  description={t.showHudDesc}
                  checked={settings.showSystemHud}
                  onChange={(v) => void onUpdateSettings({ showSystemHud: v })}
                />
              </>
            )}

            {tab === 'language' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="text-sm font-semibold text-white flex items-center gap-2">
                    <Globe className="w-4 h-4 text-sky-400" />
                    {t.languageTitle}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">{t.languageDesc}</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SUPPORTED_LANGUAGES.map((lang) => {
                    const active = (settings.language || 'en') === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          soundEngine.playSelect();
                          void onUpdateSettings({ language: lang.code });
                        }}
                        className={`flex items-center justify-between px-4 py-3.5 rounded-2xl border text-left transition ${
                          active
                            ? 'bg-sky-500/25 border-sky-400 text-white shadow-lg'
                            : 'bg-white/[0.04] border-white/10 text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold">{lang.nativeName}</div>
                          <div className="text-[11px] text-slate-400">{lang.englishName}</div>
                        </div>
                        {active && <CheckCircle2 className="w-5 h-5 text-sky-300 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
});

SettingsModal.displayName = 'SettingsModal';
