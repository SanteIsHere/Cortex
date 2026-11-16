import assert from 'node:assert/strict';
import { fixture } from './chatFixture';
import { geminiChatAdapter, GeminiChatDependencies } from '../src/services/geminiChatAdapter';
import type { ChatContextStore } from '../src/services/chatContextStore';
import type { VectorGenerationRequest } from '../src/services/vectorPrompt';
import type { ChatProviderInput } from '../src/types/chat';
import { DatabaseError } from '../src/database/errors';
import { ChatProviderError } from '../src/services/chatProviderError';
const defaults = { preferredDifficulty: 'Easy' as const, availableTimeMinutes: 45, userPlatforms: ['PC'], favoriteGenres: ['Puzzle'] };
const llm = { reply: 'Try Woodle.', recommendations: [{ rankPosition: 1, gameTitle: 'Woodle', gameGenre: 'Puzzle', matchRationale: 'Fits your time.', sessionLength: '20 mins', platforms: ['PC'] }] };
const context = { difficultyContext: 'Woodle: Easy match 80%' };
export function integrated() {
  let adapter!: ReturnType<typeof geminiChatAdapter>;
  const f = fixture(input => adapter(input));
  const requests: VectorGenerationRequest[] = [];
  const recorded: { userId: number; gameId: number; rankPosition: number }[] = [];
  let preferences: any = structuredClone(defaults), failure = false;
  const find = (input: ChatProviderInput) => {
    const c = f.conversations.find(c => c.owner === input.ownerUserId && c.conversationId === input.conversationId);
    if (!c) throw new DatabaseError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
    const row = f.messages.find(m => m.conversationId === input.conversationId && m.requestId === input.requestId && m.role === 'user');
    if (!row) throw new DatabaseError(404, 'CHAT_REQUEST_NOT_FOUND', 'Turn not found.');
    return { c, row };
  };
  const store: ChatContextStore = {
    async loadRequest(input) { return JSON.parse(find(input).row.requestContext); },
    async freezeRequest(input, context) {
      const { c, row } = find(input);
      if (c.activeAttemptId !== input.attemptId || c.expiresAt <= f.now) throw new DatabaseError(409, 'STALE_ATTEMPT', 'Stale attempt');
      const original = JSON.parse(row.requestContext);
      if (original.generationContext) return original.generationContext;
      const updated = JSON.stringify({ ...original, generationContext: context });
      f.messages.filter(m => m.conversationId === input.conversationId && m.requestId === input.requestId).forEach(m => { m.requestContext = updated; });
      return structuredClone(context);
    },
    async history(input) { find(input); return f.messages.filter(m => m.conversationId === input.conversationId && m.turnNo < input.turnNo).map(m => {
      const { attemptCount, ...row } = m; return { ...row, ownerUserId: input.ownerUserId };
    }); },
  };
  const deps: GeminiChatDependencies = {
    store, preferences: async () => { assert.equal(f.activeTransactions, 0); return preferences; },
    difficultyContext: async () => { assert.equal(f.activeTransactions, 0); return context.difficultyContext; },
    library: async () => { assert.equal(f.activeTransactions, 0); return []; },
    generate: async request => { assert.equal(f.activeTransactions, 0); requests.push(structuredClone(request));
      if (failure) throw new ChatProviderError('PROVIDER_FAILED'); return { text: JSON.stringify(llm) }; },
    hydration: {
      rawg: { async searchGames() { assert.equal(f.activeTransactions, 0); return { games: [{ external_api_id: '42' }] }; },
        async getGameDetails() { assert.equal(f.activeTransactions, 0); return { external_api_id: '42', title: 'Woodle', platforms: 'PC' }; } },
      cacheGame: async () => { assert.equal(f.activeTransactions, 0); return null; },
      recordRecommendation: async (userId, gameId, rankPosition) => { assert.equal(f.activeTransactions, 0); recorded.push({ userId, gameId, rankPosition }); return null; },
      difficultyLabel: () => null,
    },
  };
  adapter = geminiChatAdapter(deps);
  return { f, deps, requests, store, recorded, fail: (value: boolean) => { failure = value; }, changePreferences: () => { preferences = { ...defaults, preferredDifficulty: 'Hard', userPlatforms: ['Switch'] }; } };
}
