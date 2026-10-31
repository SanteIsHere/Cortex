-- Migration 003: Add RAWG community rating to games table
ALTER TABLE games
    ADD COLUMN rawg_rating DECIMAL(3, 2) NULL,
    ADD CONSTRAINT chk_games_rawg_rating CHECK (rawg_rating BETWEEN 0.00 AND 5.00);
