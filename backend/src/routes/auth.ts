import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/dbConn';
import { users } from '../services/users';
import { databaseFailure } from '../database/http';

export type { UserRecord } from '../services/userService';
export const authRouter = Router();

/**
 * Helper to ensure a MySQL user record exists for a Firebase UID.
 * Auto-provisions the user if absent so downstream preference and recommendation
 * queries never fail with a 404.
 */
export async function getOrCreateUser(
  uid: string,
  email?: string | null,
  firstName?: string | null,
  lastName?: string | null
) {
  const resolvedEmail = email || `${uid}@auth.local`;
  return (
    await users.ensure(uid, resolvedEmail, {
      ...(firstName ? { first_name: firstName } : {}),
      ...(lastName ? { last_name: lastName } : {}),
    })
  ).user;
}

// GET /api/auth/role - Returns role ('user' | 'admin'), auto-creating user if missing
authRouter.get('/role', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const email = req.user?.email || `${req.user!.uid}@auth.local`;
    const { user } = await users.ensure(req.user!.uid, email);
    res.json({ role: user.role });
  } catch (error) {
    console.error('[Auth Role Error]:', error);
    databaseFailure(res, error);
  }
});

// POST /api/auth/sync - Synchronizes user profile with explicit first and last names
authRouter.post('/sync', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    return;
  }

  const email = req.user?.email || `${uid}@auth.local`;

  try {
    const { user, created } = await users.sync(uid, email, req.body);
    res.status(created ? 201 : 200).json({ status: created ? 'created' : 'existing', user });
  } catch (error) {
    console.error('[Auth Sync Error]:', error);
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
    console.error('[Auth Delete Error]:', error);
    databaseFailure(res, error);
  }
});
