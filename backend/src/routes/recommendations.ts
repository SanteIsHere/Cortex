import {createVectorAuthGate} from '../middleware/vectorAuth';
import type {AuthenticatedRequest} from '../middleware/auth';
import {fenceVectorProvider} from '../services/vectorProvider';
import {createVectorDatabase} from '../database/vectorDatabase';
import {createSavedChatReadStorage} from '../database/savedChatStorage';
import {createSavedChatReads} from '../services/savedChatReads';
import {createVectorHydrationDependencies} from '../services/vectorHydrationDependencies';
import {createStatelessVectorHandler} from '../services/statelessVector';
import {vectorRequestScope} from './vectorRequestScope';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation } from '../services/geminiService';
import { browseGames } from '../services/rawgService';
import { buildDifficultyContext } from '../services/difficultyService';
import pool from '../config/dbConn';
import { auth } from '../config/firebase';
import { recommendationContext } from '../services/recommendationContext';
import { hydrationDependencies } from '../services/hydrationDependencies';
import { getOrCreateUser } from './auth';
import {
  getRecentRecommendations,
  RECENT_RECOMMENDATIONS_DEFAULT_LIMIT,
  RECENT_RECOMMENDATIONS_MAX_LIMIT,
} from '../services/recommendationHistory';

export const recommendationsRouter = Router();

const vectorDatabase = createVectorDatabase(pool);
const vectorReads = createSavedChatReads(createSavedChatReadStorage(vectorDatabase), {timeoutMs: 2000, acquireTimeoutMs: 2000, statementTimeoutMs: 2000});
const { getDifficultyContextForGenre } = recommendationContext(pool, browseGames, buildDifficultyContext);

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

recommendationsRouter.post('/chat', vectorRequestScope, createVectorAuthGate(token=>auth.verifyIdToken(token),{optional:true}), createStatelessVectorHandler({
  identify: async request => {
    fenceVectorProvider('vector');
    const decoded=(request as AuthenticatedRequest).user;
    if(!decoded)return null;
    // Legacy provisioning remains separately deferred; never verify twice or fall back on invalid credentials.
    const user=await getOrCreateUser(decoded.uid,decoded.email);
    fenceVectorProvider('vector');
    return user.user_id;
  },
  preferences: vectorReads.preferences,
  library: vectorReads.library,
  difficultyContext: getDifficultyContextForGenre,
  generate: getGameRecommendation,
  hydration: createVectorHydrationDependencies(vectorDatabase, hydrationDependencies),
  reportFailure: () => console.error('Vector stateless request failed.'),
}));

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
