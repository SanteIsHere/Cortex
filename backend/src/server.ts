import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { HealthCheckResponse, GameCatalog } from './types/schema';
import { recommendationsRouter } from './routes/recommendations';
import { authenticateUser, AuthenticatedRequest } from './middleware/auth'; // Import authentication logic
import { searchGames, getGameDetails } from './services/rawgService';
import pool from './config/dbConn'; // SQL connection pool
import { authRouter } from './routes/auth'; // Authentication routing
import { libraryRouter } from './routes/library'; // Library routing

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use('/api/auth', authRouter); // Authentication route
app.use('/api/library', libraryRouter); // Library route


// Index endpoint - provides all valid endpoints for the API
app.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    name: 'Video Game Recommendation API',
    status: 'online',
    version: '1.0.0',
    endpoints: {
      system: {
        'Health Check': { method: 'GET', path: '/api/health', auth: false, description: 'Basic health check' },
        'Database Test': { method: 'GET', path: '/api/test-db', auth: false, description: 'Verify Cloud SQL pool connectivity' },
        'Auth Middleware Test': { method: 'GET', path: '/api/test-auth', auth: true, description: 'Validate Firebase JWT verification' },
      },
      auth: {
        'User Sync': { method: 'POST', path: '/api/auth/sync', auth: true, description: 'Synchronize Firebase user account with MySQL' },
        'Delete Account': { method: 'DELETE', path: '/api/auth/me', auth: true, description: 'Delete current user and associated data' },
      },
      games: {
        'RAWG Search': { method: 'GET', path: '/api/games/search?query=', auth: false, description: 'Search RAWG game catalog' },
        'RAWG Game Details': { method: 'GET', path: '/api/games/:id', auth: false, description: 'Fetch full game metadata by RAWG ID' },
      },
      library: {
        'Get Library': { method: 'GET', path: '/api/library', auth: true, description: 'Fetch authenticated user library with genres and platforms' },
        'Save/Update Game': { method: 'POST', path: '/api/library', auth: true, description: 'Cache-on-demand and save game to backlog/playing/completed' },
        'Remove Game': { method: 'DELETE', path: '/api/library/:gameId', auth: true, description: 'Remove game from user library' },
      },
      recommendations: {
        'Chat Recommendations': { method: 'POST', path: '/api/recommendations/chat', auth: false, description: 'Generate AI game suggestions via Gemini' },
      },
    },
  });
});

// Health check verification endpoint
app.get('/api/health', (_req: Request, res: Response<HealthCheckResponse>) => {
    res.json({
        status: 'ok',
        message: 'Backend server is running and reachable'

    });
});

// // Test game mock endpoint
// app.get('/api/test-game', (_req: Request, res: Response<GameCatalog>) => {
//     res.json({
//         game_id: 1,
//         external_api_id: 'rawg-3498',
//         api_source: 'rawg',
//         title: 'Grand Theft Auto V',
//         description: 'An open world action-adventure game.',
//         genres: 'Action,Open World',
//         platforms: 'PC,PlayStation 5,Xbox Series X',
//         difficulty: 'Medium',
//         average_playtime_hours: 1,
//         completion_time_hours: 32,
//         cover_image_url: 'https://media.rawg.io/media/games/456/456dea5e1c7e3cd070250266b82a6918.jpg',
//         age_rating: 'ESRB: M',
//         developer: 'Rockstar North',
//         publisher: 'Rockstar Games',
//         release_date: '2013-09-17',
//         created_at: new Date().toISOString()
//     });
// });

// Game search endpoint - returns RAWG results for a (valid) search query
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

// Endpoint to acquire more granular information for a RAWG game, provided a specific game ID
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


// Endpoint to test SQL pool connection
app.get('/api/test-db', async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT 1 + 1 AS solution'); // Use a simple query to verify the connection
    res.json({ status: 'connected', result: rows }); // Return JSON response object indicating successful connection
  } catch (err: any) {
    res.status(500).json({ status: 'error', message: err.message }); // In case of error, indicate error status and message
  }
});


app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
});
