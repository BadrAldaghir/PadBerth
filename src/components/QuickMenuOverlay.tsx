import React from 'react';
import { motion } from 'framer-motion';
import {
  CloudDownload,
  FolderSearch,
  Maximize2,
  Minimize2,
  Plus,
  Power,
  RefreshCw,
  Settings,
  MonitorDown,
  Zap,
} from 'lucide-react';
import type { AppMode, ControllerBrand } from '../../shared/types';
import type { TranslationStrings } from '../i18n/translations';
import { ButtonPrompt } from './ButtonPrompt';

export interface QuickMenuItem {
  id: string;
  label: string;
  subtitle: string;
  danger?: boolean;
  icon: React.ReactNode;
  action: () => void;
}

interface QuickMenuOverlayProps {
  t: TranslationStrings;
  mode: AppMode;
  brand: ControllerBrand;
  focusedIdx: number;
  ignoreMouseHover: boolean;
  items: QuickMenuItem[];
  onFocusIdx: (idx: number) => void;
  onClose: () => void;
}

export function buildQuickMenuItems(
  t: TranslationStrings,
  handlers: {
    mode: AppMode;
    onToggleMode: () => void;
    onMinimizeToTray: () => void;
    onAddGame: () => void;
    onScanFolder: () => void;
    onRescan: () => void;
    onDownloadArtwork: () => void;
    onRunBoost: () => void;
    onOpenSettings: () => void;
    onQuit: () => void;
  }
): QuickMenuItem[] {
  return [
    {
      id: 'mode',
      label: handlers.mode === 'console' ? t.exitConsoleMode : t.enterConsoleMode,
      subtitle: handlers.mode === 'console' ? t.exitConsoleModeSub : t.enterConsoleModeSub,
      icon:
        handlers.mode === 'console' ? (
          <Minimize2 className="w-5 h-5 text-sky-300" />
        ) : (
          <Maximize2 className="w-5 h-5 text-sky-300" />
        ),
      action: handlers.onToggleMode,
    },
    {
      id: 'tray',
      label: t.minimizeToTray,
      subtitle: t.minimizeToTraySub,
      icon: <MonitorDown className="w-5 h-5 text-emerald-300" />,
      action: handlers.onMinimizeToTray,
    },
    {
      id: 'add',
      label: t.addGameEmulator,
      subtitle: t.addGameEmulatorSub,
      icon: <Plus className="w-5 h-5 text-indigo-300" />,
      action: handlers.onAddGame,
    },
    {
      id: 'scan-folder',
      label: t.detectInFolder,
      subtitle: t.detectInFolderSub,
      icon: <FolderSearch className="w-5 h-5 text-sky-300" />,
      action: handlers.onScanFolder,
    },
    {
      id: 'rescan',
      label: t.rescanAllGames,
      subtitle: t.rescanAllGamesSub,
      icon: <RefreshCw className="w-5 h-5 text-sky-300" />,
      action: handlers.onRescan,
    },
    {
      id: 'artwork',
      label: t.downloadCoversDesc,
      subtitle: t.downloadCoversDescSub,
      icon: <CloudDownload className="w-5 h-5 text-cyan-300" />,
      action: handlers.onDownloadArtwork,
    },
    {
      id: 'boost',
      label: t.gameBoostAction,
      subtitle: t.gameBoostActionSub,
      icon: <Zap className="w-5 h-5 text-amber-300" />,
      action: handlers.onRunBoost,
    },
    {
      id: 'settings',
      label: t.settingsAndHdmi,
      subtitle: t.settingsAndHdmiSub,
      icon: <Settings className="w-5 h-5 text-slate-200" />,
      action: handlers.onOpenSettings,
    },
    {
      id: 'quit',
      label: t.quitApp,
      subtitle: t.quitAppSub,
      danger: true,
      icon: <Power className="w-5 h-5 text-rose-400" />,
      action: handlers.onQuit,
    },
  ];
}

export const QuickMenuOverlay: React.FC<QuickMenuOverlayProps> = ({
  t,
  brand,
  focusedIdx,
  ignoreMouseHover,
  items,
  onFocusIdx,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-end bg-black/60 backdrop-blur-sm p-8"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, x: 48 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 40 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        onClick={(e) => e.stopPropagation()}
        className="console-glass w-full max-w-md rounded-3xl p-6 shadow-console-glass space-y-5"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight">{t.quickMenu}</h2>
            <p className="text-xs text-slate-400">{t.controlCenter}</p>
          </div>
          <ButtonPrompt action="back" brand={brand} label={t.promptClose} />
        </div>

        <div className="space-y-2">
          {items.map((item, idx) => {
            const focused = idx === focusedIdx;
            return (
              <button
                key={item.id}
                onMouseEnter={() => {
                  if (!ignoreMouseHover) onFocusIdx(idx);
                }}
                onClick={() => item.action()}
                className={`w-full flex items-center gap-4 p-3 rounded-2xl text-left transition ${
                  focused
                    ? item.danger
                      ? 'bg-rose-500/25 border border-rose-400/60 shadow-lg scale-[1.01]'
                      : 'bg-white/15 border border-white/60 shadow-lg scale-[1.01]'
                    : 'bg-white/[0.03] border border-transparent hover:bg-white/[0.08]'
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-black/40 border border-white/10 flex items-center justify-center shrink-0">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div
                    className={`text-sm font-semibold ${
                      item.danger ? 'text-rose-200' : 'text-white'
                    }`}
                  >
                    {item.label}
                  </div>
                  <div className="text-[11px] text-slate-400 leading-snug mt-0.5">
                    {item.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-slate-400">
          <ButtonPrompt action="confirm" brand={brand} label={t.promptSelect} />
          <span>{t.useDpadArrows}</span>
        </div>
      </motion.div>
    </div>
  );
};
