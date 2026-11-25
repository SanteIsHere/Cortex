import type { ChatMessage, GameRecommendation } from '../types/chat';
import { vectorRequest, vectorToken, vectorFetch, vectorJson, type VectorRequestOptions } from './vectorRequest';
/** Guest requests remain ephemeral and use the existing recommendation endpoint only. */
export interface StatelessChatOptions extends VectorRequestOptions {
  /** Signed-in fallback only (saved chats unavailable): lets the endpoint apply profile preferences. */
  token?: string | null;
  getToken?: () => Promise<string>;
  ignoreUserPreferences?: boolean;
}
export async function sendGuestChat(baseUrl: string, message: string, filter: string | null, signal: AbortSignal,
  fetcher: typeof fetch = fetch, options: StatelessChatOptions = {}): Promise<ChatMessage> {
  return vectorRequest(async (requestSignal, deadline) => {
    const token = options.getToken ? await vectorToken(options.getToken, false, requestSignal, deadline) : options.token;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const body: Record<string, unknown> = { message, filter: filter || undefined };
    if (token && options.ignoreUserPreferences) body.ignoreUserPreferences = true;
    const response = await vectorFetch(fetcher, `${baseUrl}/recommendations/chat`, { method: 'POST', headers, body: JSON.stringify(body) }, requestSignal, deadline);
    const data = await vectorJson(response, requestSignal);
    // The endpoint returns up to ten explicitly requested ranked `recommendations`; accept a legacy single `recommendation` too.
    const raw: any[] = Array.isArray(data.recommendations) ? data.recommendations : data.recommendation ? [data.recommendation] : [];
    const recommendations: GameRecommendation[] = raw.map((rec, index) => ({
      gameId: rec.gameId ?? null, rankPosition: typeof rec.rankPosition === 'number' ? rec.rankPosition : index + 1,
      external_api_id: rec.external_api_id ?? null, title: rec.title ?? 'Suggested Game',
      ...(rec.api_source === 'igdb' || rec.api_source === 'rawg' ? { api_source: rec.api_source } : {}),
      rating: typeof rec.rating === 'number' && Number.isFinite(rec.rating) ? rec.rating : null,
      sessionLength: rec.sessionLength ?? null, platforms: Array.isArray(rec.platforms) ? rec.platforms : [],
      matchRationale: rec.matchRationale ?? null, description: rec.description, genre: rec.genre,
      coverUrl: rec.coverUrl, difficulty: rec.difficulty ?? null,
      playtime: typeof rec.playtime === 'number' ? rec.playtime : null,
    }));
    return { id: `assistant-${Date.now()}`, sender: 'assistant', timestamp: new Date(),
      text: data.reply || 'Here are ranked recommendations tailored for you:',
      recommendations: recommendations.length ? recommendations : undefined };
  }, signal, options);
}
