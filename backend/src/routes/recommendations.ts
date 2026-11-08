import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation, RecommendedGameCandidate } from '../services/geminiService';
import { searchGames, browseGames, getGameDetails } from '../services/rawgService';
import { buildDifficultyContext, knownGameDifficulty } from '../services/difficultyService';
import { detectGenreFromMessage } from '../services/genreService';
import pool from '../config/dbConn';
import { cacheGameByDemand } from '../services/cacheService';
import { auth } from '../config/firebase';
import { recommendationContext } from '../services/recommendationContext';
import { resolveRecommendedGame } from '../services/recommendationEnrichment';
import { getOrCreateUser } from './auth';
import {
  getRecentRecommendations,
  RECENT_RECOMMENDATIONS_DEFAULT_LIMIT,
  RECENT_RECOMMENDATIONS_MAX_LIMIT,
} from '../services/recommendationHistory';

export const recommendationsRouter = Router();

const { getDifficultyContextForGenre, getUserFullPreferences } = recommendationContext(pool, browseGames, buildDifficultyContext);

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
        gameData = await resolveRecommendedGame(rec.gameTitle, { searchGames, getGameDetails });
        if (gameData) {
          internalGameId = await cacheGameByDemand({
            id: gameData.external_api_id,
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
        console.warn(`RAWG lookup fallback for ${rec.gameTitle}:`, rawgErr);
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
      const label = candidateTitle ? knownGameDifficulty(candidateTitle) : null;
      if (label) {
        recDifficulty = label;
      } else if (preferredDifficulty !== 'Any') {
        recDifficulty = preferredDifficulty === 'Normal' ? 'Medium' : preferredDifficulty;
      }

      const communityRating = typeof gameData?.rating === 'number' ? gameData.rating : null;

      hydratedRecommendations.push({
        recommendationId,
        rankPosition,
        gameId: internalGameId || 100 + i,
        external_api_id: gameData?.external_api_id ? String(gameData.external_api_id) : (internalGameId ? String(internalGameId) : undefined),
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
