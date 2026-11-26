/**
 * Finds games stored as api_source 'rawg' whose external_api_id is really an IGDB id.
 *
 * Between Nov 2 and Nov 8 2026, IGDB was a fallback: when RAWG failed, catalog results came
 * from IGDB with IGDB ids, but the app did not send api_source when saving, and the library
 * API defaults a missing source to 'rawg'. Those rows look up a different game on RAWG.
 *
 * A row is mislabelled when RAWG's game for that id has a different title (or RAWG has no
 * such id) and IGDB's game for that id has the stored title. Network/API errors never
 * count as evidence: such rows are reported as unverified and left alone.
 */
import { normalizeTitle } from './libraryExclusion';

// Words that start an edition suffix. Anything else (a number, "II", a subtitle) may be a
// different game, so "Portal" never matches "Portal 2".
const EDITION_WORDS = new Set([
  'edition', 'goty', 'game', 'remastered', 'remaster', 'definitive', 'deluxe', 'complete',
  'enhanced', 'director', 'directors', 'hd', 'ultimate', 'gold', 'premium', 'standard', 'special',
  'collector', 'collectors', 'anniversary', 'legendary',
]);

/** Same game? Ignores case/punctuation/accents, and allows edition suffixes ("Batman: Arkham City - Game of the Year Edition"). */
export function titlesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeTitle(a || '');
  const y = normalizeTitle(b || '');
  if (!x || !y) return false;
  if (x === y) return true;
  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  if (!longer.startsWith(`${shorter} `)) return false;
  const nextWord = longer.slice(shorter.length + 1).split(' ')[0];
  return EDITION_WORDS.has(nextWord);
}

export type Lookup =
  | { kind: 'found'; title: string }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string };

export type Verdict =
  | { kind: 'ok' }
  | { kind: 'mislabelled'; igdbTitle: string; rawgTitle: string | null }
  | { kind: 'unverified'; reason: string };

export function classify(storedTitle: string, rawg: Lookup, igdb: Lookup | null): Verdict {
  if (rawg.kind === 'found' && titlesMatch(storedTitle, rawg.title)) return { kind: 'ok' };
  if (rawg.kind === 'error') return { kind: 'unverified', reason: `RAWG lookup failed: ${rawg.message}` };
  const rawgTitle = rawg.kind === 'found' ? rawg.title : null;
  if (!igdb) return { kind: 'unverified', reason: 'IGDB not checked' };
  if (igdb.kind === 'error') return { kind: 'unverified', reason: `IGDB lookup failed: ${igdb.message}` };
  if (igdb.kind === 'found' && titlesMatch(storedTitle, igdb.title)) {
    return { kind: 'mislabelled', igdbTitle: igdb.title, rawgTitle };
  }
  return {
    kind: 'unverified',
    reason: `title matches neither source (RAWG: ${rawgTitle ?? 'no such id'}, IGDB: ${
      igdb.kind === 'found' ? igdb.title : 'no such id'
    })`,
  };
}

/** Turns a provider call into a Lookup; a 404 / "not found" means the id doesn't exist there. */
export async function lookup(fetchTitle: () => Promise<string | null | undefined>): Promise<Lookup> {
  try {
    const title = await fetchTitle();
    return title ? { kind: 'found', title } : { kind: 'not_found' };
  } catch (error: any) {
    const message = String(error?.message || error);
    if (/\b404\b|not found/i.test(message)) return { kind: 'not_found' };
    return { kind: 'error', message };
  }
}
