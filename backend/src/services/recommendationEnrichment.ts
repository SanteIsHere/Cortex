export type LookupSource = 'igdb' | 'rawg';
export interface RawgLookup {
  searchGames: (title: string) => Promise<{ games: { external_api_id: string; api_source?: LookupSource }[] }>;
  /** `source` is the provider the id came from; IGDB and RAWG ids are not interchangeable. */
  getGameDetails: (id: string, source?: LookupSource) => Promise<Record<string, unknown>>;
}
// First-match resolution used by both the stateless endpoint and saved chats. The search result
// says which provider answered (IGDB first, RAWG fallback), and details are fetched from that one.
export async function resolveRecommendedGame<T extends Record<string, unknown>>(title: string, rawg: { searchGames: RawgLookup['searchGames']; getGameDetails: (id: string, source?: LookupSource) => Promise<T> }): Promise<T | null> {
  const result = await rawg.searchGames(title);
  if (!result.games?.length) return null;
  const best = result.games[0];
  return rawg.getGameDetails(best.external_api_id, best.api_source ?? 'rawg');
}
