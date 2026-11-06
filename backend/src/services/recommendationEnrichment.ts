export interface RawgLookup {
  searchGames: (title: string) => Promise<{ games: { external_api_id: string }[] }>;
  getGameDetails: (id: string) => Promise<Record<string, unknown>>;
}
// Same RAWG first-match resolution used by the existing guest endpoint.
export async function resolveRecommendedGame<T extends Record<string, unknown>>(title: string, rawg: { searchGames: RawgLookup['searchGames']; getGameDetails: (id: string) => Promise<T> }): Promise<T | null> {
  const result = await rawg.searchGames(title);
  if (!result.games?.length) return null;
  return rawg.getGameDetails(result.games[0].external_api_id);
}
