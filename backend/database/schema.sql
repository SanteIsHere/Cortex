-- ==========================================
-- 1. Users
-- Stores account and profile information for each user.
-- Supports all user stories that require an authenticated user account.
-- Separates account data from changing gaming preferences, which are
-- stored in user_preferences. For the Mary persona, this represents
-- her account identity rather than her gaming situation or preferences.
-- ==========================================

CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    firebase_id VARCHAR(128) NOT NULL UNIQUE,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL
);


-- ==========================================
-- 2. User Preferences
-- Stores the user's current gaming preferences used by the AI
-- to generate personalized recommendations.
-- Supports US001 and US007-US011: preferred genres, platforms,
-- difficulty, available gaming time, and changing preferences.
-- For the Mary persona, this captures her preferred games and
-- limited available gaming time without mixing them with account data.
-- ==========================================

CREATE TABLE user_preferences (
    preference_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    preferred_genres VARCHAR(255) NULL,
    preferred_platforms VARCHAR(255) NULL,
    preferred_difficulty ENUM('Easy', 'Normal', 'Hard', 'Any') DEFAULT 'Any',
    available_time_minutes INT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(user_id)
);


-- ==========================================
-- 3. Games
-- Stores game information used for recommendations, game details,
-- and side-by-side comparisons.
-- Supports US003, US005-US010 by providing game attributes such as
-- genres, platforms, difficulty, playtime, and completion time.
-- For the Mary persona, this provides the information needed to judge
-- whether a game fits her interests and limited gaming time.
-- ==========================================

CREATE TABLE games (
    game_id INT AUTO_INCREMENT PRIMARY KEY,
    external_api_id VARCHAR(100) NOT NULL,
    api_source ENUM('rawg', 'igdb', 'custom') NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NULL,
    genres VARCHAR(255) NULL,
    platforms VARCHAR(255) NULL,
    cover_image_url VARCHAR(500) NULL,
    difficulty ENUM('Easy', 'Medium', 'Hard', 'Variable') NULL,
    average_playtime_hours INT NULL,
    completion_time_hours INT NULL,
    age_rating VARCHAR(50) NULL,
    developer VARCHAR(150) NULL,
    publisher VARCHAR(150) NULL,
    release_date DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (api_source, external_api_id)
    -- Prevents duplicate game IDs from the same API source while allowing
    -- RAWG and IGDB to use the same ID for different games.
);


-- ==========================================
-- 4. Recommendations
-- Stores the ranked games recommended to each user and the AI-generated
-- reason explaining why each game matches the user's preferences.
-- Supports US003 and US004: ranked recommendations and recommendation
-- explanations. For the Mary persona, this helps her quickly identify
-- a small set of strong matches and understand why each game fits her.
-- ==========================================

CREATE TABLE recommendations (
    recommendation_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    game_id INT NOT NULL,
    rank_position INT NOT NULL,
    recommendation_reason TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (game_id) REFERENCES games(game_id)
);


-- ==========================================
-- 5. User Game Library
-- Stores each user's relationship with a game, including saved-list
-- status, likes/dislikes, ratings, and reviews.
-- Supports US002 and US012-US014: previous gaming experience, personal
-- game lists, 1-5 star ratings, and public/private reviews.
-- For the Mary persona, this keeps track of games she has played, saved,
-- liked, disliked, or wants to return to and helps improve future recommendations.
-- ==========================================

CREATE TABLE user_game_library (
    library_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    game_id INT NOT NULL,
    status ENUM(
        'bookmarked',
        'backlog',
        'playing',
        'completed',
        'dropped'
    ) NOT NULL,
    rating TINYINT UNSIGNED NULL,
    sentiment ENUM('liked', 'neutral', 'disliked') DEFAULT 'neutral',
    review_text TEXT NULL,
    is_review_public BOOLEAN NOT NULL DEFAULT TRUE,
    added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- Ensures star ratings stay within the 1-5 range required by US013.
    CONSTRAINT chk_library_rating
        CHECK (rating BETWEEN 1 AND 5),

    -- A user should have only one library entry for the same game.
    CONSTRAINT uq_user_game
        UNIQUE (user_id, game_id),

    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (game_id) REFERENCES games(game_id)
);