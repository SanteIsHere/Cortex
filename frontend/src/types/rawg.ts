// RAWG game data returned by the backend search endpoint.
export interface RawgCatalogGame {
  external_api_id: string;
  api_source: 'rawg';
  title: string;
  genre: string;
  platforms: string;
  cover_image_url: string | null;
  release_date: string | null;
}
