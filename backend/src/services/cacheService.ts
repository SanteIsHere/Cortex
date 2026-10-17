import pool from '../config/dbConn';
import { getGameDetails } from './rawgService';

export interface RawgGameInput {
  id: number | string;
  name: string;
  description_raw?: string | null;
  background_image?: string | null;
  cover_image_url?: string | null;
  released?: string | null;
  playtime?: number | null;
  genres?: { id?: number; name: string }[];
  platforms?: { platform: { id?: number; name: string } }[];
}

export async function cacheGameByDemand(game: RawgGameInput): Promise<number> {
  const externalId = String(game.id);

  // Check if game is already cached in MySQL
  const [existingGames]: any = await pool.query(
    "SELECT game_id, cover_image_url FROM games WHERE api_source = 'rawg' AND external_api_id = ?",
    [externalId]
  );

  let coverImage = game.background_image || game.cover_image_url || null;

  if (existingGames.length > 0) {
    const existing = existingGames[0];
    // Backfill image if previously cached as null
    if (!existing.cover_image_url && coverImage) {
      await pool.query(
        "UPDATE games SET cover_image_url = ? WHERE game_id = ?",
        [coverImage, existing.game_id]
      );
    }
    return existing.game_id;
  }

  // Fallback metadata lookup from RAWG if cover image was not provided
  if (!coverImage) {
    try {
      const details = await getGameDetails(externalId);
      coverImage = details.cover_image_url || null;
      if (!game.description_raw) {
        game.description_raw = details.description;
      }
      if (!game.playtime) {
        game.playtime = details.playtime;
      }
    } catch (err) {
      console.warn(`Could not fetch fallback RAWG details for game ${externalId}:`, err);
    }
  }

  // Insert into games table
  const [insertResult]: any = await pool.query(
    `INSERT INTO games (external_api_id, api_source, title, description, cover_image_url, average_playtime_hours)
     VALUES (?, 'rawg', ?, ?, ?, ?)`,
    [
      externalId,
      game.name,
      game.description_raw || null,
      coverImage,
      game.playtime || null,
    ]
  );

  const gameId = insertResult.insertId;

  // Resolve and link genres
  if (game.genres && game.genres.length > 0) {
    for (const g of game.genres) {
      await pool.query('INSERT IGNORE INTO genres (name) VALUES (?)', [g.name]);
      const [genreRow]: any = await pool.query('SELECT genre_id FROM genres WHERE name = ?', [g.name]);
      if (genreRow.length > 0) {
        await pool.query('INSERT IGNORE INTO game_genres (game_id, genre_id) VALUES (?, ?)', [
          gameId,
          genreRow[0].genre_id,
        ]);
      }
    }
  }

  // Resolve and link platforms
  if (game.platforms && game.platforms.length > 0) {
    for (const p of game.platforms) {
      const platformName = p.platform?.name;
      if (platformName) {
        await pool.query('INSERT IGNORE INTO platforms (name) VALUES (?)', [platformName]);
        const [platRow]: any = await pool.query('SELECT platform_id FROM platforms WHERE name = ?', [platformName]);
        if (platRow.length > 0) {
          await pool.query('INSERT IGNORE INTO game_platforms (game_id, platform_id) VALUES (?, ?)', [
            gameId,
            platRow[0].platform_id,
          ]);
        }
      }
    }
  }

  return gameId;
}
