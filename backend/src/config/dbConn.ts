import 'dotenv/config';
import mysql from 'mysql2/promise';
import { databaseOptions } from '../database/config';
// Validation and certificate loading happen before any pool can be created.
export const pool = mysql.createPool(databaseOptions(process.env));
export default pool;
