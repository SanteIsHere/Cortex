/**
 * Database migration runner. Uses the same .env settings (and TLS CA) as the server.
 *
 *   npm run migrate            Apply pending migrations in order.
 *   npm run migrate:status     Show applied/pending migrations and any columns missing
 *                              compared with the migrations on disk.
 *   npm run migrate:baseline   For a database created before this runner existed: detect
 *                              which migrations it already has and record them as applied.
 *                              Add `-- --through 003` to choose the cut-off yourself.
 *
 * Applied migrations are recorded in the schema_migrations table. TiDB/MySQL cannot roll
 * back schema changes, so each migration runs one statement at a time and the runner stops
 * at the first failure, reporting exactly which statement failed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pool from '../src/config/dbConn';
import { loadMigrations } from '../src/database/migrations';
import { runMigrationCommand } from '../src/database/migrationRunner';

const MIGRATIONS_DIR = resolve(__dirname, '../database/migrations');

async function main() {
  const [command = 'status', ...args] = process.argv.slice(2);
  const names = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql'));
  const files = loadMigrations(names.map((name) => ({ name, sql: readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8') })));
  const db = await pool.getConnection();
  try {
    return await runMigrationCommand(command, args, db, {
      files,
      target: `${process.env.DATABASE_NAME || 'cortex_db'} on ${process.env.DATABASE_HOST || 'localhost'}`,
      log: console.log, warn: console.warn, error: console.error,
    });
  } finally {
    db.release();
    await pool.end();
  }
}

main().then((code) => { process.exitCode = code; }, (error) => {
  console.error('Migration runner failed:', error?.code ?? '', error?.sqlMessage ?? error?.message ?? error);
  process.exitCode = 1;
});
