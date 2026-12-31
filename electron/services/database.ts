import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AppSettings, DatabaseSchema, GameEntry } from '../../shared/types';
import { cleanGameTitle } from '../../shared/titleCleaner';

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  startWithWindows: false,
  startupBehavior: 'always-fullscreen',
  autoOpenOnHdmiConnect: true,
  autoConsoleOnHdmiOnly: false,
  treatAnyExternalAsConsole: false,
  restoreAfterGameExit: true,
  exitAppDuringGameplay: true,
  enableSoundEffects: true,
  sfxVolume: 0.45,
  enableAmbientMusic: true,
  musicVolume: 0.35,
  autoDownloadArtwork: true,
  closeBackgroundAppsOnStart: false,
  boostKeepCommunicationApps: true,
  globalShortcut: 'CommandOrControl+Alt+G',
  enableControllerWake: true,
  preferredDisplay: 'external-hdmi',
  customScanFolders: ['C:\\Games', 'D:\\Games', 'E:\\Games'],
  emulatorPaths: {},
  showSystemHud: true,
  hasCompletedInitialScan: false,
  ultraLowPowerTrayMode: true,
};

const SCHEMA_VERSION = 1;

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/[-_.:'’!?/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

class LocalDatabase {
  private dbPath: string = '';
  private backupPath: string = '';
  private data: DatabaseSchema = {
    version: SCHEMA_VERSION,
    games: [],
    settings: { ...DEFAULT_SETTINGS },
  };
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    const userDataDir = app.getPath('userData');
    fs.mkdirSync(userDataDir, { recursive: true });
    this.dbPath = path.join(userDataDir, 'console-library.json');
    this.backupPath = path.join(userDataDir, 'console-library.backup.json');
    this.load();
    this.initialized = true;
  }

  getDataDir(): string {
    return app.getPath('userData');
  }

  private load(): void {
    const tryParse = (filePath: string): DatabaseSchema | null => {
      if (!fs.existsSync(filePath)) return null;
      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        if (!parsed || typeof parsed !== 'object') return null;
        const mergedSettings: AppSettings = {
          ...DEFAULT_SETTINGS,
          ...(parsed.settings ?? {}),
        };
        // Keep startupBehavior and legacy autoConsoleOnHdmiOnly in sync
        if (!parsed.settings?.startupBehavior) {
          mergedSettings.startupBehavior = 'always-fullscreen';
          mergedSettings.autoConsoleOnHdmiOnly = false;
        } else {
          mergedSettings.autoConsoleOnHdmiOnly = mergedSettings.startupBehavior === 'hdmi-only';
        }
        return {
          version: SCHEMA_VERSION,
          games: Array.isArray(parsed.games) ? parsed.games : [],
          settings: mergedSettings,
        };
      } catch (err) {
        console.error(`[DB] Failed parsing ${filePath}:`, err);
        return null;
      }
    };

    const primary = tryParse(this.dbPath);
    if (primary) {
      this.data = primary;
      if (this.deduplicateLibrary()) {
        this.persist();
      }
      return;
    }

    const backup = tryParse(this.backupPath);
    if (backup) {
      console.warn('[DB] Recovered library from backup file.');
      this.data = backup;
      this.deduplicateLibrary();
      this.persist();
      return;
    }

    this.data = {
      version: SCHEMA_VERSION,
      games: [],
      settings: { ...DEFAULT_SETTINGS },
    };
    this.persist();
  }

  private persist(): void {
    const tmpPath = `${this.dbPath}.tmp`;
    const serialized = JSON.stringify(this.data, null, 2);
    try {
      if (fs.existsSync(this.dbPath)) {
        fs.copyFileSync(this.dbPath, this.backupPath);
      }
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      fs.renameSync(tmpPath, this.dbPath);
    } catch (err) {
      console.error('[DB] Atomic write failed, falling back to direct write:', err);
      fs.writeFileSync(this.dbPath, serialized, 'utf-8');
    }
  }

  getGames(): GameEntry[] {
    return [...this.data.games]
      .filter((g) => !g.hidden)
      .sort((a, b) => {
        // Recently played first, then most recently added, then alphabetical
        if (a.lastPlayed && b.lastPlayed) {
          return b.lastPlayed.localeCompare(a.lastPlayed);
        }
        if (a.lastPlayed) return -1;
        if (b.lastPlayed) return 1;
        return a.title.localeCompare(b.title);
      });
  }

  getAllGamesRaw(): GameEntry[] {
    return [...this.data.games];
  }

  getGameById(id: string): GameEntry | undefined {
    return this.data.games.find((g) => g.id === id);
  }

  /**
   * Removes any duplicate games sharing the same normalized title or executable path,
   * merging playtime and preserving artwork/custom metadata onto the best entry.
   */
  private deduplicateLibrary(): boolean {
    const byTitle = new Map<string, GameEntry>();
    const byExe = new Map<string, GameEntry>();
    const unique: GameEntry[] = [];
    let removedAny = false;

    for (const game of this.data.games) {
      const titleKey = normalizeTitleKey(game.title || '');
      const exeKey = (game.executablePath || '').trim().toLowerCase();

      const existing =
        (titleKey ? byTitle.get(titleKey) : undefined) ||
        (exeKey ? byExe.get(exeKey) : undefined);

      if (existing) {
        removedAny = true;
        // Merge useful data from duplicate into the kept entry
        existing.playtimeMinutes = Math.max(existing.playtimeMinutes || 0, game.playtimeMinutes || 0);
        if (!existing.coverImage && game.coverImage) existing.coverImage = game.coverImage;
        if (!existing.heroImage && game.heroImage) existing.heroImage = game.heroImage;
        if (!existing.lastPlayed && game.lastPlayed) existing.lastPlayed = game.lastPlayed;
        if (
          existing.executablePath.toLowerCase().endsWith('.lnk') &&
          !game.executablePath.toLowerCase().endsWith('.lnk')
        ) {
          existing.executablePath = game.executablePath;
          if (game.workingDir) existing.workingDir = game.workingDir;
        }
        continue;
      }

      unique.push(game);
      if (titleKey) byTitle.set(titleKey, game);
      if (exeKey) byExe.set(exeKey, game);
    }

    if (removedAny) {
      this.data.games = unique;
    }
    return removedAny;
  }

  upsertGame(
    input: Partial<GameEntry> & { title: string; executablePath: string },
    options?: { markCustomEdited?: boolean }
  ): GameEntry {
    const now = new Date().toISOString();
    // Automatically strip "- Shortcut", ".exe", ".lnk", etc. if left in title
    const cleanedTitle = cleanGameTitle(input.title);
    const inputTitleKey = normalizeTitleKey(cleanedTitle);
    const inputExeKey = input.executablePath.trim().toLowerCase();

    let existingIndex = input.id
      ? this.data.games.findIndex((g) => g.id === input.id)
      : -1;

    // Prevent adding a duplicate if a game with the same title or executable path already exists
    if (existingIndex < 0) {
      existingIndex = this.data.games.findIndex(
        (g) =>
          (inputTitleKey && normalizeTitleKey(g.title) === inputTitleKey) ||
          g.executablePath.trim().toLowerCase() === inputExeKey
      );
    }

    if (existingIndex >= 0) {
      const existing = this.data.games[existingIndex];
      const updated: GameEntry = {
        ...existing,
        ...input,
        id: existing.id,
        title: cleanedTitle,
        executablePath: input.executablePath.trim(),
        launchArgs: input.launchArgs ?? existing.launchArgs ?? '',
        description: input.description ?? existing.description ?? '',
        developer: input.developer ?? existing.developer ?? '',
        genre: input.genre ?? existing.genre ?? '',
        isCustomEdited:
          options?.markCustomEdited !== undefined
            ? options.markCustomEdited
            : input.isCustomEdited ?? true,
      };
      this.data.games[existingIndex] = updated;
      this.persist();
      return updated;
    }

    const newGame: GameEntry = {
      id: input.id || crypto.randomUUID(),
      title: cleanedTitle,
      description: input.description?.trim() || '',
      developer: input.developer?.trim() || '',
      genre: input.genre?.trim() || 'Game',
      source: input.source || 'manual',
      externalId: input.externalId,
      executablePath: input.executablePath.trim(),
      launchArgs: input.launchArgs?.trim() || '',
      workingDir: input.workingDir,
      coverImage: input.coverImage,
      heroImage: input.heroImage,
      playtimeMinutes: input.playtimeMinutes ?? 0,
      lastPlayed: input.lastPlayed,
      addedAt: input.addedAt || now,
      isCustomEdited: options?.markCustomEdited ?? input.isCustomEdited ?? input.source === 'manual',
      accentColor: input.accentColor,
    };

    this.data.games.push(newGame);
    this.persist();
    return newGame;
  }

  mergeScannedGames(scanned: Omit<GameEntry, 'id' | 'addedAt' | 'playtimeMinutes'>[]): {
    added: number;
    updated: number;
  } {
    let added = 0;
    let updated = 0;
    const now = new Date().toISOString();

    for (const candidate of scanned) {
      const normalizedExe = candidate.executablePath.trim().toLowerCase();
      const normalizedTitle = normalizeTitleKey(candidate.title);
      const existingIdx = this.data.games.findIndex(
        (g) =>
          (normalizedTitle && normalizeTitleKey(g.title) === normalizedTitle) ||
          (candidate.externalId &&
            g.externalId === candidate.externalId &&
            g.source === candidate.source) ||
          g.executablePath.trim().toLowerCase() === normalizedExe
      );

      if (existingIdx >= 0) {
        const existing = this.data.games[existingIdx];
        // Respect user edits: only fill missing metadata/images if user customized it
        if (existing.isCustomEdited) {
          let changed = false;
          if (!existing.coverImage && candidate.coverImage) {
            existing.coverImage = candidate.coverImage;
            changed = true;
          }
          if (!existing.heroImage && candidate.heroImage) {
            existing.heroImage = candidate.heroImage;
            changed = true;
          }
          if (changed) updated++;
        } else {
          this.data.games[existingIdx] = {
            ...existing,
            title: candidate.title || existing.title,
            description: candidate.description || existing.description,
            developer: candidate.developer || existing.developer,
            genre: candidate.genre || existing.genre,
            executablePath: candidate.executablePath || existing.executablePath,
            workingDir: candidate.workingDir || existing.workingDir,
            coverImage: candidate.coverImage || existing.coverImage,
            heroImage: candidate.heroImage || existing.heroImage,
            externalId: candidate.externalId || existing.externalId,
          };
          updated++;
        }
      } else {
        this.data.games.push({
          ...candidate,
          id: crypto.randomUUID(),
          addedAt: now,
          playtimeMinutes: 0,
          isCustomEdited: false,
        });
        added++;
      }
    }

    if (added > 0 || updated > 0) {
      this.persist();
    }
    return { added, updated };
  }

  deleteGame(id: string): boolean {
    const before = this.data.games.length;
    this.data.games = this.data.games.filter((g) => g.id !== id);
    if (this.data.games.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  recordLaunch(id: string): void {
    const game = this.data.games.find((g) => g.id === id);
    if (!game) return;
    game.lastPlayed = new Date().toISOString();
    this.persist();
  }

  addPlaytime(id: string, minutes: number): void {
    const game = this.data.games.find((g) => g.id === id);
    if (!game || minutes <= 0) return;
    game.playtimeMinutes = Math.round((game.playtimeMinutes || 0) + minutes);
    this.persist();
  }

  updateGameMetadataOnline(
    id: string,
    meta: {
      title?: string;
      coverImage?: string;
      heroImage?: string;
      description?: string;
      developer?: string;
      genre?: string;
    }
  ): GameEntry | null {
    const game = this.data.games.find((g) => g.id === id);
    if (!game) return null;
    let changed = false;

    const isGenericDesc =
      !game.description ||
      /^(installed via |drm-free game installed via |local pc game detected in |game shortcut detected in )/i.test(
        game.description.trim()
      );
    const isGenericDev =
      !game.developer ||
      /^(steam library|epic games library|gog library|local install|pc game)$/i.test(
        game.developer.trim()
      );
    const isGenericGenre = !game.genre || /^pc game$/i.test(game.genre.trim());
    const hasNoisyTitle =
      /\bshortcut\b|_|\.(exe|lnk)$/i.test(game.title) ||
      /^eurotruck emulator/i.test(game.title) ||
      game.title.trim().length <= 5;

    if (!game.coverImage && meta.coverImage) {
      game.coverImage = meta.coverImage;
      changed = true;
    }
    if (!game.heroImage && meta.heroImage) {
      game.heroImage = meta.heroImage;
      changed = true;
    }
    if (!game.isCustomEdited && hasNoisyTitle && meta.title) {
      game.title = meta.title;
      changed = true;
    }
    if (!game.isCustomEdited && isGenericDesc && meta.description) {
      game.description = meta.description;
      changed = true;
    }
    if (!game.isCustomEdited && isGenericDev && meta.developer) {
      game.developer = meta.developer;
      changed = true;
    }
    if (!game.isCustomEdited && isGenericGenre && meta.genre) {
      game.genre = meta.genre;
      changed = true;
    }
    if (changed) {
      this.deduplicateLibrary();
      this.persist();
    }
    return game;
  }

  getSettings(): AppSettings {
    return { ...this.data.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next: AppSettings = {
      ...this.data.settings,
      ...patch,
    };
    if ('startupBehavior' in patch && patch.startupBehavior) {
      next.autoConsoleOnHdmiOnly = patch.startupBehavior === 'hdmi-only';
    } else if ('autoConsoleOnHdmiOnly' in patch) {
      next.startupBehavior = patch.autoConsoleOnHdmiOnly ? 'hdmi-only' : 'always-fullscreen';
    }
    this.data.settings = next;
    this.persist();
    return { ...this.data.settings };
  }
}

export const db = new LocalDatabase();
