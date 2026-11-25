import { z } from 'zod';
import { CHAT_RECOMMENDATION_MAX_BYTES, CHAT_RECOMMENDATIONS_MAX_BYTES, recommendationSnapshot } from '../database/chatValidation';
import { ChatProviderError } from './chatProviderError';
import type { ChatRecommendationSnapshot } from '../types/chat';
import type { HydratedRecommendation } from './recommendationHydration';

/** Prefix-only truncation; no invented suffix or split Unicode surrogate pairs. */
export function boundedMetadataText(value: unknown, maxUnits: number, maxBytes: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  let result = '', units = 0, bytes = 0;
  for (const character of value.trim()) {
    const size = Buffer.byteLength(character, 'utf8');
    if (units + character.length > maxUnits || bytes + size > maxBytes) break;
    result += character; units += character.length; bytes += size;
  }
  return result.trim() || undefined;
}
const externalId = z.string().regex(/^[1-9]\d*$/).max(100);
const coverUrl = z.string().url().max(2048).refine(value => /^https?:\/\//i.test(value));
const rating = z.number().finite().min(0).max(5);
export const cachedGameId = z.number().int().positive().max(2147483647).nullable();
export interface RawgMetadata {
  externalId: string | null; title?: string; description?: string; genre?: string;
  coverUrl?: string; platforms: string[]; rating: number | null;
}
export function sanitizeRawgMetadata(raw: unknown): RawgMetadata | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const fields = raw as Record<string, unknown>;
  const id = externalId.safeParse(fields.external_api_id), image = coverUrl.safeParse(fields.cover_image_url);
  const stars = rating.safeParse(fields.rating);
  const entries = typeof fields.platforms === 'string' ? fields.platforms.split(',', 100)
    : Array.isArray(fields.platforms) ? fields.platforms.slice(0, 100) : [];
  const platforms: string[] = [];
  for (const entry of entries) {
    const name = boundedMetadataText(entry, 100, 400);
    if (name && !platforms.includes(name)) platforms.push(name);
    if (platforms.length === 30) break;
  }
  return {
    externalId: id.success ? id.data : null,
    title: boundedMetadataText(fields.title, 255, 1020),
    description: boundedMetadataText(fields.description, 12000, 48000),
    genre: boundedMetadataText(fields.genre, 100, 400),
    coverUrl: image.success ? image.data : undefined,
    platforms, rating: stars.success ? stars.data : null,
  };
}

/** Preserve identifiers/title and valid image/platforms while fitting optional content. */
export function fitRecommendationSnapshot(input: ChatRecommendationSnapshot, maxBytes = CHAT_RECOMMENDATION_MAX_BYTES): ChatRecommendationSnapshot {
  const card = { ...input, platforms: [...input.platforms] };
  const size = () => Buffer.byteLength(JSON.stringify(card), 'utf8');
  // Trim optional text before sacrificing image or platforms. The assistant reply is separate.
  for (const field of ['description', 'matchRationale', 'genre', 'sessionLength'] as const) {
    const original = card[field];
    if (size() <= maxBytes || typeof original !== 'string') continue;
    let low = 0, high = original.length;
    const assign = (units: number) => {
      const prefix = boundedMetadataText(original, units, 48000);
      if (field === 'description' || field === 'genre') {
        if (prefix) card[field] = prefix; else delete card[field];
      } else card[field] = prefix ?? null;
    };
    while (low < high) {
      const mid = Math.ceil((low + high) / 2); assign(mid);
      if (size() <= maxBytes) low = mid; else high = mid - 1;
    }
    assign(low);
  }
  while (size() > maxBytes && card.platforms.length) card.platforms.pop();
  if (size() > maxBytes) delete card.coverUrl;
  const parsed = recommendationSnapshot.safeParse(card);
  if (!parsed.success) throw new ChatProviderError('PROVIDER_INVALID');
  return parsed.data;
}

/**
 * Bounded, validated snapshot of one hydrated card for chat_messages.recommendation_snapshot.
 * Returns null (card dropped) rather than failing the whole turn when a card cannot be stored.
 */
export function snapshotFromHydrated(card: HydratedRecommendation): ChatRecommendationSnapshot | null {
  const metadata = sanitizeRawgMetadata({
    external_api_id: card.rawgExternalId, title: card.title, description: card.description,
    genre: card.genre, cover_image_url: card.coverUrl, platforms: card.platforms, rating: card.rating,
  });
  const title = metadata?.title ?? boundedMetadataText(card.title, 255, 1020);
  if (!metadata || !title) return null;
  const playtime = typeof card.playtime === 'number' && Number.isInteger(card.playtime) && card.playtime >= 0 && card.playtime <= 100000
    ? card.playtime : null;
  try {
    return fitRecommendationSnapshot({
      recommendationId: card.recommendationId && card.recommendationId > 0 ? card.recommendationId : null,
      rankPosition: card.rankPosition >= 1 && card.rankPosition <= 10 ? card.rankPosition : undefined,
      gameId: cachedGameId.safeParse(card.internalGameId).success ? card.internalGameId : null,
      external_api_id: metadata.externalId,
      ...(metadata.externalId && card.apiSource ? { api_source: card.apiSource } : {}),
      title, rating: metadata.rating,
      sessionLength: boundedMetadataText(card.sessionLength, 100, 400) ?? null,
      platforms: metadata.platforms,
      matchRationale: boundedMetadataText(card.matchRationale, 4000, 16000) ?? null,
      difficulty: card.difficulty, playtime,
      ...(metadata.description ? { description: metadata.description } : {}),
      ...(metadata.genre ? { genre: metadata.genre } : {}),
      ...(metadata.coverUrl ? { coverUrl: metadata.coverUrl } : {}),
    });
  } catch {
    return null;
  }
}

/** Fit all cards rather than drop later games when a larger list reaches the existing 32 KiB bound. */
export function fitRecommendationList(cards: ChatRecommendationSnapshot[]): ChatRecommendationSnapshot[] {
 const result=structuredClone(cards);
 const size=()=>Buffer.byteLength(JSON.stringify(result),'utf8');
 if(size()<=CHAT_RECOMMENDATIONS_MAX_BYTES)return result;
 // Sacrifice optional provider text before any valid generated rationale, image or identity.
 for(const field of ['description','genre'] as const){
  for(const card of [...result].sort((a,b)=>(b[field]?.length??0)-(a[field]?.length??0))){
   if(size()<=CHAT_RECOMMENDATIONS_MAX_BYTES)return result;
   const text=card[field];if(!text)continue;
   let low=0,high=text.length;
   const assign=(units:number)=>{const value=boundedMetadataText(text,units,48000);if(value)card[field]=value;else delete card[field];};
   while(low<high){const mid=Math.ceil((low+high)/2);assign(mid);if(size()<=CHAT_RECOMMENDATIONS_MAX_BYTES)low=mid;else high=mid-1;}
   assign(low);
  }
 }
 if(size()<=CHAT_RECOMMENDATIONS_MAX_BYTES)return result;
 const budget=Math.min(CHAT_RECOMMENDATION_MAX_BYTES,Math.floor((CHAT_RECOMMENDATIONS_MAX_BYTES-2-Math.max(0,cards.length-1))/Math.max(1,cards.length)));
 return result.map(card=>fitRecommendationSnapshot(card,budget));
}
