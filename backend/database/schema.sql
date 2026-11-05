-- ==========================================
-- 1. Users
-- Stores account and profile information.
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
-- Stores user gaming preferences.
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
-- ==========================================

CREATE TABLE genres (
    genre_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);


-- ==========================================
-- 4. Platforms
-- ==========================================

CREATE TABLE platforms (
    platform_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);


-- ==========================================
-- 5. Games
-- Stores cached game metadata and RAWG ratings.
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
    rawg_rating DECIMAL(3, 2) NULL,
    CONSTRAINT chk_games_metacritic CHECK (metacritic BETWEEN 0 AND 100),
    CONSTRAINT chk_games_rawg_rating CHECK (rawg_rating BETWEEN 0.00 AND 5.00),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (api_source, external_api_id)
);


-- ==========================================
-- 6. Game Genres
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
-- rating stores user's 1-to-5 star evaluation.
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
