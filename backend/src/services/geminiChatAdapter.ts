import { stored, providerReply } from '../database/chatValidation';
import { generationContext, vectorPreferences, vectorProviderInput, vectorResult, GenerationContext } from '../database/vectorValidation';
import { VECTOR_MODEL, VECTOR_PROMPT_VERSION, VectorGenerate } from './vectorPrompt';
import { completedExchanges, buildVectorRequest } from './chatVectorContext';
import type { ChatContextStore } from './chatContextStore';
import { resolveRecommendedGame, RawgLookup } from './recommendationEnrichment';
import { detectGenreFromMessage } from './genreService';
import { ChatProviderError } from './chatProviderError';
import { sanitizeRawgMetadata, fitRecommendationSnapshot, cachedGameId, RawgMetadata } from './chatRecommendation';
import type { ChatProvider, ChatRecommendationSnapshot } from '../types/chat';

export interface GeminiChatDependencies {
  store: ChatContextStore;
  preferences: (ownerUserId: number) => Promise<unknown>;
  difficultyContext: (genre: string | null, difficulty: 'Easy' | 'Normal' | 'Hard' | 'Any') => Promise<string>;
  generate: VectorGenerate;
  rawg: RawgLookup;
  difficultyLabel: (title: string) => 'Easy' | 'Medium' | 'Hard' | null;
  lookupGameId: (externalId: string) => Promise<number | null>;
}
async function deadline<T>(operation: () => Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([Promise.resolve().then(operation), new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new ChatProviderError('PROVIDER_TIMEOUT')), milliseconds);
  })]); } finally { if (timer) clearTimeout(timer); }
}
export function geminiChatAdapter(deps: GeminiChatDependencies): ChatProvider {
  return async rawInput => {
    const input = stored(vectorProviderInput, rawInput);
    const original = await deps.store.loadRequest(input);
    let context: GenerationContext;
    if (original.generationContext) context = original.generationContext;
    else {
      const preferences = stored(vectorPreferences, await deps.preferences(input.ownerUserId));
      const effectiveFilter = original.filter ?? (preferences.availableTimeMinutes ? `< ${preferences.availableTimeMinutes} Mins` : null);
      const genre = detectGenreFromMessage(input.message) || preferences.favoriteGenres[0] || null;
      let difficultyContext = '';
      try { difficultyContext = await deadline(() => deps.difficultyContext(genre, preferences.preferredDifficulty), 4000); }
      catch { /* Optional external difficulty context is unavailable; do not invent it. */ }
      context = stored(generationContext, { model: VECTOR_MODEL, promptVersion: VECTOR_PROMPT_VERSION,
        preferences, effectiveFilter, difficultyContext });
    }
    // Freeze server-resolved context for subsequent retries, and fence stale workers before generation.
    context = await deps.store.freezeRequest(input, context);
    const history = completedExchanges(await deps.store.history(input), input);
    const request = buildVectorRequest(input, context, history);
    let rawResult: unknown;
    try {
      const response = await deadline(() => deps.generate(request), 30000);
      if (typeof response.text !== 'string' || Buffer.byteLength(response.text, 'utf8') > 65536) throw new ChatProviderError('PROVIDER_INVALID');
      rawResult = JSON.parse(response.text);
    } catch (error) {
      if (error instanceof ChatProviderError) throw error;
      if (error instanceof SyntaxError) throw new ChatProviderError('PROVIDER_INVALID');
      // Transport failures never include provider messages, keys, or full prompts in logs/errors.
      throw new ChatProviderError('PROVIDER_FAILED');
    }
    const parsed = vectorResult.safeParse(rawResult);
    if (!parsed.success) throw new ChatProviderError('PROVIDER_INVALID');
    const result = parsed.data;
    let recommendation: ChatRecommendationSnapshot | null = null;
    if (result.gameTitle) {
      let details: RawgMetadata | null = null;
      try {
        const rawDetails = await deadline(() => resolveRecommendedGame(result.gameTitle!, deps.rawg), 5000);
        details = sanitizeRawgMetadata(rawDetails);
      } catch { /* Reply remains useful when RAWG is unavailable. */ }
      let gameId: number | null = null;
      if (details?.externalId) {
        try {
          const cached = cachedGameId.safeParse(await deadline(() => deps.lookupGameId(details!.externalId!), 1000));
          if (cached.success) gameId = cached.data;
        } catch { /* Optional read-only cache lookup cannot discard a valid reply/external ID. */ }
      }
      recommendation = fitRecommendationSnapshot({
        recommendationId: null, gameId, external_api_id: details?.externalId ?? null,
        title: details?.title ?? result.gameTitle, rating: details?.rating ?? null,
        sessionLength: result.sessionLength ?? context.effectiveFilter,
        platforms: details?.platforms.length ? details.platforms : (result.platforms ?? []),
        matchRationale: result.matchRationale ?? null, difficulty: deps.difficultyLabel(details?.title ?? result.gameTitle),
        ...(details?.description ? { description: details.description } : {}),
        ...(details?.genre ? { genre: details.genre } : {}),
        ...(details?.coverUrl ? { coverUrl: details.coverUrl } : {}),
      });
    }
    const response = providerReply.safeParse({ reply: result.reply, recommendation });
    if (!response.success) throw new ChatProviderError('PROVIDER_INVALID');
    return response.data;
  };
}
