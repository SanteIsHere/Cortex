import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

const migrationDirectory = resolve(__dirname, '../../database/migrations');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
export function migrationFiles() {
  return readdirSync(migrationDirectory).filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort()
    .map(name => { const sql = readFileSync(resolve(migrationDirectory, name), 'utf8'); return { name, sql, checksum: hash(sql) }; });
}
export function statements(sql: string): string[] {
  // These reviewed migrations contain no stored routines or semicolons in string literals.
  return sql.replace(/^\s*--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean);
}
export async function schemaSnapshot(connection: PoolConnection) {
  const [tables] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME, ENGINE, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'schema_migrations' ORDER BY TABLE_NAME");
  const [columns] = await connection.query<RowDataPacket[]>(`SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA, CHARACTER_SET_NAME, COLLATION_NAME
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'schema_migrations' ORDER BY TABLE_NAME, ORDINAL_POSITION`);
  const [indexes] = await connection.query<RowDataPacket[]>(`SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
    FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'schema_migrations' ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`);
  const [constraints] = await connection.query<RowDataPacket[]>(`SELECT tc.TABLE_NAME, tc.CONSTRAINT_NAME, tc.CONSTRAINT_TYPE, kcu.COLUMN_NAME, kcu.ORDINAL_POSITION, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE
    FROM information_schema.TABLE_CONSTRAINTS tc LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu
    ON tc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA AND tc.TABLE_NAME = kcu.TABLE_NAME AND tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
    LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON tc.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA AND tc.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND tc.TABLE_NAME = rc.TABLE_NAME
    WHERE tc.CONSTRAINT_SCHEMA = DATABASE() AND tc.TABLE_NAME <> 'schema_migrations'
    ORDER BY tc.TABLE_NAME, tc.CONSTRAINT_NAME, kcu.ORDINAL_POSITION`);
  const [checks] = await connection.query<RowDataPacket[]>(`SELECT CONSTRAINT_NAME, CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() ORDER BY CONSTRAINT_NAME`);
  const snapshot = JSON.stringify({ tables, columns, indexes, constraints, checks });
  return { snapshot, fingerprint: hash(snapshot) };
}
export async function validateMigrationServer(connection: PoolConnection) {
  const [rows] = await connection.query<RowDataPacket[]>('SELECT VERSION() AS version');
  const [engines] = await connection.query<RowDataPacket[]>("SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'");
  const [defaults] = await connection.query<RowDataPacket[]>('SELECT @@default_storage_engine AS engine');
  if (String(defaults[0].engine).toLowerCase() !== 'innodb' || engines.some(row => String(row.ENGINE).toLowerCase() !== 'innodb')) {
    throw new Error('Transactional database operations require InnoDB; no automatic engine conversion is performed.');
  }
  const version = String(rows[0].version);
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!parts || /mariadb/i.test(version) || Number(parts[1]) < 8 ||
      (Number(parts[1]) === 8 && Number(parts[2]) === 0 && Number(parts[3]) < 16)) {
    throw new Error('Migrations require MySQL 8.0.16 or newer with enforced CHECK constraints.');
  }
}
async function baselineUnlocked(connection: PoolConnection, reviewedFingerprint: string) {
  await validateMigrationServer(connection);
  const { fingerprint } = await schemaSnapshot(connection);
  if (reviewedFingerprint !== fingerprint) throw new Error('Schema fingerprint differs from the reviewed schema; baseline refused.');
  const [ledger] = await connection.query<RowDataPacket[]>('SELECT name FROM schema_migrations');
  if (ledger.length) throw new Error('Only an empty migration ledger may be baselined.');
  const initial = migrationFiles()[0];
  // Reject missing/extra tables or columns; constraints/types/defaults must also be reviewed in the snapshot.
  const expected = [...initial.sql.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)];
  const [actual] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'schema_migrations'");
  const actualNames = actual.map(row => `${row.TABLE_NAME}.${row.COLUMN_NAME}`).sort();
  const expectedNames = expected.flatMap(match => [...match[2].matchAll(/^    (\w+) (?:INT|VARCHAR|ENUM|BOOLEAN|TIMESTAMP|TEXT|DATE|TINYINT)\b/gm)].map(column => `${match[1]}.${column[1]}`)).sort();
  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) throw new Error('Existing schema does not match baseline columns. Review drift before proceeding.');
  await connection.execute("INSERT INTO schema_migrations (name, checksum, state) VALUES (?, ?, 'applied')", [initial.name, initial.checksum]);
}
export async function baseline(connection: PoolConnection, reviewedFingerprint: string) {
  const [lock] = await connection.query<RowDataPacket[]>("SELECT GET_LOCK(CONCAT('cortex-', LEFT(SHA2(DATABASE(), 256), 40)), 10) AS acquired");
  if (lock[0].acquired !== 1) throw new Error('Could not acquire baseline lock.');
  try { await baselineUnlocked(connection, reviewedFingerprint); }
  finally { await connection.query("SELECT RELEASE_LOCK(CONCAT('cortex-', LEFT(SHA2(DATABASE(), 256), 40)))"); }
}
export async function initializeLedger(connection: PoolConnection) {
  await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL,
    state ENUM('applying', 'applied') NOT NULL, applied_at TIMESTAMP NULL DEFAULT NULL
  )`);
}
export async function migrate(connection: PoolConnection) {
  await validateMigrationServer(connection);
  const [lock] = await connection.query<RowDataPacket[]>("SELECT GET_LOCK(CONCAT('cortex-', LEFT(SHA2(DATABASE(), 256), 40)), 10) AS acquired");
  if (lock[0].acquired !== 1) throw new Error('Could not acquire migration lock.');
  try {
    await initializeLedger(connection);
    const [rows] = await connection.query<RowDataPacket[]>('SELECT name, checksum, state FROM schema_migrations');
    const files = migrationFiles();
    for (const row of rows) {
      const file = files.find(item => item.name === row.name);
      if (!file || file.checksum !== row.checksum || row.state !== 'applied') throw new Error('Migration ledger is changed or incomplete; manual review required.');
    }
    if (!rows.length) {
      const [tables] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'schema_migrations'");
      if (tables.length) throw new Error('Existing database requires reviewed baseline adoption, not fresh-install migration.');
    }
    for (const file of files) {
      if (rows.some(row => row.name === file.name)) continue;
      await connection.execute("INSERT INTO schema_migrations (name, checksum, state) VALUES (?, ?, 'applying')", [file.name, file.checksum]);
      for (const sql of statements(file.sql)) await connection.query(sql);
      await connection.execute("UPDATE schema_migrations SET state = 'applied', applied_at = CURRENT_TIMESTAMP WHERE name = ?", [file.name]);
    }
  } finally { await connection.query("SELECT RELEASE_LOCK(CONCAT('cortex-', LEFT(SHA2(DATABASE(), 256), 40)))"); }
}
