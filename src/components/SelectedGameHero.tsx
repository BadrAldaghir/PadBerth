import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Clock, Edit3, FolderSearch, MoreHorizontal, Play, Plus, RefreshCw } from 'lucide-react';
import type { ControllerBrand, GameEntry } from '../../shared/types';
import type { TranslationStrings } from '../i18n/translations';
import { ButtonPrompt } from './ButtonPrompt';

interface SelectedGameHeroProps {
  t: TranslationStrings;
  game: GameEntry | null;
  isAddCardFocused: boolean;
  isLaunching: boolean;
  brand: ControllerBrand;
  /** Focused hero button index when user navigates DOWN into heroActions zone (null when not in heroActions) */
  focusedActionIndex: number | null;
  onFocusActionIndex: (idx: number) => void;
  onPlay: () => void;
  onEdit: () => void;
  onOpenQuickMenu: () => void;
  onAddGame: () => void;
  onScanFolder: () => void;
  onRescan: () => void;
}

function formatPlaytime(minutes: number, t: TranslationStrings): string {
  if (!minutes || minutes <= 0) return t.readyToPlay;
  if (minutes < 60) return `${minutes} ${t.minPlayed}`;
  const hrs = (minutes / 60).toFixed(1);
  return `${hrs} ${t.hrsPlayed}`;
}

export const SelectedGameHero: React.FC<SelectedGameHeroProps> = ({
  t,
  game,
  isAddCardFocused,
  isLaunching,
  brand,
  focusedActionIndex,
  onFocusActionIndex,
  onPlay,
  onEdit,
  onOpenQuickMenu,
  onAddGame,
  onScanFolder,
  onRescan,
}) => {
  return (
    <div className="relative z-20 flex-1 flex flex-col justify-end px-16 pb-7 max-w-3xl">
      <AnimatePresence mode="wait">
        {game && !isAddCardFocused ? (
          <motion.div
            key={game.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="space-y-4"
          >
            {/* Meta pills */}
            <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-slate-300">
              <span className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 uppercase tracking-wider text-[10px] font-bold text-white">
                {game.source}
              </span>
              {game.developer && <span className="text-slate-300/90">{game.developer}</span>}
              {game.genre && (
                <>
                  <span className="text-white/25">•</span>
                  <span className="text-slate-300/80">{game.genre}</span>
                </>
              )}
              <span className="text-white/25">•</span>
              <span className="inline-flex items-center gap-1 text-sky-300/90">
                <Clock className="w-3.5 h-3.5" />
                {formatPlaytime(game.playtimeMinutes, t)}
              </span>
            </div>

            {/* Game Title */}
            <h1 className="text-5xl md:text-6xl font-bold tracking-tight text-white leading-[1.06] drop-shadow-lg">
              {game.title}
            </h1>

            {/* Description */}
            <p className="text-sm md:text-base text-slate-200/80 max-w-xl leading-relaxed line-clamp-2">
              {game.description || t.defaultGameDesc}
            </p>

            {/* Action Buttons Row */}
            <div className="flex items-center gap-3.5 pt-2">
              <button
                onClick={onPlay}
                onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(0)}
                disabled={isLaunching}
                className={`group inline-flex items-center justify-center gap-3 h-14 px-10 rounded-full bg-white text-[#070a12] font-bold text-base tracking-wide transition disabled:opacity-60 ${
                  focusedActionIndex === 0
                    ? 'scale-105 ring-4 ring-sky-400/80 shadow-[0_0_36px_rgba(56,189,248,0.65)]'
                    : 'shadow-[0_10px_35px_rgba(255,255,255,0.22)] hover:scale-[1.03] active:scale-[0.98]'
                }`}
              >
                <Play className="w-5 h-5 fill-current" />
                <span>{isLaunching ? t.launching : t.play}</span>
              </button>

              <button
                onClick={onEdit}
                onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(1)}
                className={`console-pill h-14 px-5 rounded-full inline-flex items-center gap-2.5 text-sm font-medium text-white transition ${
                  focusedActionIndex === 1
                    ? 'scale-105 ring-2 ring-white bg-white/25 shadow-[0_0_24px_rgba(56,189,248,0.5)]'
                    : 'hover:bg-white/15 hover:border-white/30'
                }`}
                title={t.promptEditInfo}
              >
                <Edit3 className="w-4 h-4 text-sky-300" />
                <span>{t.editGame}</span>
              </button>

              <button
                onClick={onOpenQuickMenu}
                onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(2)}
                className={`console-pill w-14 h-14 rounded-full inline-flex items-center justify-center text-white transition ${
                  focusedActionIndex === 2
                    ? 'scale-105 ring-2 ring-white bg-white/25 shadow-[0_0_24px_rgba(56,189,248,0.5)]'
                    : 'hover:bg-white/15 hover:border-white/30'
                }`}
                title={t.quickMenu}
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="add-game-hero"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
          >
            <span className="inline-block px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-xs font-semibold tracking-wide">
              {t.libraryManager}
            </span>
            <h1 className="text-5xl font-bold tracking-tight text-white">
              {t.addAnyGameTitle}
            </h1>
            <p className="text-base text-slate-300/85 max-w-xl leading-relaxed">
              {t.addAnyGameDesc}
            </p>
            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <button
                onClick={onAddGame}
                onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(0)}
                className={`inline-flex items-center gap-2.5 h-14 px-8 rounded-full bg-white text-[#070a12] font-bold text-base transition shadow-lg ${
                  focusedActionIndex === 0
                    ? 'scale-105 ring-4 ring-sky-400/80 shadow-[0_0_36px_rgba(56,189,248,0.65)]'
                    : 'hover:scale-[1.03] active:scale-[0.98]'
                }`}
              >
                <Plus className="w-5 h-5" />
                <span>{t.addGameManually}</span>
              </button>
              <button
                onClick={onScanFolder}
                onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(1)}
                className={`console-pill h-14 px-6 rounded-full inline-flex items-center gap-2.5 text-sm font-medium text-white transition ${
                  focusedActionIndex === 1
                    ? 'scale-105 ring-2 ring-white bg-white/25 shadow-[0_0_24px_rgba(56,189,248,0.5)]'
                    : 'hover:bg-white/15'
                }`}
              >
                <FolderSearch className="w-4 h-4 text-sky-300" />
                <span>{t.scanSpecificFolder}</span>
              </button>
              <button
                onClick={onRescan}
                onMouseEnter={() => focusedActionIndex !== null && onFocusActionIndex(2)}
                className={`console-pill h-14 px-6 rounded-full inline-flex items-center gap-2.5 text-sm font-medium text-white transition ${
                  focusedActionIndex === 2
                    ? 'scale-105 ring-2 ring-white bg-white/25 shadow-[0_0_24px_rgba(56,189,248,0.5)]'
                    : 'hover:bg-white/15'
                }`}
              >
                <RefreshCw className="w-4 h-4 text-sky-300" />
                <span>{t.rescanAll}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom subtle controller legend */}
      <div className="flex flex-wrap items-center gap-6 pt-7 text-xs text-slate-400">
        <ButtonPrompt
          action="confirm"
          brand={brand}
          label={isAddCardFocused ? t.promptAddGame : t.promptPlay}
        />
        {!isAddCardFocused && game && (
          <ButtonPrompt action="edit" brand={brand} label={t.promptEditInfo} />
        )}
        <ButtonPrompt action="menu" brand={brand} label={t.promptQuickMenu} />
        <ButtonPrompt action="back" brand={brand} label={t.promptMenuBack} />
      </div>
    </div>
  );
};
