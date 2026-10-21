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
  esrb_rating?: { id?: number; name: string; slug?: string } | null;
  ratings_count?: number;
  reviews_count?: number;
  metacritic?: number | null;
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

// Explicit adult terms blacklist for games that bypass RAWG's native flag
const NSFW_TERMS = [
  'hentai', 'nude', 'nsfw', 'erotic', 'waifu', 'sex', 'ecchi',
  'succubus', 'lewd', 'adult', 'yuri', 'yaoi', 'sensual', 'uncensored',
  'porn', 'sexual-content', 'nudity', 'mature'
];

// Expanded fan game / amateur / homebrew indicators
const FAN_TERMS = [
  'fan made', 'fangame', 'fan-game', 'unofficial', 'homebrew',
  'demake', 'tribute', 'hack', 'clone', 'remake by', 'edition by',
  'fan port', 'flashback', 'revival', 'reborn', 'engine test',
  'open-source', 'engine', 'itch.io', 'game maker', 'rpgmaker', 'mugan', 'mugen'
];

// Protected first-party console franchise names
const NINTENDO_FRANCHISES = ['mario', 'zelda', 'pokemon', 'pokémon', 'metroid', 'kirby', 'donkey kong', 'smash bros'];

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
    results = results.filter((game) => {
      const lowerTitle = (game.name || '').toLowerCase();
      const tags = (game.tags || []).map((t) => (t?.slug || t?.name || '').toLowerCase());
      const genres = (game.genres || []).map((g) => (g?.slug || g?.name || '').toLowerCase());
      const platformNames = (game.platforms || [])
        .map((p) => (p?.platform?.name || '').toLowerCase())
        .join(' ');

      // 1. Adult Content Filter
      if (options.excludeAdult) {
        const hasAdultName = NSFW_TERMS.some((kw) => lowerTitle.includes(kw));
        const hasAdultTag = tags.some((t) => NSFW_TERMS.some((kw) => t.includes(kw)));
        const isAdultRated = (game.esrb_rating?.name || '').toLowerCase().includes('adults only');
        if (hasAdultName || hasAdultTag || isAdultRated) return false;
      }

      // 2. Strict Official Releases Filter
      if (options.officialOnly) {
        // A. Title & Tag Blacklist Check
        const isFanTitle = FAN_TERMS.some((kw) => lowerTitle.includes(kw));
        const hasFanTag = tags.some((t) => FAN_TERMS.some((kw) => t.includes(kw)));
        if (isFanTitle || hasFanTag) return false;

        // B. Nintendo IP on PC only (Instant flag for unofficial fangames like "Super Mario Flashback")
        const isNintendoIP = NINTENDO_FRANCHISES.some((ip) => lowerTitle.includes(ip));
        const isOnlyOnPC = platformNames.includes('pc') && !platformNames.includes('nintendo') && !platformNames.includes('game boy') && !platformNames.includes('nes') && !platformNames.includes('snes');
        if (isNintendoIP && isOnlyOnPC) return false;

        // C. Commercial Verification Threshold:
        // Established commercial games have rating counts, Metacritic ratings, or official ESRB certificates.
        // Itch.io and amateur hobbyist submissions almost always have 0 ratings or no ESRB/Metacritic presence.
        const ratingsCount = game.ratings_count || 0;
        const reviewsCount = game.reviews_count || 0;
        const hasOfficialCert = Boolean(game.esrb_rating) || Boolean(game.metacritic);

        // Discard entries with no community engagement or official rating
        if (!hasOfficialCert && ratingsCount < 3 && reviewsCount === 0) {
          return false;
        }

        // Filter out zero-engagement indie projects
        if (genres.includes('indie') && ratingsCount < 10 && !hasOfficialCert) {
          return false;
        }
      }

      // 3. Playtime Range Check
      if (options.playtime) {
        const [minStr, maxStr] = options.playtime.split(',');
        const minHours = parseFloat(minStr) || 0;
        const maxHours = parseFloat(maxStr) || 9999;
        const pt = game.playtime || 0;
        if (pt > 0) {
          return pt >= minHours && pt <= maxHours;
        }
        return minHours <= 1;
      }

      return true;
    });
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
      search_precise: 'true',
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
