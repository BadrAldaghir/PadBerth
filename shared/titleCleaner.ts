const GENERIC_FOLDER_NAMES =
  /^(publish|bin|binaries|win64|win_x64|win32|x64|x86|release|debug|build|game|games|desktop|downloads|app|client|content|retail|shipping|program files|program files \(x86\))$/i;

const KNOWN_SHORTHANDS: Record<string, string> = {
  fc27: 'EA SPORTS FC 27',
  'fc 27': 'EA SPORTS FC 27',
  fc26: 'EA SPORTS FC 26',
  'fc 26': 'EA SPORTS FC 26',
  fc25: 'EA SPORTS FC 25',
  'fc 25': 'EA SPORTS FC 25',
  fc24: 'EA SPORTS FC 24',
  'fc 24': 'EA SPORTS FC 24',
  ets2: 'Euro Truck Simulator 2',
  eurotrucks2: 'Euro Truck Simulator 2',
  'euro truck emulator 2': 'Euro Truck Simulator 2',
  'eurotruck emulator 2': 'Euro Truck Simulator 2',
  ats: 'American Truck Simulator',
  twt2: 'Tennis World Tour 2',
  lop: 'Lies of P',
  oriwotw: 'Ori and the Will of the Wisps',
  gtav: 'Grand Theft Auto V',
  gta5: 'Grand Theft Auto V',
  'gta 5': 'Grand Theft Auto V',
  rdr2: 'Red Dead Redemption 2',
  re4: 'Resident Evil 4',
  re2: 'Resident Evil 2',
  re3: 'Resident Evil 3',
  cs2: 'Counter-Strike 2',
  csgo: 'Counter-Strike 2',
  rl: 'Rocket League',
  bo6: 'Call of Duty Black Ops 6',
  mw3: 'Call of Duty Modern Warfare III',
  eldenring: 'Elden Ring',
};

/**
 * Strips Windows shortcut suffixes, file extensions, repack tags, architecture markers,
 * version numbers, and noisy punctuation from a game file/folder/shortcut name.
 */
export function cleanGameTitle(raw: string): string {
  if (!raw) return '';
  let s = raw.trim();

  // Strip trailing file extensions (.exe, .lnk, .url, .bat, and common ROM extensions)
  s = s.replace(
    /\.(exe|lnk|url|bat|cmd|nsp|xci|nca|nro|iso|rvz|wbfs|gcz|gcm|chd|cso|bin|cue|wua|wux|wud|rpx|pbp|3ds|cia|nds|gba|gbc|gb|z64|n64|sfc|smc|nes|md|zip)$/i,
    ''
  );

  // Strip Windows " - Shortcut", "Shortcut", " - Copy", "(1)", "(2)" etc.
  s = s.replace(/\s*[-–—]?\s*\bshortcut\b\s*(\(\d+\))?$/gi, '');
  s = s.replace(/\s*[-–—]?\s*\bcopy\b\s*(\(\d+\))?$/gi, '');
  s = s.replace(/\s*\(\d+\)\s*$/g, '');

  // Strip bracketed/parenthesized ROM & repack tags like [GOG], [0100152000022000], (World), (En,Ja,Fr...), (Rev 4), (v2.1)
  s = s.replace(/\[[^\]]*\]/g, ' ');
  s = s.replace(
    /\(([^)]*(?:v?\d+\.\d+|world|usa|eur|europe|japan|jpn|en,|en\b|rev\s*\d+|gog|repack|fitgirl|dodi|x64|win64|update|dlc|base)[^)]*)\)/gi,
    ' '
  );

  // Strip Unreal/Unity/repack/edition noise words
  s = s.replace(
    /[-_.\s]*\b(win64|win32|win_x64|x64|x86|shipping|ankergames|fitgirl|dodi|codex|elamigos|steamrip|ovagames|repack|portable|gog|steam|crack|fixed|launcher|v\d+\.\d+(?:\.\d+)*)\b/gi,
    ' '
  );

  // Split camelCase / PascalCase boundaries (e.g. "EuroTruck" -> "Euro Truck", "HollowKnight" -> "Hollow Knight")
  s = s.replace(/([a-z])([A-Z])/g, '$1 $2');
  // Split letter-to-number only for common patterns like "FC27" -> "FC 27" when short
  s = s.replace(/\b([A-Za-z]{2,3})(\d{2})\b/g, '$1 $2');

  // Replace underscores and stray separators with spaces
  s = s.replace(/[_]+/g, ' ');
  s = s.replace(/\s*[-–—]+\s*$/g, '');
  s = s.replace(/^\s*[-–—]+\s*/g, '');
  s = s.replace(/\s+/g, ' ').trim();

  // Apply known clean expansions if exact match
  const lower = s.toLowerCase();
  if (KNOWN_SHORTHANDS[lower]) {
    return KNOWN_SHORTHANDS[lower];
  }

  // If all lowercase (like "hollow knight" or "sekiro"), apply clean Title Case
  if (s === s.toLowerCase() && /[a-z]/.test(s)) {
    const minorWords = new Set(['of', 'the', 'and', 'in', 'on', 'to', 'for', 'a', 'an', 'with']);
    s = s
      .split(' ')
      .map((w, idx) =>
        idx > 0 && minorWords.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)
      )
      .join(' ');
  }

  return s || raw.trim();
}

/**
 * Strips trademark symbols from official store titles so UI headings stay clean.
 */
export function cleanOfficialStoreTitle(title: string): string {
  return title.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Extracts a clean candidate game name from an executable or working directory path
 * (e.g., "C:\Euro Truck Simulator 2\bin\win_x64\eurotrucks2.exe" -> "Euro Truck Simulator 2").
 */
export function extractTitleFromPath(filePath?: string): string | null {
  if (!filePath || /^[a-z]+:\/\//i.test(filePath)) return null;
  const parts = filePath.split(/[\\/]+/).filter(Boolean);
  if (parts.length < 2) return null;

  // Walk upwards from the immediate parent folder skipping generic folders (bin, win_x64, Binaries, etc.)
  for (let i = parts.length - 2; i >= 1; i--) {
    const seg = parts[i];
    if (!seg || /^[a-z]:$/i.test(seg)) break;
    if (GENERIC_FOLDER_NAMES.test(seg)) continue;
    // Skip drive-level system/user folders and any C:\Users\<Username> directory generically
    if (/^(users|documents|appdata|roaming|local|steamapps|common|desktop|downloads)$/i.test(seg)) break;
    if (i >= 1 && /^users$/i.test(parts[i - 1])) break;
    const cleaned = cleanGameTitle(seg);
    if (cleaned.length >= 3) return cleaned;
  }
  return null;
}

/**
 * Generates an ordered list of clean search queries for a game (cleaned title,
 * shorthand expansion, plus parent folder title if different).
 */
export function buildSearchQueries(title: string, executablePath?: string, workingDir?: string): string[] {
  const queries: string[] = [];
  const push = (q?: string | null) => {
    if (!q) return;
    const trimmed = q.replace(/\s+/g, ' ').trim();
    if (trimmed.length < 2) return;
    if (!queries.some((x) => x.toLowerCase() === trimmed.toLowerCase())) {
      queries.push(trimmed);
    }
  };

  const cleaned = cleanGameTitle(title);
  push(cleaned);

  // Check shorthand map for both raw & cleaned
  const rawLower = title.toLowerCase().replace(/\.(exe|lnk)$/i, '').replace(/\s*-\s*shortcut$/i, '').trim();
  if (KNOWN_SHORTHANDS[rawLower]) push(KNOWN_SHORTHANDS[rawLower]);

  // Also mine the install folder name (crucial when shortcut has a typo like "EuroTruck Emulator 2"
  // while the real install folder is "C:\Euro Truck Simulator 2"!)
  push(extractTitleFromPath(executablePath));
  if (workingDir) {
    const fakeFile = `${workingDir.replace(/[\\/]+$/, '')}\\dummy.exe`;
    push(extractTitleFromPath(fakeFile));
  }

  // Strip edition suffixes ("Ace Edition", "Plus", "GOTY") as secondary fallback
  const strippedEdition = cleaned
    .replace(/\b(ace|deluxe|ultimate|goty|definitive|complete|enhanced|remastered|special|standard|grand slam|plus)\s*(edition)?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (strippedEdition.length >= 3) push(strippedEdition);

  return queries;
}
