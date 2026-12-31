import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { GameEntry } from '../../shared/types';

interface HeroBackdropProps {
  game: GameEntry | null;
}

export const HeroBackdrop: React.FC<HeroBackdropProps> = ({ game }) => {
  // Slight debounce prevents decoding 10+ large wallpapers per second when zipping rapidly across tiles
  const [displayedGame, setDisplayedGame] = useState<GameEntry | null>(game);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDisplayedGame(game);
    }, 105);
    return () => clearTimeout(timer);
  }, [game]);

  const heroUrl = displayedGame?.heroImage || displayedGame?.coverImage || null;
  const accent = displayedGame?.accentColor || '#38bdf8';
  const backdropKey = displayedGame
    ? `${displayedGame.id}-${heroUrl || 'gradient'}`
    : 'default-ambient';

  return (
    <div className="fixed inset-0 z-0 overflow-hidden bg-[#06080d] pointer-events-none">
      <AnimatePresence mode="sync">
        <motion.div
          key={backdropKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="absolute inset-0"
          style={{ willChange: 'opacity' }}
        >
          {heroUrl ? (
            <img
              src={heroUrl}
              alt=""
              decoding="async"
              className={`w-full h-full object-cover object-center ${
                displayedGame?.heroImage ? 'opacity-90' : 'opacity-40 blur-lg scale-105'
              }`}
              draggable={false}
            />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background: `
                  radial-gradient(ellipse 75% 65% at 72% 28%, ${accent}2e 0%, transparent 65%),
                  radial-gradient(ellipse 60% 55% at 18% 82%, #1d4ed82e 0%, transparent 62%),
                  linear-gradient(145deg, #0b1120 0%, #06080d 60%, #040509 100%)
                `,
              }}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {/* Lightweight radial accent glow (no expensive GPU blur filter) */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: `radial-gradient(circle at 82% 16%, ${accent}22 0%, transparent 48%)`,
        }}
      />

      {/* Readability gradient scrims */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            linear-gradient(90deg, rgba(6, 8, 13, 0.90) 0%, rgba(6, 8, 13, 0.62) 40%, rgba(6, 8, 13, 0.20) 75%, rgba(6, 8, 13, 0.55) 100%),
            linear-gradient(180deg, rgba(6, 8, 13, 0.72) 0%, rgba(6, 8, 13, 0.14) 32%, rgba(6, 8, 13, 0.58) 70%, rgba(6, 8, 13, 0.97) 100%)
          `,
        }}
      />
    </div>
  );
};
