interface RawgNamedItem {
    name?: string | null;
}

// RAWG can omit metadata or return null collections/nested entries.
const joinRawgNames = (items: (RawgNamedItem | null | undefined)[] | null | undefined): string => {
    if (!Array.isArray(items)) return '';
    return items
        .map((item) => typeof item?.name === 'string' ? item.name.trim() : '')
        .filter((name) => name.length > 0)
        .join(', ');
};

interface RawgGame {
        id: number;
        name: string;
        released: string | null;
        background_image: string | null;
        genres?: (RawgNamedItem | null)[] | null;
        platforms?: ({ platform?: RawgNamedItem | null } | null)[] | null;
        }

interface RawgSearchResponse {
    count: number;
    next: string | null;
    results: RawgGame[];
}

interface CatalogGame {
    external_api_id: string;
    api_source: 'rawg';
    title: string;
    genre: string;
    platforms: string;
    cover_image_url: string | null;
    release_date: string | null;
}

interface CatalogResponse {
    games: CatalogGame[];
    pagination: { page: number; pageSize: number; total: number; hasMore: boolean };
}

export const RAWG_GENRES = [
    'action', 'adventure', 'role-playing-games-rpg', 'shooter', 'strategy',
    'sports', 'racing', 'simulation', 'puzzle', 'platformer', 'fighting',
    'indie', 'casual',
] as const;

/**
 * RAWG model that includes more detailed properties
 */
interface RawgGameDetails {
    id: number;
    name: string;
    description_raw: string;
    released: string | null;
    background_image: string | null;
    genres?: (RawgNamedItem | null)[] | null;
    platforms?: ({ platform?: RawgNamedItem | null } | null)[] | null;
    developers?: (RawgNamedItem | null)[] | null;
    publishers?: (RawgNamedItem | null)[] | null;
    esrb_rating: { name: string } | null;
  metacritic: number | null;
  rating: string;
    website: string;
}

const RAWG_BASE_URL = 'https://api.rawg.io/api';
const RAWG_API_KEY = process.env.RAWG_API_KEY;

if (!RAWG_API_KEY) {
        throw new Error('Missing RAWG API key.');
        }

const getCatalogPage = async (
    filter: ({ search: string; search_exact: 'true' } | { genres: string }) & {
        ordering: '-released';
        dates: string;
    },
    page: number,
    pageSize: number
): Promise<CatalogResponse> => {
    const params = new URLSearchParams({
        key: RAWG_API_KEY!,
        ...filter,
        page: String(page),
        page_size: String(pageSize),
    });
    const response = await fetch(`${RAWG_BASE_URL}/games?${params}`);
    if (!response.ok) {
        throw new Error(`RAWG API request failed with status ${response.status}`);
    }
    const data = await response.json() as RawgSearchResponse;
    return {
        games: data.results.map((game) => ({
            external_api_id: game.id.toString(),
            api_source: 'rawg',
            title: game.name,
            genre: joinRawgNames(game.genres),
            platforms: joinRawgNames(Array.isArray(game.platforms) ? game.platforms.map((item) => item?.platform) : null),
            cover_image_url: game.background_image,
            release_date: game.released,
        })),
        pagination: { page, pageSize, total: data.count, hasMore: data.next !== null },
    };
};

const releasedDateRange = (): string => {
    // RAWG requires both range bounds (an empty lower bound returns no games).
    // Year 0001 spans the complete historical calendar, rather than a recent cutoff.
    // Use the application's local calendar day, independent of the server timezone.
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const part = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((value) => value.type === type)!.value;
    return `0001-01-01,${part('year')}-${part('month')}-${part('day')}`;
};

export const searchGames = (query: string, page = 1, pageSize = 20) =>
    // Exact-term matching keeps date ordering from promoting loose/fuzzy matches.
    // RAWG orders the whole matched set before pagination; no page-local sorting.
    getCatalogPage({
        search: query, search_exact: 'true', ordering: '-released', dates: releasedDateRange(),
    }, page, pageSize);

export const browseGames = (genre: string, page = 1, pageSize = 20) =>
    getCatalogPage({
        genres: genre, ordering: '-released', dates: releasedDateRange(),
    }, page, pageSize);

export const getGameDetails = async (gameId: string) => {
    const url = `${RAWG_BASE_URL}/games/${encodeURIComponent(gameId)}?key=${RAWG_API_KEY}`;
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`RAWG API request failed with status ${response.status}`);
    }

    const game = await response.json() as RawgGameDetails;

    return {
        external_api_id: game.id.toString(),
        api_source: 'rawg',
        title: game.name,
        description: game.description_raw,
        genre: joinRawgNames(game.genres),
        platforms: joinRawgNames(Array.isArray(game.platforms) ? game.platforms.map((item) => item?.platform) : null),
        developers: joinRawgNames(game.developers),
        publishers: joinRawgNames(game.publishers),
        cover_image_url: game.background_image,
        release_date: game.released,
        age_rating: game.esrb_rating?.name ?? null,
        metacritic: game.metacritic,
        website: game.website,
    };
};
