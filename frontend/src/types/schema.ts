// frontend/src/types/schema.ts
// Shared Data Models, 11-Table 3NF Database Entities, & API Payload Contracts

// ==========================================
// 1. Core Enumerations & Domain Types
// ==========================================
export type UserRole = 'user' | 'admin';
export type PreferredDifficulty = 'Easy' | 'Normal' | 'Hard' | 'Any';
export type GameDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Variable';
export type LibraryStatus = 'bookmarked' | 'backlog' | 'playing' | 'completed' | 'dropped';
export type UserSentiment = 'liked' | 'neutral' | 'disliked';
export type ApiCatalogSource = 'rawg' | 'igdb' | 'custom';

// ==========================================
// 2. The 11 Database Tables (3NF Entities)
// ==========================================

// Table 1: users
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

// Table 2: user_preferences (1:1 with users)
export interface UserPreferences {
  preference_id: number;
  user_id: number;
  preferred_difficulty: PreferredDifficulty;
  available_time_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

// Table 3: genres (Master Lookup)
export interface Genre {
  genre_id: number;
  name: string;
}

// Table 4: platforms (Master Lookup)
export interface Platform {
  platform_id: number;
  name: string;
}

// Table 5: games (Cached Game Catalog)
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
  created_at: string;
}

// Table 6: game_genres (Junction: Game <-> Genre)
export interface GameGenre {
  game_id: number;
  genre_id: number;
}

// Table 7: game_platforms (Junction: Game <-> Platform)
export interface GamePlatform {
  game_id: number;
  platform_id: number;
}

// Table 8: user_preferred_genres (Junction: User <-> Genre)
export interface UserPreferredGenre {
  user_id: number;
  genre_id: number;
}

// Table 9: user_platforms (Junction: User <-> Platform)
export interface UserPlatform {
  user_id: number;
  platform_id: number;
}

// Table 10: recommendations
export interface Recommendation {
  recommendation_id: number;
  user_id: number;
  game_id: number;
  rank_position: number;
  recommendation_reason: string;
  created_at: string;
}

// Table 11: user_game_library
export interface UserGameLibrary {
  library_id: number;
  user_id: number;
  game_id: number;
  status: LibraryStatus;
  rating?: number | null; // 1-5 Star Score
  sentiment?: UserSentiment;
  review_text?: string | null;
  is_review_public: boolean;
  added_at: string;
  updated_at: string;
}

// ==========================================
// 3. API Response DTOs & Hydrated UI Contracts
// ==========================================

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
  title: string;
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
}

// These endpoints return flat joined rows, not a nested game object.
export interface UserLibraryItemResponse extends UserGameLibrary {
  external_api_id: string;
  title: string;
  cover_image_url?: string | null;
  genres?: string | null;
  platforms?: string | null;
  playtime?: number | null;
  metacritic?: number | null;
  website?: string | null;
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
}
