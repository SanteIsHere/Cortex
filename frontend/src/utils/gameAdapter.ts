import { CatalogGameCardItem, GameDifficulty, LibraryStatus } from '../types/schema';
import type { GameRecommendation } from '../types/chat';

const dedupe = (list: string[]): string[] => {
  const seen = new Set<string>();
  return list.filter((item) => {
    const key = item.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function normalizeToGameCard(raw: any): CatalogGameCardItem {
  if (!raw) {
    return {
      id: Math.random().toString(),
      title: 'Unknown Title',
      genres: [],
      platforms: [],
    };
  }

  let parsedGenres: string[] = [];
  if (Array.isArray(raw.genres)) {
    parsedGenres = raw.genres
      .map((g: any) => (typeof g === 'string' ? g : g?.name || g?.slug || ''))
      .filter((s: string) => s.length > 0);
  } else if (typeof raw.genre === 'string') {
    parsedGenres = raw.genre.split(',').map((s: string) => s.trim()).filter(Boolean);
  } else if (typeof raw.genres === 'string') {
    parsedGenres = raw.genres.split(',').map((s: string) => s.trim()).filter(Boolean);
  }

  let parsedPlatforms: string[] = [];
  if (Array.isArray(raw.platforms)) {
    parsedPlatforms = raw.platforms
      .map((p: any) => {
        if (typeof p === 'string') return p;
        return p?.platform?.name || p?.name || '';
      })
      .filter((s: string) => s.length > 0);
  } else if (typeof raw.platforms === 'string') {
    parsedPlatforms = raw.platforms.split(',').map((s: string) => s.trim()).filter(Boolean);
  }

  const rawgScore =
    raw.rawg_rating != null
      ? Number(raw.rawg_rating)
      : raw.rating != null
      ? Number(raw.rating)
      : null;

  const userScore =
    raw.user_rating != null
      ? Number(raw.user_rating)
      : raw.in_library && raw.rating != null
      ? Number(raw.rating)
      : null;

  return {
    id: raw.id || raw.external_api_id || raw.game_id || Math.random().toString(),
    game_id: raw.game_id,
    external_api_id: String(raw.external_api_id || raw.id || ''),
    api_source: raw.api_source === 'igdb' ? 'igdb' : 'rawg',
    title: raw.title || raw.name || 'Untitled Game',
    description: raw.description || raw.description_raw || null,
    cover_image_url: raw.cover_image_url || raw.background_image || null,
    genres: dedupe(parsedGenres),
    platforms: dedupe(parsedPlatforms),
    release_date: raw.release_date || raw.released || null,
    playtime: raw.average_playtime_hours ?? raw.avg_session_minutes ?? raw.playtime ?? null,
    age_rating: raw.age_rating || raw.esrb_rating?.name || null,
    difficulty: raw.difficulty || null,
    in_library: Boolean(raw.in_library),
    library_status: raw.library_status || raw.status || null,
    match_reason: raw.match_reason || raw.rationale || raw.recommendation_reason || undefined,
    rating: raw.in_library ? userScore : rawgScore,
    rawg_rating: rawgScore,
    user_rating: userScore,
    session_length: raw.session_length ?? null,
    rank_position: raw.rank_position ?? null,
    recommended_at: raw.recommended_at ?? raw.recommendedAt ?? null,
  };
}

const splitList = (value?: string | null): string[] =>
  dedupe((value || '').split(',').map((s) => s.trim()).filter(Boolean));

const positive = (value: unknown): number | null => {
  const n = Number(value);
  return value != null && Number.isFinite(n) && n > 0 ? n : null;
};

const asDifficulty = (value?: string | null): GameDifficulty | null => {
  const match = (['Easy', 'Medium', 'Hard', 'Variable'] as const).find(
    (d) => d.toLowerCase() === String(value || '').trim().toLowerCase()
  );
  return match ?? null;
};

/** A row from GET /api/library. `rating` there is the user's own rating, not the community score. */
export interface LibraryEntryLike {
  game_id: number;
  external_api_id: string;
  api_source?: 'igdb' | 'rawg';
  title: string;
  description?: string;
  cover_image_url?: string;
  genres?: string;
  platforms?: string;
  playtime?: number;
  difficulty?: string | null;
  status: LibraryStatus;
  rating?: number | null;
  user_rating?: number | null;
  rawg_rating?: number | null;
}

export function fromLibraryEntry(g: LibraryEntryLike): CatalogGameCardItem {
  const userScore = positive(g.rating ?? g.user_rating);
  return {
    id: g.game_id,
    game_id: g.game_id,
    external_api_id: g.external_api_id,
    api_source: g.api_source,
    title: g.title,
    description: g.description,
    cover_image_url: g.cover_image_url || null,
    genres: splitList(g.genres),
    platforms: splitList(g.platforms),
    playtime: g.playtime ?? null,
    difficulty: asDifficulty(g.difficulty),
    in_library: true,
    library_status: g.status,
    rating: userScore,
    rawg_rating: positive(g.rawg_rating),
    user_rating: userScore,
  };
}

/** A pick from Vector (live chat or a saved conversation). */
export function fromRecommendation(rec: GameRecommendation): CatalogGameCardItem {
  return {
    id: rec.external_api_id || rec.gameId || rec.title,
    game_id: rec.gameId ?? undefined,
    external_api_id: rec.external_api_id || undefined,
    api_source: rec.api_source,
    title: rec.title,
    description: rec.description,
    cover_image_url: rec.coverUrl || null,
    genres: splitList(rec.genre),
    platforms: dedupe(rec.platforms || []),
    playtime: rec.playtime ?? null,
    difficulty: asDifficulty(rec.difficulty),
    rating: positive(rec.rating),
    rawg_rating: positive(rec.rating),
    match_reason: rec.matchRationale || undefined,
    session_length: rec.sessionLength,
    rank_position: rec.rankPosition ?? null,
  };
}

// Keep in sync with backend/src/services/gameSourceRepair.ts (titlesMatch).
const EDITION_WORDS = new Set([
  'edition', 'goty', 'game', 'remastered', 'remaster', 'definitive', 'deluxe', 'complete',
  'enhanced', 'director', 'directors', 'hd', 'ultimate', 'gold', 'premium', 'standard', 'special',
  'collector', 'collectors', 'anniversary', 'legendary',
]);

const normalizeTitle = (title: string): string =>
  title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Same game? Ignores case/punctuation/accents and edition suffixes, but "Portal" is not "Portal 2". */
export function titlesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeTitle(a || '');
  const y = normalizeTitle(b || '');
  if (!x || !y) return false;
  if (x === y) return true;
  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  if (!longer.startsWith(`${shorter} `)) return false;
  return EDITION_WORDS.has(longer.slice(shorter.length + 1).split(' ')[0]);
}

/**
 * Safety net for the details popup: a /games/:id response for a different title means the id
 * was looked up on the wrong provider (an IGDB id stored as RAWG). Use it only when it is the
 * same game, so the popup never turns into another game.
 */
export function detailsMatchGame(cardTitle: string | null | undefined, details: { title?: string | null; name?: string | null } | null | undefined): boolean {
  const fetchedTitle = details?.title ?? details?.name;
  if (!fetchedTitle || !cardTitle) return true;
  if (titlesMatch(cardTitle, fetchedTitle)) return true;
  console.warn(`[details] Ignoring details for "${fetchedTitle}": the card is "${cardTitle}" (wrong api_source?)`);
  return false;
}
