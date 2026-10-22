// Normalized 11-table schema entities and explicit hydrated API contracts.

// ==========================================
// 1. Domain Enums & Literal Types
// ==========================================
export type UserRole = 'user' | 'admin';
export type DifficultyPreference = 'Easy' | 'Normal' | 'Hard' | 'Any';
export type GameDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Variable';
export type LibraryStatus = 'bookmarked' | 'backlog' | 'playing' | 'completed' | 'dropped';
export type UserSentiment = 'liked' | 'neutral' | 'disliked';
export type ApiCatalogSource = 'rawg' | 'igdb' | 'custom';

// ==========================================
// 2. Core Database Entity Models
// ==========================================

// USER: Platform account and authentication information
export interface User {
    user_id: number;
    email: string;
    firebase_id: string; // Used for Firebase authentication
    first_name: string;
    last_name: string;
    role: UserRole;
    is_active: boolean;
    created_at: string;
    last_login?: string | null;
}


// USER PREFERENCES: Current gaming preferences used for AI recommendations
// Supports US001 and US007-US011 and keeps changing preferences separate from account data.
export interface UserPreferences {
    preference_id: number;
    user_id: number;
    preferred_difficulty: DifficultyPreference;
    available_time_minutes?: number | null;
    created_at: string;
    updated_at: string;
}


// GAME CATALOG: Cached external API metadata used for recommendations,
// game details, and comparisons (US003, US005-US010)
export interface GameCatalog {
    game_id: number;
    external_api_id: string;              // ID from RAWG or IGDB
    api_source: ApiCatalogSource;         // Source provider
    title: string;
    description?: string | null;
    genres?: string | null; // Joined projection; not a games table column.               // Comma-separated genres
    platforms?: string | null; // Joined projection; not a games table column.            // Comma-separated platforms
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
    created_at: string;
}

// RECOMMENDATION: AI-generated matches with ranking and rationale (US003, US004)
export interface Recommendation {
    recommendation_id: number;
    user_id: number;
    game_id: number;
    rank_position: number;              // 1 is the top-ranked recommendation
    recommendation_reason: string;      // Plain-text AI explanation
    created_at: string;
}

// USER GAME LIBRARY: Saved games, playing history, ratings, reviews,
// and user sentiment (US002, US012-US014)
export interface UserGameLibrary {
    library_id: number;
    user_id: number;
    game_id: number;
    status: LibraryStatus;
    rating?: number | null;              // 1 to 5 stars
    sentiment?: UserSentiment;           // liked, neutral, or disliked
    review_text?: string | null;
    is_review_public: boolean;
    added_at: string;
    updated_at: string;
}



// ==========================================
// 3. API DTOs & Hydrated Response Types
// ==========================================

// Generic health check response
export interface HealthCheckResponse {
    status: string;
    message: string;
}

// User library item joined with game catalog details for screen rendering
export interface UserLibraryItemResponse extends UserGameLibrary {
    game_id: number;
    external_api_id: string;
    title: string;
    genres?: string | null;
    platforms?: string | null;
    playtime?: number | null;
    metacritic?: number | null;
    website?: string | null;
}

// Recommendation joined with game details for recommendation cards
export interface RecommendationResponse extends Recommendation {
    game_id: number;
    external_api_id: string;
    title: string;
    genres?: string | null;
    platforms?: string | null;
    playtime?: number | null;
    metacritic?: number | null;
    website?: string | null;
}

// Payload contract when submitting/updating a library entry
export interface UpdateLibraryEntryPayload {
    game: import('../database/validation').GameInput;
    status?: LibraryStatus;
}

export interface Genre { genre_id: number; name: string; }
export interface Platform { platform_id: number; name: string; }
export interface GameGenre { game_id: number; genre_id: number; }
export interface GamePlatform { game_id: number; platform_id: number; }
export interface UserPreferredGenre { user_id: number; genre_id: number; }
export interface UserPlatform { user_id: number; platform_id: number; }
export interface HydratedGame extends GameCatalog { genres?: string | null; platforms?: string | null; }
export interface HydratedUserPreferences extends UserPreferences { preferred_genres: string[]; preferred_platforms: string[]; }
