import type { ChatMessage, GameRecommendation, PersistentMessage } from '../types/chat';
export function validRawgId(value: unknown): value is string { return typeof value === 'string' && /^[1-9]\d{0,99}$/.test(value); }
export function canSaveRecommendation(card: GameRecommendation): boolean { return validRawgId(card.external_api_id); }
export function persistentMessage(message: PersistentMessage): ChatMessage {
  return { id: message.messageId, sender: message.role, text: message.content ?? (message.status === 'pending' ? 'Vector is working on this request…'
    : message.errorCode === 'RETRY_LIMIT_REACHED' ? 'This request reached its retry limit. Start a new turn.' : 'Vector could not complete this request.'),
    timestamp: new Date(message.createdAt),
    recommendations: message.recommendations.length ? [...message.recommendations].sort((a, b) => (a.rankPosition ?? 0) - (b.rankPosition ?? 0)) : undefined,
    requestId: message.requestId, turnNo: message.turnNo, status: message.status };
}
export function libraryPayload(card: GameRecommendation) {
  if (!canSaveRecommendation(card)) throw new Error('A verified RAWG identifier is required.');
  const cover = card.coverUrl && card.coverUrl.length <= 500 ? card.coverUrl : null;
  return { status: 'backlog', game: { id: card.external_api_id, api_source: card.api_source === 'igdb' ? 'igdb' : 'rawg', name: card.title,
    description_raw: card.description ?? card.matchRationale ?? null, background_image: cover,
    cover_image_url: cover, difficulty: card.difficulty ?? null,
    playtime: card.playtime ?? null, rawg_rating: card.rating ?? null,
    genres: card.genre ? card.genre.split(',').map(name => ({ name: name.trim() })).filter(g => g.name && g.name.length <= 100) : [],
    platforms: card.platforms.map(name => ({ platform: { name } })),
  } };
}

/** Preserve the approved Variable value while retaining existing badge styling/labels. */
export function chatDifficultyLabel(value: string | null | undefined, existingLabel: string): string | null {
  if (!value) return null;
  return value === 'Variable' ? 'Variable' : existingLabel;
}

// Saved chats are titled from the user's first message (the server stores the same title).
// Keep in sync with chatTitleFromMessage in backend/src/services/chatTitle.ts.
export const DEFAULT_CHAT_TITLE = 'New conversation';
export function chatTitleFromMessage(message: string): string {
  const text = message.replace(/\s+/g, ' ').trim();
  if (!text) return DEFAULT_CHAT_TITLE;
  const characters = Array.from(text);
  let title = text;
  if (characters.length > 60) {
    const cut = characters.slice(0, 59).join('');
    const lastSpace = cut.lastIndexOf(' ');
    title = (lastSpace >= 30 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?-]+$/, '') + '…';
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}
