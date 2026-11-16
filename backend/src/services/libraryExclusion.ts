// US002: games the user has already finished, dropped or is currently playing are never recommended.
// The prompt asks Vector not to suggest them; this filter enforces it in code.
const EXCLUDED_STATUSES = new Set(['completed', 'dropped', 'playing']);

export interface LibraryTitle { title: string; status: string }

/** Lowercase, strip accents and punctuation, collapse whitespace: "Baldur's Gate 3" -> "baldur s gate 3". */
export function normalizeTitle(title: string): string {
  return title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Removes candidates already completed, dropped or playing in the user's library, then re-ranks from 1. */
export function excludeLibraryGames<T extends { gameTitle: string; rankPosition?: number }>(
  candidates: T[], library: readonly LibraryTitle[] = []
): T[] {
  const blocked = new Set(library.filter(entry => EXCLUDED_STATUSES.has(entry.status)).map(entry => normalizeTitle(entry.title)));
  if (!blocked.size) return candidates;
  return candidates
    .filter(candidate => !blocked.has(normalizeTitle(candidate.gameTitle)))
    .map((candidate, index) => ({ ...candidate, rankPosition: index + 1 }));
}
