import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { libraryInput, internalId, validate } from '../database/validation';
import { DatabaseError } from '../database/errors';
import { transaction } from '../database/transaction';
import { MetadataFetcher, prepareGame, writeGame } from './gameCache';

export function libraryService(pool: Pool, fetchMetadata: MetadataFetcher) {
  async function save(userId: number, input: unknown) {
    const payload = validate(libraryInput, input);
    const game = await prepareGame(payload.game, fetchMetadata);
    return transaction(pool, async (connection) => {
      const gameId = await writeGame(connection, game);
      await connection.execute(
        'INSERT INTO user_game_library (user_id, game_id, status) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status), updated_at = CURRENT_TIMESTAMP',
        [userId, gameId, payload.status]
      );
      return { status: 'success', game_id: gameId, library_status: payload.status };
    });
  }

  async function remove(userId: number, id: unknown) {
    const gameId = validate(internalId, id);
    const [result] = await pool.execute<ResultSetHeader>(
      'DELETE FROM user_game_library WHERE user_id = ? AND game_id = ?',
      [userId, gameId]
    );
    if (!result.affectedRows) {
      throw new DatabaseError(404, 'LIBRARY_ENTRY_NOT_FOUND', 'Saved game not found.');
    }
    return { status: 'removed', game_id: gameId };
  }

  async function list(userId: number) {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT ugl.library_id, ugl.user_id, ugl.status,
              ugl.rating AS rating,
              ugl.rating AS user_rating,
              ugl.sentiment, ugl.review_text, ugl.is_review_public, ugl.added_at, ugl.updated_at,
              g.game_id, g.external_api_id, g.api_source, g.title, g.description, g.cover_image_url,
              g.average_playtime_hours AS playtime, g.average_playtime_hours, g.completion_time_hours,
              g.release_date, g.age_rating, g.developer, g.publisher, g.metacritic, g.website, g.difficulty,
              g.rawg_rating AS rawg_rating,
              (SELECT GROUP_CONCAT(gen.name ORDER BY gen.name SEPARATOR ', ') FROM game_genres gg JOIN genres gen ON gen.genre_id = gg.genre_id WHERE gg.game_id = g.game_id) AS genres,
              (SELECT GROUP_CONCAT(p.name ORDER BY p.name SEPARATOR ', ') FROM game_platforms gp JOIN platforms p ON p.platform_id = gp.platform_id WHERE gp.game_id = g.game_id) AS platforms
       FROM user_game_library ugl
       JOIN games g ON g.game_id = ugl.game_id
       WHERE ugl.user_id = ?
       ORDER BY ugl.added_at DESC, ugl.library_id DESC`,
      [userId]
    );
    return rows;
  }

  return { save, remove, list };
}
