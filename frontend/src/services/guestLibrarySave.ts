import { boundedRequest, assertRequestActive, type RequestOptions } from './boundedRequest';
import type { GuestSaveIntent } from './guestSaveIntent';
import { guestSaveForOwner } from './guestSaveIntent';
import { libraryPayload } from './chatPresentation';
/** Called only by the authenticated confirmation button; never by login/effects. */
export async function confirmGuestLibrarySave(intent: GuestSaveIntent, uid: string, baseUrl: string,
  token: () => Promise<string>, stillCurrent: () => boolean, fetcher: typeof fetch = fetch, options: RequestOptions = {}) {
  return boundedRequest(async signal => {
    const current = () => { assertRequestActive(signal); if (!guestSaveForOwner(intent, uid) || !stillCurrent()) throw new Error('Account changed.'); };
    current(); const idToken = await token(); current();
    const headers = { Authorization: `Bearer ${idToken}` };
    const response = await fetcher(`${baseUrl}/library`, { headers, signal });
    if (!response.ok) throw new Error('Could not check Library.');
    const data = await response.json(); current();
    if (!Array.isArray(data.library)) throw new Error('Invalid Library response.');
    const existing = data.library.find((game: any) => String(game.external_api_id) === intent.card.external_api_id);
    const internalId = (value: unknown): number | null => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : null;
    // An intended Save must never toggle an existing entry off or change its Library status.
    if (existing) return { gameId: internalId(existing.game_id), alreadySaved: true };
    const saved = await fetcher(`${baseUrl}/library`, { method: 'POST', signal,
      headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(libraryPayload(intent.card)) });
    if (!saved.ok) throw new Error('Could not save to Library.');
    const result = await saved.json(); current();
    return { gameId: internalId(result.game_id), alreadySaved: false };
  }, options);
}
