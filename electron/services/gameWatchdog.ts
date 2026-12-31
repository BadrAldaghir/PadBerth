import { app } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface WatchdogLaunchSpec {
  gameId: string;
  gameTitle: string;
  pid?: number;
  hwnd?: number;
  processNames: string[];
  startedAtMs: number;
  restoreAfterExit: boolean;
  displayBounds?: { x: number; y: number; width: number; height: number };
}

function getCurtainExePath(): string | null {
  const candidates = [
    path.join(process.resourcesPath, 'ConsoleCurtain.exe'),
    path.join(__dirname, 'ConsoleCurtain.exe'),
    path.join(app.getAppPath(), 'dist-electron', 'ConsoleCurtain.exe'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * Signals any active ConsoleCurtain.exe fullscreen transition overlay to close smoothly
 * once PadBerth's main window has painted its first fullscreen frame.
 */
export function signalCurtainClose(): void {
  if (process.platform !== 'win32') return;
  const curtainExe = getCurtainExePath();
  if (!curtainExe) return;
  try {
    const child = spawn(curtainExe, ['--signal-close'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {
    // Ignore if no curtain is running
  }
}

/**
 * Forces Win32 foreground activation & Chromium render-widget focus onto PadBerth's HWND
 * so controller and keyboard input work immediately with zero mouse click required.
 */
export function forceFocusWindowNative(hwnd: bigint): void {
  if (process.platform !== 'win32' || hwnd <= 0n) return;
  const curtainExe = getCurtainExePath();
  if (!curtainExe) return;
  try {
    const child = spawn(curtainExe, [`--focus-hwnd=${hwnd.toString()}`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {
    // Ignore if unavailable
  }
}

/**
 * Spawns the tiny native Win32 ConsoleCurtain.exe (~6 MB RAM, 0% CPU) which monitors
 * the running game's HWND & processes at 75ms granularity while Console Mode completely
 * exits (0 MB Electron RAM!). The instant the game window closes, ConsoleCurtain.exe
 * immediately covers the screen with a sleek dark transition curtain so the Windows
 * desktop NEVER flashes, and relaunches Console Mode behind it.
 */
export function spawnGameExitWatchdog(spec: WatchdogLaunchSpec): boolean {
  if (process.platform !== 'win32') return false;

  const curtainExe = getCurtainExePath();
  if (!curtainExe) {
    console.warn('[GameWatchdog] ConsoleCurtain.exe not found.');
    return false;
  }

  try {
    const normalizedNames = [
      ...new Set(
        spec.processNames
          .map((n) => n.trim().toLowerCase().replace(/\.exe$/i, ''))
          .filter(Boolean)
      ),
    ];

    const args: string[] = [
      `--pid=${spec.pid && spec.pid > 0 ? spec.pid : 0}`,
      `--hwnd=${spec.hwnd && spec.hwnd > 0 ? spec.hwnd : 0}`,
      `--names=${normalizedNames.join(',')}`,
      `--relaunch-exe=${process.execPath}`,
      `--game-id=${spec.gameId}`,
      `--game-title=${spec.gameTitle}`,
      `--restore=${spec.restoreAfterExit ? '1' : '0'}`,
    ];

    if (!app.isPackaged) {
      args.push(`--relaunch-app=${app.getAppPath()}`);
    }

    if (spec.displayBounds) {
      args.push(
        `--bx=${Math.round(spec.displayBounds.x)}`,
        `--by=${Math.round(spec.displayBounds.y)}`,
        `--bw=${Math.round(spec.displayBounds.width)}`,
        `--bh=${Math.round(spec.displayBounds.height)}`
      );
    }

    const child = spawn(curtainExe, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return true;
  } catch (err) {
    console.error('[GameWatchdog] Failed spawning ConsoleCurtain.exe:', err);
    return false;
  }
}
