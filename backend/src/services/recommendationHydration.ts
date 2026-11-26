// Turns Gemini's ranked candidates into full recommendation cards.
// Shared by POST /api/recommendations/chat and saved Vector chats so both return
// identical metadata (RAWG details, cached game id, difficulty) and both record
// signed-in, personalized recommendations for the Recent Recommendations feed.
import type { RecommendedGameCandidate } from './geminiService';
import { resolveRecommendedGame, RawgLookup } from './recommendationEnrichment';

export type PreferredDifficulty = 'Easy' | 'Normal' | 'Hard' | 'Any';

export interface CacheGameInput {
  /** Vector already performed this metadata lookup; do not repeat it from the optional cache. */
  metadataResolved?: boolean;
  id: string;
  /** Provider `id` belongs to; the cache stores (api_source, external_api_id) pairs. */
  api_source?: 'igdb' | 'rawg';
  name: string;
  description_raw?: string;
  background_image?: string;
  cover_image_url?: string;
  released?: string;
  playtime?: number;
  rawg_rating?: number;
  genres: { name: string }[];
  platforms: { platform: { name: string } }[];
}

export interface HydrationDependencies {
  rawg: RawgLookup;
  /** Upserts the RAWG game into the local cache and returns its internal game_id. */
  cacheGame: (game: CacheGameInput, signal?: AbortSignal) => Promise<number | null>;
  /** Inserts a recommendations row (history) and returns its id. */
  recordRecommendation: (userId: number, gameId: number, rankPosition: number, reason: string, signal?: AbortSignal) => Promise<number | null>;
  difficultyLabel: (title: string) => 'Easy' | 'Medium' | 'Hard' | null;
  warn?: (message: string, error: unknown) => void;
}

export interface HydrationOptions {
  /** Signed-in user to record history for; null for guests and incognito requests. */
  userId: number | null;
  preferredDifficulty: PreferredDifficulty;
  effectiveFilter?: string | null;
  /** Saved chat bounds each RAWG lookup and runs them concurrently to stay within its turn deadline. */
  lookupTimeoutMs?: number;
  /** Bounds the game-cache upsert and history insert; a slow database degrades the card instead of stalling. */
  databaseTimeoutMs?: number;
  parallelLookups?: boolean;
}

export interface HydratedRecommendation {
  recommendationId: number | null;
  rankPosition: number;
  internalGameId: number | null;
  /** Provider id of the matched game (IGDB or RAWG, see apiSource). Name kept from the RAWG-only days. */
  rawgExternalId: string | null;
  apiSource: 'igdb' | 'rawg' | null;
  title: string;
  description?: string;
  genre?: string;
  rating: number | null;
  coverUrl?: string;
  playtime: number | null;
  sessionLength: string;
  platforms: string[];
  matchRationale: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Variable';
}

const DEFAULT_REASON = 'Recommended based on your preferences.';

/** RAWG returns comma-joined strings; tolerate arrays or malformed values instead of throwing mid-request. */
function names(value: unknown): string[] {
  if (typeof value === 'string') return value ? value.split(', ') : [];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
  return [];
}
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

function withTimeout<T>(operation: () => Promise<T>, milliseconds?: number, cancel?: () => void): Promise<T> {
  if (!milliseconds) return operation();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve().then(operation),
    new Promise<T>((_, reject) => { timer = setTimeout(() => { reject(new Error('Lookup timed out')); cancel?.(); }, milliseconds); }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Returns cards in candidate order; callers sort by rankPosition. */
export async function hydrateRecommendations(
  candidates: RecommendedGameCandidate[],
  options: HydrationOptions,
  deps: HydrationDependencies
): Promise<HydratedRecommendation[]> {
  const warn = deps.warn ?? ((message, error) => console.warn(message, error));
  const lookup = async (rec: RecommendedGameCandidate): Promise<any> => {
    try {
      return await withTimeout(() => resolveRecommendedGame(rec.gameTitle, deps.rawg), options.lookupTimeoutMs);
    } catch (error) {
      warn(`RAWG lookup fallback for ${rec.gameTitle}:`, error);
      return null;
    }
  };

  const details: any[] = options.parallelLookups
    ? await Promise.all(candidates.map(lookup))
    : [];

  const hydrated: HydratedRecommendation[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const rec = candidates[i];
    const rankPosition = rec.rankPosition || i + 1;
    const gameData = options.parallelLookups ? details[i] : await lookup(rec);
    let internalGameId: number | null = null;

    if (gameData) {
      const cancellation = new AbortController();
      try {
        internalGameId = await withTimeout(() => deps.cacheGame({
          id: gameData.external_api_id,
          api_source: gameData.api_source === 'igdb' ? 'igdb' : 'rawg',
          name: gameData.title,
          description_raw: gameData.description,
          background_image: gameData.cover_image_url,
          cover_image_url: gameData.cover_image_url,
          released: gameData.release_date,
          playtime: gameData.playtime,
          rawg_rating: gameData.rating,
          genres: names(gameData.genre).map((name) => ({ name })),
          platforms: names(gameData.platforms).map((name) => ({ platform: { name } })),
        }, cancellation.signal), options.databaseTimeoutMs, () => cancellation.abort());
      } catch (error) {
        warn(`RAWG lookup fallback for ${rec.gameTitle}:`, error);
      }
    }

    let recommendationId: number | null = null;
    if (options.userId && internalGameId) {
      const cancellation = new AbortController();
      try {
        recommendationId = await withTimeout(() => deps.recordRecommendation(
          options.userId!, internalGameId!, rankPosition, rec.matchRationale || DEFAULT_REASON, cancellation.signal), options.databaseTimeoutMs, () => cancellation.abort());
      } catch (error) {
        warn('Failed to persist recommendation into MySQL:', error);
      }
    }

    let difficulty: 'Easy' | 'Medium' | 'Hard' = 'Medium';
    const candidateTitle = gameData?.title || rec.gameTitle;
    const label = candidateTitle ? deps.difficultyLabel(candidateTitle) : null;
    if (label) {
      difficulty = label;
    } else if (options.preferredDifficulty !== 'Any') {
      difficulty = options.preferredDifficulty === 'Normal' ? 'Medium' : options.preferredDifficulty;
    }

    hydrated.push({
      recommendationId,
      rankPosition,
      internalGameId,
      rawgExternalId: gameData?.external_api_id ? String(gameData.external_api_id) : null,
      apiSource: gameData ? (gameData.api_source === 'igdb' ? 'igdb' : 'rawg') : null,
      title: text(gameData?.title) || rec.gameTitle,
      description: text(gameData?.description),
      genre: text(gameData?.genre) || rec.gameGenre || undefined,
      rating: typeof gameData?.rating === 'number' ? gameData.rating : null,
      coverUrl: text(gameData?.cover_image_url),
      playtime: typeof gameData?.playtime === 'number' && gameData.playtime > 0 ? gameData.playtime : null,
      sessionLength: rec.sessionLength || options.effectiveFilter || '30 mins',
      platforms: gameData?.platforms ? names(gameData.platforms) : (rec.platforms || ['PC']),
      matchRationale: rec.matchRationale || DEFAULT_REASON,
      difficulty,
    });
  }
  return hydrated;
}
