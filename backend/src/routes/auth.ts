import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/dbConn';


export const authRouter = Router();

/**
 * GET /api/auth/role
 * Returns the current authenticated user's role ('user' | 'admin') from MySQL
 */
authRouter.get('/role', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const firebaseId = req.user?.uid;
  if (!firebaseId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const [rows]: any = await pool.query(
      'SELECT role FROM users WHERE firebase_id = ?',
      [firebaseId]
    );

    if (rows.length === 0) {
      res.status(404).json({ error: 'User not found in database' });
      return;
    }

    res.json({ role: rows[0].role });
  } catch (error) {
    console.error('Fetch role error:', error);
    res.status(500).json({ error: 'Failed to retrieve user permissions' });
  }
});

/** Define the POST method for user authentication, via the '/sync' endpoint */
authRouter.post('/sync', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {

  // Get user's firebase ID and email from request object
  const firebaseId = req.user?.uid;
  const email = req.user?.email;

  // Handle missing credentials
  if (!firebaseId || !email) {
    res.status(400).json({ error: 'Missing user identity from token' });
    return;
  }

  try {
    // Check if user already exists
    const [rows]: any = await pool.query(
      'SELECT user_id, email, firebase_id, first_name, last_name, role FROM users WHERE firebase_id = ?',
      [firebaseId]
    );

    if (rows.length > 0) {
      // Indicate the user exists and return the matching user from table
      res.json({ status: 'existing', user: rows[0] });
      return;
    }

    // Insert new user into users table (fallback first/last name from email prefix if omitted)
    const firstName = req.body.first_name || email.split('@')[0];
    const lastName = req.body.last_name || 'User';

    const [result]: any = await pool.query(
      `INSERT INTO users (firebase_id, email, first_name, last_name, role)
       VALUES (?, ?, ?, ?, 'user')`,
      [firebaseId, email, firstName, lastName]
    );

    // Indicate successful creation of user and return user info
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
 * Deletes the authenticated user's MySQL record (cascading to library, preferences, and recommendations)
 */
authRouter.delete('/me', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const firebaseId = req.user?.uid;

  if (!firebaseId) {
    res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    return;
  }

  try {
    // 1. Verify user exists
    const [userRows]: any = await pool.query(
      'SELECT user_id, email FROM users WHERE firebase_id = ?',
      [firebaseId]
    );

    if (userRows.length === 0) {
      res.status(404).json({ error: 'User record not found in database' });
      return;
    }

    const userId = userRows[0].user_id;

    // 2. Delete the user row (ON DELETE CASCADE cleans up dependent tables)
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
