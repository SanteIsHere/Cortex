import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/dbConn';
import { cacheGameByDemand } from '../services/cacheService';
import { getGameDetails } from '../services/rawgService';

export const libraryRouter = Router();

async function getUserIdByFirebaseId(firebaseId: string): Promise<number | null> {
  const [rows]: any = await pool.query('SELECT user_id FROM users WHERE firebase_id = ?', [firebaseId]);
  return rows.length > 0 ? rows[0].user_id : null;
}

// POST /api/library - Save or update game in library
libraryRouter.post('/', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = await getUserIdByFirebaseId(req.user!.uid);
    if (!userId) {
      res.status(404).json({ error: 'User not synced in database' });
      return;
    }
    const { game, status = 'backlog' } = req.body;
    if (!game || !game.id) {
      res.status(400).json({ error: 'Valid game object required' });
      return;
    }

    const gameId = await cacheGameByDemand(game);

    await pool.query(
      `INSERT INTO user_game_library (user_id, game_id, status)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), updated_at = CURRENT_TIMESTAMP`,
      [userId, gameId, status]
    );

    res.json({ status: 'success', game_id: gameId, library_status: status });
  } catch (error: any) {
    console.error('Save to library failed:', error);
    res.status(500).json({ error: 'Failed to update library' });
  }
});

// DELETE /api/library/:gameId - Remove game from library
libraryRouter.delete('/:gameId', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = await getUserIdByFirebaseId(req.user!.uid);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const gameId = req.params.gameId;
    await pool.query('DELETE FROM user_game_library WHERE user_id = ? AND game_id = ?', [userId, gameId]);
    res.json({ status: 'removed', game_id: Number(gameId) });
  } catch (error: any) {
    console.error('Delete from library failed:', error);
    res.status(500).json({ error: 'Failed to remove from library' });
  }
});

// GET /api/library - Fetch user's saved library (with auto-repair for missing images)
libraryRouter.get('/', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = await getUserIdByFirebaseId(req.user!.uid);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const [rows]: any = await pool.query(
      `SELECT ugl.library_id, ugl.status, ugl.rating, ugl.sentiment, ugl.added_at,
              g.game_id, g.external_api_id, g.title, g.description, g.cover_image_url,
              GROUP_CONCAT(DISTINCT gen.name) AS genres,
              GROUP_CONCAT(DISTINCT p.name) AS platforms
       FROM user_game_library ugl
       JOIN games g ON ugl.game_id = g.game_id
       LEFT JOIN game_genres gg ON g.game_id = gg.game_id
       LEFT JOIN genres gen ON gg.genre_id = gen.genre_id
       LEFT JOIN game_platforms gp ON g.game_id = gp.game_id
       LEFT JOIN platforms p ON gp.platform_id = p.platform_id
       WHERE ugl.user_id = ?
       GROUP BY ugl.library_id, g.game_id`,
      [userId]
    );

    // Auto-repair any game whose cover_image_url is null or empty
    for (const item of rows) {
      if (!item.cover_image_url && item.external_api_id) {
        try {
          const fresh = await getGameDetails(item.external_api_id);
          if (fresh.cover_image_url) {
            item.cover_image_url = fresh.cover_image_url;
            await pool.query('UPDATE games SET cover_image_url = ? WHERE game_id = ?', [
              fresh.cover_image_url,
              item.game_id,
            ]);
          }
        } catch (repairErr) {
          console.warn(`Could not backfill image for game ${item.title}:`, repairErr);
        }
      }
    }

    res.json({ library: rows });
  } catch (error: any) {
    console.error('Fetch library failed:', error);
    res.status(500).json({ error: 'Failed to fetch library' });
  }
});
