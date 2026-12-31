import type { ArtworkDownloadResult, BulkArtworkResult, GameEntry } from '../../shared/types';
import {
  buildSearchQueries,
  cleanGameTitle,
  cleanOfficialStoreTitle,
} from '../../shared/titleCleaner';
import { db } from './database';
import { mediaManager } from './mediaManager';

const USER_AGENT = 'ConsoleMode-MetadataFetcher/1.1 (+https://local.app)';

const STOP_WORDS = new Set([
  'the',
  'of',
  'and',
  'a',
  'an',
  'in',
  'on',
  'to',
  'for',
  'with',
  'edition',
  'plus',
  'ace',
  'deluxe',
  'ultimate',
  'definitive',
  'complete',
  'goty',
  'game',
  'video',
]);

function decodeHtmlAndStripTags(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeTitle(s: string): { all: string[]; meaningful: string[]; numbers: string[] } {
  const norm = cleanOfficialStoreTitle(s)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const all = norm ? norm.split(' ') : [];
  const numbers = all.filter((w) => /^\d+$/.test(w));
  const meaningful = all.filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !STOP_WORDS.has(w));
  return { all, meaningful, numbers };
}

/**
 * Strict title similarity score (0..1) that NEVER produces false positives like
 * matching "EuroTruck Emulator 2" to "Alan Wake 2" just because both contain "2".
 */
function computeStrictTitleScore(query: string, candidate: string): number {
  const q = tokenizeTitle(query);
  const c = tokenizeTitle(candidate);
  if (q.all.length === 0 || c.all.length === 0) return 0;

  const qJoined = q.all.join(' ');
  const cJoined = c.all.join(' ');
  if (qJoined === cJoined) return 1.0;

  // Must share at least one meaningful NON-NUMERIC word!
  const cSet = new Set(c.meaningful);
  let matchedMeaningful = 0;
  for (const w of q.meaningful) {
    if (cSet.has(w)) {
      matchedMeaningful++;
    } else if (w.length >= 4 && c.meaningful.some((cw) => cw.startsWith(w) || w.startsWith(cw))) {
      matchedMeaningful += 0.8;
    }
  }

  if (q.meaningful.length > 0 && matchedMeaningful === 0) {
    return 0; // Hard reject if zero non-numeric words match!
  }

  // If query has a sequel number (e.g. "2", "27", "33"), penalize mismatches
  let numberPenalty = 0;
  if (q.numbers.length > 0) {
    const cNumSet = new Set(c.numbers);
    const allNumsMatch = q.numbers.every((n) => cNumSet.has(n));
    if (!allNumsMatch) {
      numberPenalty = 0.25;
    }
  }

  const queryCoverage = q.meaningful.length > 0 ? matchedMeaningful / q.meaningful.length : 0;
  const candidateCoverage = c.meaningful.length > 0 ? matchedMeaningful / c.meaningful.length : 0;

  // Substring bonus when the entire clean query appears inside official title (e.g. "Expedition 33" in "Clair Obscur: Expedition 33")
  const substringBonus =
    (cJoined.includes(qJoined) || qJoined.includes(cJoined)) && matchedMeaningful >= 1 ? 0.18 : 0;

  // Weighted harmonic-like score emphasizing that almost all query words must be present
  const base = queryCoverage * 0.68 + candidateCoverage * 0.32 + substringBonus - numberPenalty;
  return Math.max(0, Math.min(1, base));
}

async function fetchWithTimeout(url: string, timeoutMs = 8500): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, image/*;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) return null;
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadAndCacheImage(
  urls: Array<string | undefined>,
  prefix: 'cover' | 'hero'
): Promise<string | undefined> {
  const uniqueUrls = [...new Set(urls.filter((u): u is string => Boolean(u && u.startsWith('http'))))];
  for (const url of uniqueUrls) {
    const res = await fetchWithTimeout(url, 8500);
    if (!res) continue;

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) continue;

    const arrBuf = await res.arrayBuffer();
    if (arrBuf.byteLength < 2048) continue;

    let ext = '.jpg';
    if (contentType.includes('png')) ext = '.png';
    else if (contentType.includes('webp')) ext = '.webp';
    else if (contentType.includes('avif')) ext = '.avif';

    const cached = mediaManager.importImageBuffer(Buffer.from(arrBuf), ext, prefix);
    if (cached) return cached.url;
  }
  return undefined;
}

interface SteamAppDetailsInfo {
  name?: string;
  description?: string;
  developer?: string;
  genre?: string;
  headerImage?: string;
  capsuleImage?: string;
  backgroundRaw?: string;
  background?: string;
  screenshotUrl?: string;
}

async function fetchSteamAppDetails(appId: string): Promise<SteamAppDetailsInfo> {
  const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(
    appId
  )}&l=english`;
  const res = await fetchWithTimeout(url, 8000);
  if (!res) return {};

  try {
    const json = (await res.json()) as Record<
      string,
      {
        success?: boolean;
        data?: {
          name?: string;
          short_description?: string;
          developers?: string[];
          genres?: Array<{ description?: string }>;
          header_image?: string;
          capsule_image?: string;
          capsule_imagev5?: string;
          background_raw?: string;
          background?: string;
          screenshots?: Array<{ path_full?: string }>;
        };
      }
    >;
    const entry = json[appId];
    if (!entry?.success || !entry.data) return {};

    const d = entry.data;
    const rawDesc = d.short_description ? decodeHtmlAndStripTags(d.short_description) : undefined;

    return {
      name: d.name ? cleanOfficialStoreTitle(d.name) : undefined,
      description: rawDesc && rawDesc.length > 10 ? rawDesc : undefined,
      developer: d.developers?.[0]?.trim() || undefined,
      genre: d.genres?.[0]?.description?.trim() || undefined,
      headerImage: d.header_image,
      capsuleImage: d.capsule_image || d.capsule_imagev5,
      backgroundRaw: d.background_raw,
      background: d.background,
      screenshotUrl: d.screenshots?.[0]?.path_full,
    };
  } catch {
    return {};
  }
}

async function fetchSteamArtworkAndMetaByAppId(
  appId: string,
  tinyImageFallback?: string
): Promise<{
  coverImage?: string;
  heroImage?: string;
  description?: string;
  developer?: string;
  genre?: string;
  name?: string;
}> {
  // Fetch appdetails FIRST so we have exact live hashed URLs (header_image, background_raw, 1080p screenshots)
  // in case Steam's legacy unhashed library_600x900 / library_hero URLs return 404 on newer titles!
  const details = await fetchSteamAppDetails(appId);

  const baseA = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}`;
  const baseB = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}`;
  const baseC = `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}`;

  const [coverImage, heroImage] = await Promise.all([
    downloadAndCacheImage(
      [
        `${baseA}/library_600x900_2x.jpg`,
        `${baseA}/library_600x900.jpg`,
        `${baseB}/library_600x900_2x.jpg`,
        `${baseC}/library_600x900_2x.jpg`,
        `${baseA}/capsule_616x353.jpg`,
        details.headerImage,
        `${baseA}/header.jpg`,
        details.capsuleImage,
        tinyImageFallback,
      ],
      'cover'
    ),
    downloadAndCacheImage(
      [
        `${baseA}/library_hero.jpg`,
        `${baseB}/library_hero.jpg`,
        `${baseC}/library_hero.jpg`,
        details.backgroundRaw,
        details.background,
        details.screenshotUrl,
        `${baseA}/page_bg_generated_v6b.jpg`,
        details.headerImage,
        `${baseA}/header.jpg`,
      ],
      'hero'
    ),
  ]);

  return {
    coverImage: coverImage || heroImage,
    heroImage: heroImage || coverImage,
    description: details.description,
    developer: details.developer,
    genre: details.genre,
    name: details.name,
  };
}

async function searchSteamAppId(
  query: string
): Promise<{ appId: string; name: string; tinyImage?: string; score: number } | null> {
  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(
    query
  )}&l=english&cc=US`;
  const res = await fetchWithTimeout(url, 7500);
  if (!res) return null;

  try {
    const json = (await res.json()) as {
      items?: Array<{ id?: number; name?: string; tiny_image?: string }>;
    };
    const items = json.items || [];
    if (items.length === 0) return null;

    let best: { appId: string; name: string; tinyImage?: string; score: number } | null = null;
    for (const item of items.slice(0, 10)) {
      if (!item.id || !item.name) continue;
      const score = computeStrictTitleScore(query, item.name);
      if (!best || score > best.score) {
        best = {
          appId: String(item.id),
          name: cleanOfficialStoreTitle(item.name),
          tinyImage: item.tiny_image,
          score,
        };
      }
    }

    // Strict confidence threshold — NEVER return an unrelated game like "Alan Wake 2" for "EuroTruck Emulator 2"!
    if (best && best.score >= 0.56) {
      return best;
    }
  } catch {
    // Ignore parse failure
  }
  return null;
}

async function searchCheapSharkFallback(
  query: string
): Promise<{ steamAppId?: string; thumb?: string; name?: string; score: number } | null> {
  const url = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(query)}&limit=6`;
  const res = await fetchWithTimeout(url, 7000);
  if (!res) return null;

  try {
    const items = (await res.json()) as Array<{
      steamAppID?: string | null;
      external?: string;
      thumb?: string;
    }>;
    if (!Array.isArray(items) || items.length === 0) return null;

    let best: { steamAppId?: string; thumb?: string; name?: string; score: number } | null = null;
    for (const item of items) {
      if (!item.external) continue;
      const score = computeStrictTitleScore(query, item.external);
      if (!best || score > best.score) {
        best = {
          steamAppId: item.steamAppID || undefined,
          thumb: item.thumb || undefined,
          name: cleanOfficialStoreTitle(item.external),
          score,
        };
      }
    }

    if (best && best.score >= 0.6) {
      return best;
    }
  } catch {
    return null;
  }
  return null;
}

async function searchWikipediaGameInfo(query: string): Promise<{
  image?: string;
  description?: string;
  title?: string;
}> {
  type WikiPage = {
    title?: string;
    missing?: string;
    extract?: string;
    original?: { source?: string };
    thumbnail?: { source?: string };
  };

  const tryExtractFromPages = async (
    pages: WikiPage[],
    minScore: number
  ): Promise<{ image?: string; description?: string; title?: string } | null> => {
    const valid = pages.filter((p) => p && p.title && p.missing === undefined);
    if (valid.length === 0) return null;

    const scored = valid
      .map((p) => {
        const cleanWikiTitle = (p.title || '').replace(/\s*\([^)]*game[^)]*\)\s*$/i, '').trim();
        let score = computeStrictTitleScore(query, cleanWikiTitle);
        // Bonus if the page actually has box art / image AND describes a video game
        if (p.original?.source || p.thumbnail?.source) score += 0.06;
        if (p.extract && /\b(video game|racing game|action|adventure|platformer|rpg|nintendo|playstation|xbox|developed by)\b/i.test(p.extract)) {
          score += 0.05;
        }
        return { page: p, cleanTitle: cleanWikiTitle, score: Math.min(1, score) };
      })
      .sort((a, b) => b.score - a.score);

    const top = scored[0];
    if (!top || top.score < minScore) return null;

    const cleanUrl = (u?: string) => (u ? u.split('?')[0] : undefined);
    const imgUrls = [
      top.page.original?.source,
      cleanUrl(top.page.original?.source),
      top.page.thumbnail?.source,
      cleanUrl(top.page.thumbnail?.source),
    ].filter(Boolean);

    const image = imgUrls.length > 0 ? await downloadAndCacheImage(imgUrls, 'cover') : undefined;
    const rawExtract = top.page.extract?.trim();
    const description =
      rawExtract && rawExtract.length > 20
        ? rawExtract.length > 260
          ? `${rawExtract.slice(0, 257).trim()}…`
          : rawExtract
        : undefined;

    if (!image && !description) return null;
    return {
      image,
      description,
      title: top.cleanTitle,
    };
  };

  // Pass 1: Direct title lookup with redirects=1 & pilicense=any
  // Handles exact Nintendo/console titles and redirects like "Mario Kart 8 Deluxe" -> "Mario Kart 8", "Luigi's Mansion 3", etc.!
  const directCandidates = [query, `${query} (video game)`];
  const directUrl = `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages|extracts&pilicense=any&exintro=1&explaintext=1&exsentences=2&piprop=original|thumbnail&pithumbsize=900&titles=${encodeURIComponent(
    directCandidates.join('|')
  )}`;
  const directRes = await fetchWithTimeout(directUrl, 7500);
  if (directRes) {
    try {
      const json = (await directRes.json()) as { query?: { pages?: Record<string, WikiPage> } };
      const hit = await tryExtractFromPages(Object.values(json.query?.pages || {}), 0.55);
      if (hit?.image) return hit;
    } catch {
      // Fall through to search
    }
  }

  // Pass 2: Full Wikipedia search with gsrlimit=10 & pilicense=any (includes fair-use game box art!)
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages|extracts&pilicense=any&exintro=1&explaintext=1&exsentences=2&piprop=original|thumbnail&pithumbsize=900&generator=search&gsrsearch=${encodeURIComponent(
    `${query} video game`
  )}&gsrlimit=10`;
  const searchRes = await fetchWithTimeout(searchUrl, 8000);
  if (!searchRes) return {};

  try {
    const json = (await searchRes.json()) as { query?: { pages?: Record<string, WikiPage> } };
    const hit = await tryExtractFromPages(Object.values(json.query?.pages || {}), 0.58);
    return hit || {};
  } catch {
    return {};
  }
}

/**
 * Automatically searches the internet for verified high-res cover art, hero wallpaper,
 * official clean title, description, developer, and genre for any game.
 */
export async function fetchOnlineArtworkForGame(
  title: string,
  externalId?: string,
  executablePath?: string,
  workingDir?: string
): Promise<ArtworkDownloadResult> {
  // 1. Direct Steam AppID lookup if already known
  if (externalId && /^\d+$/.test(externalId)) {
    const direct = await fetchSteamArtworkAndMetaByAppId(externalId);
    if (direct.coverImage || direct.heroImage || direct.description) {
      return {
        coverImage: direct.coverImage,
        heroImage: direct.heroImage,
        description: direct.description,
        developer: direct.developer,
        genre: direct.genre,
        matchedTitle: direct.name || cleanGameTitle(title),
        source: 'Steam Store',
      };
    }
  }

  const queries = buildSearchQueries(title, executablePath, workingDir);
  if (queries.length === 0) return {};

  // 2. Try Steam Store across all candidate queries (cleaned title -> shorthand -> install folder name)
  for (const q of queries) {
    const steamMatch = await searchSteamAppId(q);
    if (steamMatch) {
      const res = await fetchSteamArtworkAndMetaByAppId(steamMatch.appId, steamMatch.tinyImage);
      if (res.coverImage || res.heroImage || res.description) {
        return {
          coverImage: res.coverImage,
          heroImage: res.heroImage,
          description: res.description,
          developer: res.developer,
          genre: res.genre,
          matchedTitle: res.name || steamMatch.name,
          source: 'Steam Store',
        };
      }
    }
  }

  // 3. Fallback: CheapShark across candidate queries (with strict match gate)
  for (const q of queries) {
    const cs = await searchCheapSharkFallback(q);
    if (cs?.steamAppId) {
      const res = await fetchSteamArtworkAndMetaByAppId(cs.steamAppId, cs.thumb);
      if (res.coverImage || res.heroImage || res.description) {
        return {
          coverImage: res.coverImage,
          heroImage: res.heroImage,
          description: res.description,
          developer: res.developer,
          genre: res.genre,
          matchedTitle: res.name || cs.name,
          source: 'Steam Store',
        };
      }
    }
  }

  // 4. Fallback: Wikipedia video game summary & key art (with strict match gate — great for exclusives/emulators)
  for (const q of queries) {
    const wiki = await searchWikipediaGameInfo(q);
    if (wiki.image || wiki.description) {
      return {
        coverImage: wiki.image,
        heroImage: wiki.image,
        description: wiki.description,
        matchedTitle: wiki.title || q,
        source: 'Wikipedia',
      };
    }
  }

  return {};
}

function needsMetadataOrArtwork(g: GameEntry): boolean {
  if (!g.coverImage || !g.heroImage) return true;
  if (g.isCustomEdited) return false;
  const isGenericDesc =
    !g.description ||
    /^(installed via |drm-free game installed via |local pc game detected in |game shortcut detected in )/i.test(
      g.description.trim()
    );
  const hasNoisyTitle = /\bshortcut\b|_|\.(exe|lnk)$/i.test(g.title);
  return isGenericDesc || hasNoisyTitle;
}

/**
 * Downloads missing cover posters, hero wallpapers, descriptions, and official titles
 * for all games in the library using bounded concurrency (3 parallel workers).
 */
export async function downloadMissingArtworkForLibrary(
  onGameUpdated?: (games: GameEntry[]) => void
): Promise<BulkArtworkResult> {
  const allGames = db.getGames();
  const targets = allGames.filter(needsMetadataOrArtwork);

  let downloaded = 0;
  const concurrency = 3;
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      const idx = cursor++;
      const game = targets[idx];
      if (!game) continue;

      try {
        const res = await fetchOnlineArtworkForGame(
          game.title,
          game.source === 'steam' ? game.externalId : undefined,
          game.executablePath,
          game.workingDir
        );

        if (
          res.coverImage ||
          res.heroImage ||
          res.description ||
          res.developer ||
          res.genre ||
          res.matchedTitle
        ) {
          db.updateGameMetadataOnline(game.id, {
            title: res.matchedTitle,
            coverImage: res.coverImage,
            heroImage: res.heroImage,
            description: res.description,
            developer: res.developer,
            genre: res.genre,
          });
          downloaded++;
          onGameUpdated?.(db.getGames());
        }
      } catch (err) {
        console.error(`[MetadataFetcher] Error fetching info for ${game.title}:`, err);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));

  return {
    attempted: targets.length,
    downloaded,
    games: db.getGames(),
  };
}
