ALTER TABLE games
    ADD COLUMN metacritic TINYINT UNSIGNED NULL,
    ADD COLUMN website VARCHAR(2048) NULL,
    ADD CONSTRAINT chk_games_metacritic CHECK (metacritic BETWEEN 0 AND 100);
CREATE INDEX idx_recommendations_user_created
    ON recommendations (user_id, created_at, recommendation_id);
