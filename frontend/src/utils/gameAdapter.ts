// frontend/src/utils/gameAdapter.ts
import { CatalogGameCardItem } from '../types/schema';

export function normalizeToGameCard(raw: any): CatalogGameCardItem {
  if (!raw) {
    return {
      id: Math.random().toString(),
      title: 'Unknown Title',
      genres: [],
      platforms: [],
    };
  }

  // Parse genres whether they arrive as an array of objects, array of strings, or comma-separated string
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

  // Parse platforms similarly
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

  return {
    id: raw.id || raw.external_api_id || raw.game_id || Math.random().toString(),
    game_id: raw.game_id,
    external_api_id: String(raw.external_api_id || raw.id || ''),
    title: raw.title || raw.name || 'Untitled Game',
    cover_image_url: raw.cover_image_url || raw.background_image || null,
    genres: parsedGenres,
    platforms: parsedPlatforms,
    release_date: raw.release_date || raw.released || null,
    playtime: raw.average_playtime_hours ?? raw.avg_session_minutes ?? raw.playtime ?? null,
    age_rating: raw.age_rating || raw.esrb_rating?.name || null,
    difficulty: raw.difficulty || null,
    in_library: Boolean(raw.in_library),
    library_status: raw.library_status || raw.status || null,
    match_reason: raw.match_reason || raw.rationale || raw.recommendation_reason || undefined,
    rating: raw.rating ? Number(raw.rating) : null,
  };
}
