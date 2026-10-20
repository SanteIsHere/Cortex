// backend/src/routes/auth.ts
import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/dbConn';

export const authRouter = Router();

export interface UserRecord {
  user_id: number;
  email: string;
  firebase_id: string;
  first_name: string;
  last_name: string;
  role: 'user' | 'admin';
}

/**
 * Shared helper to find a user by their Firebase UID, or auto-provision
 * a record in MySQL if they exist in Firebase but have no database entry.
 */
export async function getOrCreateUser(
  firebaseId: string,
  email?: string | null,
  firstNameInput?: string | null,
  lastNameInput?: string | null
): Promise<UserRecord> {
  // 1. Check if user already exists
  const [rows]: any = await pool.query(
    'SELECT user_id, email, firebase_id, first_name, last_name, role FROM users WHERE firebase_id = ?',
    [firebaseId]
  );

  if (rows.length > 0) {
    return rows[0];
  }

  // 2. User exists in Firebase but not in MySQL: Auto-provision
  const resolvedEmail = email || `${firebaseId}@auth.local`;
  const resolvedFirstName = firstNameInput?.trim() || 'Gamer';
  const resolvedLastName = lastNameInput?.trim() || 'User';

  const [result]: any = await pool.query(
    `INSERT INTO users (firebase_id, email, first_name, last_name, role)
     VALUES (?, ?, ?, ?, 'user')
     ON DUPLICATE KEY UPDATE last_login = CURRENT_TIMESTAMP`,
    [firebaseId, resolvedEmail, resolvedFirstName, resolvedLastName]
  );

  return {
    user_id: result.insertId,
    email: resolvedEmail,
    firebase_id: firebaseId,
    first_name: resolvedFirstName,
    last_name: resolvedLastName,
    role: 'user',
  };
}

/**
 * GET /api/auth/role
 * Returns the current authenticated user's role ('user' | 'admin'),
 * auto-provisioning the MySQL row if absent.
 */
authRouter.get('/role', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const firebaseId = req.user?.uid;
  if (!firebaseId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const user = await getOrCreateUser(firebaseId, req.user?.email);
    res.json({ role: user.role });
  } catch (error) {
    console.error('Fetch role error:', error);
    res.status(500).json({ error: 'Failed to retrieve user permissions' });
  }
});

/**
 * POST /api/auth/sync
 * Synchronizes user profile with explicit first and last names.
 */
authRouter.post('/sync', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const firebaseId = req.user?.uid;
  const email = req.user?.email;

  if (!firebaseId || !email) {
    res.status(400).json({ error: 'Missing user identity from token' });
    return;
  }

  try {
    const { first_name, last_name } = req.body;

    const [rows]: any = await pool.query(
      'SELECT user_id, email, firebase_id, first_name, last_name, role FROM users WHERE firebase_id = ?',
      [firebaseId]
    );

    if (rows.length > 0) {
      if (first_name || last_name) {
        await pool.query(
          `UPDATE users 
           SET first_name = COALESCE(?, first_name), 
               last_name = COALESCE(?, last_name) 
           WHERE firebase_id = ?`,
          [first_name?.trim() || null, last_name?.trim() || null, firebaseId]
        );
      }
      res.json({
        status: 'existing',
        user: {
          ...rows[0],
          first_name: first_name?.trim() || rows[0].first_name,
          last_name: last_name?.trim() || rows[0].last_name,
        },
      });
      return;
    }

    const firstName = first_name?.trim() || 'Gamer';
    const lastName = last_name?.trim() || 'User';

    const [result]: any = await pool.query(
      `INSERT INTO users (firebase_id, email, first_name, last_name, role)
       VALUES (?, ?, ?, ?, 'user')`,
      [firebaseId, email, firstName, lastName]
    );

    res.status(201).json({
      status: 'created',
      user: {
        user_id: result.insertId,
        email,
        firebase_id: firebaseId,
        first_name: firstName,
        last_name: lastName,
        role: 'user',
      },
    });
  } catch (error: any) {
    console.error('User sync error:', error);
    res.status(500).json({ error: 'Failed to synchronize user profile' });
  }
});

/**
 * DELETE /api/auth/me
 * Deletes the authenticated user's MySQL record (cascades to preferences & library)
 */
authRouter.delete('/me', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const firebaseId = req.user?.uid;

  if (!firebaseId) {
    res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    return;
  }

  try {
    const [userRows]: any = await pool.query(
      'SELECT user_id, email FROM users WHERE firebase_id = ?',
      [firebaseId]
    );

    if (userRows.length === 0) {
      res.status(404).json({ error: 'User record not found in database' });
      return;
    }

    const userId = userRows[0].user_id;
    await pool.query('DELETE FROM users WHERE user_id = ?', [userId]);

    res.status(200).json({
      status: 'success',
      message: 'User account and all associated library data successfully deleted',
      deleted_user_id: userId,
    });
  } catch (error: any) {
    console.error('User deletion error:', error);
    res.status(500).json({ error: 'Failed to delete user profile from database' });
  }
});
