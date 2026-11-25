import {createIgdbTransport} from './igdbTransport';
import {fenceVectorProvider} from './vectorProvider';
// backend/src/services/igdbService.ts
import {
  CatalogGame,
  CatalogResponse,
  FilterOptions,
  resolveDifficultyFromTitle,
  matchesPlaytimeRange,
} from './rawgService';
import { IGDB_STANDALONE_GAME_FILTER } from './gameTypeFilters';

const {queryIgdb}=createIgdbTransport({clientId:process.env.TWITCH_CLIENT_ID,clientSecret:process.env.TWITCH_CLIENT_SECRET});

/**
 * Genre mapping from RAWG slugs to IGDB Genre IDs
 */
const IGDB_GENRE_MAP: Record<string, number> = {
  'action': 4,
  'shooter': 5,
  'role-playing-games-rpg': 12,
  'strategy': 15,
  'adventure': 31,
  'indie': 32,
  'puzzle': 9,
  'racing': 10,
  'fighting': 11,
  'sports': 14,
  'platformer': 8,
};

function buildCoverUrl(imageId?: string): string | null {
  if (!imageId) return null;
  return `https://images.igdb.com/igdb/image/upload/t_cover_big/${imageId}.jpg`;
}

/**
 * Looks up real "time to beat" data from IGDB for a batch of game IDs.
 * Returns hours keyed by game ID (main story preferred, then fastest, then completionist).
 * Never throws: a failed lookup just means playtime is unknown (0) for those games.
 */
async function fetchPlaytimeHours(ids: (string | number)[]): Promise<Map<string, number>> {
  const hoursById = new Map<string, number>();
  const cleanIds = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id));
  if (cleanIds.length === 0) return hoursById;

  try {
    const rows = await queryIgdb(
      'game_time_to_beats',
      `fields game_id, hastily, normally, completely; where game_id = (${cleanIds.join(',')}); limit ${Math.min(cleanIds.length, 500)};`
    );
    for (const row of rows) {
      const seconds = row.normally || row.hastily || row.completely || 0;
      const hours = Math.round(seconds / 3600);
      if (row.game_id && hours > 0) hoursById.set(String(row.game_id), hours);
    }
  } catch (err) {
    fenceVectorProvider('igdb');
    console.warn('[IGDB] Time-to-beat lookup failed; playtime will be unknown.');
  }
  return hoursById;
}

function normalizeIgdbGame(game: any, playtimeHours = 0): CatalogGame {
  const genresStr = Array.isArray(game.genres)
    ? game.genres.map((g: any) => g.name).filter(Boolean).join(', ')
    : '';

  const platformsStr = Array.isArray(game.platforms)
    ? game.platforms.map((p: any) => p.name).filter(Boolean).join(', ')
    : '';

  // IGDB ratings are 0-100; scale to 5.0
  const normalizedRating =
    typeof game.total_rating === 'number' && game.total_rating > 0
      ? Number((game.total_rating / 20).toFixed(2))
      : typeof game.rating === 'number' && game.rating > 0
      ? Number((game.rating / 20).toFixed(2))
      : null;

  const releaseDate = game.first_release_date
    ? new Date(game.first_release_date * 1000).toISOString().split('T')[0]
    : null;

  return {
    external_api_id: String(game.id),
    api_source: 'igdb', // IGDB IDs are only valid with api_source 'igdb' (never looked up on RAWG)
    title: game.name || 'Untitled Game',
    genre: genresStr || 'Action',
    platforms: platformsStr || 'PC',
    cover_image_url: buildCoverUrl(game.cover?.image_id),
    release_date: releaseDate,
    playtime: playtimeHours, // Real IGDB time-to-beat hours (0 = unknown)
    age_rating: game.age_ratings?.[0]?.rating_cover_url ? 'ESRB: Teen' : null,
    difficulty: resolveDifficultyFromTitle(game.name),
    rating: normalizedRating,
    rawg_rating: normalizedRating,
  };
}

export async function browseGamesFromIgdb(
  genreSlug: string,
  page = 1,
  pageSize = 20,
  options: FilterOptions = {}
): Promise<CatalogResponse> {
  // Over-fetch when a playtime filter is active so filtering doesn't leave short pages.
  // Each page maps to its own fixed window of `fetchSize` raw results, so pages never overlap.
  const fetchSize = options.playtime ? Math.min(pageSize * 3, 100) : pageSize;
  const offset = (page - 1) * fetchSize;
  const genreId = IGDB_GENRE_MAP[genreSlug.toLowerCase().trim()];

  let whereClause = `version_parent = null & ${IGDB_STANDALONE_GAME_FILTER} & cover.image_id != null`;
  if (genreId) {
    whereClause += ` & genres = [${genreId}]`;
  }

  const query = `
    fields name, summary, cover.image_id, genres.name, platforms.name, total_rating, rating, first_release_date;
    where ${whereClause};
    sort total_rating_count desc;
    limit ${fetchSize};
    offset ${offset};
  `;

  const results = await queryIgdb('games', query);
  const hoursById = await fetchPlaytimeHours(results.map((g: any) => g.id));
  const games = results
    .map((g: any) => normalizeIgdbGame(g, hoursById.get(String(g.id)) ?? 0))
    .filter((g: CatalogGame) => matchesPlaytimeRange(g.playtime, options.playtime))
    .slice(0, pageSize);

  return {
    games,
    pagination: {
      page,
      pageSize,
      total: 500,
      hasMore: results.length === fetchSize,
      hasPrev: page > 1,
    },
  };
}

export async function searchGamesFromIgdb(
  queryStr: string,
  page = 1,
  pageSize = 20,
  options: FilterOptions = {}
): Promise<CatalogResponse> {
  const fetchSize = options.playtime ? Math.min(pageSize * 3, 100) : pageSize;
  const offset = (page - 1) * fetchSize;
  const sanitizedQuery = queryStr.replace(/"/g, '\\"');

  const query = `
    search "${sanitizedQuery}";
    fields name, summary, cover.image_id, genres.name, platforms.name, total_rating, rating, first_release_date;
    where version_parent = null & ${IGDB_STANDALONE_GAME_FILTER};
    limit ${fetchSize};
    offset ${offset};
  `;

  const results = await queryIgdb('games', query);
  const hoursById = await fetchPlaytimeHours(results.map((g: any) => g.id));
  const games = results
    .map((g: any) => normalizeIgdbGame(g, hoursById.get(String(g.id)) ?? 0))
    .filter((g: CatalogGame) => matchesPlaytimeRange(g.playtime, options.playtime))
    .slice(0, pageSize);

  return {
    games,
    pagination: {
      page,
      pageSize,
      total: results.length,
      hasMore: results.length === fetchSize,
      hasPrev: page > 1,
    },
  };
}

export async function getGameDetailsFromIgdb(gameId: string) {
  // The ID is interpolated into an Apicalypse query, so only plain positive integers are accepted.
  if (!/^[1-9]\d{0,18}$/.test(String(gameId))) {
    throw new Error(`Invalid IGDB game ID: ${gameId}`);
  }
  const query = `
    fields name, summary, storyline, cover.image_id, genres.name, platforms.name, total_rating, rating, first_release_date, involved_companies.company.name, websites.url;
    where id = ${gameId};
    limit 1;
  `;

  const results = await queryIgdb('games', query);
  if (!results.length) {
    throw new Error(`Game ID ${gameId} not found in IGDB`);
  }

  const game = results[0];
  const hoursById = await fetchPlaytimeHours([game.id]);
  const normalized = normalizeIgdbGame(game, hoursById.get(String(game.id)) ?? 0);

  return {
    ...normalized,
    description: game.summary || game.storyline || null,
    developers: game.involved_companies?.[0]?.company?.name || null,
    publishers: game.involved_companies?.[1]?.company?.name || null,
    metacritic: game.total_rating ? Math.round(game.total_rating) : null,
    website: game.websites?.[0]?.url || null,
  };
}
