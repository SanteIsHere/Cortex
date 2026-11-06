import { Pool, RowDataPacket } from 'mysql2/promise'; // For SQL database interactions

// Model for one past recommendation, joined with cached game data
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
