// backend/src/routes/recommendations.ts
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation } from '../services/geminiService';
import { searchGames, browseGames, getGameDetails } from '../services/rawgService';
import { buildDifficultyContext, getGameDifficulty } from '../services/difficultyService';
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

async function getUserFullPreferences(userId: number) {
  const [prefRows]: any = await pool.query(
    `SELECT preferred_difficulty, available_time_minutes
     FROM user_preferences
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );

  const [platRows]: any = await pool.query(
    `SELECT p.name
     FROM user_platforms up
     JOIN platforms p ON up.platform_id = p.platform_id
     WHERE up.user_id = ?`,
    [userId]
  );

  const [genreRows]: any = await pool.query(
    `SELECT g.name
     FROM user_preferred_genres upg
     JOIN genres g ON upg.genre_id = g.genre_id
     WHERE upg.user_id = ?`,
    [userId]
  );

  const preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any' =
    ['Easy', 'Normal', 'Hard'].includes(prefRows[0]?.preferred_difficulty)
      ? prefRows[0].preferred_difficulty
      : 'Any';

  return {
    preferredDifficulty,
    availableTimeMinutes: prefRows[0]?.available_time_minutes ?? null,
    userPlatforms: platRows.map((r: any) => r.name as string),
    favoriteGenres: genreRows.map((r: any) => r.name as string),
  };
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
    const prefs = userId ? await getUserFullPreferences(userId) : null;
    const preferredDifficulty = prefs?.preferredDifficulty ?? 'Any';
    const userPlatforms = prefs?.userPlatforms?.length ? prefs.userPlatforms : undefined;
    const favoriteGenres = prefs?.favoriteGenres?.length ? prefs.favoriteGenres : undefined;

    // Use active chip filter or fall back to user's saved time budget from MySQL
    const effectiveFilter =
      filter || (prefs?.availableTimeMinutes ? `< ${prefs.availableTimeMinutes} Mins` : undefined);

    // Identify genre directly from message or fall back to the user's favorite genres
    const detectedGenre = detectGenreFromMessage(userQuery) || favoriteGenres?.[0] || null;

    // Retrieve available difficulty data for relevant RAWG games
    const difficultyContext = await getDifficultyContextForGenre(
      detectedGenre,
      preferredDifficulty
    );

    // Give Vector the user preferences & difficulty information
    const geminiResult = await getGameRecommendation({
      message: userQuery,
      filter: effectiveFilter,
      userPlatforms,
      favoriteGenres,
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

    // Resolve difficulty label for the recommended game
    let recDifficulty = 'Medium';
    const candidateTitle = gameData?.title || geminiResult.gameTitle;
    if (candidateTitle) {
      const diffData = getGameDifficulty(candidateTitle);
      if (diffData) {
        const easy = diffData.simple + diffData.easy;
        const normal = diffData.justRight;
        const hard = diffData.tough + diffData.unforgiving;
        if (hard > normal && hard > easy) recDifficulty = 'Hard';
        else if (easy > normal && easy > hard) recDifficulty = 'Easy';
        else recDifficulty = 'Medium';
      } else if (preferredDifficulty && preferredDifficulty !== 'Any') {
        recDifficulty = preferredDifficulty === 'Normal' ? 'Medium' : preferredDifficulty;
      }
    }

    res.json({
      reply: geminiResult.reply,
      recommendation: geminiResult.gameTitle
        ? {
            recommendationId,
            gameId: internalGameId || 101,
            external_api_id: gameData?.external_api_id
              ? String(gameData.external_api_id)
              : (internalGameId ? String(internalGameId) : undefined),
            title: gameData?.title || geminiResult.gameTitle,
            description: gameData?.description || undefined,
            genre: gameData?.genre || undefined,
            rating: gameData?.rating ?? 4.5,
            coverUrl: gameData?.cover_image_url || undefined,
            sessionLength: geminiResult.sessionLength || effectiveFilter || '30 mins',
            platforms: gameData?.platforms ? gameData.platforms.split(', ') : (geminiResult.platforms || ['PC']),
            matchRationale: geminiResult.matchRationale || 'Recommended based on your preferences.',
            difficulty: recDifficulty,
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
              g.game_id, g.external_api_id, g.title, g.cover_image_url, g.difficulty,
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
