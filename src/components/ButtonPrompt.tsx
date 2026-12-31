import React from 'react';
import type { ControllerBrand } from '../../shared/types';

export type PromptAction = 'confirm' | 'back' | 'edit' | 'menu';

interface ButtonPromptProps {
  action: PromptAction;
  brand: ControllerBrand;
  label?: string;
  size?: 'sm' | 'md';
}

const PLAYSTATION_MAP: Record<PromptAction, { symbol: string; color: string }> = {
  confirm: { symbol: '✕', color: 'text-sky-300 border-sky-400/50 bg-sky-500/15' },
  back: { symbol: '○', color: 'text-rose-300 border-rose-400/50 bg-rose-500/15' },
  edit: { symbol: '□', color: 'text-fuchsia-300 border-fuchsia-400/50 bg-fuchsia-500/15' },
  menu: { symbol: '≡', color: 'text-slate-200 border-white/30 bg-white/10' },
};

const XBOX_MAP: Record<PromptAction, { symbol: string; color: string }> = {
  confirm: { symbol: 'A', color: 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15' },
  back: { symbol: 'B', color: 'text-rose-300 border-rose-400/50 bg-rose-500/15' },
  edit: { symbol: 'X', color: 'text-sky-300 border-sky-400/50 bg-sky-500/15' },
  menu: { symbol: '☰', color: 'text-slate-200 border-white/30 bg-white/10' },
};

export const ButtonPrompt: React.FC<ButtonPromptProps> = ({
  action,
  brand,
  label,
  size = 'sm',
}) => {
  const map = brand === 'xbox' ? XBOX_MAP : PLAYSTATION_MAP;
  const { symbol, color } = map[action];
  const dims = size === 'md' ? 'w-7 h-7 text-xs' : 'w-6 h-6 text-[11px]';

  return (
    <span className="inline-flex items-center gap-2 text-xs text-slate-300/90 font-medium">
      <span
        className={`${dims} ${color} inline-flex items-center justify-center rounded-full border font-bold leading-none shadow-sm`}
      >
        {symbol}
      </span>
      {label && <span>{label}</span>}
    </span>
  );
};
