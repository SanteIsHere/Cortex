/*
This module defines an interface
representing games in the application's
catalog.

Also defines a static array containing
mock games - for display purposes only.
Will be replaced with real data once
the SQL database is established.
*/
import { GameCatalog } from "../types/schema"; // Import the base GameCatalog interface

/**
 * Extension of the base GameCatalog interface.
 *
 * Adds the properties `rating` and `match_reason`
 */
export interface CatalogDisplayGame extends GameCatalog {
  genre: string;
  platforms: string;
  avg_session_minutes: number;
  avg_completion_hours: number;
  rating?: number;
  match_reason?: string;
}

/**
 * A static array containing mock games for UI testing.
 * A placeholder until database is finalized
 */
export const MOCK_GAMES: CatalogDisplayGame[] =
  [
    {
        game_id: 1,
        external_api_id: 'rawg-balatro',
        api_source: 'rawg',
        title: 'Balatro',
        description: 'A poker roguelike where you play illegal poker hands, discover game-changing jokers, and trigger adrenaline-fueled combos.',
        genre: 'Roguelike, Strategy, Deckbuilder',
        platforms: 'PC, Nintendo Switch, iOS, PS5',
        difficulty: 'Medium',
        avg_session_minutes: 30,
        avg_completion_hours: 40,
        age_rating: 'ESRB: E',
        developer: 'LocalThunk',
        publisher: 'Playstack',
        cover_image_url: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=600&auto=format&fit=crop&q=80',
        release_date: '2024-02-20',
        created_at: new Date().toISOString(),
        rating: 4.8,
        match_reason: 'Highly modular run-based structure with immediate save-and-quit functionality.'
      },
      {
        game_id: 2,
        external_api_id: 'rawg-hades',
        api_source: 'rawg',
        title: 'Hades',
        description: 'Defy the god of the dead as you hack and slash out of the Underworld in this rogue-like dungeon crawler.',
        genre: 'Action, Roguelike, RPG',
        platforms: 'PC, Nintendo Switch, PS5, Xbox Series X',
        difficulty: 'Medium',
        avg_session_minutes: 45,
        avg_completion_hours: 22,
        age_rating: 'ESRB: T',
        developer: 'Supergiant Games',
        publisher: 'Supergiant Games',
        cover_image_url: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=600&auto=format&fit=crop&q=80',
        release_date: '2020-09-17',
        created_at: new Date().toISOString(),
        rating: 4.9,
        match_reason: 'Perfect for 45-minute sessions with incremental story progression on each escape attempt.'
      },
      {
        game_id: 3,
        external_api_id: 'rawg-slay-the-spire',
        api_source: 'rawg',
        title: 'Slay the Spire',
        description: 'Fuse card games and roguelikes together to make the best single-player deckbuilder you can.',
        genre: 'Card Battler, Strategy, Roguelike',
        platforms: 'PC, Nintendo Switch, iOS, Android',
        difficulty: 'Hard',
        avg_session_minutes: 35,
        avg_completion_hours: 50,
        age_rating: 'ESRB: E10+',
        developer: 'Mega Crit Games',
        publisher: 'Humble Games',
        cover_image_url: 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?w=600&auto=format&fit=crop&q=80',
        release_date: '2019-01-23',
        created_at: new Date().toISOString(),
        rating: 4.7,
        match_reason: 'Turn-based pace allows pausing at any moment, ideal for unpredictable play windows.'
      }
  ];
