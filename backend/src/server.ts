import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { HealthCheckResponse, GameCatalog } from './types/schema';
import { authenticateUser, AuthenticatedRequest } from './middleware/auth';
import { searchGames } from './services/rawgService';
import { recommendationsRouter } from './routes/recommendations';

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
        avg_session_minutes: 60,
        avg_completion_hours: 32,
        cover_image_url: 'https://media.rawg.io/media/games/456/456dea5e1c7e3cd070250266b82a6918.jpg',
        age_rating: 'ESRB: M',
        developer: 'Rockstar North',
        publisher: 'Rockstar Games',
        release_date: '2013-09-17',
        created_at: new Date().toISOString(),
    });
});

// RAWG game search endpoint
app.get('/api/games/search', async (req: Request, res: Response) => {
    const query = req.query.query;
    if (typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: 'A search query is required.' });
        return;
    }
    try {
        const data = await searchGames(query);
        res.json(data);
    } catch (error) {
        console.error('RAWG search failed:', error);
        res.status(500).json({ error: 'Failed to retrieve games from RAWG.' });
    }
});

// Gemini AI recommendations endpoint
app.use('/api/recommendations', recommendationsRouter);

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
