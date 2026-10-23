// backend/src/routes/recommendations.ts
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation } from '../services/geminiService';
import { searchGames, browseGames, getGameDetails } from '../services/rawgService';
import { buildDifficultyContext } from '../services/difficultyService';
import {
  getRawgGenreSlug,
  detectGenreFromMessage,
} from '../services/genreService';
import pool from '../config/dbConn';
import { cacheGameByDemand } from '../services/cacheService';
import { auth } from '../config/firebase';
import { getOrCreateUser } from './auth';

export const recommendationsRouter = Router();
async function getDifficultyContextForGenre(
  genre: string | null | undefined,
  preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any'
): Promise<string> {
  const genreSlug = getRawgGenreSlug(genre);

  if (!genreSlug || preferredDifficulty === 'Any') {
    return '';
  }

  try {
    const results = await browseGames(genreSlug, 1, 40);

    return buildDifficultyContext(
      results.games.map((game) => ({ title: game.title })),
      preferredDifficulty
    );
  } catch (error) {
    console.warn('Difficulty context lookup failed:', error);
    return '';
  }
}

async function getUserDifficultyPreference(
  userId: number
): Promise<'Easy' | 'Normal' | 'Hard' | 'Any'> {
  const [rows]: any = await pool.query(
    `SELECT preferred_difficulty
     FROM user_preferences
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );

  const preference = rows[0]?.preferred_difficulty;

  if (
    preference === 'Easy' ||
    preference === 'Normal' ||
    preference === 'Hard'
  ) {
    return preference;
  }

  return 'Any';
}


async function getOptionalUserId(req: Request): Promise<number | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.split(' ')[1];
  try {
    const decodedToken = await auth.verifyIdToken(token);
    const user = await getOrCreateUser(decodedToken.uid, decodedToken.email);
    return user.user_id;
  } catch {
    return null;
  }
}

const chatRequestSchema = z.object({
  message: z.string().optional(),
  prompt: z.string().optional(),
  filter: z.string().nullable().optional(),
}).refine((data) => (data.message && data.message.trim().length > 0) || (data.prompt && data.prompt.trim().length > 0), {
  message: 'A non-empty message or prompt is required',
});

recommendationsRouter.post('/chat', async (req: Request, res: Response) => {
  const parseResult = chatRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: parseResult.error.flatten() });
    return;
  }

  const userQuery = (parseResult.data.message || parseResult.data.prompt)!.trim();
  const filter = parseResult.data.filter || undefined;

try {
  const userId = await getOptionalUserId(req);
  const preferredDifficulty = userId
  ? await getUserDifficultyPreference(userId)
  : 'Any';

// Identify the genre directly from the player's message.
const detectedGenre = detectGenreFromMessage(userQuery);

// Retrieve available difficulty data for relevant RAWG games.
const difficultyContext = await getDifficultyContextForGenre(
  detectedGenre,
  preferredDifficulty
);

// Give Vector the difficulty information before it recommends a game.
const geminiResult = await getGameRecommendation({
  message: userQuery,
  filter,
  preferredDifficulty,
  difficultyContext,
});
  let gameData: any = null;

    let internalGameId: number | null = null;

    if (geminiResult.gameTitle) {
      try {
        const rawgResults = await searchGames(geminiResult.gameTitle);
        if (rawgResults.games && rawgResults.games.length > 0) {
          const bestMatch = rawgResults.games[0];
          gameData = await getGameDetails(bestMatch.external_api_id);
          internalGameId = await cacheGameByDemand({
            id: gameData.external_api_id,
            name: gameData.title,
            description_raw: gameData.description,
            background_image: gameData.cover_image_url,
            cover_image_url: gameData.cover_image_url,
            released: gameData.release_date,
            playtime: gameData.playtime,
            genres: gameData.genre ? gameData.genre.split(', ').map((name: string) => ({ name })) : [],
            platforms: gameData.platforms ? gameData.platforms.split(', ').map((name: string) => ({ platform: { name } })) : [],
          });
        }
      } catch (rawgErr) {
        console.warn('RAWG lookup/caching fallback:', rawgErr);
      }
    }

    let recommendationId: number | null = null;
    if (userId && internalGameId) {
      try {
        const [insertResult]: any = await pool.query(
          `INSERT INTO recommendations (user_id, game_id, rank_position, recommendation_reason)
           VALUES (?, ?, 1, ?)`,
          [userId, internalGameId, geminiResult.matchRationale || 'Recommended based on your preferences.']
        );
        recommendationId = insertResult.insertId;
      } catch (dbErr) {
        console.error('Failed to persist recommendation into MySQL:', dbErr);
      }
    }

    res.json({
      reply: geminiResult.reply,
      recommendation: geminiResult.gameTitle
        ? {
            recommendationId,
            gameId: internalGameId || 101,
            title: gameData?.title || geminiResult.gameTitle,
            rating: gameData?.rating ?? 4.5,
            coverUrl: gameData?.cover_image_url || undefined,
            sessionLength: geminiResult.sessionLength || filter || '30 mins',
            platforms: gameData?.platforms ? gameData.platforms.split(', ') : (geminiResult.platforms || ['PC']),
            matchRationale: geminiResult.matchRationale || 'Recommended based on your preferences.',
          }
        : undefined,
    });
  } catch (error) {
    console.error('Recommendations route error:', error);
    res.status(500).json({ reply: "I'm having trouble retrieving recommendations right now." });
  }
});

// GET /api/recommendations/recent
recommendationsRouter.get('/recent', async (req: Request, res: Response) => {
  const userId = await getOptionalUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const [rows]: any = await pool.query(
      `SELECT r.recommendation_id, r.recommendation_reason, r.created_at,
              g.game_id, g.external_api_id, g.title, g.cover_image_url,
              GROUP_CONCAT(DISTINCT gen.name SEPARATOR ', ') AS genres,
              GROUP_CONCAT(DISTINCT p.name SEPARATOR ', ') AS platforms
       FROM recommendations r
       JOIN games g ON r.game_id = g.game_id
       LEFT JOIN game_genres gg ON g.game_id = gg.game_id
       LEFT JOIN genres gen ON gg.genre_id = gen.genre_id
       LEFT JOIN game_platforms gp ON g.game_id = gp.game_id
       LEFT JOIN platforms p ON gp.platform_id = p.platform_id
       WHERE r.user_id = ?
       GROUP BY r.recommendation_id
       ORDER BY r.created_at DESC
       LIMIT 10`,
      [userId]
    );

    // Auto-repair any recommendation whose cached game image was null
    for (const item of rows) {
      if (!item.cover_image_url && item.external_api_id) {
        try {
          const fresh = await getGameDetails(item.external_api_id);
          if (fresh.cover_image_url) {
            item.cover_image_url = fresh.cover_image_url;
            await pool.query('UPDATE games SET cover_image_url = ? WHERE game_id = ?', [
              fresh.cover_image_url,
              item.game_id,
            ]);
          }
        } catch (repairErr) {
          console.warn(`Could not backfill recommendation image for game ${item.title}:`, repairErr);
        }
      }
    }

    res.json({ recommendations: rows });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch recommendations' });
  }
});
