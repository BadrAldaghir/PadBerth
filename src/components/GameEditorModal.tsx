import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  CloudDownload,
  Cpu,
  FolderOpen,
  Gamepad2,
  Image as ImageIcon,
  Save,
  Trash2,
  Upload,
  X,
  Terminal,
  Loader2,
} from 'lucide-react';
import type { ControllerBrand, GameEntry, GameSource } from '../../shared/types';
import { cleanGameTitle, extractTitleFromPath } from '../../shared/titleCleaner';
import { EMULATOR_PRESETS, getEmulatorPreset } from '../../shared/emulators';
import type { TranslationStrings } from '../i18n/translations';
import type { GamepadAction } from '../hooks/useGamepad';
import { soundEngine } from '../utils/soundEngine';
import { ButtonPrompt } from './ButtonPrompt';

export interface GameEditorModalHandle {
  handleNavAction: (action: GamepadAction) => void;
}

interface GameEditorModalProps {
  t: TranslationStrings;
  game: GameEntry | null; // null = Add New Game
  brand?: ControllerBrand;
  onClose: () => void;
  onSaved: (saved: GameEntry) => void;
  onDeleted?: (id: string) => void;
}

export const GameEditorModal = forwardRef<GameEditorModalHandle, GameEditorModalProps>(({
  t,
  game,
  brand = 'playstation',
  onClose,
  onSaved,
  onDeleted,
}, ref) => {
  const isEditing = Boolean(game);

  const [title, setTitle] = useState(game?.title ?? '');
  const [description, setDescription] = useState(game?.description ?? '');
  const [developer, setDeveloper] = useState(game?.developer ?? '');
  const [genre, setGenre] = useState(game?.genre ?? 'Action');
  const [executablePath, setExecutablePath] = useState(game?.executablePath ?? '');
  const [launchArgs, setLaunchArgs] = useState(game?.launchArgs ?? '');
  const [workingDir, setWorkingDir] = useState(game?.workingDir ?? '');
  const [coverImage, setCoverImage] = useState(game?.coverImage ?? '');
  const [heroImage, setHeroImage] = useState(game?.heroImage ?? '');
  const [source, setSource] = useState<GameSource>(game?.source ?? 'manual');
  const [editorMode, setEditorMode] = useState<'pc' | 'emulator'>(() => {
    if (game?.launchArgs && /"[^"]+\.(nsp|xci|iso|rvz|wbfs|chd|rpx|wua|cso|gba|nds|3ds|z64|sfc|nes|bin)"/i.test(game.launchArgs)) {
      return 'emulator';
    }
    return 'pc';
  });
  const [selectedEmulatorId, setSelectedEmulatorId] = useState<string>('eden');
  const [detectedEmulators, setDetectedEmulators] = useState<Record<string, string>>({});
  const [romPath, setRomPath] = useState<string>(() => {
    const m = game?.launchArgs?.match(/"([^"]+)"/);
    return m?.[1] || '';
  });
  const [error, setError] = useState<string | null>(null);
  const [artStatus, setArtStatus] = useState<string | null>(null);
  const [fetchingArt, setFetchingArt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  const modalBodyRef = useRef<HTMLFormElement | null>(null);

  const getFocusables = useCallback((): HTMLElement[] => {
    const container = modalBodyRef.current;
    if (!container) return [];
    return Array.from(
      container.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled)'
      )
    ).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }, []);

  // Visually highlight the controller-focused control and reveal artwork overlay actions when focused
  useEffect(() => {
    const focusables = getFocusables();
    focusables.forEach((el) => {
      el.classList.remove('ring-2', 'ring-sky-400', 'ring-offset-2', 'ring-offset-[#0a0e17]');
      el.closest('[data-art-overlay]')?.classList.remove('!opacity-100');
    });

    if (focusables.length === 0) return;
    const clamped = Math.max(0, Math.min(focusIdx, focusables.length - 1));
    if (clamped !== focusIdx) {
      setFocusIdx(clamped);
      return;
    }
    const target = focusables[clamped];
    if (target) {
      target.classList.add('ring-2', 'ring-sky-400', 'ring-offset-2', 'ring-offset-[#0a0e17]');
      target.closest('[data-art-overlay]')?.classList.add('!opacity-100');
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusIdx, editorMode, coverImage, heroImage, confirmDelete, fetchingArt, saving, getFocusables]);

  // Auto-detect installed & remembered emulators when opening the modal
  useEffect(() => {
    void window.consoleApi.detectInstalledEmulators().then((found) => {
      setDetectedEmulators(found);
      // If editing an existing emulator game, detect which preset matches its exe
      if (game?.executablePath) {
        const lowerExe = game.executablePath.toLowerCase();
        const matched = EMULATOR_PRESETS.find((p) =>
          p.exeHints.some((h) => lowerExe.endsWith(h.toLowerCase()))
        );
        if (matched) setSelectedEmulatorId(matched.id);
      } else if (found.eden) {
        setSelectedEmulatorId('eden');
      } else if (found.ryujinx) {
        setSelectedEmulatorId('ryujinx');
      } else {
        const firstFound = EMULATOR_PRESETS.find((p) => found[p.id]);
        if (firstFound) setSelectedEmulatorId(firstFound.id);
      }
    });
  }, [game?.executablePath]);

  const applyEmulatorSelection = (presetId: string, overrideExe?: string, overrideRom?: string) => {
    setSelectedEmulatorId(presetId);
    const preset = getEmulatorPreset(presetId);
    const exe = overrideExe ?? detectedEmulators[presetId] ?? executablePath;
    const rom = overrideRom ?? romPath;

    if (exe) {
      setExecutablePath(exe);
      const idx = Math.max(exe.lastIndexOf('\\'), exe.lastIndexOf('/'));
      if (idx > 0) setWorkingDir(exe.slice(0, idx));
    }
    if (rom) {
      setLaunchArgs(preset.buildArgs(rom));
    }
  };

  const handleBrowseEmulatorExe = async () => {
    const picked = await window.consoleApi.pickExecutable();
    if (!picked) return;
    setExecutablePath(picked);
    const idx = Math.max(picked.lastIndexOf('\\'), picked.lastIndexOf('/'));
    if (idx > 0) setWorkingDir(picked.slice(0, idx));

    // Remember this emulator .exe path for all future games using this emulator!
    const nextMap = { ...detectedEmulators, [selectedEmulatorId]: picked };
    setDetectedEmulators(nextMap);
    const currentSettings = await window.consoleApi.getSettings();
    await window.consoleApi.updateSettings({
      emulatorPaths: { ...(currentSettings.emulatorPaths || {}), [selectedEmulatorId]: picked },
    });
  };

  const handleBrowseRom = async () => {
    const preset = getEmulatorPreset(selectedEmulatorId);
    const pickedRom = await window.consoleApi.pickRomFile(preset.romExtensions);
    if (!pickedRom) return;

    setRomPath(pickedRom);
    // Automatically build exact launch arguments & quotes for the selected emulator!
    setLaunchArgs(preset.buildArgs(pickedRom));

    // Automatically fill emulator executable if detected/remembered
    const emuExe = detectedEmulators[selectedEmulatorId] || executablePath;
    if (emuExe) {
      setExecutablePath(emuExe);
      const idx = Math.max(emuExe.lastIndexOf('\\'), emuExe.lastIndexOf('/'));
      if (idx > 0) setWorkingDir(emuExe.slice(0, idx));
    }

    // Automatically clean ROM filename & fetch official title, cover, wallpaper & description!
    const rawRomFile = pickedRom.split(/[\\/]/).pop() || '';
    const cleanedFromRom = cleanGameTitle(rawRomFile);
    const folderFallback = extractTitleFromPath(pickedRom);
    const bestTitle =
      cleanedFromRom.length >= 3 ? cleanedFromRom : folderFallback || cleanedFromRom;

    if (bestTitle) {
      setTitle(bestTitle);
      setDeveloper(preset.platform === 'Switch' ? 'Nintendo' : preset.platform);
      void runAutoLookup(bestTitle, undefined, true);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      handleNavAction(action: GamepadAction) {
        // Quick mode switch with LB / RB (L1 / R1)
        if (action === 'shoulderLeft' || action === 'shoulderRight') {
          soundEngine.playNavigate();
          const nextMode = editorMode === 'pc' ? 'emulator' : 'pc';
          setEditorMode(nextMode);
          if (nextMode === 'emulator') {
            applyEmulatorSelection(selectedEmulatorId);
          }
          setFocusIdx(nextMode === 'pc' ? 0 : 1);
          return;
        }

        if (action === 'back') {
          const active = document.activeElement as HTMLElement | null;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
            active.blur();
            soundEngine.playBack();
            return;
          }
          onClose();
          return;
        }

        const focusables = getFocusables();
        if (focusables.length === 0) return;

        const curIdx = Math.max(0, Math.min(focusIdx, focusables.length - 1));
        const curEl = focusables[curIdx];

        if (action === 'confirm') {
          if (curEl instanceof HTMLInputElement || curEl instanceof HTMLTextAreaElement) {
            soundEngine.playSelect();
            curEl.focus();
            curEl.select();
          } else {
            soundEngine.playSelect();
            curEl?.click();
          }
          return;
        }

        if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
          // Blur any focused text field when navigating with controller so focus ring leads clearly
          const active = document.activeElement as HTMLElement | null;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
            active.blur();
          }

          const curRect = curEl.getBoundingClientRect();
          const curCx = curRect.left + curRect.width / 2;
          const curCy = curRect.top + curRect.height / 2;

          let nextIdx = -1;

          if (action === 'left' || action === 'right') {
            // Prefer elements on the same horizontal row first
            let bestDist = Infinity;
            for (let i = 0; i < focusables.length; i++) {
              if (i === curIdx) continue;
              const r = focusables[i].getBoundingClientRect();
              const cy = r.top + r.height / 2;
              if (Math.abs(cy - curCy) > 36) continue;
              const dx = r.left + r.width / 2 - curCx;
              if (action === 'right' && dx > 12 && dx < bestDist) {
                bestDist = dx;
                nextIdx = i;
              } else if (action === 'left' && dx < -12 && -dx < bestDist) {
                bestDist = -dx;
                nextIdx = i;
              }
            }
            if (nextIdx < 0) {
              nextIdx =
                action === 'right'
                  ? (curIdx + 1) % focusables.length
                  : (curIdx - 1 + focusables.length) % focusables.length;
            }
          } else {
            // Spatial vertical movement: find nearest row strictly above/below with closest horizontal alignment
            let bestScore = Infinity;
            for (let i = 0; i < focusables.length; i++) {
              if (i === curIdx) continue;
              const r = focusables[i].getBoundingClientRect();
              const cx = r.left + r.width / 2;
              const cy = r.top + r.height / 2;
              const dy = cy - curCy;
              if (action === 'down' && dy > 22) {
                const score = dy * 2.2 + Math.abs(cx - curCx);
                if (score < bestScore) {
                  bestScore = score;
                  nextIdx = i;
                }
              } else if (action === 'up' && dy < -22) {
                const score = -dy * 2.2 + Math.abs(cx - curCx);
                if (score < bestScore) {
                  bestScore = score;
                  nextIdx = i;
                }
              }
            }
            if (nextIdx < 0) {
              nextIdx = action === 'down' ? 0 : focusables.length - 1;
            }
          }

          if (nextIdx >= 0 && nextIdx !== curIdx) {
            soundEngine.playNavigate();
            setFocusIdx(nextIdx);
          }
        }
      },
    }),
    [editorMode, selectedEmulatorId, focusIdx, getFocusables, onClose]
  );

  const runAutoLookup = async (
    queryTitle: string,
    exePathForHints?: string,
    updateTitleFromOnline = true
  ) => {
    const cleanQ = cleanGameTitle(queryTitle);
    if (!cleanQ) return;
    setError(null);
    setArtStatus(null);
    setFetchingArt(true);
    try {
      const res = await window.consoleApi.fetchArtworkForTitle(
        cleanQ,
        game?.source === 'steam' ? game.externalId : undefined,
        exePathForHints || executablePath
      );
      if (updateTitleFromOnline && res.matchedTitle) {
        setTitle(res.matchedTitle);
      }
      if (res.coverImage) setCoverImage(res.coverImage);
      if (res.heroImage) setHeroImage(res.heroImage);
      if (res.description) setDescription(res.description);
      if (res.developer) setDeveloper(res.developer);
      if (res.genre) setGenre(res.genre);

      if (res.coverImage || res.heroImage || res.description) {
        const fetchedParts = [
          res.coverImage ? 'cover' : null,
          res.heroImage ? 'wallpaper' : null,
          res.description ? 'description' : null,
        ]
          .filter(Boolean)
          .join(', ');
        setArtStatus(
          `Fetched ${fetchedParts}${res.matchedTitle ? ` for "${res.matchedTitle}"` : ''}${
            res.source ? ` (${res.source})` : ''
          }.`
        );
      } else {
        setArtStatus('No exact match found online — you can enter details or upload local images below.');
      }
    } catch {
      setArtStatus('Offline or lookup failed — using cleaned local name.');
    } finally {
      setFetchingArt(false);
    }
  };

  const handleBrowseExe = async () => {
    const picked = await window.consoleApi.pickExecutable();
    if (picked) {
      setExecutablePath(picked);
      const idx = Math.max(picked.lastIndexOf('\\'), picked.lastIndexOf('/'));
      if (!workingDir.trim() && idx > 0) {
        setWorkingDir(picked.slice(0, idx));
      }

      const rawBase = picked.split(/[\\/]/).pop() || '';
      const cleanedFromFile = cleanGameTitle(rawBase);
      const folderTitle = extractTitleFromPath(picked);
      // Prefer descriptive parent folder if the .exe is short/cryptic (e.g., LOP.exe -> Lies of P)
      const bestLocalTitle =
        cleanedFromFile.length <= 5 && folderTitle && folderTitle.length > cleanedFromFile.length
          ? folderTitle
          : cleanedFromFile;

      if (!title.trim() || !isEditing) {
        setTitle(bestLocalTitle);
        // Automatically resolve official game name, cover, hero & description from the internet!
        void runAutoLookup(bestLocalTitle, picked, true);
      }
    }
  };

  const handleBrowseWorkingDir = async () => {
    const picked = await window.consoleApi.pickFolder();
    if (picked) setWorkingDir(picked);
  };

  const handlePickImage = async (kind: 'cover' | 'hero') => {
    const res = await window.consoleApi.pickAndImportImage(kind);
    if (res) {
      if (kind === 'cover') setCoverImage(res.url);
      else setHeroImage(res.url);
    }
  };

  const handleAutoDownloadArtwork = async () => {
    if (!title.trim()) {
      setError('Enter the game title first so artwork can be searched online.');
      return;
    }
    const cleaned = cleanGameTitle(title);
    setTitle(cleaned);
    await runAutoLookup(cleaned, executablePath, true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter a game title.');
      return;
    }
    if (!executablePath.trim()) {
      setError('Please choose an executable (.exe) or launch URI.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const saved = await window.consoleApi.saveGame({
        id: game?.id,
        title: title.trim(),
        description: description.trim(),
        developer: developer.trim(),
        genre: genre.trim(),
        source,
        executablePath: executablePath.trim(),
        launchArgs: launchArgs.trim(),
        workingDir: workingDir.trim() || undefined,
        coverImage: coverImage || undefined,
        heroImage: heroImage || undefined,
        isCustomEdited: true,
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save game.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!game) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    await window.consoleApi.deleteGame(game.id);
    onDeleted?.(game.id);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.2 }}
        className="console-glass w-full max-w-4xl max-h-[90vh] rounded-3xl shadow-console-glass flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-7 py-5 border-b border-white/10">
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight">
              {isEditing ? `${t.editGameHeading} — ${game?.title}` : t.addGameHeading}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">{t.editorSub}</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-3 text-xs text-slate-400">
              <ButtonPrompt action="confirm" brand={brand} label={t.promptSelect} />
              <ButtonPrompt action="back" brand={brand} label={t.promptClose} />
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form
          ref={modalBodyRef}
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto console-scroll px-7 py-6 space-y-6"
        >
          {error && (
            <div className="px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Mode Switcher: Standard PC Game vs Automatic Emulator / ROM Game */}
          <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-black/35 border border-white/10 w-fit">
            <button
              type="button"
              onClick={() => setEditorMode('pc')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                editorMode === 'pc'
                  ? 'bg-white text-[#070a12] shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Gamepad2 className="w-4 h-4" />
              PC Game / Shortcut
            </button>
            <button
              type="button"
              onClick={() => {
                setEditorMode('emulator');
                applyEmulatorSelection(selectedEmulatorId);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                editorMode === 'emulator'
                  ? 'bg-sky-500 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Cpu className="w-4 h-4" />
              Emulator / ROM Game (Auto-Args)
            </button>
          </div>

          {/* Automatic Emulator Setup Box */}
          {editorMode === 'emulator' && (
            <div className="p-5 rounded-2xl bg-sky-500/[0.07] border border-sky-400/25 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-sky-200 uppercase tracking-wider">
                  1. Pick Emulator (Launch Flags & Quotes Added Automatically)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {EMULATOR_PRESETS.map((preset) => {
                    const active = selectedEmulatorId === preset.id;
                    const hasExe = Boolean(detectedEmulators[preset.id]);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyEmulatorSelection(preset.id)}
                        className={`px-3 py-2.5 rounded-xl border text-left transition ${
                          active
                            ? 'bg-sky-500/25 border-sky-400 text-white shadow'
                            : 'bg-black/30 border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold truncate">{preset.name}</span>
                          {hasExe && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">
                          {preset.platform}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-200">
                    2. Browse Game ROM ({getEmulatorPreset(selectedEmulatorId).romExtensions.slice(0, 4).map((e) => `.${e}`).join(', ')}…)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={romPath}
                      onChange={(e) => {
                        setRomPath(e.target.value);
                        if (e.target.value.trim()) {
                          setLaunchArgs(getEmulatorPreset(selectedEmulatorId).buildArgs(e.target.value.trim()));
                        }
                      }}
                      placeholder="Select your game ROM file…"
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => void handleBrowseRom()}
                      className="px-4 py-2.5 rounded-xl bg-white text-[#070a12] font-bold text-xs inline-flex items-center gap-1.5 hover:scale-[1.02] transition shrink-0"
                    >
                      <FolderOpen className="w-4 h-4" />
                      Browse Game
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-200">
                    Emulator Executable {detectedEmulators[selectedEmulatorId] ? '(Auto-Detected ✓)' : '(Pick Once)'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={executablePath}
                      onChange={(e) => setExecutablePath(e.target.value)}
                      placeholder={`Locate ${getEmulatorPreset(selectedEmulatorId).name} .exe`}
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => void handleBrowseEmulatorExe()}
                      className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition shrink-0"
                    >
                      <FolderOpen className="w-4 h-4 text-sky-300" />
                      Browse .exe
                    </button>
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-sky-200/85 font-mono bg-black/35 px-3.5 py-2 rounded-xl border border-white/10 truncate">
                Auto command: {getEmulatorPreset(selectedEmulatorId).name} {launchArgs || getEmulatorPreset(selectedEmulatorId).argPreview}
              </div>
            </div>
          )}

          {/* Core Title Row + Auto-Download Cover CTA */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">{t.gameTitleLabel}</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Elden Ring, Cyberpunk 2077"
                  className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => void handleAutoDownloadArtwork()}
                  disabled={fetchingArt}
                  className="px-3.5 py-2.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 transition shrink-0 disabled:opacity-50"
                  title={t.downloadCoversDescSub}
                >
                  {fetchingArt ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudDownload className="w-4 h-4" />
                  )}
                  <span>{fetchingArt ? t.fetching : t.autoFetchInfo}</span>
                </button>
              </div>
              {artStatus && <p className="text-[11px] text-sky-300/90 pt-0.5">{artStatus}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">{t.developerLabel}</label>
                <input
                  type="text"
                  value={developer}
                  onChange={(e) => setDeveloper(e.target.value)}
                  placeholder="e.g., FromSoftware"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">{t.genreLabel}</label>
                <input
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="Action RPG"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
            </div>
          </div>

          {/* Artwork Uploads */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                {t.coverPosterLabel}
              </label>
              <div className="relative h-52 rounded-2xl overflow-hidden bg-white/[0.04] border border-dashed border-white/20 flex flex-col items-center justify-center group">
                {coverImage ? (
                  <>
                    <img
                      src={coverImage}
                      alt="Cover preview"
                      className="w-full h-full object-cover"
                    />
                    <div data-art-overlay className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePickImage('cover')}
                        className="px-3 py-1.5 rounded-full bg-white text-black text-xs font-semibold"
                      >
                        {t.replace}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCoverImage('')}
                        className="px-3 py-1.5 rounded-full bg-rose-500/80 text-white text-xs font-semibold"
                      >
                        {t.clear}
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePickImage('cover')}
                    className="flex flex-col items-center gap-2 text-slate-400 hover:text-white transition p-4 text-center"
                  >
                    <Upload className="w-6 h-6 text-sky-400" />
                    <span className="text-xs font-medium">{t.uploadCoverArt}</span>
                    <span className="text-[10px] text-slate-500">PNG / JPG / WEBP (3:4)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="md:col-span-2 space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                {t.heroWallpaperLabel}
              </label>
              <div className="relative h-52 rounded-2xl overflow-hidden bg-white/[0.04] border border-dashed border-white/20 flex flex-col items-center justify-center group">
                {heroImage ? (
                  <>
                    <img
                      src={heroImage}
                      alt="Hero preview"
                      className="w-full h-full object-cover"
                    />
                    <div data-art-overlay className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePickImage('hero')}
                        className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-semibold"
                      >
                        {t.replace}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroImage('')}
                        className="px-3 py-1.5 rounded-full bg-rose-500/80 text-white text-xs font-semibold"
                      >
                        {t.clear}
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePickImage('hero')}
                    className="flex flex-col items-center gap-2 text-slate-400 hover:text-white transition p-4 text-center"
                  >
                    <ImageIcon className="w-7 h-7 text-sky-400" />
                    <span className="text-xs font-medium">{t.uploadHeroArt}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">{t.descriptionLabel}</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="…"
              className="w-full px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400 resize-none"
            />
          </div>

          {/* Executable & Emulator Launch Config */}
          <div className="space-y-4 pt-2 border-t border-white/10">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">{t.executableLabel}</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={executablePath}
                  onChange={(e) => setExecutablePath(e.target.value)}
                  placeholder='C:\Games\MyGame\game.exe or steam://rungameid/1245620'
                  className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseExe()}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-2 transition shrink-0"
                >
                  <FolderOpen className="w-4 h-4 text-sky-300" />
                  {t.browseExe}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-sky-400" />
                  {t.launchArgsLabel}
                </label>
                <input
                  type="text"
                  value={launchArgs}
                  onChange={(e) => setLaunchArgs(e.target.value)}
                  placeholder='e.g., -fullscreen "D:\ROMs\Game.nsp"'
                  className="w-full px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">{t.workingDirLabel}</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={workingDir}
                    onChange={(e) => setWorkingDir(e.target.value)}
                    placeholder="Auto"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowseWorkingDir()}
                    className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs text-white transition"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <label className="text-xs font-medium text-slate-400">{t.sourceTagLabel}</label>
              {(['manual', 'steam', 'epic', 'gog', 'xbox', 'local'] as GameSource[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSource(s)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wide transition ${
                    source === s
                      ? 'bg-sky-500/25 border border-sky-400/50 text-sky-200'
                      : 'bg-white/5 border border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between pt-4 border-t border-white/10">
            <div>
              {isEditing && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold transition ${
                    confirmDelete
                      ? 'bg-rose-600 text-white'
                      : 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25'
                  }`}
                >
                  <Trash2 className="w-4 h-4" />
                  {confirmDelete ? t.confirmRemove : t.removeFromLibrary}
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-sm font-medium text-slate-200 transition"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-7 py-2.5 rounded-full bg-white text-[#070a12] font-bold text-sm hover:scale-[1.02] active:scale-[0.99] transition disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving ? t.saving : isEditing ? t.saveChanges : t.addToLibrary}
              </button>
            </div>
          </div>
        </form>
      </motion.div>
    </div>
  );
});

GameEditorModal.displayName = 'GameEditorModal';
