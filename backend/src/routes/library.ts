import pool from '../config/dbConn';
import { authenticateUser } from '../middleware/auth';
import { users } from '../services/users';
import { libraryService } from '../services/libraryService';
import { getGameDetails } from '../services/rawgService';
import { createLibraryRouter } from './libraryRouter';

export const libraryRouter = createLibraryRouter(
  authenticateUser,
  users,
  libraryService(pool, getGameDetails)
);
