export type UserRole = 'user' | 'admin';
export type PreferredDifficulty = 'Easy' | 'Normal' | 'Hard' | 'Any';
export type GameDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Variable';
export type LibraryStatus = 'bookmarked' | 'backlog' | 'playing' | 'completed' | 'dropped';
export type UserSentiment = 'liked' | 'neutral' | 'disliked';
export type ApiCatalogSource = 'rawg' | 'igdb' | 'custom';

export interface User {
  user_id: number;
  email: string;
  firebase_id: string;
  first_name: string;
  last_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  last_login?: string | null;
}

export interface UserPreferences {
  preference_id: number;
  user_id: number;
  preferred_difficulty: PreferredDifficulty;
  available_time_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

export interface Genre {
  genre_id: number;
  name: string;
}

export interface Platform {
  platform_id: number;
  name: string;
}

export interface GameCatalog {
  game_id: number;
  external_api_id: string;
  api_source: ApiCatalogSource;
  title: string;
  description?: string | null;
  cover_image_url?: string | null;
  difficulty?: GameDifficulty | null;
  average_playtime_hours?: number | null;
  completion_time_hours?: number | null;
  age_rating?: string | null;
  developer?: string | null;
  publisher?: string | null;
  release_date?: string | null;
  metacritic?: number | null;
  website?: string | null;
  rawg_rating?: number | null;
  created_at: string;
}

export interface GameGenre {
  game_id: number;
  genre_id: number;
}

export interface GamePlatform {
  game_id: number;
  platform_id: number;
}

export interface UserPreferredGenre {
  user_id: number;
  genre_id: number;
}

export interface UserPlatform {
  user_id: number;
  platform_id: number;
}

export interface Recommendation {
  recommendation_id: number;
  user_id: number;
  game_id: number;
  rank_position: number;
  recommendation_reason: string;
  created_at: string;
}

export interface UserGameLibrary {
  library_id: number;
  user_id: number;
  game_id: number;
  status: LibraryStatus;
  rating?: number | null;
  sentiment?: UserSentiment;
  review_text?: string | null;
  is_review_public: boolean;
  added_at: string;
  updated_at: string;
}

export interface HealthCheckResponse {
  status: string;
  message: string;
}

export interface HydratedGame extends GameCatalog {
  genres: Genre[] | string[];
  platforms: Platform[] | string[];
}

export interface CatalogGameCardItem {
  id: string | number;
  game_id?: number;
  external_api_id?: string;
  /** Provider external_api_id belongs to (IGDB and RAWG ids differ). */
  api_source?: ApiCatalogSource;
  title: string;
  description?: string;
  cover_image_url?: string | null;
  genres: string[];
  platforms: string[];
  release_date?: string | null;
  playtime?: number | null;
  age_rating?: string | null;
  difficulty?: GameDifficulty | null;
  in_library?: boolean;
  library_status?: LibraryStatus | null;
  match_reason?: string;
  rating?: number | null;
  rawg_rating?: number | null;
  user_rating?: number | null;
  /** Session length Vector gave (e.g. "30 - 45 mins"); overrides the estimate from playtime. */
  session_length?: string | null;
  /** Vector's rank for this pick (1 = best match). */
  rank_position?: number | null;
  /** When Vector recommended it (ISO string), shown on the Home screen. */
  recommended_at?: string | null;
}

export interface UserLibraryItemResponse extends UserGameLibrary {
  external_api_id: string;
  title: string;
  cover_image_url?: string | null;
  genres?: string | null;
  platforms?: string | null;
  playtime?: number | null;
  metacritic?: number | null;
  website?: string | null;
  rawg_rating?: number | null;
  user_rating?: number | null;
}

export interface RecommendationResponse extends Recommendation {
  external_api_id: string;
  title: string;
  cover_image_url?: string | null;
  genres?: string | null;
  platforms?: string | null;
  playtime?: number | null;
  metacritic?: number | null;
  website?: string | null;
  rawg_rating?: number | null;
}
