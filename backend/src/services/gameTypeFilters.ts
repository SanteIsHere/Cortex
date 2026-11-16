// Keeps DLC, add-ons, expansions, bundles and other non-standalone content out of search results,
// so neither Vector's cards nor the catalog resolve to an add-on instead of the game itself.

/**
 * IGDB `game_type` ids that are full, standalone games (https://api-docs.igdb.com/#game-enums):
 * 0 main game, 4 standalone expansion, 8 remake, 9 remaster, 10 expanded game, 11 port.
 * Excluded: 1 DLC/add-on, 2 expansion, 3 bundle, 5 mod, 6 episode, 7 season, 12 fork, 13 pack, 14 update.
 */
export const IGDB_STANDALONE_GAME_TYPES = [0, 4, 8, 9, 10, 11] as const;
export const IGDB_STANDALONE_GAME_FILTER = `game_type = (${IGDB_STANDALONE_GAME_TYPES.join(',')})`;

/**
 * Title keywords for content that is not a standalone game. RAWG's `exclude_additions` catches most
 * DLC; this catches what is listed as its own entry (soundtracks, season passes, packs).
 */
export const NON_GAME_TERMS = [
  'soundtrack', 'original soundtrack', ' ost', 'season pass',
  'expansion pass', 'expansion pack', 'dlc pack', 'content pack', 'costume pack',
  'skin pack', 'item pack', 'booster pack', 'wallpaper pack', 'artbook',
  ' dlc', '(dlc)', 'add-on', 'addon pack',
];

export function isNonGameTitle(title: string): boolean {
  const lower = ` ${title.toLowerCase()}`;
  return NON_GAME_TERMS.some(term => lower.includes(term));
}
