import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { HealthCheckResponse, GameCatalog } from './types/schema';
import { authenticateUser, AuthenticatedRequest } from './middleware/auth'; // Import authentication logic
import { searchGames, getGameDetails } from './services/rawgService';
import pool from './config/db'; // SQL connection pool
import { authRouter } from './routes/auth';

// Fetch environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());


// Index endpoint - provides all valid endpoints for the API
app.get('/', (_req: Request, res: Response) => {
  res.status(200).json(
    {
      Endpoints: {
        "Health Check": {
          endpoint: "/api/health",
          description: "Basic health check verifying API is operational"
        },
        "RAWG Search": {
          endpoint: "/api/games/search",
          description: "Return games from the RAWG database via search query - as JSON objects "
        },
        "RAWG Game Data": {
          endpoint: "/api/games/:id",
          description: "Returns a structured JSON response containing the properties of a RAWG game - specified by id"
        },
        "Authentication Test": {
          endpoint: "/api/test-auth",
          description: "Firebase authentication test"
        },
        "Database Test": {
          endpoint: "/api/test-db",
          description: "Test SQL pool connects to Cloud SQL instance"
        }
      }
    }
  );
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
