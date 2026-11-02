
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DatabaseError } from '../database/errors';
import { internalId, reviewInput, validate } from '../database/validation';

export function reviewService(pool: Pool) {
  async function save(userId: number, gameIdInput: unknown, input: unknown) {
    const gameId = validate(internalId, gameIdInput);
    const review = validate(reviewInput, input);

    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE user_game_library
       SET rating = ?,
           review_text = ?,
           is_review_public = ?
       WHERE user_id = ? AND game_id = ?`,
      [
        review.rating,
        review.reviewText,
        review.isReviewPublic,
        userId,
        gameId,
      ]
    );

    if (result.affectedRows === 0) {
      throw new DatabaseError(
        404,
        'LIBRARY_ENTRY_NOT_FOUND',
        'Add this game to your library before reviewing it.'
      );
    }

    return {
      status: 'success',
      game_id: gameId,
      rating: review.rating,
      review_text: review.reviewText,
      is_review_public: review.isReviewPublic,
    };
  }
  
async function list(gameIdInput: unknown) {
  const gameId = validate(internalId, gameIdInput);

  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT
       ugl.rating,
       ugl.review_text,
       ugl.updated_at,
       u.first_name,
       u.last_name
     FROM user_game_library ugl
     JOIN users u ON ugl.user_id = u.user_id
     WHERE ugl.game_id = ?
       AND ugl.is_review_public = TRUE
       AND ugl.rating IS NOT NULL
       AND ugl.review_text IS NOT NULL
       AND u.is_active = TRUE
     ORDER BY ugl.updated_at DESC
     LIMIT 100`,
    [gameId]
  );

  return {
    game_id: gameId,
    reviews: rows,
  };
}


  async function remove(userId: number, gameIdInput: unknown) {
    const gameId = validate(internalId, gameIdInput);

    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE user_game_library
       SET rating = NULL,
           review_text = NULL,
           is_review_public = TRUE
       WHERE user_id = ? AND game_id = ?`,
      [userId, gameId]
    );

    if (result.affectedRows === 0) {
      throw new DatabaseError(
        404,
        'LIBRARY_ENTRY_NOT_FOUND',
        'Saved game not found.'
      );
    }

    return {
      status: 'removed',
      game_id: gameId,
    };
  }


  return { save, list, remove };
}
