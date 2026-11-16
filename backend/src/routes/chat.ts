import pool from '../config/dbConn';
import { authenticateUser } from '../middleware/auth';
import { users } from '../services/users';
import { chatService } from '../services/chatService';
import { createChatRouter } from './chatRouter';
import { geminiChatAdapter } from '../services/geminiChatAdapter';
import { chatContextStore } from '../services/chatContextStore';
import { generateVectorContent } from '../services/geminiService';
import { recommendationContext } from '../services/recommendationContext';
import { browseGames } from '../services/rawgService';
import { buildDifficultyContext } from '../services/difficultyService';
import { hydrationDependencies } from '../services/hydrationDependencies';
import { chatPersistence } from '../database/chatPersistence';

const context = recommendationContext(pool, browseGames, buildDifficultyContext, () => {});

const provider = geminiChatAdapter({
  store: chatContextStore(pool), preferences: ownerId => chatPersistence(() => context.getUserFullPreferences(ownerId)),
  difficultyContext: context.getDifficultyContextForGenre, generate: generateVectorContent,
  // Identical RAWG lookup, game caching, history recording and difficulty labels to /api/recommendations/chat.
  hydration: hydrationDependencies, library: ownerId => chatPersistence(() => context.getLibraryContext(ownerId))
});
export const chatRouter = createChatRouter(authenticateUser, chatService(pool, users, provider));
