import type { Pool, ResultSetHeader } from 'mysql2/promise';
import { transaction } from '../database/transaction';
import { prepareGame, writeGame, MetadataFetcher } from './gameCache';
export interface PersistenceResult {
  gameId: number | null;
  recommendationId: number | null;
  persistence: 'saved' | 'failed' | 'not_requested' | 'not_available';
}
export async function persistRecommendation(pool: Pool, userId: number | null, input: unknown | null, reason: string, fetchMetadata: MetadataFetcher): Promise<PersistenceResult> {
  const empty = { gameId: null, recommendationId: null };
  if (!userId) return { ...empty, persistence: 'not_requested' };
  if (!input) return { ...empty, persistence: 'not_available' };
  try {
    const game = await prepareGame(input, fetchMetadata);
    const saved = await transaction(pool, async connection => {
      const gameId = await writeGame(connection, game);
      const [result] = await connection.execute<ResultSetHeader>(
        'INSERT INTO recommendations (user_id, game_id, rank_position, recommendation_reason) VALUES (?, ?, 1, ?)',
        [userId, gameId, reason]);
      return { gameId, recommendationId: result.insertId };
    });
    return { ...saved, persistence: 'saved' };
  } catch { return { ...empty, persistence: 'failed' }; }
}
