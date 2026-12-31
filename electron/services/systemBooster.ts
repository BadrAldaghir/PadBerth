import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { BoostCleanupResult } from '../../shared/types';
import { db } from './database';

const execFileAsync = promisify(execFile);

/**
 * Safely closes non-essential desktop/background applications on Windows
 * (browsers, Office apps, media players, updaters, editors, etc.) to free
 * RAM and CPU for smoother gameplay, while strictly protecting Windows OS
 * processes, drivers, audio, Bluetooth/controllers, game stores, and Console Mode.
 */
export async function runBackgroundAppBoost(): Promise<BoostCleanupResult> {
  if (process.platform !== 'win32') {
    return {
      closedCount: 0,
      freedMemoryMb: 0,
      closedApps: [],
      skippedReason: 'Background app boost is supported on Windows only.',
    };
  }

  const settings = db.getSettings();
  const selfPid = process.pid;
  const keepComms = settings.boostKeepCommunicationApps ? '1' : '0';

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$selfPid = ${selfPid}
$keepComms = ${keepComms} -eq 1

# Never touch Windows core, drivers, hardware services, game stores, controller utilities, or Console Mode itself
$protectedNames = @(
  'system','idle','registry','smss','csrss','wininit','winlogon','services','lsass','svchost',
  'explorer','dwm','sihost','ctfmon','audiodg','taskhostw','runtimebroker','fontdrvhost',
  'shellexperiencehost','startmenuexperiencehost','searchhost','searchindexer','textinputhost',
  'applicationframehost','dllhost','conhost','openconsole','spoolsv','msmpeng','nissrv',
  'securityhealthservice','securityhealthsystray','smartscreen','wudfhost','dashost','lsaiso',
  'padberth','console mode','consolecurtain','electron','powershell','pwsh','cmd','windowsterminal',
  'steam','steamservice','steamwebhelper','epicgameslauncher','epicwebhelper','galaxyclient',
  'xboxpcapp','gamingservices','gamingservicesnet','eadesktop','eabackgroundservice',
  'upc','ubisoftconnect','battle.net','riotclientservices','playnite.desktopapp','playnite.fullscreenapp',
  'ds4windows','dsx','hidhideclient','rtss','msiafterburner',
  'nvdisplay.container','nvcontainer','nvidia share','nvidia web helper','amdrsserv','radeonsoftware',
  'igfxem','igfxtray','igfxcuiservice','rtkauduservice64','ravcpl64','realtek','nahimicsvc64',
  'dolbydax2api','bthudtask','logioptionsplus_agent','lghub_agent','razercentralservice'
)

# Common heavy background/desktop apps safe to close for gaming performance
$heavyBackgroundTargets = @(
  'chrome','msedge','firefox','brave','opera','vivaldi','arc',
  'spotify','itunes','vlc','wmplayer','musicbee',
  'winword','excel','powerpnt','outlook','olk','onenote','msaccess','mspub',
  'code','devenv','idea64','pycharm64','webstorm64','studio64','cursor','sublime_text',
  'notion','obsidian','figma','photoshop','illustrator','afterfx','premiere','acrobat','acrord32',
  'ccxprocess','creative cloud','adobeipcbroker','adobedesktopservice',
  'onedrive','dropbox','googledrivesync','icloudservices','icloud','mega',
  'obs64','obs32','streamlabs obs','handbrake','blender',
  'wallpaper32','wallpaper64','rainmeter','translucenttb',
  'whatsapp','telegram','slack','zoom','skype','teams','ms-teams','viber','signal'
)

if ($keepComms) {
  $protectedNames += @('discord','discordptb','discordcanary','ts3client_win64','teamspeak','mumble')
} else {
  $heavyBackgroundTargets += @('discord','discordptb','discordcanary')
}

$winDir = [Environment]::GetFolderPath('Windows')
$allProcs = Get-Process
$closedNames = New-Object System.Collections.Generic.HashSet[string]
$closedCount = 0
$freedBytes = [int64]0

# Build set of our own ancestor/descendant PIDs so we never close ourselves
$myPids = New-Object System.Collections.Generic.HashSet[int]
[void]$myPids.Add($selfPid)
[void]$myPids.Add($PID)

foreach ($p in $allProcs) {
  if ($myPids.Contains($p.Id)) { continue }
  $lower = $p.ProcessName.ToLowerInvariant()
  if ($protectedNames -contains $lower) { continue }

  # Never touch processes located in C:\Windows
  $pPath = $null
  try { $pPath = $p.Path } catch {}
  if ($pPath -and $winDir -and $pPath.StartsWith($winDir, [System.StringComparison]::OrdinalIgnoreCase)) {
    continue
  }

  $isTarget = ($heavyBackgroundTargets -contains $lower)
  $hasVisibleGui = ($p.MainWindowHandle -ne [IntPtr]::Zero -and $p.MainWindowHandle.ToInt64() -ne 0 -and -not [string]::IsNullOrWhiteSpace($p.MainWindowTitle))

  if ($isTarget -or $hasVisibleGui) {
    $mem = [int64]0
    try { $mem = [int64]$p.WorkingSet64 } catch {}
    try {
      if ($hasVisibleGui) {
        $null = $p.CloseMainWindow()
      }
      Stop-Process -Id $p.Id -Force -ErrorAction Stop
      $closedCount++
      $freedBytes += $mem
      [void]$closedNames.Add($p.ProcessName)
    } catch {
      # Skip elevated/protected processes cleanly
    }
  }
}

$result = [PSCustomObject]@{
  closedCount = $closedCount
  freedMemoryMb = [int][Math]::Round($freedBytes / 1MB)
  closedApps = @($closedNames | Sort-Object | Select-Object -First 12)
}
$result | ConvertTo-Json -Compress
`;

  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 10000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { closedCount: 0, freedMemoryMb: 0, closedApps: [] };
    }
    const parsed = JSON.parse(trimmed) as {
      closedCount?: number;
      freedMemoryMb?: number;
      closedApps?: string[] | string;
    };
    const apps = Array.isArray(parsed.closedApps)
      ? parsed.closedApps
      : parsed.closedApps
        ? [parsed.closedApps]
        : [];
    return {
      closedCount: parsed.closedCount || 0,
      freedMemoryMb: parsed.freedMemoryMb || 0,
      closedApps: apps,
    };
  } catch (err) {
    console.error('[SystemBooster] Cleanup error:', err);
    return {
      closedCount: 0,
      freedMemoryMb: 0,
      closedApps: [],
      skippedReason: err instanceof Error ? err.message : String(err),
    };
  }
}
