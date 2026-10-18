// backend/src/services/rawgService.ts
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
  esrb_rating?: { name: string } | null;
  ratings_count?: number;
  playtime?: number | null;
}

interface RawgSearchResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: RawgGame[];
}

export interface CatalogGame {
  external_api_id: string;
  api_source: 'rawg';
  title: string;
  genre: string;
  platforms: string;
  cover_image_url: string | null;
  release_date: string | null;
  playtime: number;
  age_rating?: string | null;
}

export interface CatalogResponse {
  games: CatalogGame[];
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean; hasPrev: boolean };
}

export interface FilterOptions {
  excludeAdult?: boolean;
  officialOnly?: boolean;
  playtime?: string; // "1,10", "10,30", "30,100"
}

const RAWG_BASE_URL = 'https://api.rawg.io/api';
const RAWG_API_KEY = process.env.RAWG_API_KEY;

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

const FAN_TERMS = [
  'fan made', 'fangame', 'fan-game', 'unofficial', 'homebrew',
  'demake', 'tribute', 'hack', 'clone', 'remake by', 'edition by', 'fan port'
];

const getCatalogPage = async (
  filter: Record<string, string>,
  page: number,
  pageSize: number,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
): Promise<CatalogResponse> => {
  const params = new URLSearchParams({
    key: RAWG_API_KEY!,
    ...filter,
    page: String(page),
    page_size: String(pageSize),
  });

  if (options.excludeAdult) {
    params.set('exclude_adult', 'true');
  }
  if (options.officialOnly) {
    params.set('exclude_additions', 'true');
  }

  const response = await fetch(`${RAWG_BASE_URL}/games?${params}`);
  if (!response.ok) {
    throw new Error(`RAWG API request failed with status ${response.status}`);
  }

  const data = (await response.json()) as RawgSearchResponse;
  let results = data.results || [];

  if (Array.isArray(results)) {
    // 1. Adult & Fan Filtering
    results = results.filter((game) => {
      const lowerTitle = (game.name || '').toLowerCase();
      const tags = (game.tags || []).map((t) => (t?.slug || t?.name || '').toLowerCase());
      const genres = (game.genres || []).map((g) => (g?.slug || g?.name || '').toLowerCase());

      if (options.excludeAdult) {
        const hasAdultName = NSFW_TERMS.some((kw) => lowerTitle.includes(kw));
        const hasAdultTag = tags.some((t) => NSFW_TERMS.some((kw) => t.includes(kw)));
        const isAdultRated = (game.esrb_rating?.name || '').toLowerCase().includes('adults only');
        if (hasAdultName || hasAdultTag || isAdultRated) return false;
      }

      if (options.officialOnly) {
        const isFanTitle = FAN_TERMS.some((kw) => lowerTitle.includes(kw));
        const hasFanTag = tags.some((t) => FAN_TERMS.some((kw) => t.includes(kw)));
        const isAmateurUpload = (game.ratings_count || 0) < 5 && genres.includes('indie');
        if (isFanTitle || hasFanTag || isAmateurUpload) return false;
      }

      return true;
    });

    // 2. Playtime Filtering (In-memory range check)
    if (options.playtime) {
      const [minStr, maxStr] = options.playtime.split(',');
      const minHours = parseFloat(minStr) || 0;
      const maxHours = parseFloat(maxStr) || 9999;

      results = results.filter((game) => {
        const pt = game.playtime || 0;
        // If game has recorded playtime, verify bounds
        if (pt > 0) {
          return pt >= minHours && pt <= maxHours;
        }
        // If playtime is 0 (unrecorded in RAWG summary), don't discard if looking for short games (<10h)
        return minHours <= 1;
      });
    }
  }

  return {
    games: results.map((game) => ({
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
    })),
    pagination: {
      page,
      pageSize,
      total: data.count,
      hasMore: data.next !== null,
      hasPrev: data.previous !== null,
    },
  };
};

export const searchGames = (
  query: string,
  page = 1,
  pageSize = 20,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
) =>
  getCatalogPage(
    {
      search: query,
      ordering: '-relevance',
      dates: releasedDateRange(),
    },
    page,
    pageSize,
    options
  );

export const browseGames = (
  genres: string,
  page = 1,
  pageSize = 20,
  options: FilterOptions = { excludeAdult: true, officialOnly: true }
) =>
  getCatalogPage(
    {
      genres,
      ordering: options.officialOnly ? '-added' : '-released',
      dates: releasedDateRange(),
    },
    page,
    pageSize,
    options
  );

export const getGameDetails = async (gameId: string) => {
  const url = `${RAWG_BASE_URL}/games/${encodeURIComponent(gameId)}?key=${RAWG_API_KEY}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`RAWG API request failed with status ${response.status}`);
  }
  const game = (await response.json()) as any;
  return {
    external_api_id: game.id.toString(),
    api_source: 'rawg',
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
    website: game.website,
  };
};
