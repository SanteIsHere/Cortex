import {createVectorDatabase} from '../database/vectorDatabase';
import {createSavedChatReadStorage, createSavedChatOwnedTransactions} from '../database/savedChatStorage';
import {createSavedChatReads} from '../services/savedChatReads';
import {createVectorHydrationDependencies} from '../services/vectorHydrationDependencies';
import {vectorRequestScope} from './vectorRequestScope';
import pool from '../config/dbConn';
import {createVectorAuthGate} from '../middleware/vectorAuth';
import {auth} from '../config/firebase';
const authenticateVector = createVectorAuthGate(token=>auth.verifyIdToken(token));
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

const database = createVectorDatabase(pool);
const transactions = createSavedChatOwnedTransactions(database, {timeoutMs: 10000, acquireTimeoutMs: 2000, statementTimeoutMs: 5000});
const reads = createSavedChatReads(createSavedChatReadStorage(database), {timeoutMs: 2000, acquireTimeoutMs: 2000, statementTimeoutMs: 2000});
const context = recommendationContext(pool, browseGames, buildDifficultyContext, () => {});

const provider = geminiChatAdapter({
  store: chatContextStore(pool, reads, transactions), preferences: reads.preferences,
  difficultyContext: context.getDifficultyContextForGenre, generate: generateVectorContent,
  // Identical RAWG lookup, game caching, history recording and difficulty labels to /api/recommendations/chat.
  hydration: createVectorHydrationDependencies(database, hydrationDependencies), library: reads.library
});
export const chatRouter = createChatRouter(authenticateVector, chatService(pool, users, provider, reads, transactions, transactions), vectorRequestScope);
