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

export interface RawgGameDetails extends RawgCatalogGame {
  description: string;
  developers: string;
  publishers: string;
  age_rating: string | null;
  metacritic: number | null;
  website: string;
}

export interface RawgCatalogResponse {
  games: RawgCatalogGame[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
  };
}
