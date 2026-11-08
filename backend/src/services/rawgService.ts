// backend/src/services/rawgService.ts
import { getGameDifficulty } from './difficultyService';

// IGDB is the primary metadata provider; RAWG is the fallback (see gameMetadata.ts).
import {
  browseGamesFromIgdb,
  searchGamesFromIgdb,
  getGameDetailsFromIgdb,
} from './igdbService';
import { createMetadataRouter, MetadataSource, parsePrimarySource } from './gameMetadata';


interface RawgNamedItem {
  id?: number;
  name?: string | null;
  slug?: string | null;
}

const joinRawgNames = (items: (RawgNamedItem | null | undefined)[] | null | undefined): string => {
  if (!Array.isArray(items)) return '';
  return items
    .map((item) => (typeof item?.name === 'string' ? item.name.trim() : ''))
    .filter((name) => name.length > 0)
    .join(', ');
};

interface RawgGame {
  id: number;
  name: string;
  slug?: string;
  released: string | null;
  background_image: string | null;
  genres?: (RawgNamedItem | null)[] | null;
  platforms?: ({ platform?: RawgNamedItem | null } | null)[] | null;
  tags?: (RawgNamedItem | null)[] | null;
  esrb_rating?: { id?: number; name: string; slug?: string } | null;
  ratings_count?: number;
  reviews_count?: number;
  added?: number;
  metacritic?: number | null;
  playtime?: number | null;
  rating?: number | null;
}

interface RawgSearchResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: RawgGame[];
}

export interface CatalogGame {
  external_api_id: string;
  /** Which provider external_api_id belongs to. IGDB and RAWG IDs are not interchangeable. */
  api_source: MetadataSource;
  title: string;
  genre: string;
  platforms: string;
  cover_image_url: string | null;
  release_date: string | null;
  playtime: number;
  age_rating?: string | null;
  difficulty?: string | null;
  rating?: number | null;
  rawg_rating?: number | null;
}

export interface CatalogResponse {
  games: CatalogGame[];
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean; hasPrev: boolean };
}

export interface FilterOptions {
  excludeAdult?: boolean;
  officialOnly?: boolean;
  playtime?: string;
}

const RAWG_BASE_URL = 'https://api.rawg.io/api';
const RAWG_API_KEY = process.env.RAWG_API_KEY;
// Fail fast so the IGDB fallback (and the UI) never hangs on a stalled RAWG request
const RAWG_TIMEOUT_MS = 6000;

if (!RAWG_API_KEY) {
  throw new Error('Missing RAWG API key.');
}

const releasedDateRange = (): string => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)!.value;
  return `0001-01-01,${part('year')}-${part('month')}-${part('day')}`;
};

const NSFW_TERMS = [
  'hentai', 'nude', 'nsfw', 'erotic', 'waifu', 'sex', 'ecchi',
  'succubus', 'lewd', 'adult', 'yuri', 'yaoi', 'sensual', 'uncensored',
  'porn', 'sexual-content', 'nudity', 'mature'
];

// Target specific fan projects, clones, and ROM hacks
const FAN_TERMS = [
  'fan made', 'fangame', 'fan-game', 'fan game', 'fanmade', 'unofficial',
  'homebrew', 'demake', 'rom hack', 'romhack', 'fan port', 'fanport',
  'scratch', 'pico-8', 'mugen', 'mugan', 'rpgmaker', 'rpg maker',
  'latam edition', '-like', 'dark links quest', 'trident of power'
];

// Non-game add-ons (soundtracks, cosmetic packs, season passes)
const NON_GAME_TERMS = [
  'soundtrack', 'original soundtrack', ' ost', 'season pass',
  'expansion pass', 'dlc pack', 'content pack', 'costume pack',
  'skin pack', 'item pack', 'booster pack', 'wallpaper pack', 'artbook'
];

const NINTENDO_EXCLUSIVE_FRANCHISES = [
  'mario', 'zelda', 'pokemon', 'pokémon', 'metroid', 'kirby',
  'donkey kong', 'smash bros', 'star fox', 'fire emblem', 'animal crossing'
];

const NINTENDO_PLATFORM_TERMS = [
  'nintendo', 'switch', 'wii', 'game boy', 'gba', 'gbc', 'ds', '3ds',
  'nes', 'snes', 'gamecube', 'n64', 'virtual console', 'famicom'
];

export function resolveDifficultyFromTitle(title: string): string {
  const diffData = getGameDifficulty(title);
  if (!diffData) return 'Medium';

  const easy = diffData.simple + diffData.easy;
  const normal = diffData.justRight;
  const hard = diffData.tough + diffData.unforgiving;

  if (hard >= 35 || (hard > normal && hard > easy)) {
    return 'Hard';
  }

  if (easy >= 35 || (easy > normal && easy > hard)) {
    return 'Easy';
  }

  return 'Medium';
}

/**
 * Shared playtime range check ("min,max" in hours), used by both the RAWG and IGDB paths.
 * Games with unknown playtime (0/null) are only kept for the "short" bucket (min <= 1).
 */
export const matchesPlaytimeRange = (
  playtime: number | null | undefined,
  range?: string
): boolean => {
  if (!range) return true;
  const [minStr, maxStr] = range.split(',');
  const minHours = parseFloat(minStr) || 0;
  const maxHours = parseFloat(maxStr) || 9999;
  const pt = playtime || 0;
  if (pt > 0) return pt >= minHours && pt <= maxHours;
  return minHours <= 1;
};

const getCatalogPage = async (
  filter: Record<string, string>,
  page: number,
  pageSize: number,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
): Promise<CatalogResponse> => {
  // Query with headroom so in-memory filters don't leave results short
  const fetchSize = options.officialOnly ? Math.min(pageSize + 15, 40) : pageSize;

  const params = new URLSearchParams({
    key: RAWG_API_KEY!,
    ...filter,
    page: String(page),
    page_size: String(fetchSize),
  });

  if (options.excludeAdult) {
    params.set('exclude_adult', 'true');
  }

  const response = await fetch(`${RAWG_BASE_URL}/games?${params}`, {
    signal: AbortSignal.timeout(RAWG_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`RAWG API request failed with status ${response.status}`);
  }

  const data = (await response.json()) as RawgSearchResponse;
  let results = data.results || [];

  if (Array.isArray(results)) {
    results = results.filter((game) => {
      const lowerTitle = (game.name || '').toLowerCase();
      const lowerSlug = (game.slug || '').toLowerCase();
      const tags = (game.tags || []).map((t) => (t?.slug || t?.name || '').toLowerCase());
      const platformNames = (game.platforms || [])
        .map((p) => (p?.platform?.name || '').toLowerCase())
        .join(' ');

      // 1. SFW Content Check
      if (options.excludeAdult) {
        const hasAdultName = NSFW_TERMS.some((kw) => lowerTitle.includes(kw) || lowerSlug.includes(kw));
        const hasAdultTag = tags.some((t) => NSFW_TERMS.some((kw) => t.includes(kw)));
        const isAdultRated = (game.esrb_rating?.name || '').toLowerCase().includes('adults only');
        if (hasAdultName || hasAdultTag || isAdultRated) return false;
      }

      // 2. Official Games Check (Without breaking remasters/remakes)
      if (options.officialOnly) {
        // Exclude standalone soundtracks and DLC-only packs
        const isNonGameItem = NON_GAME_TERMS.some((kw) => lowerTitle.includes(kw));
        if (isNonGameItem) return false;

        // Exclude explicit fan keywords
        const isFanTitleOrSlug = FAN_TERMS.some((kw) => lowerTitle.includes(kw) || lowerSlug.includes(kw));
        const hasFanTag = tags.some((t) => FAN_TERMS.some((kw) => t.includes(kw)));
        if (isFanTitleOrSlug || hasFanTag) return false;

        // Franchise Protection: Genuine console franchises must have console platform support
        const isNintendoIP = NINTENDO_EXCLUSIVE_FRANCHISES.some((ip) => lowerTitle.includes(ip));
        const hasNintendoHardware = NINTENDO_PLATFORM_TERMS.some((term) => platformNames.includes(term));

        if (isNintendoIP && !hasNintendoHardware) {
          return false;
        }

        const ratingsCount = game.ratings_count || 0;
        const reviewsCount = game.reviews_count || 0;
        const addedCount = game.added || 0;
        const hasOfficialCert = Boolean(game.esrb_rating) || Boolean(game.metacritic);

        // Filter out zero-engagement hobbyist uploads (PC-only with no reviews/ratings)
        const isPcOnly = platformNames.length > 0 && !platformNames.includes('playstation') && !platformNames.includes('xbox') && !hasNintendoHardware;
        if (!hasOfficialCert && isPcOnly && ratingsCount === 0 && reviewsCount === 0 && addedCount < 10) {
          return false;
        }
      }

      // 3. Playtime range check
      if (!matchesPlaytimeRange(game.playtime, options.playtime)) return false;

      return true;
    });
  }

  const finalGames = results.slice(0, pageSize);

  return {
    games: finalGames.map((game) => {
      const communityRating = typeof game.rating === 'number' && game.rating > 0 ? game.rating : null;
      return {
        external_api_id: game.id.toString(),
        api_source: 'rawg',
        title: game.name,
        genre: joinRawgNames(game.genres),
        platforms: joinRawgNames(
          Array.isArray(game.platforms) ? game.platforms.map((item) => item?.platform) : null
        ),
        cover_image_url: game.background_image,
        release_date: game.released,
        playtime: game.playtime || 0,
        age_rating: game.esrb_rating?.name ?? null,
        difficulty: resolveDifficultyFromTitle(game.name),
        rating: communityRating,
        rawg_rating: communityRating,
      };
    }),
    pagination: {
      page,
      pageSize,
      total: data.count,
      hasMore: data.next !== null || results.length > pageSize,
      hasPrev: page > 1,
    },
  };
};

const searchGamesFromRawg = (
  query: string,
  page = 1,
  pageSize = 20,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
): Promise<CatalogResponse> => getCatalogPage({ search: query }, page, pageSize, options);

const browseGamesFromRawg = (
  genres: string | undefined,
  page = 1,
  pageSize = 20,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
): Promise<CatalogResponse> =>
  getCatalogPage(
    {
      ...(genres ? { genres } : {}),
      ordering: options.officialOnly ? '-added' : '-released',
      dates: releasedDateRange(),
    },
    page,
    pageSize,
    options
  );

const getGameDetailsFromRawg = async (gameId: string) => {
  const url = `${RAWG_BASE_URL}/games/${encodeURIComponent(gameId)}?key=${RAWG_API_KEY}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(RAWG_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`RAWG API request failed with status ${response.status}`);
  }
  const game = (await response.json()) as any;
  const communityRating = typeof game.rating === 'number' && game.rating > 0 ? game.rating : null;

  return {
    external_api_id: game.id.toString(),
    api_source: 'rawg' as const,
    title: game.name,
    description: game.description_raw,
    genre: joinRawgNames(game.genres),
    platforms: joinRawgNames(
      Array.isArray(game.platforms) ? game.platforms.map((item: any) => item?.platform) : null
    ),
    developers: joinRawgNames(game.developers),
    publishers: joinRawgNames(game.publishers),
    cover_image_url: game.background_image,
    release_date: game.released,
    playtime: game.playtime || 0,
    age_rating: game.esrb_rating?.name ?? null,
    metacritic: game.metacritic,
    rating: communityRating,
    rawg_rating: communityRating,
    website: game.website,
    difficulty: resolveDifficultyFromTitle(game.name),
  };
};

export type GameDetails = Awaited<ReturnType<typeof getGameDetailsFromRawg>> | Awaited<ReturnType<typeof getGameDetailsFromIgdb>>;

// GAME_METADATA_PRIMARY=rawg switches the order back; anything else (or unset) means IGDB first.
const metadata = createMetadataRouter<CatalogResponse, GameDetails>(
  {
    igdb: {
      search: (query, page, pageSize, options) => searchGamesFromIgdb(query, page, pageSize, options as FilterOptions),
      browse: (genres, page, pageSize, options) => browseGamesFromIgdb(genres ?? '', page, pageSize, options as FilterOptions),
      details: (id) => getGameDetailsFromIgdb(id),
    },
    rawg: {
      search: (query, page, pageSize, options) => searchGamesFromRawg(query, page, pageSize, options as FilterOptions),
      browse: (genres, page, pageSize, options) => browseGamesFromRawg(genres, page, pageSize, options as FilterOptions),
      details: (id) => getGameDetailsFromRawg(id),
    },
  },
  { primary: parsePrimarySource(process.env.GAME_METADATA_PRIMARY) }
);

export const searchGames = (
  query: string,
  page = 1,
  pageSize = 20,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
): Promise<CatalogResponse> => metadata.search(query, page, pageSize, options);

export const browseGames = (
  genres: string | undefined,
  page = 1,
  pageSize = 20,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
): Promise<CatalogResponse> => metadata.browse(genres, page, pageSize, options);

/**
 * Full details for one game. `source` must be the provider the ID came from; it defaults to
 * 'rawg' because every game cached before IGDB became primary has a RAWG ID.
 */
export const getGameDetails = (gameId: string, source: MetadataSource = 'rawg'): Promise<GameDetails> =>
  metadata.details(gameId, source);
