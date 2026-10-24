import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { HealthCheckResponse } from './types/schema';
import { recommendationsRouter } from './routes/recommendations';
import { authenticateUser, AuthenticatedRequest } from './middleware/auth';
import { searchGames, browseGames, getGameDetails } from './services/rawgService';
import pool from './config/dbConn';
import { authRouter } from './routes/auth';
import { libraryRouter } from './routes/library';
import { preferencesRouter } from './routes/preferences';
import { metadataRouter } from './routes/metadata';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Main router mounts
app.use('/api/auth', authRouter);
app.use('/api/library', libraryRouter);
app.use('/api/preferences', preferencesRouter);
app.use('/api/recommendations', recommendationsRouter);
app.use('/api/metadata', metadataRouter);

// Root Index endpoint - provides all valid endpoints for the API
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
      metadata: {
        'Get Platforms': { method: 'GET', path: '/api/metadata/platforms', auth: false, description: 'Retrieve all available gaming platforms from database' },
        'Get Genres': { method: 'GET', path: '/api/metadata/genres', auth: false, description: 'Retrieve all available game genres from database' },
      },
      auth: {
        'User Sync': { method: 'POST', path: '/api/auth/sync', auth: true, description: 'Synchronize Firebase user account with MySQL' },
        'Delete Account': { method: 'DELETE', path: '/api/auth/me', auth: true, description: 'Delete current user and associated data' },
      },
      preferences: {
        'Get Preferences': { method: 'GET', path: '/api/preferences', auth: true, description: 'Get user difficulty preference' },
        'Update Preferences': { method: 'PUT', path: '/api/preferences', auth: true, description: 'Update user difficulty preference' },
      },
      games: {
        'Browse Games': { method: 'GET', path: '/api/games?genres=', auth: false, description: 'Browse RAWG game catalog by genre' },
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
        'Recent Recommendations': { method: 'GET', path: '/api/recommendations/recent', auth: true, description: 'Fetch authenticated user recommendation history' },
      },
    },
  });
});

// Health check verification endpoint
app.get('/api/health', (_req: Request, res: Response<HealthCheckResponse>) => {
  res.json({
    status: 'ok',
    message: 'Backend server is running and reachable',
  });
});

// Helper to parse pagination parameters
function parsePagination(req: Request): { page: number; pageSize: number } | null {
  const page = parseInt(req.query.page as string, 10) || 1;
  const pageSize = parseInt(req.query.page_size as string, 10) || 20;

  if (page < 1 || pageSize < 1 || pageSize > 40) {
    return null;
  }

  return { page, pageSize };
}

// 1. Genre browsing / Default catalog feed endpoint
app.get('/api/games', async (req: Request, res: Response) => {
  const genre = (req.query.genres as string) || (req.query.genre as string) || 'action';
  const pagination = parsePagination(req) || { page: 1, pageSize: 20 };

  try {
    const data = await browseGames(genre.toLowerCase(), pagination.page, pagination.pageSize);
    res.json(data);
  } catch (error) {
    console.error('RAWG genre browse failed:', error);
    res.status(500).json({ error: 'Failed to retrieve games from RAWG.' });
  }
});

// 2. Explicit browse endpoint alias
app.get('/api/games/browse', async (req: Request, res: Response) => {
  const genre = (req.query.genre as string) || (req.query.genres as string) || 'action';
  const pagination = parsePagination(req) || { page: 1, pageSize: 20 };

  try {
    const data = await browseGames(genre.toLowerCase(), pagination.page, pagination.pageSize);
    res.json(data);
  } catch (error) {
    console.error('RAWG browse failed:', error);
    res.status(500).json({ error: 'Failed to retrieve games from RAWG.' });
  }
});

// 3. Game search endpoint
app.get('/api/games/search', async (req: Request, res: Response) => {
  const query = req.query.query;
  const genre = (req.query.genres as string) || (req.query.genre as string);
  const pagination = parsePagination(req) || { page: 1, pageSize: 20 };

  try {
    if (typeof query === 'string' && query.trim().length > 0) {
      res.json(await searchGames(query.trim(), pagination.page, pagination.pageSize));
    } else if (genre) {
      res.json(await browseGames(genre.trim().toLowerCase(), pagination.page, pagination.pageSize));
    } else {
      res.json(await browseGames('action', pagination.page, pagination.pageSize));
    }
  } catch (error) {
    console.error('RAWG search failed:', error);
    res.status(500).json({ error: 'Failed to retrieve games from RAWG.' });
  }
});

// 4. Granular information for a RAWG game by ID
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

// Diagnostic endpoint to test the auth middleware
app.get('/api/test-auth', authenticateUser, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    status: 'success',
    message: 'Firebase token verified successfully!',
    user: req.user,
  });
});

// Diagnostic endpoint to test SQL pool connection
app.get('/api/test-db', async (_req: Request, res: Response) => {
  try {
    const [rows] = await pool.query('SELECT 1 + 1 AS solution');
    res.json({ status: 'connected', result: rows });
  } catch (err: any) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
