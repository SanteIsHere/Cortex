// types/schema.ts (4-Table Relational Schema & API Contracts)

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

// USER: Platform authentication and inlined preference constraints (US007-US010)
export interface User {
    user_id: number;
    email: string;
    firebase_id: string; // Used for Firebase authentication 
    first_name: string;
    last_name: string;
    role: UserRole;
    favorite_genres?: string | null;       // Comma-separated: "Action,RPG,Indie"
    owned_platforms?: string | null;       // Comma-separated: "PC,Switch,PS5"
    preferred_difficulty?: DifficultyPreference;
    typical_session_minutes: number;       // Default: 60
    is_active: boolean;
    created_at: string;
    last_login?: string | null;
}

// GAME CATALOG: Cached external API metadata & playtime metrics (US005, US006)
export interface GameCatalog {
    game_id: number;
    external_api_id: string;               // Unique ID from RAWG or IGDB
    api_source: ApiCatalogSource;          // Source provider
    title: string;
    description?: string | null;
    genre: string;                         // Comma-separated or primary genre
    platforms: string;                     // Comma-separated platforms
    difficulty: GameDifficulty;
    avg_session_minutes?: number | null;   // Session playtime requirement
    avg_completion_hours?: number | null;  // Time-to-beat estimate
    cover_image_url?: string | null;
    age_rating?: string | null;            // e.g. "ESRB: T", "ESRB: M"
    developer?: string | null;
    publisher?: string | null;
    release_date?: string | null;
    created_at: string;
}

// RECOMMENDATION: AI-generated matches with ranking and rationale (US001, US003, US004)
export interface Recommendation {
    recommendation_id: number;
    user_id: number;
    game_id: number;
    rank_score: number;                    // 1 is top match
    recommendation_reason: string;         // Plain-text AI explanation
    created_at: string;
}

// USER GAME LIBRARY: Unified lists, ratings, reviews, and sentiment (US002, US012-US014)
export interface UserGameLibrary {
    library_id: number;
    user_id: number;
    game_id: number;
    status: LibraryStatus;
    rating?: number | null;                // 1 to 5 stars
    sentiment?: UserSentiment;             // Feeds negative recommendation filtering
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
    game: GameCatalog;
}

// Recommendation joined with game details for recommendation cards
export interface RecommendationResponse extends Recommendation {
    game: GameCatalog;
}

// Payload contract when submitting/updating a library entry
export interface UpdateLibraryEntryPayload {
    game_id: number;
    status?: LibraryStatus;
    rating?: number | null;
    sentiment?: UserSentiment;
    review_text?: string | null;
    is_review_public?: boolean;
}
