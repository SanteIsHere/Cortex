import type { GameRecommendation } from '../types/chat';
import { canSaveRecommendation } from './chatPresentation';
export interface GuestSaveIntent { id: string; card: GameRecommendation; ownerUid: string | null }
export function createGuestSaveIntent(card: GameRecommendation, id: string): GuestSaveIntent {
  if (!canSaveRecommendation(card)) throw new Error('A valid RAWG identifier is required.');
  return { id, card: { ...card, platforms: [...card.platforms] }, ownerUid: null };
}
export function bindGuestSaveIntent(intent: GuestSaveIntent | null, uid: string): GuestSaveIntent | null {
  return intent && (intent.ownerUid === null || intent.ownerUid === uid) ? { ...intent, ownerUid: uid } : null;
}
export function guestSaveForOwner(intent: GuestSaveIntent | null, uid: string | null): GuestSaveIntent | null {
  return uid && intent?.ownerUid === uid ? intent : null;
}
