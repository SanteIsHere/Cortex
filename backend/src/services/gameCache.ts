import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { gameInputSchema, GameInput, validate } from '../database/validation';
import { transaction } from '../database/transaction';

export type MetadataFetcher = (id: string, source: 'rawg' | 'igdb') => Promise<Record<string, any>>;

function usableImage(value: unknown): string | null {
  return typeof value === 'string' && value.trim() && value.trim().length <= 500 ? value.trim() : null;
}

function relationshipNames(value: unknown, platform = false): string[] {
  const entries = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [];
  return entries.flatMap((entry) => {
    const name = typeof entry === 'string' ? entry : platform ? entry?.platform?.name ?? entry?.name : entry?.name;
    return typeof name === 'string' && name.trim() && name.trim().length <= 100 ? [name.trim()] : [];
  });
}

function mergeNames(supplied: string[], fetched: string[]): string[] {
  const names = new Map<string, string>();
  for (const name of [...supplied, ...fetched]) {
    const key = name.toLowerCase();
    if (!names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}

export async function prepareGame(input: unknown, fetchMetadata: MetadataFetcher): Promise<GameInput> {
  const game = validate(gameInputSchema, input);
  const background = usableImage(game.background_image);
  const suppliedCover = usableImage(game.cover_image_url);

  let details: Record<string, any> = {};
  if (
    (!background && !suppliedCover) ||
    game.metacritic === undefined ||
    game.website === undefined ||
    (game.rawg_rating === undefined && game.rating === undefined) ||
    !game.genres?.length ||
    !game.platforms?.length
  ) {
    try {
      // Never let a slow metadata provider block saving to the library
      details =
        (await Promise.race([
          fetchMetadata(game.id, game.api_source),
          new Promise<Record<string, any>>((_, reject) =>
            setTimeout(() => reject(new Error('Metadata lookup timed out')), 5000)
          ),
        ])) || {};
    } catch {
      /* allow partial cache */
    }
  }

  const genres = mergeNames(
    (game.genres || []).map((item) => item.name),
    [...relationshipNames(details.genre), ...relationshipNames(details.genres)]
  );

  const platforms = mergeNames(
    (game.platforms || []).map((item) => item.platform.name),
    relationshipNames(details.platforms, true)
  );

  const resolvedRating = game.rawg_rating ?? game.rating ?? details.rawg_rating ?? details.rating ?? null;

  return validate(gameInputSchema, {
    ...game,
    background_image: background,
    cover_image_url: suppliedCover ?? background ?? usableImage(details.cover_image_url) ?? usableImage(details.background_image),
    description_raw: game.description_raw ?? details.description,
    playtime: game.playtime ?? details.playtime,
    released: game.released ?? details.release_date,
    age_rating: game.age_rating ?? details.age_rating,
    developer: game.developer ?? details.developers,
    publisher: game.publisher ?? details.publishers,
    metacritic: game.metacritic ?? details.metacritic,
    website: game.website ?? details.website,
    rawg_rating: resolvedRating,
    genres: genres.map((name) => ({ name })),
    platforms: platforms.map((name) => ({ platform: { name } })),
  });
}

export async function writeGame(connection: PoolConnection, game: GameInput): Promise<number> {
  const image = game.background_image || game.cover_image_url || null;
  const rating = game.rawg_rating ?? game.rating ?? null;

  const columns = [
    'title',
    'description',
    'cover_image_url',
    'average_playtime_hours',
    'release_date',
    'age_rating',
    'developer',
    'publisher',
    'metacritic',
    'website',
    'difficulty',
    'completion_time_hours',
    'rawg_rating',
  ];

  const values = [
    game.name,
    game.description_raw ?? null,
    image,
    game.playtime ?? null,
    game.released ?? null,
    game.age_rating ?? null,
    game.developer || null,
    game.publisher || null,
    game.metacritic ?? null,
    game.website || null,
    game.difficulty ?? null,
    game.completion_time_hours ?? null,
    rating,
  ];

  await connection.execute(
    `INSERT INTO games (api_source, external_api_id, ${columns.join(', ')})
     VALUES (?, ?, ${columns.map(() => '?').join(', ')})
     ON DUPLICATE KEY UPDATE ${columns
       .map(
         (column) =>
           `${column} = COALESCE(${
             ['title', 'description', 'cover_image_url', 'age_rating', 'developer', 'publisher', 'website', 'difficulty'].includes(column)
               ? `NULLIF(${column}, '')`
               : column
           }, VALUES(${column}))`
       )
       .join(', ')}`,
    [game.api_source, game.id, ...values]
  );

  const [rows] = await connection.query<RowDataPacket[]>(
    'SELECT game_id FROM games WHERE api_source = ? AND external_api_id = ? FOR UPDATE',
    [game.api_source, game.id]
  );
  const gameId = Number(rows[0].game_id);

  for (const name of [...new Set((game.genres || []).map((item) => item.name))].sort()) {
    await connection.execute('INSERT INTO genres (name) VALUES (?) ON DUPLICATE KEY UPDATE name = name', [name]);
    await connection.execute(
      'INSERT INTO game_genres (game_id, genre_id) SELECT ?, genre_id FROM genres WHERE name = ? ON DUPLICATE KEY UPDATE game_id = game_id',
      [gameId, name]
    );
  }

  for (const name of [...new Set((game.platforms || []).map((item) => item.platform.name))].sort()) {
    await connection.execute('INSERT INTO platforms (name) VALUES (?) ON DUPLICATE KEY UPDATE name = name', [name]);
    await connection.execute(
      'INSERT INTO game_platforms (game_id, platform_id) SELECT ?, platform_id FROM platforms WHERE name = ? ON DUPLICATE KEY UPDATE game_id = game_id',
      [gameId, name]
    );
  }

  return gameId;
}

export async function cacheGame(pool: Pool, input: unknown, fetchMetadata: MetadataFetcher): Promise<number> {
  const game = await prepareGame(input, fetchMetadata);
  return transaction(pool, (connection) => writeGame(connection, game));
}
