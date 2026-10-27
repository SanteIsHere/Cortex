import { Router, Request, Response } from 'express';
import pool from '../config/dbConn';

export const metadataRouter = Router();

/**
 * GET /api/metadata/platforms
 * Retrieves all unique gaming platforms supported in the database.
 */
metadataRouter.get('/platforms', async (_req: Request, res: Response) => {
  try {
    const [rows]: any = await pool.query(
      'SELECT platform_id, name FROM platforms ORDER BY name ASC'
    );
    res.json({
      platforms: rows.map((r: any) => r.name),
    });
  } catch (error) {
    console.error('Failed to retrieve platforms metadata:', error);
    res.status(500).json({ error: 'Failed to retrieve platforms from database.' });
  }
});

/**
 * GET /api/metadata/genres
 * Retrieves all unique game genres supported in the database.
 */
metadataRouter.get('/genres', async (_req: Request, res: Response) => {
  try {
    const [rows]: any = await pool.query(
      'SELECT genre_id, name FROM genres ORDER BY name ASC'
    );
    res.json({
      genres: rows.map((r: any) => r.name),
    });
  } catch (error) {
    console.error('Failed to retrieve genres metadata:', error);
    res.status(500).json({ error: 'Failed to retrieve genres from database.' });
  }
});
