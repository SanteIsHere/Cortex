import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation, RecommendedGameCandidate } from '../services/geminiService';
import { browseGames } from '../services/rawgService';
import { buildDifficultyContext } from '../services/difficultyService';
import { detectGenreFromMessage } from '../services/genreService';
import pool from '../config/dbConn';
import { auth } from '../config/firebase';
import { recommendationContext } from '../services/recommendationContext';
import { hydrateRecommendations } from '../services/recommendationHydration';
import { hydrationDependencies } from '../services/hydrationDependencies';
import { excludeLibraryGames } from '../services/libraryExclusion';
import { getOrCreateUser } from './auth';
import {
  getRecentRecommendations,
  RECENT_RECOMMENDATIONS_DEFAULT_LIMIT,
  RECENT_RECOMMENDATIONS_MAX_LIMIT,
} from '../services/recommendationHistory';

export const recommendationsRouter = Router();

const { getDifficultyContextForGenre, getUserFullPreferences, getLibraryContext } = recommendationContext(pool, browseGames, buildDifficultyContext);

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
    // US002: the user's library (userId is already null for guests and Incognito). Optional: failures fall back to none.
    const library = userId ? await getLibraryContext(userId).catch(() => []) : [];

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
      library,
    });

    // US002: never return games already completed, dropped or playing, even if Gemini suggests them.
    const rawRecommendations: RecommendedGameCandidate[] = excludeLibraryGames(geminiResult.recommendations || [], library);
    const cards = await hydrateRecommendations(
      rawRecommendations,
      { userId, preferredDifficulty, effectiveFilter },
      hydrationDependencies
    );

    const hydratedRecommendations = cards.map((card, i) => ({
      recommendationId: card.recommendationId,
      rankPosition: card.rankPosition,
      gameId: card.internalGameId || 100 + i,
      external_api_id: card.rawgExternalId ?? (card.internalGameId ? String(card.internalGameId) : undefined),
      api_source: card.apiSource ?? 'rawg',
      title: card.title,
      description: card.description,
      genre: card.genre,
      rating: card.rating,
      rawg_rating: card.rating,
      coverUrl: card.coverUrl,
      playtime: card.playtime,
      sessionLength: card.sessionLength,
      platforms: card.platforms,
      matchRationale: card.matchRationale,
      difficulty: card.difficulty,
    }));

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
