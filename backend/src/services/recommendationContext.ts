import type { Pool } from 'mysql2/promise';
import { getRawgGenreSlug } from './genreService';
import type { browseGames as BrowseGames } from './rawgService';
import type { buildDifficultyContext as BuildDifficultyContext } from './difficultyService';

// Shared with the existing guest route; behavior is preserved by extraction.
export function recommendationContext(pool: Pool, browseGames: typeof BrowseGames, buildDifficultyContext: typeof BuildDifficultyContext, warn: (error: unknown) => void = error => console.warn('Difficulty context lookup failed:', error)) {

  async function getDifficultyContextForGenre(
    genre: string | null | undefined,
    preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any'
  ): Promise<string> {
    const genreSlug = getRawgGenreSlug(genre);

    if (!genreSlug || preferredDifficulty === 'Any') {
      return '';
    }

    try {
      const results = await browseGames(genreSlug, 1, 40);

      return buildDifficultyContext(
        results.games.map((game) => ({ title: game.title })),
        preferredDifficulty
      );
    } catch (error) {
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
