import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation, RecommendedGameCandidate } from '../services/geminiService';
import { searchGames, browseGames, getGameDetails } from '../services/rawgService';
import { buildDifficultyContext, getGameDifficulty } from '../services/difficultyService';
import { getRawgGenreSlug, detectGenreFromMessage } from '../services/genreService';
import pool from '../config/dbConn';
import { cacheGameByDemand } from '../services/cacheService';
import { auth } from '../config/firebase';
import { getOrCreateUser } from './auth';
import {
  getRecentRecommendations,
  RECENT_RECOMMENDATIONS_DEFAULT_LIMIT,
  RECENT_RECOMMENDATIONS_MAX_LIMIT,
} from '../services/recommendationHistory';

export const recommendationsRouter = Router();

async function getDifficultyContextForGenre(
  genre: string | null | undefined,
  preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any'
): Promise<string> {
  const genreSlug = getRawgGenreSlug(genre);
  if (!genreSlug || preferredDifficulty === 'Any') return '';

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
  ignoreUserPreferences: z.boolean().optional().default(false),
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
  const ignoreUserPreferences = parseResult.data.ignoreUserPreferences;

  try {
    const userId = !ignoreUserPreferences ? await getOptionalUserId(req) : null;
    const prefs = userId ? await getUserFullPreferences(userId) : null;

    const preferredDifficulty = prefs?.preferredDifficulty ?? 'Any';
    const userPlatforms = prefs?.userPlatforms?.length ? prefs.userPlatforms : undefined;
    const favoriteGenres = prefs?.favoriteGenres?.length ? prefs.favoriteGenres : undefined;

    const effectiveFilter =
      filter || (prefs?.availableTimeMinutes ? `< ${prefs.availableTimeMinutes} Mins` : undefined);

    const detectedGenre = detectGenreFromMessage(userQuery) || favoriteGenres?.[0] || null;
    const difficultyContext = await getDifficultyContextForGenre(detectedGenre, preferredDifficulty);

    const geminiResult = await getGameRecommendation({
      message: userQuery,
      filter: effectiveFilter,
      userPlatforms,
      favoriteGenres,
      preferredDifficulty,
      difficultyContext,
    });

    const rawRecommendations: RecommendedGameCandidate[] = geminiResult.recommendations || [];
    const hydratedRecommendations = [];

    for (let i = 0; i < rawRecommendations.length; i++) {
      const rec = rawRecommendations[i];
      const rankPosition = rec.rankPosition || i + 1;
      let gameData: any = null;
      let internalGameId: number | null = null;

      try {
        const rawgResults = await searchGames(rec.gameTitle);
        if (rawgResults.games && rawgResults.games.length > 0) {
          const bestMatch = rawgResults.games[0];
          // Details must come from the provider whose ID this is (IGDB and RAWG IDs differ).
          gameData = await getGameDetails(bestMatch.external_api_id, bestMatch.api_source);
          internalGameId = await cacheGameByDemand({
            id: gameData.external_api_id,
            api_source: gameData.api_source,
            name: gameData.title,
            description_raw: gameData.description,
            background_image: gameData.cover_image_url,
            cover_image_url: gameData.cover_image_url,
            released: gameData.release_date,
            playtime: gameData.playtime,
            rawg_rating: gameData.rating,
            genres: gameData.genre ? gameData.genre.split(', ').map((name: string) => ({ name })) : [],
            platforms: gameData.platforms ? gameData.platforms.split(', ').map((name: string) => ({ platform: { name } })) : [],
          });
        }
      } catch (rawgErr) {
        console.warn(`Game metadata lookup failed for ${rec.gameTitle}:`, rawgErr);
      }

      let recommendationId: number | null = null;
      if (userId && internalGameId) {
        try {
          const [insertResult]: any = await pool.query(
            `INSERT INTO recommendations (user_id, game_id, rank_position, recommendation_reason)
             VALUES (?, ?, ?, ?)`,
            [userId, internalGameId, rankPosition, rec.matchRationale || 'Recommended based on your preferences.']
          );
          recommendationId = insertResult.insertId;
        } catch (dbErr) {
          console.error('Failed to persist recommendation into MySQL:', dbErr);
        }
      }

      let recDifficulty = 'Medium';
      const candidateTitle = gameData?.title || rec.gameTitle;
      const diffData = getGameDifficulty(candidateTitle);
      if (diffData) {
        const easy = diffData.simple + diffData.easy;
        const normal = diffData.justRight;
        const hard = diffData.tough + diffData.unforgiving;
        if (hard > normal && hard > easy) recDifficulty = 'Hard';
        else if (easy > normal && easy > hard) recDifficulty = 'Easy';
        else recDifficulty = 'Medium';
      } else if (preferredDifficulty !== 'Any') {
        recDifficulty = preferredDifficulty === 'Normal' ? 'Medium' : preferredDifficulty;
      }

      const communityRating = typeof gameData?.rating === 'number' ? gameData.rating : null;

      hydratedRecommendations.push({
        recommendationId,
        rankPosition,
        gameId: internalGameId || 100 + i,
        external_api_id: gameData?.external_api_id ? String(gameData.external_api_id) : (internalGameId ? String(internalGameId) : undefined),
        api_source: gameData?.api_source ?? 'rawg',
        title: gameData?.title || rec.gameTitle,
        description: gameData?.description || undefined,
        genre: gameData?.genre || rec.gameGenre || undefined,
        rating: communityRating,
        rawg_rating: communityRating,
        coverUrl: gameData?.cover_image_url || undefined,
        playtime: typeof gameData?.playtime === 'number' && gameData.playtime > 0 ? gameData.playtime : null,
        sessionLength: rec.sessionLength || effectiveFilter || '30 mins',
        platforms: gameData?.platforms ? gameData.platforms.split(', ') : (rec.platforms || ['PC']),
        matchRationale: rec.matchRationale || 'Recommended based on your preferences.',
        difficulty: recDifficulty,
      });
    }

    hydratedRecommendations.sort((a, b) => a.rankPosition - b.rankPosition);

    res.json({
      reply: geminiResult.reply,
      recommendations: hydratedRecommendations,
    });
  } catch (error) {
    console.error('Recommendations route error:', error);
    res.status(500).json({
      reply: "Vector's encountering some issues, please try again later.",
      error: 'VECTOR_UNREACHABLE',
    });
  }
});

const recentQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(RECENT_RECOMMENDATIONS_MAX_LIMIT)
    .optional()
    .default(RECENT_RECOMMENDATIONS_DEFAULT_LIMIT),
});

// GET /api/recommendations/recent - the signed-in user's recent recommendations (US015)
recommendationsRouter.get('/recent', async (req: Request, res: Response) => {
  const parsed = recentQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const userId = await getOptionalUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const recommendations = await getRecentRecommendations(pool, userId, parsed.data.limit);
    res.json({ recommendations });
  } catch (error) {
    console.error('Recent recommendations error:', error);
    res.status(500).json({ error: 'Failed to fetch recent recommendations' });
  }
});
