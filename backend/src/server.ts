import express, { Request, Response } from 'express';
import cors from 'cors';
import { HealthCheckResponse, GameCatalog } from './types/schema';
import { recommendationsRouter } from './routes/recommendations';
import { authenticateUser, AuthenticatedRequest } from './middleware/auth'; // Import authentication logic
import { searchGames, browseGames, RAWG_GENRES, getGameDetails } from './services/rawgService';
// Fetch environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Root index endpoint
app.get('/', (_req: Request, res: Response) => {
    res.json({
        name: 'Video Game Recommendation API',
        status: 'online',
        version: '1.0.0',
        endpoints: {
            root: 'GET /',
            health: 'GET /api/health',
            testGame: 'GET /api/test-game',
            searchGames: 'GET /api/games/search?query=',
            recommendations: 'POST /api/recommendations/chat',
            testAuth: 'GET /api/test-auth (Protected)',
        },
    });
});

// 1. Health check verification endpoint
app.get('/api/health', (_req: Request, res: Response<HealthCheckResponse>) => {
    res.json({
        status: 'ok',
        message: 'Backend server is running and reachable',
    });
});

// 2. Test game mock endpoint matching the 4-table GameCatalog schema
app.get('/api/test-game', (_req: Request, res: Response<GameCatalog>) => {
    res.json({
        game_id: 1,
        external_api_id: 'rawg-3498',
        api_source: 'rawg',
        title: 'Grand Theft Auto V',
        description: 'An open world action-adventure game.',
        genres: 'Action,Open World',
        platforms: 'PC,PlayStation 5,Xbox Series X',
        difficulty: 'Medium',
        average_playtime_hours: 1,
        completion_time_hours: 32,
        cover_image_url: 'https://media.rawg.io/media/games/456/456dea5e1c7e3cd070250266b82a6918.jpg',
        age_rating: 'ESRB: M',
        developer: 'Rockstar North',
        publisher: 'Rockstar Games',
        release_date: '2013-09-17',
        created_at: new Date().toISOString(),
    });
});

// Validate paging before making an external request. RAWG supports up to 40 per page.
const parsePagination = (req: Request) => {
    const parseInteger = (value: unknown, fallback: number): number => {
        if (value === undefined) return fallback;
        if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return NaN;
        const number = Number(value);
        return Number.isSafeInteger(number) ? number : NaN;
    };
    const page = parseInteger(req.query.page, 1);
    const pageSize = parseInteger(req.query.page_size, 20);
    return Number.isFinite(page) && Number.isFinite(pageSize) && pageSize <= 40
        ? { page, pageSize }
        : null;
};

app.get('/api/games/search', async (req: Request, res: Response) => {
    const query = req.query.query;
    const pagination = parsePagination(req);
    if (typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: 'A search query is required.' });
        return;
    }
    if (!pagination) {
        res.status(400).json({ error: 'Use a positive integer page and page_size between 1 and 40.' });
        return;
    }
    try {
        res.json(await searchGames(query.trim(), pagination.page, pagination.pageSize));
    } catch (error) {
        console.error('RAWG search failed:', error);
        res.status(500).json({ error: 'Failed to retrieve games from RAWG.' });
    }
});

app.get('/api/games', async (req: Request, res: Response) => {
    // Do not retain genre pages across changes to ordering or today's date boundary.
    res.set('Cache-Control', 'no-store');
    const genre = req.query.genre;
    const pagination = parsePagination(req);
    if (typeof genre !== 'string' || !RAWG_GENRES.some((slug) => slug === genre)) {
        res.status(400).json({ error: 'A supported RAWG genre slug is required.' });
        return;
    }
    if (!pagination) {
        res.status(400).json({ error: 'Use a positive integer page and page_size between 1 and 40.' });
        return;
    }
    try {
        res.json(await browseGames(genre, pagination.page, pagination.pageSize));
    } catch (error) {
        console.error('RAWG genre browsing failed:', error);
        res.status(500).json({ error: 'Failed to retrieve games from RAWG.' });
    }
});

// Gemini AI recommendations endpoint
app.use('/api/recommendations', recommendationsRouter);

/**
 * Endpoint that returns more granular detail from a game in RAWG database
 */
app.get('/api/games/:id', async (req: Request, res: Response) => {
    const gameId = req.params.id;

    try {
        const game = await getGameDetails(gameId);
        res.json(game);
    } catch (error) {
        console.error('RAWG game details failed:', error);
        res.status(500).json({ error: 'Failed to retrieve game details from RAWG.' });
    }
});

// Temporary endpoint to test the auth middleware
app.get('/api/test-auth', authenticateUser, (req: AuthenticatedRequest, res: Response) => {
    res.json({
        status: 'success',
        message: 'Firebase token verified successfully!',
        user: req.user,
    });
});

app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
});
