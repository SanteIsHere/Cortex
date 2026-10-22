import 'dotenv/config';
import mysql from 'mysql2/promise';
import { databaseOptions } from './config';
import { baseline, initializeLedger, migrate, schemaSnapshot, validateMigrationServer } from './migrations';

async function main() {
  const options = databaseOptions(process.env);
  const command = process.argv[2];
  if (!['inspect', 'apply', 'baseline'].includes(command)) throw new Error('Use inspect, apply, or baseline.');
  if (process.env.DATABASE_MIGRATION_EXPECTED_NAME !== options.database) throw new Error('Explicit expected database name is required.');
  if (command !== 'inspect' && process.env.DATABASE_MIGRATION_APPROVED !== 'true') throw new Error('Migration execution requires separate explicit approval.');
  const pool = mysql.createPool(options);
  const connection = await pool.getConnection();
  try {
    if (command === 'inspect') console.log(await schemaSnapshot(connection));
    else if (command === 'baseline') {
      await validateMigrationServer(connection);
      await initializeLedger(connection);
      await baseline(connection, process.env.DATABASE_BASELINE_REVIEWED_SHA256 || '');
    } else await migrate(connection);
  } finally { connection.release(); await pool.end(); }
}
main().catch(() => { console.error('Migration stopped. Check configuration, reviewed schema fingerprint and migration ledger; driver details withheld.'); process.exitCode = 1; });
