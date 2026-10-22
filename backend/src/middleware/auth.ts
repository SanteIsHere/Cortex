import { Request, Response, NextFunction } from 'express';
import { auth } from '../config/firebase';
import { DecodedIdToken } from 'firebase-admin/auth';
import { users } from '../services/users';
import { databaseFailure } from '../database/http';
export interface AuthenticatedRequest extends Request { user?: DecodedIdToken; }
export async function authenticateUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ') || !header.slice(7)) {
    res.status(401).json({ error: 'Unauthorized: Missing or invalid token.' }); return;
  }
  try { req.user = await auth.verifyIdToken(header.slice(7)); }
  catch { res.status(401).json({ error: 'Unauthorized: Invalid or expired token.' }); return; }
  try { await users.checkActive(req.user.uid); next(); }
  catch (error) { databaseFailure(res, error); }
}
