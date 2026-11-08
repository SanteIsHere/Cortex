// IGDB and RAWG number their games differently, so a game's external_api_id is only
// meaningful together with the provider it came from. Games saved before IGDB became the
// primary source have no api_source and are RAWG games.
export type GameSource = 'igdb' | 'rawg';

export function gameSource(game: { api_source?: unknown } | null | undefined): GameSource {
  return game?.api_source === 'igdb' ? 'igdb' : 'rawg';
}

export function gameDetailsUrl(baseUrl: string, externalId: string | number, source: GameSource): string {
  return `${baseUrl}/games/${encodeURIComponent(String(externalId))}?source=${source}`;
}
