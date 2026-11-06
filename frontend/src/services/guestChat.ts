import type { ChatMessage } from '../types/chat';
/** Guest requests remain ephemeral and use the existing recommendation endpoint only. */
export async function sendGuestChat(baseUrl: string, message: string, filter: string | null, signal: AbortSignal,
  fetcher: typeof fetch = fetch): Promise<ChatMessage> {
  const response = await fetcher(`${baseUrl}/recommendations/chat`, { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, filter: filter || undefined }) });
  if (!response.ok) throw new Error(`Server returned HTTP ${response.status}`);
  const data = await response.json(), rec = data.recommendation;
  return { id: `assistant-${Date.now()}`, sender: 'assistant', timestamp: new Date(),
    text: data.reply || 'Here is a recommendation tailored for you:', recommendation: rec ? {
      gameId: rec.gameId ?? null, external_api_id: rec.external_api_id ?? null, title: rec.title ?? 'Suggested Game',
      rating: typeof rec.rating === 'number' && Number.isFinite(rec.rating) ? rec.rating : null,
      sessionLength: rec.sessionLength ?? null, platforms: Array.isArray(rec.platforms) ? rec.platforms : [],
      matchRationale: rec.matchRationale ?? null, description: rec.description, genre: rec.genre,
      coverUrl: rec.coverUrl, difficulty: rec.difficulty ?? null,
    } : undefined };
}
