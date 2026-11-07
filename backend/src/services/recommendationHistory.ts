import type { Pool, RowDataPacket } from 'mysql2/promise';

/** One past recommendation, joined with its cached game data (US015). */
export interface RecentRecommendationRow {
  recommendation_id: number;
  rank_position: number;
  recommendation_reason: string;
  created_at: Date | string;
  game_id: number;
  external_api_id: string;
  api_source: 'rawg' | 'igdb' | 'custom';
  title: string;
  cover_image_url: string | null;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Variable' | null;
  average_playtime_hours: number | null;
  release_date: string | null;
  rawg_rating: number | null;
  genres: string | null;
  platforms: string | null;
}

export const RECENT_RECOMMENDATIONS_DEFAULT_LIMIT = 10;
export const RECENT_RECOMMENDATIONS_MAX_LIMIT = 20;

/**
 * Returns the user's most recent recommendations, newest first.
 *
 * Vector often recommends the same game more than once, so each game appears
 * only once, using its most recent recommendation (and that recommendation's reason).
 */
export async function getRecentRecommendations(
  pool: Pool,
  userId: number,
  limit: number = RECENT_RECOMMENDATIONS_DEFAULT_LIMIT
): Promise<RecentRecommendationRow[]> {
  const safeLimit = Math.min(
    Math.max(Math.trunc(Number(limit)) || RECENT_RECOMMENDATIONS_DEFAULT_LIMIT, 1),
    RECENT_RECOMMENDATIONS_MAX_LIMIT
  );

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT r.recommendation_id, r.rank_position, r.recommendation_reason, r.created_at,
            g.game_id, g.external_api_id, g.api_source, g.title, g.cover_image_url,
            g.difficulty, g.average_playtime_hours, g.release_date, g.rawg_rating,
            (SELECT GROUP_CONCAT(DISTINCT gen.name ORDER BY gen.name SEPARATOR ', ')
               FROM game_genres gg JOIN genres gen ON gen.genre_id = gg.genre_id
              WHERE gg.game_id = g.game_id) AS genres,
            (SELECT GROUP_CONCAT(DISTINCT p.name ORDER BY p.name SEPARATOR ', ')
               FROM game_platforms gp JOIN platforms p ON p.platform_id = gp.platform_id
              WHERE gp.game_id = g.game_id) AS platforms
       FROM recommendations r
       JOIN games g ON g.game_id = r.game_id
      WHERE r.recommendation_id IN (
              SELECT MAX(r2.recommendation_id)
                FROM recommendations r2
               WHERE r2.user_id = ?
               GROUP BY r2.game_id
            )
      ORDER BY r.created_at DESC, r.recommendation_id DESC
      LIMIT ?`,
    [userId, safeLimit]
  );

  return rows.map((row) => ({
    ...(row as RecentRecommendationRow),
    rawg_rating: row.rawg_rating == null ? null : Number(row.rawg_rating),
  }));
}
