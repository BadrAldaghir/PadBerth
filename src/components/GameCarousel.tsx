import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Gamepad2 } from 'lucide-react';
import type { GameEntry, GameSource } from '../../shared/types';
import type { TranslationStrings } from '../i18n/translations';

interface GameCarouselProps {
  t: TranslationStrings;
  games: GameEntry[];
  selectedIndex: number;
  /** Whether the carousel row is the active focus zone (dim focus ring slightly when in topBar or heroActions) */
  isActiveZone: boolean;
  /** Ignore mouse hover when controller mode has hidden the mouse cursor */
  ignoreMouseHover: boolean;
  onSelectIndex: (index: number) => void;
  onLaunchGame: (game: GameEntry) => void;
  onAddGame: () => void;
}

const SOURCE_LABELS: Record<GameSource, string> = {
  steam: 'STEAM',
  epic: 'EPIC',
  gog: 'GOG',
  xbox: 'XBOX',
  local: 'PC',
  manual: 'CUSTOM',
};

// Fixed dimensions prevent layout reflow during focus changes (pure GPU transform!)
const TILE_WIDTH = 166;
const TILE_HEIGHT = 216;
const TILE_GAP = 22;
const STRIDE = TILE_WIDTH + TILE_GAP; // 188px per slot
const TRACK_PADDING_LEFT = 64; // Generous left safe margin so tile 0 is NEVER clipped even at scale(1.11)
const TRACK_PADDING_RIGHT = 120;

interface GameTileProps {
  game: GameEntry;
  index: number;
  isFocused: boolean;
  isActiveZone: boolean;
  ignoreMouseHover: boolean;
  onSelect: (idx: number) => void;
  onLaunch: (game: GameEntry) => void;
}

const GameTile = memo<GameTileProps>(
  ({ game, index, isFocused, isActiveZone, ignoreMouseHover, onSelect, onLaunch }) => {
    const accent = game.accentColor || '#38bdf8';

    return (
      <button
        type="button"
        onClick={() => {
          if (isFocused) onLaunch(game);
          else onSelect(index);
        }}
        onMouseEnter={() => {
          if (!ignoreMouseHover && !isFocused) onSelect(index);
        }}
        style={{
          width: TILE_WIDTH,
          height: TILE_HEIGHT,
          transform: isFocused
            ? isActiveZone
              ? 'translate3d(0, -8px, 0) scale(1.11)'
              : 'translate3d(0, -3px, 0) scale(1.04)'
            : 'translate3d(0, 0, 0) scale(0.95)',
          willChange: 'transform',
          background: game.coverImage
            ? '#0e131f'
            : `linear-gradient(155deg, ${accent}45 0%, #101727 55%, #070a12 100%)`,
        }}
        className={`relative shrink-0 rounded-[22px] overflow-hidden text-left focus:outline-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isFocused
            ? isActiveZone
              ? 'z-10 opacity-100 shadow-console-focus'
              : 'z-10 opacity-95 ring-2 ring-white/50 shadow-xl'
            : 'z-0 opacity-70 hover:opacity-95 border border-white/10'
        }`}
      >
      {game.coverImage ? (
        <img
          src={game.coverImage}
          alt={game.title}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3 border border-white/15"
            style={{ background: `${accent}30` }}
          >
            <Gamepad2 className="w-6 h-6 text-white/90" />
          </div>
          <span className="text-sm font-semibold text-white/95 line-clamp-3 leading-snug">
            {game.title}
          </span>
        </div>
      )}

      {/* Subtle top sheen & bottom title contrast scrim */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0) 30%, rgba(0,0,0,0.7) 100%)',
        }}
      />

      {/* Lightweight GPU opacity-pulsing border aura when focused */}
      {isFocused && isActiveZone && (
        <div className="console-focus-aura absolute inset-0 rounded-[22px] ring-2 ring-inset ring-white/95 pointer-events-none" />
      )}

      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[9px] font-bold tracking-wider bg-black/65 text-slate-200 border border-white/10">
        {SOURCE_LABELS[game.source]}
      </span>

      <div className="absolute bottom-2.5 left-3 right-3">
        <p className="text-xs font-semibold text-white truncate drop-shadow">{game.title}</p>
      </div>
    </button>
  );
});

GameTile.displayName = 'GameTile';

export const GameCarousel: React.FC<GameCarouselProps> = ({
  t,
  games,
  selectedIndex,
  isActiveZone,
  ignoreMouseHover,
  onSelectIndex,
  onLaunchGame,
  onAddGame,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const updateWidth = () => {
      if (viewportRef.current) {
        setViewportWidth(viewportRef.current.clientWidth);
      } else {
        setViewportWidth(window.innerWidth);
      }
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const totalItems = games.length + 1; // +1 for Add Game end-card

  /**
   * Deterministic GPU-composited horizontal offset:
   * - Index 0 ALWAYS maps to translateX = 0 (guaranteed full visibility, never clipped behind left edge!)
   * - Middle items glide smoothly anchored slightly right of the left edge
   * - End items clamp cleanly so trailing cards never scroll off-screen unnecessarily
   */
  const translateX = useMemo(() => {
    if (selectedIndex <= 0) return 0;

    const totalTrackWidth =
      TRACK_PADDING_LEFT + totalItems * STRIDE - TILE_GAP + TRACK_PADDING_RIGHT;
    const maxOffset = Math.max(0, totalTrackWidth - viewportWidth);

    // Keep 1 leading neighbor tile visible on the left when possible,
    // and ensure index 0 & 1 never get pushed off-screen
    const anchorOffset = Math.min(STRIDE, Math.max(0, viewportWidth * 0.14));
    const desired = selectedIndex * STRIDE - anchorOffset;

    return Math.max(0, Math.min(desired, maxOffset));
  }, [selectedIndex, totalItems, viewportWidth]);

  const handleWheel = (e: React.WheelEvent) => {
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta > 15 && selectedIndex < totalItems - 1) {
      onSelectIndex(selectedIndex + 1);
    } else if (delta < -15 && selectedIndex > 0) {
      onSelectIndex(selectedIndex - 1);
    }
  };

  const isAddFocused = selectedIndex === games.length;

  return (
    <div
      ref={viewportRef}
      dir="ltr"
      onWheel={handleWheel}
      className="relative z-20 w-full overflow-hidden py-7"
    >
      <div
        className="flex items-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          gap: TILE_GAP,
          paddingLeft: TRACK_PADDING_LEFT,
          paddingRight: TRACK_PADDING_RIGHT,
          transform: `translate3d(-${translateX}px, 0, 0)`,
          willChange: 'transform',
        }}
      >
        {games.map((game, index) => (
          <GameTile
            key={game.id}
            game={game}
            index={index}
            isFocused={index === selectedIndex}
            isActiveZone={isActiveZone}
            ignoreMouseHover={ignoreMouseHover}
            onSelect={onSelectIndex}
            onLaunch={onLaunchGame}
          />
        ))}

        {/* Add Game End-Tile */}
        <button
          type="button"
          onClick={() => {
            if (isAddFocused) onAddGame();
            else onSelectIndex(games.length);
          }}
          onMouseEnter={() => {
            if (!ignoreMouseHover && !isAddFocused) onSelectIndex(games.length);
          }}
          style={{
            width: TILE_WIDTH,
            height: TILE_HEIGHT,
            transform: isAddFocused
              ? isActiveZone
                ? 'translate3d(0, -8px, 0) scale(1.11)'
                : 'translate3d(0, -3px, 0) scale(1.04)'
              : 'translate3d(0, 0, 0) scale(0.95)',
            willChange: 'transform',
          }}
          className={`relative shrink-0 rounded-[22px] flex flex-col items-center justify-center gap-3 console-glass focus:outline-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isAddFocused
              ? isActiveZone
                ? 'z-10 shadow-console-focus text-white'
                : 'z-10 ring-2 ring-white/50 text-white'
              : 'z-0 text-slate-300/80 hover:text-white'
          }`}
        >
          <div className="w-12 h-12 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
            <Plus className="w-6 h-6" />
          </div>
          <span className="text-xs font-semibold tracking-wide">{t.addGame}</span>
        </button>
      </div>
    </div>
  );
};
