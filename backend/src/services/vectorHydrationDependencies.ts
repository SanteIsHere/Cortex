/** Saved Vector's optional database dependencies. Inert; no production pool, credentials or clients imported. */
import {vectorOptionalSignal} from './vectorExecution';
import type { ResultSetHeader } from 'mysql2/promise';
import type { createVectorDatabase } from '../database/vectorDatabase';
import { createGameCache } from './vectorGameCache';
import type { HydrationDependencies } from './recommendationHydration';

// Reuses saved chat's existing optional database deadline; not a new request/Gemini budget.
export const SAVED_VECTOR_DATABASE_TIMEOUT_MS = 2000;
export function createVectorHydrationDependencies(database: ReturnType<typeof createVectorDatabase>,
  dependencies: Pick<HydrationDependencies, 'rawg' | 'difficultyLabel'>): HydrationDependencies {
  const scopeFor = (signal?: AbortSignal) => database.scope({
    timeoutMs: SAVED_VECTOR_DATABASE_TIMEOUT_MS,
    acquireTimeoutMs: SAVED_VECTOR_DATABASE_TIMEOUT_MS,
    statementTimeoutMs: SAVED_VECTOR_DATABASE_TIMEOUT_MS,
    signal: vectorOptionalSignal(signal),
  });
  return {
    rawg: dependencies.rawg,
    difficultyLabel: dependencies.difficultyLabel,
    async cacheGame(game, signal) {
      const scope = scopeFor(signal);
      return scope.run(statements => createGameCache(statements, (id, source) => {
        scope.checkActive();return dependencies.rawg.getGameDetails(id, source);
      }, () => {})(game));
    },
    async recordRecommendation(userId, gameId, rankPosition, reason, signal) {
      const scope = scopeFor(signal);
      return scope.run(async statements => {
        const [result] = await statements.write<[ResultSetHeader, unknown]>(
          `INSERT INTO recommendations (user_id, game_id, rank_position, recommendation_reason)
       VALUES (?, ?, ?, ?)`, [userId, gameId, rankPosition, reason]);
        return result.insertId;
      });
    },
    // Optional failures are handled by hydration; never log raw driver/provider errors or game titles here.
    warn: () => {},
  };
}
