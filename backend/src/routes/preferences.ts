
import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import { getOrCreateUser } from './auth';
import pool from '../config/dbConn';

export const preferencesRouter = Router();

type DifficultyPreference = 'Easy' | 'Normal' | 'Hard' | 'Any';

const validDifficulties: DifficultyPreference[] = [
  'Easy',
  'Normal',
  'Hard',
  'Any',
];

// Retrieve the logged-in user's difficulty preference.
preferencesRouter.get(
  '/',
  authenticateUser,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const firebaseId = req.user?.uid;

      if (!firebaseId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const user = await getOrCreateUser(firebaseId, req.user?.email);

      const [rows]: any = await pool.query(
        `SELECT preferred_difficulty
         FROM user_preferences
         WHERE user_id = ?
         LIMIT 1`,
        [user.user_id]
      );

      res.json({
        preferredDifficulty: rows[0]?.preferred_difficulty ?? 'Any',
      });
    } catch (error) {
      console.error('Failed to retrieve preferences:', error);
      res.status(500).json({ error: 'Failed to retrieve preferences' });
    }
  }
);

// Save the logged-in user's preferred difficulty.
preferencesRouter.put(
  '/',
  authenticateUser,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const firebaseId = req.user?.uid;

      if (!firebaseId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const preferredDifficulty = req.body?.preferredDifficulty;

      if (!validDifficulties.includes(preferredDifficulty)) {
        res.status(400).json({
          error: 'Difficulty must be Easy, Normal, Hard, or Any',
        });
        return;
      }

      const user = await getOrCreateUser(firebaseId, req.user?.email);

      await pool.query(
        `INSERT INTO user_preferences (user_id, preferred_difficulty)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE
           preferred_difficulty = VALUES(preferred_difficulty)`,
        [user.user_id, preferredDifficulty]
      );

      res.json({
        message: 'Difficulty preference saved successfully',
        preferredDifficulty,
      });
    } catch (error) {
      console.error('Failed to save preferences:', error);
      res.status(500).json({ error: 'Failed to save preferences' });
    }
  }
);
