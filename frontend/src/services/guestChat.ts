import type { ChatMessage, GameRecommendation } from '../types/chat';
/** Guest requests remain ephemeral and use the existing recommendation endpoint only. */
export interface StatelessChatOptions {
  /** Signed-in fallback only (saved chats unavailable): lets the endpoint apply profile preferences. */
  token?: string | null;
  ignoreUserPreferences?: boolean;
}
export async function sendGuestChat(baseUrl: string, message: string, filter: string | null, signal: AbortSignal,
  fetcher: typeof fetch = fetch, options: StatelessChatOptions = {}): Promise<ChatMessage> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const body: Record<string, unknown> = { message, filter: filter || undefined };
  if (options.token && options.ignoreUserPreferences) body.ignoreUserPreferences = true;
  const response = await fetcher(`${baseUrl}/recommendations/chat`, { method: 'POST', signal, headers, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Server returned HTTP ${response.status}`);
  const data = await response.json();
  // The endpoint returns up to three ranked `recommendations`; accept a legacy single `recommendation` too.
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
}
