import { shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GameEntry, GameSource, ScanProgressResult } from '../../shared/types';
import { cleanGameTitle } from '../../shared/titleCleaner';
import { db } from './database';
import { mediaManager } from './mediaManager';

const execFileAsync = promisify(execFile);

type ScannedCandidate = Omit<GameEntry, 'id' | 'addedAt' | 'playtimeMinutes'>;

const IGNORED_STEAM_APPIDS = new Set([
  '228980', // Steamworks Common Redistributables
  '250820', // SteamVR
  '1070560', // Steam Linux Runtime
  '1391110', // Steam Linux Runtime - Soldier
  '1628350', // Steam Linux Runtime - Sniper
  '1493710', // Proton Experimental
]);

const IGNORED_EXE_PATTERNS = [
  /unins\d*/i,
  /uninstall/i,
  /(^|[-_.\s])(setup|installer|install)([-_.\s.]|$)/i,
  /redist/i,
  /vc_?redist/i,
  /dxwebsetup/i,
  /dxsetup/i,
  /oalinst/i,
  /physx/i,
  /quicksfv/i,
  /\bsfv\b/i,
  /\bmd5\b/i,
  /verify/i,
  /checksum/i,
  /crash(handler|report|pad|dump|sender)/i,
  /unitycrash/i,
  /updater/i,
  /launcherhelper/i,
  /prereq/i,
  /benchmark/i,
  /config(urator|tool)?\.exe$/i,
  /settings\.exe$/i,
  /easyanticheat/i,
  /eaanticheat/i,
  /battleye/i,
  /cefprocess/i,
  /webhelper/i,
  /zfgamebrowser/i,
  /bonuscontent/i,
  /activationui/i,
  /touchup/i,
  /cleanup/i,
  /ffmpeg/i,
  /7za?\.exe$/i,
  /dotnet/i,
  /bluestacks/i,
  /-cli\.exe$/i,
  /-room\.exe$/i,
];

const IGNORED_DIR_REGEX =
  /^_?(redist|commonredist|directx|dotnet|support|crash|crashreport|logs|cache|engine|__installer|installer|prerequisites|vcredist|extras|bonus|soundtrack|artbook|manuals?|saved|config|shaders|movies|audio|localization|monobleedingedge|node_modules|\.git|\$recycle\.bin|system volume information|shader\s*cache|prod\.keys)$/i;

const GAME_COMPANION_DIR_REGEX =
  /^(_?data|content|binaries|bin|engine|assets|movies|audio|localization|monobleedingedge|plugins|mods|resources|pak|paks|x64|win64|win_x64)$/i;

const GAME_COMPANION_FILE_EXTS = new Set([
  '.dll',
  '.pak',
  '.pck',
  '.wad',
  '.rpf',
  '.vpk',
  '.upk',
  '.uasset',
  '.bdt',
  '.bhd',
  '.unity3d',
  '.assets',
  '.resS',
]);

function cleanDetectedTitle(rawName: string, fallbackExePath?: string): string {
  const genericNames = /^(publish|bin|binaries|win64|win_x64|x64|x86|release|debug|build|game|app|client)$/i;
  let base = rawName;
  if (genericNames.test(rawName.trim()) && fallbackExePath) {
    base = path.basename(fallbackExePath, path.extname(fallbackExePath));
  }
  return cleanGameTitle(base);
}

/**
 * Classifies a directory entry safely on Windows — handles OneDrive Files On-Demand
 * cloud reparse points & NTFS symlinks where Dirent.isFile() returns false even for normal files!
 */
function classifyEntry(dir: string, entry: fs.Dirent): 'file' | 'dir' | 'other' {
  if (entry.isDirectory()) return 'dir';
  if (entry.isFile()) return 'file';
  if (entry.isSymbolicLink()) {
    try {
      const st = fs.statSync(path.join(dir, entry.name));
      if (st.isDirectory()) return 'dir';
      if (st.isFile()) return 'file';
    } catch {
      // Cloud/reparse .lnk files can still be valid files even if stat follows a broken link
      if (/\.(lnk|url|exe)$/i.test(entry.name)) return 'file';
    }
  }
  return 'other';
}

const ACCENT_PALETTE = [
  '#38bdf8',
  '#818cf8',
  '#60a5fa',
  '#a78bfa',
  '#34d399',
  '#f472b6',
  '#fb923c',
  '#22d3ee',
];

function pickAccentColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ACCENT_PALETTE[hash % ACCENT_PALETTE.length];
}

async function queryRegistryValue(keyPath: string, valueName: string): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', keyPath, '/v', valueName],
      { timeout: 3000, windowsHide: true }
    );
    const lines = stdout.split(/\r?\n/);
    for (const line of lines) {
      if (line.toLowerCase().includes(valueName.toLowerCase())) {
        const match = line.match(/REG_\w+\s+(.+)$/);
        if (match && match[1]) {
          return match[1].trim();
        }
      }
    }
  } catch {
    // Registry key missing
  }
  return null;
}

/**
 * Simple key-value parser for Valve VDF / ACF text files.
 */
function extractVdfKeyValues(content: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const regex = /"([^"]+)"\s+"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2].replace(/\\\\/g, '\\');
    const arr = map.get(key) || [];
    arr.push(val);
    map.set(key, arr);
  }
  return map;
}

function findSteamArtwork(
  steamRoot: string,
  appId: string
): { coverImage?: string; heroImage?: string } {
  const cacheDir = path.join(steamRoot, 'appcache', 'librarycache');
  if (!fs.existsSync(cacheDir)) return {};

  const coverCandidates = [
    path.join(cacheDir, `${appId}_library_600x900.jpg`),
    path.join(cacheDir, `${appId}_library_600x900.png`),
    path.join(cacheDir, appId, 'library_600x900.jpg'),
    path.join(cacheDir, appId, 'library_capsule.jpg'),
    path.join(cacheDir, `${appId}_library_capsule.jpg`),
    path.join(cacheDir, `${appId}_header.jpg`),
    path.join(cacheDir, appId, 'header.jpg'),
  ];

  const heroCandidates = [
    path.join(cacheDir, `${appId}_library_hero.jpg`),
    path.join(cacheDir, `${appId}_library_hero.png`),
    path.join(cacheDir, appId, 'library_hero.jpg'),
    path.join(cacheDir, `${appId}_page_bg_raw.jpg`),
    path.join(cacheDir, `${appId}_header.jpg`),
    path.join(cacheDir, appId, 'header.jpg'),
  ];

  let coverImage: string | undefined;
  let heroImage: string | undefined;

  for (const candidate of coverCandidates) {
    if (fs.existsSync(candidate)) {
      const imported = mediaManager.importImage(candidate, 'cover');
      if (imported) {
        coverImage = imported.url;
        break;
      }
    }
  }

  for (const candidate of heroCandidates) {
    if (fs.existsSync(candidate)) {
      const imported = mediaManager.importImage(candidate, 'hero');
      if (imported) {
        heroImage = imported.url;
        break;
      }
    }
  }

  return { coverImage, heroImage };
}

async function scanSteamGames(errors: string[]): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  try {
    const candidateRoots = new Set<string>();

    const regPaths = [
      await queryRegistryValue('HKCU\\Software\\Valve\\Steam', 'SteamPath'),
      await queryRegistryValue('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'),
      await queryRegistryValue('HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'),
    ];

    for (const p of regPaths) {
      if (p && fs.existsSync(p)) candidateRoots.add(path.normalize(p));
    }

    for (const fallback of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam', 'D:\\Steam']) {
      if (fs.existsSync(fallback)) candidateRoots.add(fallback);
    }

    const steamRoot = [...candidateRoots][0];
    if (!steamRoot) return results;

    const libraryDirs = new Set<string>([steamRoot]);
    const vdfPath = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(vdfPath)) {
      const content = fs.readFileSync(vdfPath, 'utf-8');
      const kv = extractVdfKeyValues(content);
      const paths = kv.get('path') || [];
      for (const libPath of paths) {
        if (libPath && fs.existsSync(libPath)) {
          libraryDirs.add(path.normalize(libPath));
        }
      }
      // Legacy numeric keys ("1" "D:\SteamLibrary")
      for (const [k, vals] of kv.entries()) {
        if (/^\d+$/.test(k)) {
          for (const v of vals) {
            if (v.includes(':\\') && fs.existsSync(v)) {
              libraryDirs.add(path.normalize(v));
            }
          }
        }
      }
    }

    const seenAppIds = new Set<string>();

    for (const libDir of libraryDirs) {
      const steamappsDir = path.join(libDir, 'steamapps');
      if (!fs.existsSync(steamappsDir)) continue;

      const entries = fs.readdirSync(steamappsDir);
      for (const file of entries) {
        if (!/^appmanifest_\d+\.acf$/i.test(file)) continue;
        try {
          const acfContent = fs.readFileSync(path.join(steamappsDir, file), 'utf-8');
          const kv = extractVdfKeyValues(acfContent);
          const appId = kv.get('appid')?.[0];
          const name = kv.get('name')?.[0];
          const installDir = kv.get('installdir')?.[0];

          if (!appId || !name || seenAppIds.has(appId) || IGNORED_STEAM_APPIDS.has(appId)) {
            continue;
          }
          if (/^(proton |steam linux runtime|steamworks)/i.test(name)) {
            continue;
          }
          seenAppIds.add(appId);

          const fullInstallDir = installDir
            ? path.join(steamappsDir, 'common', installDir)
            : undefined;
          const { coverImage, heroImage } = findSteamArtwork(steamRoot, appId);

          results.push({
            title: name,
            description: `Installed via Steam (AppID ${appId}). Launch directly in Console Mode.`,
            developer: 'Steam Library',
            genre: 'PC Game',
            source: 'steam',
            externalId: appId,
            executablePath: `steam://rungameid/${appId}`,
            launchArgs: '',
            workingDir: fullInstallDir && fs.existsSync(fullInstallDir) ? fullInstallDir : undefined,
            coverImage,
            heroImage,
            accentColor: pickAccentColor(name),
          });
        } catch (err) {
          errors.push(`Steam manifest ${file}: ${String(err)}`);
        }
      }
    }
  } catch (err) {
    errors.push(`Steam scan error: ${String(err)}`);
  }
  return results;
}

async function scanEpicGames(errors: string[]): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  const manifestDirs = [
    'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests',
    process.env.PROGRAMDATA
      ? path.join(process.env.PROGRAMDATA, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')
      : '',
  ].filter(Boolean);

  const seenDirs = new Set<string>();
  const seenApps = new Set<string>();

  for (const dir of manifestDirs) {
    const normalized = path.normalize(dir).toLowerCase();
    if (seenDirs.has(normalized) || !fs.existsSync(dir)) continue;
    seenDirs.add(normalized);

    try {
      const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.item'));
      for (const file of files) {
        try {
          const raw = fs.readFileSync(path.join(dir, file), 'utf-8');
          const item = JSON.parse(raw) as {
            DisplayName?: string;
            AppName?: string;
            MainGameAppName?: string;
            InstallLocation?: string;
            LaunchExecutable?: string;
            LaunchCommand?: string;
            CatalogNamespace?: string;
            CatalogItemId?: string;
            bIsIncompleteInstall?: boolean;
          };

          if (item.bIsIncompleteInstall) continue;
          if (!item.DisplayName || !item.AppName) continue;
          // Skip add-ons / DLCs
          if (item.MainGameAppName && item.MainGameAppName !== item.AppName) continue;
          if (seenApps.has(item.AppName)) continue;
          seenApps.add(item.AppName);

          const installDir = item.InstallLocation && fs.existsSync(item.InstallLocation)
            ? item.InstallLocation
            : undefined;
          const directExe =
            installDir && item.LaunchExecutable
              ? path.join(installDir, item.LaunchExecutable)
              : undefined;

          const epicUri =
            item.CatalogNamespace && item.CatalogItemId
              ? `com.epicgames.launcher://apps/${encodeURIComponent(
                  `${item.CatalogNamespace}:${item.CatalogItemId}:${item.AppName}`
                )}?action=launch&silent=true`
              : `com.epicgames.launcher://apps/${encodeURIComponent(item.AppName)}?action=launch&silent=true`;

          const executablePath =
            directExe && fs.existsSync(directExe) ? epicUri : epicUri;

          results.push({
            title: item.DisplayName,
            description: `Installed via Epic Games Store.`,
            developer: 'Epic Games Library',
            genre: 'PC Game',
            source: 'epic',
            externalId: item.AppName,
            executablePath,
            launchArgs: item.LaunchCommand || '',
            workingDir: installDir,
            accentColor: pickAccentColor(item.DisplayName),
          });
        } catch (err) {
          errors.push(`Epic manifest ${file}: ${String(err)}`);
        }
      }
    } catch (err) {
      errors.push(`Epic directory error: ${String(err)}`);
    }
  }

  return results;
}

async function scanGogGames(errors: string[]): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  if (process.platform !== 'win32') return results;

  try {
    const psScript = `
      $ErrorActionPreference = 'SilentlyContinue'
      $out = @()
      $roots = @('HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', 'HKLM:\\SOFTWARE\\GOG.com\\Games')
      foreach ($r in $roots) {
        if (Test-Path $r) {
          Get-ChildItem $r | ForEach-Object {
            $p = Get-ItemProperty $_.PSPath
            if ($p.gameName -and $p.exe) {
              $out += [PSCustomObject]@{
                gameID = [string]$p.gameID
                gameName = [string]$p.gameName
                exe = [string]$p.exe
                workingDir = [string]$p.workingDir
                path = [string]$p.path
              }
            }
          }
        }
      }
      $out | ConvertTo-Json -Compress
    `;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 5000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (trimmed) {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const seen = new Set<string>();
      for (const item of list) {
        if (!item?.gameName || !item?.exe || seen.has(item.gameID || item.exe)) continue;
        if (!fs.existsSync(item.exe)) continue;
        seen.add(item.gameID || item.exe);
        results.push({
          title: item.gameName,
          description: 'DRM-free game installed via GOG.',
          developer: 'GOG Library',
          genre: 'PC Game',
          source: 'gog',
          externalId: item.gameID || undefined,
          executablePath: item.exe,
          launchArgs: '',
          workingDir: item.workingDir || item.path || path.dirname(item.exe),
          accentColor: pickAccentColor(item.gameName),
        });
      }
    }
  } catch (err) {
    errors.push(`GOG scan note: ${String(err)}`);
  }

  return results;
}

async function scanXboxGames(errors: string[]): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  const xboxRoots = ['C:\\XboxGames', 'D:\\XboxGames', 'E:\\XboxGames', 'F:\\XboxGames'];

  for (const root of xboxRoots) {
    if (!fs.existsSync(root)) continue;
    try {
      const folders = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
      for (const folder of folders) {
        const contentDir = path.join(root, folder.name, 'Content');
        const configPath = path.join(contentDir, 'MicrosoftGame.config');
        if (!fs.existsSync(configPath)) continue;

        try {
          const xml = fs.readFileSync(configPath, 'utf-8');
          const titleMatch = xml.match(/DefaultDisplayName="([^"]+)"/i);
          const exeMatch = xml.match(/<Executable\s+[^>]*Name="([^"]+)"/i);
          const publisherMatch = xml.match(/PublisherDisplayName="([^"]+)"/i);
          const logoMatch =
            xml.match(/Square480x480Logo="([^"]+)"/i) ||
            xml.match(/Square150x150Logo="([^"]+)"/i) ||
            xml.match(/StoreLogo="([^"]+)"/i);
          const splashMatch = xml.match(/SplashScreenImage="([^"]+)"/i);

          const title = titleMatch?.[1] || folder.name;
          const exeRel = exeMatch?.[1];
          const exePath = exeRel ? path.join(contentDir, exeRel) : findBestExecutable(contentDir, title);
          if (!exePath || !fs.existsSync(exePath)) continue;

          let coverImage: string | undefined;
          let heroImage: string | undefined;

          if (logoMatch?.[1]) {
            const p = path.join(contentDir, logoMatch[1]);
            const imported = mediaManager.importImage(p, 'cover');
            if (imported) coverImage = imported.url;
          }
          if (splashMatch?.[1]) {
            const p = path.join(contentDir, splashMatch[1]);
            const imported = mediaManager.importImage(p, 'hero');
            if (imported) heroImage = imported.url;
          }

          results.push({
            title,
            description: 'Installed via Xbox / Microsoft Store.',
            developer: publisherMatch?.[1] || 'Xbox Game Pass / MS Store',
            genre: 'PC Game',
            source: 'xbox',
            externalId: `xbox:${folder.name}`,
            executablePath: exePath,
            launchArgs: '',
            workingDir: contentDir,
            coverImage,
            heroImage,
            accentColor: pickAccentColor(title),
          });
        } catch (err) {
          errors.push(`Xbox config ${folder.name}: ${String(err)}`);
        }
      }
    } catch (err) {
      errors.push(`Xbox folder ${root}: ${String(err)}`);
    }
  }

  return results;
}

function findBestExecutable(dir: string, folderName: string, maxDepth = 4): string | null {
  const candidates: Array<{ filePath: string; score: number }> = [];
  const cleanFolder = folderName.toLowerCase().replace(/[^a-z0-9]/g, '');

  const walk = (currentDir: string, depth: number) => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const kind = classifyEntry(currentDir, entry);
      if (kind === 'dir') {
        if (IGNORED_DIR_REGEX.test(entry.name)) {
          continue;
        }
        walk(fullPath, depth + 1);
      } else if (kind === 'file' && entry.name.toLowerCase().endsWith('.exe')) {
        if (IGNORED_EXE_PATTERNS.some((re) => re.test(entry.name))) continue;
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size < 32 * 1024) continue; // Ignore tiny stubs < 32 KB

          let score = Math.min(stat.size / (1024 * 1024), 50); // Prefer real binaries
          if (depth === 0) score += 20;
          const cleanExe = path.basename(entry.name, '.exe').toLowerCase().replace(/[^a-z0-9]/g, '');
          if (cleanFolder && (cleanExe.includes(cleanFolder) || cleanFolder.includes(cleanExe))) {
            score += 40;
          }
          if (/shipping/i.test(entry.name)) score += 25;

          candidates.push({ filePath: fullPath, score });
        } catch {
          // Ignore unreadable files
        }
      }
    }
  };

  walk(dir, 0);
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.filePath || null;
}

/**
 * Fallback Windows .lnk resolver via WScript.Shell COM object in case Electron's
 * shell.readShortcutLink fails on specific shortcuts.
 */
async function resolveLnkViaPowerShell(
  lnkPaths: string[]
): Promise<Map<string, { target: string; args: string; cwd: string }>> {
  const map = new Map<string, { target: string; args: string; cwd: string }>();
  if (process.platform !== 'win32' || lnkPaths.length === 0) return map;

  try {
    const escapedList = lnkPaths.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$sh = New-Object -ComObject WScript.Shell
$out = @()
foreach ($p in @(${escapedList})) {
  $sc = $sh.CreateShortcut($p)
  if ($sc -and $sc.TargetPath) {
    $out += [PSCustomObject]@{
      lnk = $p
      target = [string]$sc.TargetPath
      args = [string]$sc.Arguments
      cwd = [string]$sc.WorkingDirectory
    }
  }
}
$out | ConvertTo-Json -Compress
`;
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 6000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return map;
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of arr) {
      if (item?.lnk && item?.target) {
        map.set(item.lnk, {
          target: item.target,
          args: item.args || '',
          cwd: item.cwd || '',
        });
      }
    }
  } catch {
    // Ignore COM errors
  }
  return map;
}

/**
 * Scans .lnk and .url game shortcuts inside a folder (e.g. Desktop\Games) and resolves
 * each shortcut to its real game executable/URI, working directory, and arguments.
 */
async function scanShortcutsInFolder(folderPath: string): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  if (process.platform !== 'win32' || !fs.existsSync(folderPath)) return results;

  try {
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    const unresolvedLnks: Array<{ lnkPath: string; title: string }> = [];

    for (const entry of entries) {
      const kind = classifyEntry(folderPath, entry);
      if (kind === 'dir') continue;
      const lowerName = entry.name.toLowerCase();
      if (!lowerName.endsWith('.lnk') && !lowerName.endsWith('.url')) continue;
      const fullPath = path.join(folderPath, entry.name);
      const rawTitle = path.basename(entry.name, path.extname(entry.name)).trim();
      const title = cleanGameTitle(rawTitle);
      if (!title || IGNORED_EXE_PATTERNS.some((re) => re.test(rawTitle))) continue;

      if (lowerName.endsWith('.url')) {
        try {
          const content = fs.readFileSync(fullPath, 'utf-8');
          const urlMatch = content.match(/^URL=(.+)$/im);
          const url = urlMatch?.[1]?.trim();
          if (url && /^(steam|com\.epicgames\.launcher|uplay|origin|battlenet):\/\//i.test(url)) {
            results.push({
              title,
              description: `Game shortcut detected in ${folderPath}.`,
              developer: 'PC Game',
              genre: 'PC Game',
              source: url.startsWith('steam://') ? 'steam' : url.startsWith('com.epicgames') ? 'epic' : 'local',
              executablePath: url,
              launchArgs: '',
              accentColor: pickAccentColor(title),
            });
          }
        } catch {
          // Skip unreadable .url
        }
        continue;
      }

      if (!lowerName.endsWith('.lnk')) continue;

      try {
        const link = shell.readShortcutLink(fullPath);
        const targetExe = link.target?.trim();
        if (targetExe && fs.existsSync(targetExe)) {
          if (IGNORED_EXE_PATTERNS.some((re) => re.test(path.basename(targetExe)))) continue;
          const cwd =
            (link.cwd && fs.existsSync(link.cwd) ? link.cwd : undefined) || path.dirname(targetExe);
          results.push({
            title,
            description: `Local PC game detected in ${folderPath}.`,
            developer: 'Local Install',
            genre: 'PC Game',
            source: 'local',
            executablePath: targetExe,
            launchArgs: link.args?.trim() || '',
            workingDir: cwd,
            accentColor: pickAccentColor(title),
          });
        } else {
          unresolvedLnks.push({ lnkPath: fullPath, title });
        }
      } catch {
        unresolvedLnks.push({ lnkPath: fullPath, title });
      }
    }

    // Fallback via PowerShell WScript.Shell for any shortcuts Electron couldn't read
    if (unresolvedLnks.length > 0) {
      const resolvedMap = await resolveLnkViaPowerShell(unresolvedLnks.map((u) => u.lnkPath));
      for (const { lnkPath, title } of unresolvedLnks) {
        const info = resolvedMap.get(lnkPath);
        if (!info?.target || !fs.existsSync(info.target)) continue;
        if (IGNORED_EXE_PATTERNS.some((re) => re.test(path.basename(info.target)))) continue;
        const cwd =
          (info.cwd && fs.existsSync(info.cwd) ? info.cwd : undefined) || path.dirname(info.target);
        results.push({
          title,
          description: `Local PC game detected in ${folderPath}.`,
          developer: 'Local Install',
          genre: 'PC Game',
          source: 'local',
          executablePath: info.target,
          launchArgs: info.args?.trim() || '',
          workingDir: cwd,
          accentColor: pickAccentColor(title),
        });
      }
    }
  } catch {
    // Ignore folder read errors
  }

  return results;
}

/**
 * Checks whether a directory looks like an individual game's install root
 * (rather than a container folder holding multiple different games).
 */
function looksLikeSingleGameInstallRoot(dir: string, entries: fs.Dirent[]): boolean {
  const validRootExes = entries.filter(
    (e) =>
      classifyEntry(dir, e) === 'file' &&
      e.name.toLowerCase().endsWith('.exe') &&
      !IGNORED_EXE_PATTERNS.some((re) => re.test(e.name))
  );

  const hasCompanionFiles = entries.some(
    (e) =>
      classifyEntry(dir, e) === 'file' &&
      GAME_COMPANION_FILE_EXTS.has(path.extname(e.name).toLowerCase())
  );
  const hasCompanionDirs = entries.some(
    (e) =>
      classifyEntry(dir, e) === 'dir' &&
      (GAME_COMPANION_DIR_REGEX.test(e.name) || /_data$/i.test(e.name))
  );

  if (validRootExes.length > 0 && (hasCompanionFiles || hasCompanionDirs)) {
    return true;
  }

  // Standard engine nested binary layouts (e.g. Euro Truck Simulator 2\bin\win_x64\eurotrucks2.exe or Unreal Game\Binaries\Win64)
  const engineBinarySubpaths = [
    path.join(dir, 'bin', 'win_x64'),
    path.join(dir, 'bin', 'x64'),
    path.join(dir, 'Binaries', 'Win64'),
    path.join(dir, 'x64'),
  ];
  for (const sub of engineBinarySubpaths) {
    if (fs.existsSync(sub)) {
      const exe = findBestExecutable(sub, path.basename(dir), 1);
      if (exe) return true;
    }
  }

  return false;
}

/**
 * Recursively discovers ALL games inside any user-selected folder, handling:
 *  - Shortcut folders (.lnk / .url like Desktop\Games)
 *  - Multi-game root folders (C:\Games, D:\Games, Downloads)
 *  - Multi-level nested category or repack wrapper folders (e.g. Downloads\Wrapper\ActualGame\game.exe)
 *  - Single game folders picked directly (e.g. C:\Euro Truck Simulator 2)
 *  - Flat folders containing multiple standalone .exe games
 */
async function discoverGamesInDirectory(
  rootDir: string,
  maxDepth = 4
): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  const seenExes = new Set<string>();

  const pushUnique = (cand: ScannedCandidate) => {
    const key = cand.executablePath.toLowerCase();
    if (seenExes.has(key)) return;
    seenExes.add(key);
    results.push(cand);
  };

  const walk = async (dir: string, depth: number, isRoot: boolean) => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    // 1. Always collect .lnk and .url game shortcuts at this level
    const shortcuts = await scanShortcutsInFolder(dir);
    for (const sc of shortcuts) pushUnique(sc);

    // 2. If this directory itself is a single game install root, add its best executable & stop descending into it
    if (looksLikeSingleGameInstallRoot(dir, entries)) {
      const folderName = path.basename(dir);
      const bestExe = findBestExecutable(dir, folderName, 3);
      if (bestExe) {
        const title = cleanDetectedTitle(folderName, bestExe);
        pushUnique({
          title,
          description: `Local PC game detected in ${rootDir}.`,
          developer: 'Local Install',
          genre: 'PC Game',
          source: 'local',
          executablePath: bestExe,
          launchArgs: '',
          workingDir: path.dirname(bestExe),
          accentColor: pickAccentColor(title),
        });
        return;
      }
    }

    // 3. Recurse into all non-ignored child subfolders so multi-level & wrapper folders find ALL games
    const childDirs = entries.filter(
      (e) =>
        classifyEntry(dir, e) === 'dir' &&
        !IGNORED_DIR_REGEX.test(e.name) &&
        !/_data$/i.test(e.name)
    );

    const beforeCount = results.length;
    for (const sub of childDirs) {
      await walk(path.join(dir, sub.name), depth + 1, false);
    }

    // 4. If we're inside a subfolder (or root with no subfolder games) that has standalone .exe files directly
    const directExes = entries.filter((e) => {
      if (classifyEntry(dir, e) !== 'file' || !e.name.toLowerCase().endsWith('.exe')) return false;
      if (IGNORED_EXE_PATTERNS.some((re) => re.test(e.name))) return false;
      try {
        return fs.statSync(path.join(dir, e.name)).size >= 32 * 1024;
      } catch {
        return false;
      }
    });

    if (directExes.length > 0 && results.length === beforeCount) {
      if (!isRoot && directExes.length === 1) {
        const exePath = path.join(dir, directExes[0].name);
        const title = cleanDetectedTitle(path.basename(dir), exePath);
        pushUnique({
          title,
          description: `Local PC game detected in ${rootDir}.`,
          developer: 'Local Install',
          genre: 'PC Game',
          source: 'local',
          executablePath: exePath,
          launchArgs: '',
          workingDir: dir,
          accentColor: pickAccentColor(title),
        });
      } else if (isRoot && childDirs.length === 0) {
        // Flat folder containing multiple standalone .exe games -> add ALL of them!
        for (const exeFile of directExes) {
          const exePath = path.join(dir, exeFile.name);
          const title = cleanDetectedTitle(path.basename(exeFile.name, path.extname(exeFile.name)), exePath);
          pushUnique({
            title,
            description: `Local PC game detected in ${rootDir}.`,
            developer: 'Local Install',
            genre: 'PC Game',
            source: 'local',
            executablePath: exePath,
            launchArgs: '',
            workingDir: dir,
            accentColor: pickAccentColor(title),
          });
        }
      }
    }
  };

  await walk(rootDir, 0, true);
  return results;
}

async function scanLocalFolders(
  folders: string[],
  errors: string[]
): Promise<ScannedCandidate[]> {
  const results: ScannedCandidate[] = [];
  const defaultFolders = ['C:\\Games', 'D:\\Games', 'E:\\Games', 'C:\\GOG Games', 'D:\\GOG Games'];
  const allFolders = [...new Set([...defaultFolders, ...folders].map((f) => path.normalize(f)))];

  for (const root of allFolders) {
    if (!fs.existsSync(root)) continue;
    try {
      const found = await discoverGamesInDirectory(root, 4);
      results.push(...found);
    } catch (err) {
      errors.push(`Local folder ${root}: ${String(err)}`);
    }
  }

  return results;
}

export async function runFullGameScan(): Promise<{
  games: GameEntry[];
  report: ScanProgressResult;
}> {
  const errors: string[] = [];
  const settings = db.getSettings();

  const [steam, epic, gog, xbox, local] = await Promise.all([
    scanSteamGames(errors),
    scanEpicGames(errors),
    scanGogGames(errors),
    scanXboxGames(errors),
    scanLocalFolders(settings.customScanFolders || [], errors),
  ]);

  const combined = [...steam, ...epic, ...gog, ...xbox, ...local];
  const { added, updated } = db.mergeScannedGames(combined);

  if (!settings.hasCompletedInitialScan) {
    db.updateSettings({ hasCompletedInitialScan: true });
  }

  const games = db.getGames();
  const sources: Record<GameSource, number> = {
    steam: steam.length,
    epic: epic.length,
    gog: gog.length,
    xbox: xbox.length,
    local: local.length,
    manual: games.filter((g) => g.source === 'manual').length,
  };

  return {
    games,
    report: {
      added,
      updated,
      total: games.length,
      sources,
      errors,
    },
  };
}

/**
 * Scans a single user-selected folder recursively for ALL installed games and shortcuts.
 * Supports shortcut folders (Desktop\Games), multi-game parent folders (Downloads, D:\Games),
 * nested category/repack folders, flat folders of multiple .exes, and single game folders.
 */
export async function scanSingleFolder(folderPath: string): Promise<{
  games: GameEntry[];
  report: ScanProgressResult;
}> {
  const errors: string[] = [];
  let candidates: ScannedCandidate[] = [];
  const normalizedRoot = path.normalize(folderPath);

  if (fs.existsSync(normalizedRoot)) {
    try {
      candidates = await discoverGamesInDirectory(normalizedRoot, 4);

      if (candidates.length > 1) {
        // Remember multi-game parent folders for future rescans
        const settings = db.getSettings();
        const existingFolders = settings.customScanFolders || [];
        if (
          !existingFolders.some(
            (f) => path.normalize(f).toLowerCase() === normalizedRoot.toLowerCase()
          )
        ) {
          db.updateSettings({
            customScanFolders: [...existingFolders, normalizedRoot],
          });
        }
      }
    } catch (err) {
      errors.push(`Folder scan error (${normalizedRoot}): ${String(err)}`);
    }
  }

  const { added, updated } = db.mergeScannedGames(candidates);
  const games = db.getGames();

  return {
    games,
    report: {
      added,
      updated,
      total: games.length,
      sources: {
        steam: 0,
        epic: 0,
        gog: 0,
        xbox: 0,
        local: candidates.length,
        manual: 0,
      },
      errors,
      scannedFolder: normalizedRoot,
    },
  };
}

