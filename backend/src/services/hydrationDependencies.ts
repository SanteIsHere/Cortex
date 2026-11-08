// Live dependencies for hydrateRecommendations: RAWG, the local game cache and the
// recommendations history table. Shared by the stateless and saved Vector chats.
import pool from '../config/dbConn';
import { searchGames, getGameDetails } from './rawgService';
import { cacheGameByDemand } from './cacheService';
import { knownGameDifficulty } from './difficultyService';
import type { HydrationDependencies } from './recommendationHydration';

export const hydrationDependencies: HydrationDependencies = {
  rawg: { searchGames, getGameDetails },
  cacheGame: cacheGameByDemand,
  async recordRecommendation(userId, gameId, rankPosition, reason) {
    const [insertResult]: any = await pool.query(
      `INSERT INTO recommendations (user_id, game_id, rank_position, recommendation_reason)
       VALUES (?, ?, ?, ?)`,
      [userId, gameId, rankPosition, reason]
    );
    return insertResult.insertId;
  },
  difficultyLabel: knownGameDifficulty,
  warn: (message, error) => (message.startsWith('Failed') ? console.error(message, error) : console.warn(message, error)),
};
