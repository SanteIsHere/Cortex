import {enrichVectorCards,baseVectorCards} from './vectorEnrichment';
import {retainVectorResponse} from './vectorExecution';
import {selectVectorCandidates,recommendationCountNotice} from './recommendationCount';
import {checkVectorProcessingActive, currentVectorOptionalSignal} from './vectorExecution';
import { stored, providerReply } from '../database/chatValidation';
import { generationContext, vectorLibraryEntry, vectorPreferences, vectorProviderInput, vectorResult, GenerationContext, VectorLibraryEntry, MAX_LIBRARY_ENTRIES } from '../database/vectorValidation';
import { VECTOR_MODEL, VECTOR_PROMPT_VERSION, VectorGenerate } from './vectorPrompt';
import { completedExchanges, buildVectorRequest } from './chatVectorContext';
import type { ChatContextStore } from './chatContextStore';
import { detectGenreFromMessage } from './genreService';
import { ChatProviderError } from './chatProviderError';
import { hydrateRecommendations, HydrationDependencies } from './recommendationHydration';
import { snapshotFromHydrated,fitRecommendationList } from './chatRecommendation';
import { excludeLibraryGames } from './libraryExclusion';
import type { ChatProvider, ChatRecommendationSnapshot } from '../types/chat';

export interface GeminiChatDependencies {
  store: ChatContextStore;
  preferences: (ownerUserId: number) => Promise<unknown>;
  difficultyContext: (genre: string | null, difficulty: 'Easy' | 'Normal' | 'Hard' | 'Any') => Promise<string>;
  generate: VectorGenerate;
  library: (ownerUserId: number) => Promise<unknown>;
  /** Same RAWG/cache/history/difficulty steps as POST /api/recommendations/chat. */
  hydration: HydrationDependencies;
}
/** Incognito: no profile preferences, exactly as the stateless endpoint behaves for ignoreUserPreferences. */
const NO_PREFERENCES = { preferredDifficulty: 'Any' as const, availableTimeMinutes: null, userPlatforms: [], favoriteGenres: [] };
const RAWG_LOOKUP_TIMEOUT_MS = 5000;
const DATABASE_TIMEOUT_MS = 2000;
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
      const preferences = stored(vectorPreferences, input.ignoreUserPreferences ? NO_PREFERENCES : await deps.preferences(input.ownerUserId));
      const effectiveFilter = original.filter ?? (preferences.availableTimeMinutes ? `< ${preferences.availableTimeMinutes} Mins` : null);
      const genre = detectGenreFromMessage(input.message) || preferences.favoriteGenres[0] || null;
      let difficultyContext = '';
      try { difficultyContext = await deadline(() => deps.difficultyContext(genre, preferences.preferredDifficulty), 4000); }
      catch { /* Optional external difficulty context is unavailable; do not invent it. */ }

      // US002: the user's library, skipped in Incognito mode. Optional: a failure or timeout recommends without it.
      let library: VectorLibraryEntry[] = [];
      let libraryAvailable = false;
      if (!input.ignoreUserPreferences) {
        try {
          const rows = await deadline(() => deps.library(input.ownerUserId), DATABASE_TIMEOUT_MS);
          // Keep only well-formed entries so one bad row cannot drop the whole library.
          libraryAvailable = Array.isArray(rows);
          if (Array.isArray(rows)) library = rows.flatMap(row => {
            const entry = vectorLibraryEntry.safeParse(row);
            return entry.success ? [entry.data] : [];
          }).slice(0, MAX_LIBRARY_ENTRIES);
        } catch (error) {
          if (currentVectorOptionalSignal()?.aborted) throw error;
          // Optional failure is represented explicitly; it is not a known-empty library.
        }
      }

      // Build the context without the library first, then add as much of the library as fits the size cap.
      const base = { model: VECTOR_MODEL, promptVersion: VECTOR_PROMPT_VERSION,
        preferences, effectiveFilter, difficultyContext };
      while (library.length && !generationContext.safeParse({ ...base, library }).success) {
        library = library.slice(0, -1);   // entries are ordered by priority, so drop from the end
      }
      context = stored(generationContext, input.ignoreUserPreferences ? base : libraryAvailable ? { ...base, library } : { ...base, libraryUnavailable: true });
    }
    // Freeze server-resolved context for subsequent retries, and fence stale workers before generation.
    checkVectorProcessingActive(); // Fence a new database transaction; do not alter its statements or cancellation domain.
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
    const result = structuredClone(parsed.data);
    // US002: never return games the user already completed, dropped or is playing, even if Vector suggests them.
    const previous=history.flatMap(exchange=>exchange.assistant.recommendations.map(card=>card.title));
    const allowed = selectVectorCandidates(excludeLibraryGames(result.recommendations, context.library ?? []),input.message,previous);
    result.reply = recommendationCountNotice(result.reply,input.message,allowed.length);
    const candidates = allowed.map((candidate, index) => ({
      rankPosition: candidate.rankPosition ?? index + 1,
      gameTitle: candidate.gameTitle,
      gameGenre: candidate.gameGenre ?? null,
      matchRationale: candidate.matchRationale ?? undefined,
      sessionLength: candidate.sessionLength ?? undefined,
      platforms: candidate.platforms,
    }));
    const handoff = (cards: ReturnType<typeof baseVectorCards>) => {
      const snapshots=cards.flatMap(card=>{const value=snapshotFromHydrated(card);return value?[value]:[];});
      retainVectorResponse({reply:result.reply,recommendations:fitRecommendationList(snapshots)});
    };
    const options={userId:input.ignoreUserPreferences?null:input.ownerUserId,preferredDifficulty:context.preferences.preferredDifficulty,effectiveFilter:context.effectiveFilter};
    handoff(baseVectorCards(candidates,options,deps.hydration));
    const cards = await enrichVectorCards(candidates,options,deps.hydration,{onProgress:handoff});
    const recommendations: ChatRecommendationSnapshot[] = [];
    for (const card of cards.sort((x, y) => x.rankPosition - y.rankPosition)) {
      const snapshot = snapshotFromHydrated(card);
      if (snapshot) recommendations.push(snapshot);
    }
    const response = providerReply.safeParse({ reply: result.reply, recommendations:fitRecommendationList(recommendations) });
    if (!response.success) throw new ChatProviderError('PROVIDER_INVALID');
    return response.data;
  };
}
