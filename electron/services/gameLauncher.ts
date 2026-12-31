import { shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GameEntry, LaunchResult } from '../../shared/types';
import { db } from './database';

const execFileAsync = promisify(execFile);

const IGNORED_MONITOR_EXES = [
  /unins/i,
  /setup/i,
  /install/i,
  /redist/i,
  /vcredist/i,
  /dxwebsetup/i,
  /dxsetup/i,
  /quicksfv/i,
  /crash/i,
  /report/i,
  /updater/i,
  /prereq/i,
  /dotnet/i,
  /webhelper/i,
  /cefprocess/i,
  /easyanticheat_eos_setup/i,
];

/**
 * Collects candidate process names (without .exe) for a game, including both the
 * launched executable and any real game binaries inside its install directory
 * (handles Unreal/Unity bootstrappers like LOP.exe -> LOP-Win64-Shipping.exe,
 * and works even when the game runs elevated/Admin where .Path is Access Denied!).
 */
function collectGameProcessNames(exePath: string, watchDir?: string): string[] {
  const names = new Set<string>();
  if (exePath && exePath.toLowerCase().endsWith('.exe')) {
    names.add(path.basename(exePath, path.extname(exePath)).toLowerCase());
  }

  if (watchDir && fs.existsSync(watchDir)) {
    const walk = (dir: string, depth: number) => {
      if (depth > 3) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (/^_?(redist|commonredist|directx|dotnet|support|crash|logs|cache|__installer|soundtrack)/i.test(entry.name)) {
            continue;
          }
          walk(path.join(dir, entry.name), depth + 1);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
          if (IGNORED_MONITOR_EXES.some((re) => re.test(entry.name))) continue;
          names.add(path.basename(entry.name, path.extname(entry.name)).toLowerCase());
        }
      }
    };
    walk(watchDir, 0);
  }

  return [...names].slice(0, 25);
}

/**
 * Resolves a Windows .lnk shortcut to its real executable path, arguments, and working directory
 * using Electron's native IShellLink reader.
 */
function resolveShortcutIfNeeded(
  rawPath: string,
  rawArgs: string,
  rawWorkingDir?: string
): {
  launchFile: string;
  resolvedExe: string;
  launchArgs: string;
  workingDir: string;
  isShortcut: boolean;
} {
  const trimmed = rawPath.trim();
  const isLnk = trimmed.toLowerCase().endsWith('.lnk');

  if (isLnk && process.platform === 'win32') {
    try {
      const link = shell.readShortcutLink(trimmed);
      const targetExe = link.target && fs.existsSync(link.target) ? link.target : trimmed;
      const cwd =
        (link.cwd && fs.existsSync(link.cwd) ? link.cwd : undefined) ||
        (targetExe !== trimmed ? path.dirname(targetExe) : undefined) ||
        (rawWorkingDir && fs.existsSync(rawWorkingDir) ? rawWorkingDir : path.dirname(trimmed));
      const args = rawArgs.trim() || link.args?.trim() || '';

      return {
        // Launch the original .lnk via ShellExecute if no custom args override it,
        // so Windows preserves any "Run as Administrator" flag stored inside the shortcut!
        launchFile: !rawArgs.trim() ? trimmed : targetExe,
        resolvedExe: targetExe,
        launchArgs: !rawArgs.trim() ? '' : args,
        workingDir: cwd,
        isShortcut: true,
      };
    } catch {
      // Fallback: launch the .lnk directly via ShellExecute
      return {
        launchFile: trimmed,
        resolvedExe: trimmed,
        launchArgs: rawArgs.trim(),
        workingDir:
          rawWorkingDir && fs.existsSync(rawWorkingDir) ? rawWorkingDir : path.dirname(trimmed),
        isShortcut: true,
      };
    }
  }

  const cwd =
    rawWorkingDir && fs.existsSync(rawWorkingDir) ? rawWorkingDir : path.dirname(trimmed);
  return {
    launchFile: trimmed,
    resolvedExe: trimmed,
    launchArgs: rawArgs.trim(),
    workingDir: cwd,
    isShortcut: false,
  };
}

/**
 * Launches a Windows game executable, .lnk shortcut, .bat, or .url using Windows ShellExecute
 * (PowerShell Start-Process). Unlike Node's CreateProcess-based spawn(), this natively supports:
 *   - UAC / "Run as Administrator" games (never fails with "spawn UNKNOWN" / error 740)
 *   - .lnk shortcuts and .url files
 *   - Correct WorkingDirectory & DLL search paths
 */
async function launchViaWindowsShell(opts: {
  filePath: string;
  workingDir: string;
  args: string;
}): Promise<{ ok: boolean; pid?: number; error?: string }> {
  const esc = (s: string) => s.replace(/'/g, "''");
  const fileEsc = esc(opts.filePath);
  const cwdEsc = esc(opts.workingDir);
  const argsEsc = esc(opts.args);

  const ps = `
$ErrorActionPreference = 'Stop'
try {
  $params = @{
    FilePath = '${fileEsc}'
    PassThru = $true
  }
  if (Test-Path '${cwdEsc}') {
    $params['WorkingDirectory'] = '${cwdEsc}'
  }
  if ('${argsEsc}'.Length -gt 0) {
    $params['ArgumentList'] = '${argsEsc}'
  }
  $proc = Start-Process @params
  if ($proc -and $proc.Id) {
    Write-Output "PID:$($proc.Id)"
  } else {
    Write-Output "OK"
  }
} catch {
  $msg = $_.Exception.Message
  Write-Output "ERR:$msg"
  exit 1
}
`;

  try {
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 25000, windowsHide: true }
    );
    const out = stdout.trim();
    if (out.startsWith('PID:')) {
      const pid = Number(out.slice(4).trim());
      return { ok: true, pid: Number.isFinite(pid) ? pid : undefined };
    }
    if (out.startsWith('ERR:')) {
      return { ok: false, error: out.slice(4).trim() };
    }
    return { ok: true };
  } catch (err) {
    // Final fallback: Electron's native shell.openPath (direct Win32 ShellExecuteW)
    if (!opts.args) {
      const openErr = await shell.openPath(opts.filePath);
      if (!openErr) {
        return { ok: true };
      }
      return { ok: false, error: openErr };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

/**
 * Checks whether ANY matching game process is currently alive and/or has a visible window.
 * Matches by PID, by ProcessName (works even for Admin/elevated/EAC games where .Path is denied!),
 * OR by install directory path.
 */
async function probeGameProcesses(opts: {
  pid?: number;
  processNames: string[];
  watchDir?: string;
}): Promise<{ hasProcess: boolean; hasWindow: boolean; hwnd?: number }> {
  if (process.platform !== 'win32') {
    return { hasProcess: true, hasWindow: true };
  }

  try {
    const namesLiteral = opts.processNames
      .map((n) => `'${n.replace(/'/g, "''")}'`)
      .join(',');
    const dirEsc = (opts.watchDir || '').replace(/'/g, "''").replace(/\\+$/, '');
    const pidCheck = opts.pid ? `($_.Id -eq ${opts.pid})` : '$false';
    const nameCheck = opts.processNames.length > 0 ? `($targetNames -contains $_.ProcessName.ToLowerInvariant())` : '$false';
    const dirCheck = dirEsc
      ? `($_.Path -and $_.Path.StartsWith('${dirEsc}', [System.StringComparison]::OrdinalIgnoreCase))`
      : '$false';

    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$targetNames = @(${namesLiteral})
$procs = Get-Process | Where-Object { ${pidCheck} -or ${nameCheck} -or ${dirCheck} }
if (-not $procs) {
  '{"hasProcess":false,"hasWindow":false}'
} else {
  $win = $procs | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowHandle.ToInt64() -ne 0 } | Select-Object -First 1
  if ($win) {
    $h = $win.MainWindowHandle.ToInt64()
    "{""hasProcess"":true,""hasWindow"":true,""hwnd"":$h}"
  } else {
    '{"hasProcess":true,"hasWindow":false}'
  }
}
`;
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 3500, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return { hasProcess: false, hasWindow: false };
    return JSON.parse(trimmed) as { hasProcess: boolean; hasWindow: boolean; hwnd?: number };
  } catch {
    return { hasProcess: false, hasWindow: false };
  }
}

/**
 * Brings the game's native Win32 window to the foreground right before Console Mode hides.
 */
async function focusGameWindow(hwnd: number): Promise<void> {
  if (process.platform !== 'win32' || !hwnd) return;
  try {
    const ps = `
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinFocus { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); }' -ErrorAction SilentlyContinue
[WinFocus]::ShowWindow([IntPtr]${hwnd}, 9) | Out-Null
[WinFocus]::SetForegroundWindow([IntPtr]${hwnd}) | Out-Null
`;
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { timeout: 2000, windowsHide: true }
    );
  } catch {
    // Non-fatal
  }
}

export interface GameLifecycleHooks {
  /** Fired immediately when Play is clicked — Console Mode shows its in-app loading screen */
  onGameLaunching: (game: GameEntry) => void;
  /** Fired once the game's own window is visible on screen — includes process & HWND info for instant curtain handoff */
  onGameWindowReady: (
    game: GameEntry,
    info: { pid?: number; hwnd?: number; processNames: string[]; startedAtMs: number },
    afterHide?: () => void
  ) => void;
  /** Fired when the game process closes — Console Mode restores */
  onGameExited: (game: GameEntry, durationMinutes: number) => void;
}

class GameLauncher {
  private runningGame: GameEntry | null = null;
  private launchPhase: 'idle' | 'launching' | 'running' = 'idle';
  private pollTimer: NodeJS.Timeout | null = null;
  private startedAtMs = 0;

  getRunningGame(): {
    id: string | null;
    title: string | null;
    phase: 'idle' | 'launching' | 'running';
  } {
    return {
      id: this.runningGame?.id ?? null,
      title: this.runningGame?.title ?? null,
      phase: this.launchPhase,
    };
  }

  private clearTimers(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  cancelOverlayOnly(): void {
    if (this.launchPhase === 'launching') {
      this.launchPhase = 'idle';
      this.runningGame = null;
      this.clearTimers();
    }
  }

  private finishSession(game: GameEntry, hooks: GameLifecycleHooks): void {
    this.clearTimers();
    const elapsedMin = Math.max(0, Math.round((Date.now() - this.startedAtMs) / 60000));
    if (elapsedMin > 0) {
      db.addPlaytime(game.id, elapsedMin);
    }
    this.runningGame = null;
    this.launchPhase = 'idle';
    hooks.onGameExited(game, elapsedMin);
  }

  /**
   * Unified, resilient game lifecycle monitor:
   * 1. During 'launching': polls every 650ms for the game's visible window. As soon as the
   *    window appears (or after a safe 12s fallback if it's a launcher-wrapped game), focuses
   *    the game and hides Console Mode smoothly so the desktop never flashes.
   * 2. During 'running': checks every 2.5s until ALL matching game processes exit. Requires
   *    2 consecutive "not running" polls before restoring Console Mode so fast stub-to-game
   *    handoffs (e.g., LOP.exe -> LOP-Win64-Shipping.exe) never falsely return early!
   */
  private startLifecycleMonitor(
    game: GameEntry,
    opts: {
      pid?: number;
      processNames: string[];
      watchDir?: string;
    },
    hooks: GameLifecycleHooks
  ): void {
    this.clearTimers();

    const startMs = Date.now();
    const maxLaunchWaitMs = 12000;
    const startupGraceMs = 25000; // Wait up to 25s for slow/Epic/Steam/EAC games to appear
    let handedOff = false;
    let hasEverSeenProcess = false;
    let consecutiveMisses = 0;
    let busy = false;
    let tickCount = 0;

    const handoffToGame = async (hwnd?: number) => {
      if (handedOff) return;
      handedOff = true;
      if (!this.runningGame || this.runningGame.id !== game.id) return;

      // Give the game window ~200ms to render its first frame before Console Mode hides
      await new Promise((r) => setTimeout(r, 200));
      if (!this.runningGame || this.runningGame.id !== game.id) return;

      this.launchPhase = 'running';
      hooks.onGameWindowReady(
        game,
        {
          pid: opts.pid,
          hwnd,
          processNames: opts.processNames,
          startedAtMs: this.startedAtMs,
        },
        () => {
          if (hwnd) {
            void focusGameWindow(hwnd);
          }
        }
      );
    };

    this.pollTimer = setInterval(async () => {
      if (busy) return;
      if (!this.runningGame || this.runningGame.id !== game.id) {
        this.clearTimers();
        return;
      }

      tickCount++;
      // Once already running, only poll every 3rd tick (~2.1s) for ultra-low CPU during gameplay
      if (handedOff && tickCount % 3 !== 0) return;

      busy = true;
      try {
        const probe = await probeGameProcesses(opts);
        const elapsed = Date.now() - startMs;

        if (probe.hasProcess) {
          hasEverSeenProcess = true;
          consecutiveMisses = 0;

          if (!handedOff && probe.hasWindow) {
            await handoffToGame(probe.hwnd);
          } else if (!handedOff && elapsed >= maxLaunchWaitMs) {
            await handoffToGame();
          }
        } else {
          // No matching process seen on this tick
          if (!handedOff && elapsed >= maxLaunchWaitMs) {
            // For launcher-wrapped games (Epic/Steam), hand off cleanly instead of trapping the screen
            await handoffToGame();
          }

          if (hasEverSeenProcess) {
            consecutiveMisses++;
            // Require 3 consecutive misses (~6s) to ignore stub->child process restarts
            if (consecutiveMisses >= 3) {
              this.finishSession(game, hooks);
            }
          } else if (elapsed >= startupGraceMs) {
            // Never saw any process appear within 25s
            this.finishSession(game, hooks);
          }
        }
      } finally {
        busy = false;
      }
    }, 700);
  }

  async launch(gameId: string, hooks: GameLifecycleHooks): Promise<LaunchResult> {
    const game = db.getGameById(gameId);
    if (!game) {
      return { success: false, error: 'Game not found in library.' };
    }

    const rawTarget = game.executablePath.trim();
    if (!rawTarget) {
      return { success: false, error: 'No executable path or launch URI configured.' };
    }

    this.clearTimers();
    this.runningGame = game;
    this.launchPhase = 'launching';
    this.startedAtMs = Date.now();
    db.recordLaunch(game.id);

    const isProtocolUri = /^[a-z][a-z0-9+.-]*:\/\//i.test(rawTarget);
    const isShellApp = /^shell:/i.test(rawTarget);

    try {
      if (isProtocolUri) {
        hooks.onGameLaunching(game);
        await shell.openExternal(rawTarget);
        const processNames = collectGameProcessNames('', game.workingDir);
        this.startLifecycleMonitor(
          game,
          { processNames, watchDir: game.workingDir },
          hooks
        );
        return { success: true };
      }

      if (isShellApp) {
        hooks.onGameLaunching(game);
        spawn('explorer.exe', [rawTarget], { detached: true, stdio: 'ignore' }).unref();
        const processNames = collectGameProcessNames('', game.workingDir);
        this.startLifecycleMonitor(
          game,
          { processNames, watchDir: game.workingDir },
          hooks
        );
        return { success: true };
      }

      if (!fs.existsSync(rawTarget)) {
        this.runningGame = null;
        this.launchPhase = 'idle';
        return {
          success: false,
          error: `Executable or shortcut not found: ${rawTarget}`,
        };
      }

      // Resolve .lnk shortcuts cleanly so we know the real .exe and real install directory
      const resolved = resolveShortcutIfNeeded(rawTarget, game.launchArgs || '', game.workingDir);

      hooks.onGameLaunching(game);

      const launchRes = await launchViaWindowsShell({
        filePath: resolved.launchFile,
        workingDir: resolved.workingDir,
        args: resolved.launchArgs,
      });

      if (!launchRes.ok) {
        this.runningGame = null;
        this.launchPhase = 'idle';
        return {
          success: false,
          error: launchRes.error || `Windows failed to start ${path.basename(resolved.launchFile)}.`,
        };
      }

      const watchDir =
        resolved.resolvedExe && fs.existsSync(resolved.resolvedExe)
          ? path.dirname(resolved.resolvedExe)
          : resolved.workingDir;

      const processNames = collectGameProcessNames(resolved.resolvedExe, watchDir);

      this.startLifecycleMonitor(
        game,
        {
          pid: launchRes.pid,
          processNames,
          watchDir,
        },
        hooks
      );

      return { success: true, pid: launchRes.pid };
    } catch (err) {
      this.runningGame = null;
      this.launchPhase = 'idle';
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export const gameLauncher = new GameLauncher();
