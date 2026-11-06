import pool from '../config/dbConn';
import { authenticateUser } from '../middleware/auth';
import { users } from '../services/users';
import { chatService } from '../services/chatService';
import { createChatRouter } from './chatRouter';
import { geminiChatAdapter } from '../services/geminiChatAdapter';
import { chatContextStore } from '../services/chatContextStore';
import { generateVectorContent } from '../services/geminiService';
import { recommendationContext } from '../services/recommendationContext';
import { searchGames, browseGames, getGameDetails } from '../services/rawgService';
import { buildDifficultyContext, knownGameDifficulty } from '../services/difficultyService';
import { chatPersistence } from '../database/chatPersistence';
import { stored } from '../database/chatValidation';
import { z } from 'zod';
import type { RowDataPacket } from 'mysql2/promise';
const context = recommendationContext(pool, browseGames, buildDifficultyContext, () => {});
const provider = geminiChatAdapter({
  store: chatContextStore(pool), preferences: ownerId => chatPersistence(() => context.getUserFullPreferences(ownerId)),
  difficultyContext: context.getDifficultyContextForGenre, generate: generateVectorContent,
  rawg: { searchGames, getGameDetails }, difficultyLabel: knownGameDifficulty,
  lookupGameId: externalId => chatPersistence(async () => {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT game_id FROM games WHERE api_source = 'rawg' AND external_api_id = ?", [externalId]);
    return rows[0] ? stored(z.number().int().positive().max(2147483647), rows[0].game_id) : null;
  }),
});
export const chatRouter = createChatRouter(authenticateUser, chatService(pool, users, provider));
