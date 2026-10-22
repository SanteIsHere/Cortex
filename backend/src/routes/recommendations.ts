import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation } from '../services/geminiService';
import { searchGames, getGameDetails } from '../services/rawgService';
import pool from '../config/dbConn';
import { auth } from '../config/firebase';
import { users } from '../services/users';
import { DatabaseError } from '../database/errors';
import { databaseFailure } from '../database/http';
import { persistRecommendation } from '../services/recommendationPersistence';
export const recommendationsRouter = Router();
async function optionalUser(req: Request): Promise<number | null> {
  if (!req.headers.authorization) return null;
  const header = req.headers.authorization;
  if (!header.startsWith('Bearer ')) throw new DatabaseError(401, 'INVALID_TOKEN', 'Invalid authentication token.');
  let decoded;
  try { decoded = await auth.verifyIdToken(header.slice(7)); }
  catch { throw new DatabaseError(401, 'INVALID_TOKEN', 'Invalid authentication token.'); }
  return (await users.ensure(decoded.uid, decoded.email)).user.user_id;
}
const chatRequest = z.object({ message: z.string().max(10000).optional(), prompt: z.string().max(10000).optional(), filter: z.string().max(200).nullish() })
  .refine(value => Boolean((value.message || value.prompt)?.trim()));
recommendationsRouter.post('/chat', async (req: Request, res: Response) => {
  const parsed = chatRequest.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'A non-empty message or prompt is required.' }); return; }
  try {
    const userId = await optionalUser(req);
    const result = await getGameRecommendation({ message: (parsed.data.message || parsed.data.prompt)!.trim(), filter: parsed.data.filter || undefined });
    let details: Awaited<ReturnType<typeof getGameDetails>> | null = null;
    if (result.gameTitle) {
      try {
        const matches = await searchGames(result.gameTitle);
        if (matches.games[0]) details = await getGameDetails(matches.games[0].external_api_id);
      } catch { /* The assistant reply remains useful even without catalog data. */ }
    }
    const { gameId, recommendationId, persistence } = await persistRecommendation(pool, userId, details ? {
      id: details.external_api_id, name: details.title, description_raw: details.description,
      cover_image_url: details.cover_image_url, released: details.release_date, playtime: details.playtime,
      age_rating: details.age_rating, developer: details.developers, publisher: details.publishers,
      metacritic: details.metacritic, website: details.website,
      genres: details.genre.split(', ').filter(Boolean).map(name => ({ name })),
      platforms: details.platforms.split(', ').filter(Boolean).map(name => ({ platform: { name } })),
    } : null, result.matchRationale || 'Recommended based on your preferences.', getGameDetails);
    res.json({ reply: result.reply, persistence,
      recommendation: result.gameTitle ? {
        recommendationId, gameId, external_api_id: details?.external_api_id || null,
        title: details?.title || result.gameTitle, rating: 4.5,
        coverUrl: details?.cover_image_url || undefined,
        description: details?.description, genre: details?.genre,
        sessionLength: result.sessionLength || parsed.data.filter || '30 mins',
        platforms: details?.platforms ? details.platforms.split(', ') : (result.platforms || ['PC']),
        matchRationale: result.matchRationale || 'Recommended based on your preferences.',
      } : undefined,
    });
  } catch (error) {
    if (error instanceof DatabaseError) databaseFailure(res, error);
    else res.status(500).json({ error: 'Recommendation request failed.', reply: "I'm having trouble retrieving recommendations right now." });
  }
});
recommendationsRouter.get('/recent', async (req: Request, res: Response) => {
  try {
    const userId = await optionalUser(req);
    if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
    const [rows] = await pool.query(
      `SELECT r.recommendation_id, r.user_id, r.rank_position, r.recommendation_reason, r.created_at, g.game_id, g.external_api_id, g.title, g.cover_image_url,
       g.average_playtime_hours AS playtime, g.metacritic, g.website,
       (SELECT GROUP_CONCAT(gen.name ORDER BY gen.name SEPARATOR ', ') FROM game_genres gg JOIN genres gen ON gen.genre_id = gg.genre_id WHERE gg.game_id = g.game_id) AS genres,
       (SELECT GROUP_CONCAT(p.name ORDER BY p.name SEPARATOR ', ') FROM game_platforms gp JOIN platforms p ON p.platform_id = gp.platform_id WHERE gp.game_id = g.game_id) AS platforms
       FROM recommendations r JOIN games g ON g.game_id = r.game_id
       WHERE r.user_id = ? ORDER BY r.created_at DESC, r.recommendation_id DESC LIMIT 10`, [userId]);
    res.json({ recommendations: rows });
  } catch (error) { databaseFailure(res, error); }
});
