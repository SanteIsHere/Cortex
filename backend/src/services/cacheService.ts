// Import SQL connector
import pool from '../config/dbConn';

export interface RawgGameInput {
  // Primary identifier & source tracking
  id: number | string;                        // Maps to external_api_id (games.external_api_id)
  name: string;                              // Maps to title (games.title)

  // Game details & descriptions
  description_raw?: string | null;           // Maps to games.description
  background_image?: string | null;          // Maps to games.cover_image_url
  released?: string | null;                  // Maps to games.release_date

  // Playtime & metrics
  playtime?: number | null;                  // Maps to games.average_playtime_hours

  // Content rating
  esrb_rating?: {                            // Maps to games.age_rating (e.g., "Everyone", "Mature")
    id?: number;
    name?: string;
  } | null;

  // Developers & Publishers
  developers?: { name: string }[];           // Primary entry maps to games.developer
  publishers?: { name: string }[];           // Primary entry maps to games.publisher

  // Relational Lookup & Junction Entities
  genres?: {                                 // Inserts into `genres` and `game_genres`
    id?: number;
    name: string;
  }[];

  platforms?: {                              // Inserts into `platforms` and `game_platforms`
    platform: {
      id?: number;
      name: string;
    };
  }[];
}

export async function cacheGameByDemand(game: RawgGameInput): Promise<number> {
  // RAWG Game ID
  const externalId = String(game.id);

  // Check if game is already cached to Games table
  const [existingGames]: any = await pool.query("SELECT game_id FROM games WHERE api_source = ? AND external_api_id = ?",
    ['rawg', externalId]
  );

  // If any cached games exist, return first match
  if (existingGames.length > 0) {
    return existingGames[0].game_id;
  }

  // Otherwise insert the game into the games table
  const [insertResult]: any = await pool.query(
      `INSERT INTO games (external_api_id, api_source, title, description, cover_image_url, average_playtime_hours)
       VALUES (?, 'rawg', ?, ?, ?, ?)`,
      [
        externalId,
        game.name,
        game.description_raw || null,
        game.background_image || null,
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
