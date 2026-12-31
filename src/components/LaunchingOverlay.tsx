import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Gamepad2 } from 'lucide-react';
import type { ControllerBrand, GameEntry } from '../../shared/types';
import type { TranslationStrings } from '../i18n/translations';
import { ButtonPrompt } from './ButtonPrompt';

interface LaunchingOverlayProps {
  t: TranslationStrings;
  game: GameEntry;
  brand: ControllerBrand;
  onCancel: () => void;
}

export const LaunchingOverlay: React.FC<LaunchingOverlayProps> = ({
  t,
  game,
  brand,
  onCancel,
}) => {
  const [msgIndex, setMsgIndex] = useState(0);
  const messages = [t.loadingStep1, t.loadingStep2, t.loadingStep3, t.loadingStep4];

  useEffect(() => {
    const timer = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % 4);
    }, 2200);
    return () => clearInterval(timer);
  }, []);

  const backdrop = game.heroImage || game.coverImage;
  const accent = game.accentColor || '#38bdf8';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-[#05070c] overflow-hidden"
    >
      {/* Fullscreen softly blurred game splash backdrop */}
      {backdrop ? (
        <motion.img
          src={backdrop}
          alt=""
          initial={{ scale: 1.08, opacity: 0 }}
          animate={{ scale: 1.02, opacity: 0.42 }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
          className="absolute inset-0 w-full h-full object-cover blur-md"
          draggable={false}
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 42%, ${accent}38 0%, #05070c 68%)`,
          }}
        />
      )}

      {/* Dark radial vignette */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(6,8,13,0.35) 0%, rgba(5,7,12,0.92) 78%)',
        }}
      />

      {/* Center artwork + smooth loader */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 flex flex-col items-center text-center max-w-xl px-8"
      >
        <div
          className="relative w-44 h-60 rounded-3xl overflow-hidden shadow-console-focus mb-8 border border-white/25"
          style={{
            background: game.coverImage
              ? '#0b0f19'
              : `linear-gradient(155deg, ${accent}45 0%, #101727 65%, #060911 100%)`,
          }}
        >
          {game.coverImage ? (
            <img
              src={game.coverImage}
              alt={game.title}
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-5">
              <Gamepad2 className="w-12 h-12 text-white/80 mb-3" />
              <span className="text-sm font-semibold text-white/90 line-clamp-3">
                {game.title}
              </span>
            </div>
          )}
        </div>

        <p className="text-xs font-semibold uppercase tracking-[0.26em] text-sky-300/90 mb-2">
          {t.launchingGame}
        </p>

        <h2 className="text-4xl font-bold tracking-tight text-white drop-shadow mb-6">
          {game.title}
        </h2>

        {/* Sleek console loading bar */}
        <div className="w-72 h-1.5 rounded-full bg-white/15 overflow-hidden relative mb-4">
          <div className="console-loading-bar absolute inset-y-0 w-2/5 rounded-full bg-gradient-to-r from-transparent via-sky-300 to-white" />
        </div>

        <p className="text-sm text-slate-300/85 h-5 transition-opacity">
          {messages[msgIndex]}
        </p>
      </motion.div>

      {/* Subtle bottom cancel option */}
      <div className="absolute bottom-9 z-10 flex items-center gap-3">
        <button
          onClick={onCancel}
          className="console-pill px-4 py-2 rounded-full text-xs text-slate-300 hover:text-white hover:bg-white/15 transition inline-flex items-center gap-2.5"
        >
          <ButtonPrompt action="back" brand={brand} label={t.promptReturnHome} />
        </button>
      </div>
    </motion.div>
  );
};
