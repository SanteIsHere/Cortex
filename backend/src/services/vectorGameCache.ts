import type { MetadataSource } from './gameMetadata';
import type { VectorDatabaseValue } from '../database/vectorDatabase';

export interface GameCacheDatabase {
  read(sql: string, values?: readonly VectorDatabaseValue[]): Promise<unknown>;
  write(sql: string, values?: readonly VectorDatabaseValue[]): Promise<unknown>;
}
interface CacheDetails { cover_image_url?: string | null; rating?: number | null; description?: string | null; playtime?: number | null }

export interface RawgGameInput {
  /** Vector already performed this metadata lookup; do not repeat it from the optional cache. */
  metadataResolved?: boolean;
  id: number | string;
  /** Provider `id` belongs to. Defaults to 'rawg' (all games cached before IGDB became primary). */
  api_source?: MetadataSource;
  name: string;
  description_raw?: string | null;
  background_image?: string | null;
  cover_image_url?: string | null;
  released?: string | null;
  playtime?: number | null;
  rawg_rating?: number | null;
  rating?: number | null;
  genres?: { id?: number; name: string }[];
  platforms?: { platform: { id?: number; name: string } }[];
}

/** Same cache algorithm, with explicit storage and metadata dependencies; no live clients on import. */
export function createGameCache(database: GameCacheDatabase,
  getGameDetails: (id: string, source: MetadataSource) => Promise<unknown>,
  warn: (source: MetadataSource, externalId: string, error: unknown) => void) {
  return async function cacheGameByDemand(game: RawgGameInput): Promise<number> {
    const externalId = String(game.id);
    const source: MetadataSource = game.api_source === 'igdb' ? 'igdb' : 'rawg';

    // rawg_rating holds the community rating (0-5) from whichever provider the game came from.
    const [existingGames]: any = await database.read(
      'SELECT game_id, cover_image_url, rawg_rating FROM games WHERE api_source = ? AND external_api_id = ?',
      [source, externalId]
    );

    let coverImage = game.background_image || game.cover_image_url || null;
    let rawgRating = game.rawg_rating ?? game.rating ?? null;

    if (existingGames.length > 0) {
      const existing = existingGames[0];
      if ((!existing.cover_image_url && coverImage) || (existing.rawg_rating == null && rawgRating != null)) {
        await database.write(
          'UPDATE games SET cover_image_url = COALESCE(cover_image_url, ?), rawg_rating = COALESCE(rawg_rating, ?) WHERE game_id = ?',
          [coverImage, rawgRating, existing.game_id]
        );
      }
      return existing.game_id;
    }

    if (!game.metadataResolved && (!coverImage || rawgRating == null)) {
      try {
        const details = await getGameDetails(externalId, source) as CacheDetails;
        coverImage = coverImage || details.cover_image_url || null;
        rawgRating = rawgRating ?? details.rating ?? null;
        if (!game.description_raw) {
          game.description_raw = details.description;
        }
        if (!game.playtime) {
          game.playtime = details.playtime;
        }
      } catch (err) {
        warn(source, externalId, err);
      }
    }

    const [insertResult]: any = await database.write(
      `INSERT INTO games (external_api_id, api_source, title, description, cover_image_url, average_playtime_hours, rawg_rating)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        externalId,
        source,
        game.name,
        game.description_raw || null,
        coverImage,
        game.playtime || null,
        rawgRating,
      ]
    );

    const gameId = insertResult.insertId;

    if (game.genres && game.genres.length > 0) {
      for (const g of game.genres) {
        await database.write('INSERT IGNORE INTO genres (name) VALUES (?)', [g.name]);
        const [genreRow]: any = await database.read('SELECT genre_id FROM genres WHERE name = ?', [g.name]);
        if (genreRow.length > 0) {
          await database.write('INSERT IGNORE INTO game_genres (game_id, genre_id) VALUES (?, ?)', [
            gameId,
            genreRow[0].genre_id,
          ]);
        }
      }
    }

    if (game.platforms && game.platforms.length > 0) {
      for (const p of game.platforms) {
        const platformName = p.platform?.name;
        if (platformName) {
          await database.write('INSERT IGNORE INTO platforms (name) VALUES (?)', [platformName]);
          const [platRow]: any = await database.read('SELECT platform_id FROM platforms WHERE name = ?', [platformName]);
          if (platRow.length > 0) {
            await database.write('INSERT IGNORE INTO game_platforms (game_id, platform_id) VALUES (?, ?)', [
              gameId,
              platRow[0].platform_id,
            ]);
          }
        }
      }
    }

    return gameId;
  };
}
