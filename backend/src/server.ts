// backend/src/server.ts
import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { HealthCheckResponse } from './types/schema';
import { recommendationsRouter } from './routes/recommendations';
import { authenticateUser, AuthenticatedRequest } from './middleware/auth';
import { searchGames, browseGames, getGameDetails } from './services/rawgService';
import { isMetadataSource } from './services/gameMetadata';
import pool from './config/dbConn';
import { authRouter } from './routes/auth';
import { libraryRouter } from './routes/library';
import { preferencesRouter } from './routes/preferences';
import { chatRouter } from './routes/chat';
import { loadDifficultyData } from './services/difficultyService';
import { createReviewRouter } from './routes/reviewRouter';
import { reviewService } from './services/reviewService';
import { userService } from './services/userService';
import { metadataRouter } from './routes/metadata';


const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.use('/api/auth', authRouter);
app.use('/api/library', libraryRouter);
app.use('/api/recommendations', recommendationsRouter);
app.use('/api/preferences', preferencesRouter);
app.use('/api/chat', chatRouter);
app.use(
  '/api/reviews',
  createReviewRouter(authenticateUser, userService(pool), reviewService(pool))
);
app.use('/api/metadata', metadataRouter);

app.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    name: 'Cortex API',
    status: 'online',
    version: '1.0.0',
    endpoints: {
          system: ['GET /', 'GET /api/health'],
          auth: ['POST /api/auth/sync', 'DELETE /api/auth/me'],
          preferences: [
            'GET /api/preferences',
            'PUT /api/preferences',
          ],
          games: ['GET /api/games', 'GET /api/games/search', 'GET /api/games/:id'],
          library: [
            'GET /api/library',
            'POST /api/library',
            'DELETE /api/library/:gameId',
          ],
          reviews: [
            'PUT /api/reviews/:gameId',
            'GET /api/reviews/:gameID',
            'DELETE /api/reviews/:gameId',
          ],
          recommendations: [
            'POST /api/recommendations/chat',
            'GET /api/recommendations/recent',
          ],
        }
  });
});

app.get('/api/health', (_req: Request, res: Response<HealthCheckResponse>) => {
  res.json({
    status: 'ok',
    message: 'Backend server is running and reachable',
  });
});

function parsePagination(req: Request): { page: number; pageSize: number } | null {
  const page = parseInt(req.query.page as string, 10) || 1;
  const pageSize = parseInt(req.query.page_size as string, 10) || 20;
  if (page < 1 || pageSize < 1 || pageSize > 40) return null;
  return { page, pageSize };
}

function parseFilterOptions(req: Request) {
  return {
    excludeAdult: req.query.exclude_adult !== 'false',
    officialOnly: req.query.official_only === 'true',
    playtime: (req.query.playtime as string) || undefined,
  };
}

app.get('/api/games', async (req: Request, res: Response) => {
  const genres = (req.query.genres as string) || (req.query.genre as string) || undefined;
  const pagination = parsePagination(req) || { page: 1, pageSize: 20 };
  const filterOptions = parseFilterOptions(req);

  try {
    const data = await browseGames(genres?.toLowerCase(), pagination.page, pagination.pageSize, filterOptions);
    res.json(data);
  } catch (error) {
    console.error('Game metadata genre browse failed:', error);
    res.status(500).json({ error: 'Failed to retrieve games.' });
  }
});

app.get('/api/games/browse', async (req: Request, res: Response) => {
  const genre = (req.query.genre as string) || (req.query.genres as string) || 'action';
  const pagination = parsePagination(req) || { page: 1, pageSize: 20 };
  const filterOptions = parseFilterOptions(req);

  try {
    const data = await browseGames(genre.toLowerCase(), pagination.page, pagination.pageSize, filterOptions);
    res.json(data);
  } catch (error) {
    console.error('Game metadata browse failed:', error);
    res.status(500).json({ error: 'Failed to retrieve games.' });
  }
});

app.get('/api/games/search', async (req: Request, res: Response) => {
  const query = req.query.query;
  const genre = (req.query.genres as string) || (req.query.genre as string);
  const pagination = parsePagination(req) || { page: 1, pageSize: 20 };
  const filterOptions = parseFilterOptions(req);

  try {
    if (typeof query === 'string' && query.trim().length > 0) {
      res.json(await searchGames(query.trim(), pagination.page, pagination.pageSize, filterOptions));
    } else if (genre) {
      res.json(await browseGames(genre.trim().toLowerCase(), pagination.page, pagination.pageSize, filterOptions));
    } else {
      res.json(await browseGames('action', pagination.page, pagination.pageSize, filterOptions));
    }
  } catch (error) {
    console.error('Game metadata search failed:', error);
    res.status(500).json({ error: 'Failed to retrieve games.' });
  }
});

// ?source=igdb|rawg says which provider the id belongs to. Older clients omit it (RAWG ids).
app.get('/api/games/:id', async (req: Request, res: Response) => {
  const gameId = req.params.id;
  const source = req.query.source === undefined ? 'rawg' : req.query.source;
  if (!isMetadataSource(source)) {
    res.status(400).json({ error: "source must be 'igdb' or 'rawg'." });
    return;
  }
  try {
    const game = await getGameDetails(gameId, source);
    res.json(game);
  } catch (error) {
    console.error(`${source.toUpperCase()} game details failed:`, error);
    res.status(500).json({ error: 'Failed to retrieve game details.' });
  }
});

app.get('/api/test-auth', authenticateUser, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    status: 'success',
    message: 'Firebase token verified successfully!',
    user: req.user,
  });
});

app.get('/api/test-db', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const firebaseId = req.user?.uid;
    const [userRows]: any = await pool.query('SELECT role FROM users WHERE firebase_id = ?', [firebaseId]);

    // User was not found or user is not an admin
    if (userRows.length === 0 || userRows[0].role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: Admin access required.' });
      return;
    }

    const [rows] = await pool.query('SELECT 1 + 1 AS solution');
    res.json({ status: 'connected', result: rows });
  } catch (err: any) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});


loadDifficultyData();

app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
