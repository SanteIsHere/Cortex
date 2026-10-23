import type { Response } from 'express';
import { DatabaseError } from './errors';
export function databaseFailure(res: Response, error: unknown): void {
  if (error instanceof DatabaseError) {
    res.status(error.status).json({ error: error.message, code: error.code });
  } else {
    // Driver errors may contain SQL values and deployment details; never return/log them verbatim.
    res.status(500).json({ error: 'Database operation failed.', code: 'DATABASE_FAILURE' });
  }
}
