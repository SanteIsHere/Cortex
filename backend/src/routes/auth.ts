import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/dbConn';
import { users } from '../services/users';
import { databaseFailure } from '../database/http';
import { auth } from '../config/firebase';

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

// DELETE /api/auth/me - Deletes the authenticated user's MySQL record (related rows cascade)
// and their Firebase account, so both are removed in one request.
authRouter.delete('/me', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.uid;
  let deletedUserId: number | null = null;

  try {
    const user = await users.find(uid);
    // No row is fine (already deleted); still go on and remove the Firebase account.
    if (user) {
      await pool.execute('DELETE FROM users WHERE user_id = ?', [user.user_id]);
      deletedUserId = user.user_id;
    }
  } catch (error) {
    // Stop before touching Firebase so the user can retry with their login intact.
    console.error('[Auth Delete Error]:', error);
    databaseFailure(res, error);
    return;
  }

  // The Admin SDK has no recent-login requirement, unlike the client-side deleteUser().
  try {
    await auth.deleteUser(uid);
  } catch (error: any) {
    if (error?.code !== 'auth/user-not-found') {
      console.error('[Auth Delete Error] Firebase user deletion failed:', error);
      res.status(500).json({
        error: 'Your data was deleted, but your login could not be removed. Please try again.',
      });
      return;
    }
  }

  res.json({
    status: 'success',
    message: 'User account and all associated data successfully deleted',
    deleted_user_id: deletedUserId,
  });
});
