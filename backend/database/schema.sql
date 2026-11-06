-- ==========================================
-- 1. Users
-- Stores account and profile information.
-- Gaming preferences are stored separately because they can change.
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
-- Stores the user's current preferences used for recommendations.
-- Genre and platform preferences are stored in separate junction tables.
-- ==========================================

CREATE TABLE user_preferences (
    preference_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    preferred_difficulty ENUM('Easy', 'Normal', 'Hard', 'Any')
        NOT NULL DEFAULT 'Any',
    available_time_minutes INT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE
);


-- ==========================================
-- 3. Genres
-- Stores the available game genres.
-- Used by both games and user genre preferences.
-- ==========================================

CREATE TABLE genres (
    genre_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);


-- ==========================================
-- 4. Platforms
-- Stores the available gaming platforms.
-- Used by both games and user platform preferences.
-- ==========================================

CREATE TABLE platforms (
    platform_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);


-- ==========================================
-- 5. Games
-- Stores game information from RAWG, IGDB, or custom sources.
-- Genres and platforms are connected through separate junction tables.
-- ==========================================

CREATE TABLE games (
    game_id INT AUTO_INCREMENT PRIMARY KEY,
    external_api_id VARCHAR(100) NOT NULL,
    api_source ENUM('rawg', 'igdb', 'custom') NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NULL,
    cover_image_url VARCHAR(500) NULL,
    difficulty ENUM('Easy', 'Medium', 'Hard', 'Variable') NULL,
    average_playtime_hours INT NULL,
    completion_time_hours INT NULL,
    age_rating VARCHAR(50) NULL,
    developer VARCHAR(150) NULL,
    publisher VARCHAR(150) NULL,
    release_date DATE NULL,
    metacritic TINYINT UNSIGNED NULL,
    website VARCHAR(2048) NULL,
    CONSTRAINT chk_games_metacritic CHECK (metacritic BETWEEN 0 AND 100),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (api_source, external_api_id)
);


-- ==========================================
-- 6. Game Genres
-- Connects games with their genres.
-- Allows each game to have multiple genres.
-- ==========================================

CREATE TABLE game_genres (
    game_id INT NOT NULL,
    genre_id INT NOT NULL,

    PRIMARY KEY (game_id, genre_id),

    FOREIGN KEY (game_id)
        REFERENCES games(game_id)
        ON DELETE CASCADE,

    FOREIGN KEY (genre_id)
        REFERENCES genres(genre_id)
        ON DELETE CASCADE
);


-- ==========================================
-- 7. Game Platforms
-- Connects games with the platforms they support.
-- Allows each game to be available on multiple platforms.
-- ==========================================

CREATE TABLE game_platforms (
    game_id INT NOT NULL,
    platform_id INT NOT NULL,

    PRIMARY KEY (game_id, platform_id),

    FOREIGN KEY (game_id)
        REFERENCES games(game_id)
        ON DELETE CASCADE,

    FOREIGN KEY (platform_id)
        REFERENCES platforms(platform_id)
        ON DELETE CASCADE
);


-- ==========================================
-- 8. User Preferred Genres
-- Connects users with their preferred genres.
-- Allows each user to select multiple genre preferences.
-- ==========================================

CREATE TABLE user_preferred_genres (
    user_id INT NOT NULL,
    genre_id INT NOT NULL,

    PRIMARY KEY (user_id, genre_id),

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (genre_id)
        REFERENCES genres(genre_id)
        ON DELETE CASCADE
);


-- ==========================================
-- 9. User Platforms
-- Connects users with their preferred gaming platforms.
-- Allows each user to select multiple platforms.
-- ==========================================

CREATE TABLE user_platforms (
    user_id INT NOT NULL,
    platform_id INT NOT NULL,

    PRIMARY KEY (user_id, platform_id),

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (platform_id)
        REFERENCES platforms(platform_id)
        ON DELETE CASCADE
);


-- ==========================================
-- 10. Recommendations
-- Stores ranked game recommendations for each user.
-- Includes the reason why each game was recommended.
-- ==========================================

CREATE TABLE recommendations (
    recommendation_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    game_id INT NOT NULL,
    rank_position INT NOT NULL,
    recommendation_reason TEXT NOT NULL,
    INDEX idx_recommendations_user_created (user_id, created_at, recommendation_id),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (game_id)
        REFERENCES games(game_id)
        ON DELETE CASCADE
);


-- ==========================================
-- 11. User Game Library
-- Stores a user's saved and played games, ratings, and reviews.
-- Also helps track previous gaming experience for recommendations.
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
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CHECK (rating BETWEEN 1 AND 5),

    UNIQUE (user_id, game_id),

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (game_id)
        REFERENCES games(game_id)
        ON DELETE CASCADE
);

-- Additive migration: apply after 001 and 002, never after the consolidated schema.
-- Status/role validation is enforced by the application; no CHECK enforcement assumed.
CREATE TABLE chat_conversations (
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    owner_user_id INT NOT NULL,
    creation_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    title VARCHAR(120) NOT NULL DEFAULT 'New conversation',
    status VARCHAR(16) NOT NULL DEFAULT 'active',
    last_turn_no INT UNSIGNED NOT NULL DEFAULT 0,
    active_request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    active_attempt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    lease_expires_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    CONSTRAINT uq_chat_conversations_creation UNIQUE (owner_user_id, creation_key),
    INDEX idx_chat_conversations_owner_updated (owner_user_id, updated_at, conversation_id),
    CONSTRAINT fk_chat_conversations_owner FOREIGN KEY (owner_user_id)
        REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE chat_messages (
    message_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    turn_no INT UNSIGNED NOT NULL,
    role VARCHAR(16) NOT NULL,
    request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    status VARCHAR(16) NOT NULL,
    content TEXT NULL,
    request_context JSON NULL,
    recommendation_snapshot JSON NULL,
    model_name VARCHAR(100) NULL,
    prompt_version VARCHAR(40) NULL,
    attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
    error_code VARCHAR(64) NULL,
    created_at DATETIME(3) NOT NULL,
    completed_at DATETIME(3) NULL,
    CONSTRAINT uq_chat_messages_turn_role UNIQUE (conversation_id, turn_no, role),
    CONSTRAINT uq_chat_messages_request_role UNIQUE (conversation_id, request_id, role),
    CONSTRAINT fk_chat_messages_conversation FOREIGN KEY (conversation_id)
        REFERENCES chat_conversations(conversation_id) ON DELETE CASCADE
);
