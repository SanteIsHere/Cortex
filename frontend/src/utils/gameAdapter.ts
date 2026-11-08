import { CatalogGameCardItem } from '../types/schema';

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
  };
}
