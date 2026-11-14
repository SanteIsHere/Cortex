// backend/src/routes/preferences.ts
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

// Retrieve the logged-in user's full preferences (difficulty, time budget, platforms, genres)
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

      const [prefRows]: any = await pool.query(
        `SELECT preferred_difficulty, available_time_minutes
         FROM user_preferences
         WHERE user_id = ?
         LIMIT 1`,
        [user.user_id]
      );

      const [platRows]: any = await pool.query(
        `SELECT p.name
         FROM user_platforms up
         JOIN platforms p ON up.platform_id = p.platform_id
         WHERE up.user_id = ?
         ORDER BY p.name ASC`,
        [user.user_id]
      );

      const [genreRows]: any = await pool.query(
        `SELECT g.name
         FROM user_preferred_genres upg
         JOIN genres g ON upg.genre_id = g.genre_id
         WHERE upg.user_id = ?
         ORDER BY g.name ASC`,
        [user.user_id]
      );

      res.json({
        preferredDifficulty: prefRows[0]?.preferred_difficulty ?? 'Any',
        availableTimeMinutes: prefRows[0]?.available_time_minutes ?? null,
        platforms: platRows.map((r: any) => r.name),
        genres: genreRows.map((r: any) => r.name),
      });
    } catch (error) {
      console.error('Failed to retrieve preferences:', error);
      res.status(500).json({ error: 'Failed to retrieve preferences' });
    }
  }
);

// Save the logged-in user's full preferences (difficulty, time, platforms, genres)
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

      // Collect prefs from request body
      const { preferredDifficulty, availableTimeMinutes, platforms, genres } = req.body || {};


      const hasTime = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'availableTimeMinutes');
      if (hasTime && availableTimeMinutes !== null &&
          !(Number.isInteger(availableTimeMinutes) && availableTimeMinutes > 0 && availableTimeMinutes <= 1440)) {
        res.status(400).json({ error: 'availableTimeMinutes must be a positive whole number of minutes or null' });
        return;
      }
      if (preferredDifficulty && !validDifficulties.includes(preferredDifficulty)) {
        res.status(400).json({
          error: 'Difficulty must be Easy, Normal, Hard, or Any',
        });
        return;
      }

      // Retrieve the user's account - or create it if it doesn't exist
      const user = await getOrCreateUser(firebaseId, req.user?.email);

      // 1. Update user_preferences table
      await pool.query(
        `INSERT INTO user_preferences (user_id, preferred_difficulty, available_time_minutes)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           preferred_difficulty = COALESCE(VALUES(preferred_difficulty), preferred_difficulty),
           available_time_minutes = IF(?, VALUES(available_time_minutes), available_time_minutes)`,
        [user.user_id, preferredDifficulty || 'Any', availableTimeMinutes ?? null, hasTime]
      );

      // 2. Synchronize user_platforms junction
      if (Array.isArray(platforms)) {
        await pool.query('DELETE FROM user_platforms WHERE user_id = ?', [user.user_id]);
        for (const plat of platforms) {
          if (typeof plat === 'string' && plat.trim()) {
            await pool.query('INSERT IGNORE INTO platforms (name) VALUES (?)', [plat.trim()]);
            await pool.query(
              `INSERT IGNORE INTO user_platforms (user_id, platform_id)
               SELECT ?, platform_id FROM platforms WHERE name = ?`,
              [user.user_id, plat.trim()]
            );
          }
        }
      }

      // 3. Synchronize user_preferred_genres junction
      if (Array.isArray(genres)) {
        await pool.query('DELETE FROM user_preferred_genres WHERE user_id = ?', [user.user_id]);
        for (const gen of genres) {
          if (typeof gen === 'string' && gen.trim()) {
            await pool.query('INSERT IGNORE INTO genres (name) VALUES (?)', [gen.trim()]);
            await pool.query(
              `INSERT IGNORE INTO user_preferred_genres (user_id, genre_id)
               SELECT ?, genre_id FROM genres WHERE name = ?`,
              [user.user_id, gen.trim()]
            );
          }
        }
      }

      res.json({
        message: 'Preferences saved successfully',
        preferredDifficulty: preferredDifficulty || 'Any',
        platforms: platforms || [],
        genres: genres || [],
        availableTimeMinutes: hasTime ? availableTimeMinutes : undefined,
      });
    } catch (error) {
      console.error('Failed to save preferences:', error);
      res.status(500).json({ error: 'Failed to save preferences' });
    }
  }
);
