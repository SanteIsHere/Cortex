/**
 * Initialize a connection with the SQL database
 */
import 'dotenv/config';
import mysql from 'mysql2/promise';

/** Initialize the SQL connection - if environment vars not set, fallback to defaults */
export const pool = mysql.createPool({
  host: process.env.DATABASE_HOST,
  port: Number(process.env.DATABASE_PORT) || 3306,
  user: process.env.DATABASE_USER || 'root',
  password: process.env.DATABASE_PASSWORD || '',
  database: process.env.DATABASE_NAME || 'videogame_rec_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: {
      rejectUnauthorized: false, // <-- REQUIRED for remote Cloud SQL connections
    },
});

// Export the pool object
export default pool;
