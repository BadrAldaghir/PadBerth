import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Gamepad2, Monitor, Sparkles, Play } from 'lucide-react';

export interface ToastItem {
  id: string;
  title: string;
  subtitle?: string;
  kind?: 'info' | 'controller' | 'hdmi' | 'game';
}

interface ToastOverlayProps {
  toasts: ToastItem[];
}

export const ToastOverlay: React.FC<ToastOverlayProps> = ({ toasts }) => {
  return (
    <div className="fixed top-6 right-8 z-[90] flex flex-col gap-3 pointer-events-none">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon =
            toast.kind === 'controller'
              ? Gamepad2
              : toast.kind === 'hdmi'
                ? Monitor
                : toast.kind === 'game'
                  ? Play
                  : Sparkles;

          const glowColor =
            toast.kind === 'controller'
              ? 'text-sky-300 bg-sky-500/20 border-sky-400/40'
              : toast.kind === 'hdmi'
                ? 'text-emerald-300 bg-emerald-500/20 border-emerald-400/40'
                : 'text-indigo-300 bg-indigo-500/20 border-indigo-400/40';

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 48, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 36, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="console-glass flex items-center gap-3.5 px-4 py-3 rounded-2xl shadow-console-glass min-w-[270px] max-w-[380px]"
            >
              <div
                className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 ${glowColor}`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white tracking-tight truncate">
                  {toast.title}
                </div>
                {toast.subtitle && (
                  <div className="text-xs text-slate-300/80 truncate mt-0.5">
                    {toast.subtitle}
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
