/**
 * Simplified model for a RAWG object
 */
interface RawgGame {
        id: number;
        name: string;
        released: string | null;
        background_image: string | null;
  genres: { name: string }[];
  rating: string;
        platforms: { platform: { name: string } }[];
        }

interface RawgSearchResponse {
        results: RawgGame[];
        }

/**
 * RAWG model that includes more detailed properties
 */
interface RawgGameDetails {
    id: number;
    name: string;
    description_raw: string;
    released: string | null;
    background_image: string | null;
    genres: { name: string }[];
    platforms: { platform: { name: string } }[];
    developers: { name: string }[];
    publishers: { name: string }[];
    esrb_rating: { name: string } | null;
  metacritic: number | null;
  rating: string;
    website: string;
}

const RAWG_BASE_URL = 'https://api.rawg.io/api';
const RAWG_API_KEY = process.env.RAWG_API_KEY;

if (!RAWG_API_KEY) {
        throw new Error('Missing RAWG API key.');
        }

export const searchGames = async (query: string) => {
        const url = `${RAWG_BASE_URL}/games?key=${RAWG_API_KEY}&search=${encodeURIComponent(query)}`;
        const response = await fetch(url);
        if (!response.ok) {
                    throw new Error(`RAWG API request failed with status ${response.status}`);
                        }
            const data = await response.json() as RawgSearchResponse;
            const games = data.results.map((game) => ({
                        external_api_id: game.id.toString(),
                        api_source: 'rawg',
              title: game.name,
                        rating: game.rating, // Get the games rating
                        genres: game.genres.map((genre) => genre.name).join(','),
                        platforms: game.platforms.map((item) => item.platform.name).join(','),
                        cover_image_url: game.background_image,
                        release_date: game.released,
                            }));
            return games;
            };

export const getGameDetails = async (gameId: string) => {
    const url = `${RAWG_BASE_URL}/games/${encodeURIComponent(gameId)}?key=${RAWG_API_KEY}`;
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`RAWG API request failed with status ${response.status}`);
    }

    const game = await response.json() as RawgGameDetails;

    return {
        external_api_id: game.id.toString(),
        api_source: 'rawg',
        title: game.name,
        description: game.description_raw,
        genre: game.genres.map((genre) => genre.name).join(','),
        platforms: game.platforms.map((item) => item.platform.name).join(','),
        developers: game.developers.map((developer) => developer.name).join(','),
        publishers: game.publishers.map((publisher) => publisher.name).join(','),
        cover_image_url: game.background_image,
        release_date: game.released,
        age_rating: game.esrb_rating?.name ?? null,
        metacritic: game.metacritic,
        website: game.website,
    };
};
