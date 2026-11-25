import {fenceVectorProvider,runVectorProvider} from './vectorProvider';
import {withIndependentVectorExecution,hasVectorExecution} from './vectorExecution';
import {createVectorStageDeadline} from './vectorDeadline';
import type { Pool } from 'mysql2/promise';
import { getRawgGenreSlug } from './genreService';
import type { browseGames as BrowseGames } from './rawgService';
import type { buildDifficultyContext as BuildDifficultyContext } from './difficultyService';

// How long a genre's difficulty context is reused before RAWG is asked again.
export const DIFFICULTY_CONTEXT_TTL_MS = 60 * 60 * 1000;

export interface RecommendationContextOptions {
  /** Cache lifetime for difficulty context; defaults to DIFFICULTY_CONTEXT_TTL_MS. */
  difficultyCacheTtlMs?: number;
  /** Clock override for tests. */
  now?: () => number;
}

// Shared with the existing guest route; behavior is preserved by extraction.
export function recommendationContext(pool: Pool, browseGames: typeof BrowseGames, buildDifficultyContext: typeof BuildDifficultyContext, warn: (error: unknown) => void = error => console.warn('Difficulty context lookup failed:', error), options: RecommendationContextOptions = {}) {
  const difficultyCacheTtlMs = options.difficultyCacheTtlMs ?? DIFFICULTY_CONTEXT_TTL_MS;
  const now = options.now ?? Date.now;

  // "<genre slug>:<difficulty>" → difficulty context. Bounded by the number of known genres × 3
  // difficulties. The promise is cached so concurrent requests share one RAWG call; failed
  // lookups are removed so the next request tries again.
  const wait = <T>(value: Promise<T>) => hasVectorExecution() ? runVectorProvider('difficulty', () => value, {report:()=>{}}) : value;
  const difficultyCache = new Map<string, { expiresAt: number; value: Promise<string> }>();

  async function getDifficultyContextForGenre(
    genre: string | null | undefined,
    preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any'
  ): Promise<string> {
    const genreSlug = getRawgGenreSlug(genre);

    if (!genreSlug || preferredDifficulty === 'Any') {
      return '';
    }

    const key = `${genreSlug}:${preferredDifficulty}`;
    const cached = difficultyCache.get(key);
    if (cached && cached.expiresAt > now()) {
      try {
        return await wait(cached.value);
      } catch {
        if(hasVectorExecution())fenceVectorProvider('difficulty');
        return ''; // the request that started the lookup logs the failure
      }
    }

    // Shared promise must not inherit the first caller's disconnect/deadline.
    const value = withIndependentVectorExecution({processingDeadline:createVectorStageDeadline(20000)}, () =>
      runVectorProvider('difficulty', async () => {
        const results = await browseGames(genreSlug, 1, 40);
        fenceVectorProvider('difficulty');
        return buildDifficultyContext(results.games.map(game => ({title:game.title})), preferredDifficulty);
      }, {timeoutMs:20000,report:()=>{}}));
    // Remove stalled/failed entries even if every subscriber has already cancelled.
    void value.catch(() => {if(difficultyCache.get(key)?.value===value)difficultyCache.delete(key);});
    difficultyCache.set(key, { expiresAt: now() + difficultyCacheTtlMs, value });

    try {
      return await wait(value);
    } catch (error) {
      if(hasVectorExecution())fenceVectorProvider('difficulty');
      if (difficultyCache.get(key)?.value === value) difficultyCache.delete(key);
      warn(error);
      return '';
    }
  }

  async function getUserFullPreferences(userId: number) {
    const [prefRows]: any = await pool.query(
      `SELECT preferred_difficulty, available_time_minutes
       FROM user_preferences
       WHERE user_id = ?
       LIMIT 1`,
      [userId]
    );

    const [platRows]: any = await pool.query(
      `SELECT p.name
       FROM user_platforms up
       JOIN platforms p ON up.platform_id = p.platform_id
       WHERE up.user_id = ?`,
      [userId]
    );

    const [genreRows]: any = await pool.query(
      `SELECT g.name
       FROM user_preferred_genres upg
       JOIN genres g ON upg.genre_id = g.genre_id
       WHERE upg.user_id = ?`,
      [userId]
    );

    const preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any' =
      ['Easy', 'Normal', 'Hard'].includes(prefRows[0]?.preferred_difficulty)
        ? prefRows[0].preferred_difficulty
        : 'Any';

    return {
      preferredDifficulty,
      availableTimeMinutes: prefRows[0]?.available_time_minutes ?? null,
      userPlatforms: platRows.map((r: any) => r.name as string),
      favoriteGenres: genreRows.map((r: any) => r.name as string),
    };
  }



  /**
     * Compact version of the user's library for Vector's prompt context.
     */
    async function getLibraryContext(userId: number) {
      const [rows]: any = await pool.query(
        `SELECT g.title, ugl.status, ugl.rating, ugl.review_text
         FROM user_game_library ugl JOIN games g ON g.game_id = ugl.game_id
         WHERE ugl.user_id = ?
           AND ugl.status IN ('backlog', 'playing', 'completed', 'dropped')
         ORDER BY (ugl.rating IS NULL), ugl.rating DESC, ugl.updated_at DESC
         LIMIT 40`, [userId]);

      let reviewsIncluded = 0;
      return rows.map((r: any) => {
        const hasReview = typeof r.review_text === 'string' && r.review_text.trim() !== '';
        const review = hasReview && reviewsIncluded < 8 ? r.review_text.trim().slice(0, 200) : null;
        if (review) reviewsIncluded++;
        return { title: r.title, status: r.status, rating: r.rating ?? null, review };
      });
    }
   return { getDifficultyContextForGenre, getUserFullPreferences, getLibraryContext };
}
