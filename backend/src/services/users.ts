import pool from '../config/dbConn';
import { userService } from './userService';
export const users = userService(pool);
