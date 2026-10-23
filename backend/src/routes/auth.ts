import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/dbConn';
import { users } from '../services/users';
import { databaseFailure } from '../database/http';

export type { UserRecord } from '../services/userService';
export const authRouter = Router();

/**
 * Compatibility helper: Wraps Joseph's users service to ensure
 * a canonical MySQL user record exists for the given Firebase UID.
 * Used by preferencesRouter and recommendationsRouter.
 */
export async function getOrCreateUser(
  uid: string,
  email?: string | null,
  firstName?: string | null,
  lastName?: string | null
) {
  return (
    await users.ensure(uid, email, {
      ...(firstName ? { first_name: firstName } : {}),
      ...(lastName ? { last_name: lastName } : {}),
    })
  ).user;
}

// GET /api/auth/role - Returns role ('user' | 'admin')
authRouter.get('/role', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { user } = await users.ensure(req.user!.uid, req.user!.email);
    res.json({ role: user.role });
  } catch (error) {
    databaseFailure(res, error);
  }
});

// POST /api/auth/sync - Synchronizes user profile with explicit first and last names
authRouter.post('/sync', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user?.email) {
    res.status(400).json({ error: 'Missing user identity from token' });
    return;
  }

  try {
    const { user, created } = await users.sync(req.user.uid, req.user.email, req.body);
    res.status(created ? 201 : 200).json({ status: created ? 'created' : 'existing', user });
  } catch (error) {
    databaseFailure(res, error);
  }
});

// DELETE /api/auth/me - Deletes the authenticated user's record (cascades in MySQL)
authRouter.delete('/me', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await users.find(req.user!.uid);
    if (!user) {
      res.status(404).json({ error: 'User record not found in database' });
      return;
    }

    await pool.execute('DELETE FROM users WHERE user_id = ?', [user.user_id]);
    res.json({
      status: 'success',
      message: 'User account and all associated library data successfully deleted',
      deleted_user_id: user.user_id,
    });
  } catch (error) {
    databaseFailure(res, error);
  }
});
