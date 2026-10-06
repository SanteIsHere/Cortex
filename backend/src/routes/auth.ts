import { Router, Response } from 'express';
import { authenticateUser, AuthenticatedRequest } from '../middleware/auth';
import pool from '../config/db';


export const authRouter = Router();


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
