/**
 * Initialize a connection with the SQL database
 */
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';

const caPath = process.env.DATABASE_CA_PATH;
if (!caPath) throw new Error('DATABASE_CA_PATH is required for verified database TLS.');
let ca: Buffer;
try {
  ca = readFileSync(caPath);
  if (!ca.length) throw new Error();
} catch {
  throw new Error('Database TLS CA file could not be loaded.');
}

/** Initialize the SQL connection - if environment vars not set, fallback to defaults */
export const pool = mysql.createPool({
  host: process.env.DATABASE_HOST,
  port: Number(process.env.DATABASE_PORT) || 3306,
  user: process.env.DATABASE_USER || 'root',
  password: process.env.DATABASE_PASSWORD || '',
  database: process.env.DATABASE_NAME || 'cortex_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: {
    ca,
    rejectUnauthorized: true,
    verifyIdentity: true,
  },
});

// Export the pool object
export default pool;
