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
  rating?: number;
  match_reason?: string;
}


