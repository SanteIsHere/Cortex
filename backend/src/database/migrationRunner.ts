// Commands behind scripts/migrate.ts. The database connection and migration files are passed in,
// so the logic can be tested without a live database.
import type { RowDataPacket } from 'mysql2/promise';
import {
  AppliedMigration, ColumnRow, detectBaseline, MigrationFile, missingColumns,
  planMigrations, schemaShape, splitStatements,
} from './migrations';

/** The subset of a mysql2 connection the runner uses. */
export interface Db { query<T = any>(sql: string, values?: unknown[]): Promise<[T, unknown]> }
export interface Context {
  files: MigrationFile[];
  /** e.g. "cortex_db on gateway01.tidbcloud.com" */
  target: string;
  log: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

async function tableExists(db: Db, table: string): Promise<boolean> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table]);
  return rows.length > 0;
}

async function ensureHistoryTable(db: Db) {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(255) NOT NULL PRIMARY KEY,
    checksum CHAR(64) NOT NULL,
    method ENUM('applied', 'baseline') NOT NULL DEFAULT 'applied',
    applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  )`);
}

async function appliedMigrations(db: Db): Promise<AppliedMigration[]> {
  if (!(await tableExists(db, 'schema_migrations'))) return [];
  const [rows] = await db.query<RowDataPacket[]>('SELECT version, checksum FROM schema_migrations ORDER BY version');
  return rows.map((row) => ({ version: String(row.version), checksum: String(row.checksum) }));
}

async function databaseColumns(db: Db): Promise<ColumnRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
  return rows.map((row) => ({ table: String(row.t), column: String(row.c) }));
}

async function databaseIndexes(db: Db): Promise<Set<string>> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT DISTINCT TABLE_NAME AS t, INDEX_NAME AS i FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()');
  return new Set(rows.map((row) => `${String(row.t).toLowerCase()}.${String(row.i).toLowerCase()}`));
}

/** Named indexes the migrations create that the database lacks (CHECK constraints are not visible on TiDB, so skipped). */
async function missingIndexes(db: Db, files: MigrationFile[]): Promise<string[]> {
  const indexes = await databaseIndexes(db);
  return [...schemaShape(...files.map((file) => file.sql)).named]
    .filter((name) => !name.split('.')[1].startsWith('chk_') && !indexes.has(name)).sort();
}

async function status(db: Db, { files, target: describeTarget, log, warn, error }: Context) {
  const applied = await appliedMigrations(db);
  const plan = planMigrations(files, applied);
  log(`Database: ${describeTarget}`);
  if (!applied.length && (await tableExists(db, 'users'))) {
    log('No migration history, but tables already exist. Run `npm run migrate:baseline` once to record what is applied.');
  }
  for (const file of files) {
    const mark = plan.pending.includes(file) ? 'pending' : plan.changed.includes(file) ? 'CHANGED since applied' : 'applied';
    log(`  ${mark.padEnd(22)} ${file.version}`);
  }
  for (const version of plan.missingFiles) log(`  applied, file missing  ${version}`);
  for (const file of plan.outOfOrder) log(`  warning: ${file.version} is pending but a later migration is already applied`);
  const appliedFiles = files.filter((file) => !plan.pending.includes(file));
  if (appliedFiles.length) {
    const columns = missingColumns(schemaShape(...appliedFiles.map((file) => file.sql)), await databaseColumns(db));
    const indexes = await missingIndexes(db, appliedFiles);
    if (columns.length || indexes.length) {
      log('\nThe database is missing things that applied migrations should have created:');
      for (const row of columns) log(`  column ${row.table}.${row.column}`);
      for (const name of indexes) log(`  index  ${name}`);
      return 1;
    }
  }
  log(plan.pending.length ? `\n${plan.pending.length} pending. Run \`npm run migrate\`.` : '\nUp to date.');
  return 0;
}

async function up(db: Db, { files, target: describeTarget, log, warn, error }: Context) {
  const applied = await appliedMigrations(db);
  if (!applied.length && (await tableExists(db, 'users'))) {
    error('This database already has tables but no migration history.');
    error('Run `npm run migrate:baseline` first so existing migrations are not re-run.');
    return 1;
  }
  const plan = planMigrations(files, applied);
  if (plan.changed.length) {
    error('These applied migrations were edited afterwards. Never edit an applied migration; add a new one instead:');
    for (const file of plan.changed) error(`  ${file.version}`);
    return 1;
  }
  for (const file of plan.outOfOrder) warn(`Warning: applying ${file.version} after newer migrations.`);
  if (!plan.pending.length) { log(`${describeTarget} is up to date.`); return 0; }

  log(`Applying ${plan.pending.length} migration(s) to ${describeTarget}`);
  await ensureHistoryTable(db);
  for (const file of plan.pending) {
    const statements = splitStatements(file.sql);
    for (let i = 0; i < statements.length; i++) {
      try {
        await db.query(statements[i]);
        // Surface warnings such as TiDB's "tidb_enable_check_constraint is off" (CHECK not enforced).
        const [warnings] = await db.query<RowDataPacket[]>('SHOW WARNINGS');
        for (const warning of warnings) warn(`  note (${file.version} #${i + 1}): ${warning.Message}`);
      } catch (failure: any) {
        error(`\nFailed in ${file.version}, statement ${i + 1} of ${statements.length}:`);
        error(`  ${statements[i].split('\n')[0].slice(0, 120)}...`);
        error(`  ${failure?.code ?? ''} ${failure?.sqlMessage ?? failure?.message ?? failure}`);
        if (i > 0) {
          error(`Statements 1-${i} of ${file.version} were already applied and cannot be rolled back.`);
          error('Fix the database or the migration, then record it with `npm run migrate:baseline -- --through ' +
            String(file.number).padStart(3, '0') + '` if it is now fully applied.');
        }
        error(`${file.version} was not recorded as applied.`);
        return 1;
      }
    }
    await db.query('INSERT INTO schema_migrations (version, checksum, method) VALUES (?, ?, ?)', [file.version, file.checksum, 'applied']);
    log(`  applied ${file.version}`);
  }
  log('Done.');
  return 0;
}

async function baseline(db: Db, args: string[], { files, target: describeTarget, log, warn, error }: Context) {
  const applied = new Set((await appliedMigrations(db)).map((row) => row.version));
  const columns = await databaseColumns(db);
  const throughArg = args[args.indexOf('--through') + 1];
  let through: MigrationFile | null;
  if (args.includes('--through')) {
    through = files.find((file) => file.number === Number(throughArg)) ?? null;
    if (!through) { error(`No migration numbered ${throughArg}.`); return 1; }
    const missing = missingColumns(schemaShape(...files.filter((f) => f.number <= through!.number).map((f) => f.sql)), columns);
    if (missing.length) {
      error(`The database does not match migrations up to ${through.version}. Missing:`);
      for (const row of missing) error(`  ${row.table}.${row.column}`);
      return 1;
    }
  } else {
    through = detectBaseline(files, columns);
    if (!through) { error('The database does not contain the tables from the first migration; nothing to baseline.'); return 1; }
  }
  const include = files.filter((file) => file.number <= through!.number);
  const indexes = await missingIndexes(db, include);
  if (indexes.length) {
    warn('Note: these indexes from the baselined migrations are missing; queries work but may be slower:');
    for (const name of indexes) warn(`  ${name}`);
  }
  await ensureHistoryTable(db);
  for (const file of include.filter((f) => !applied.has(f.version))) {
    await db.query('INSERT INTO schema_migrations (version, checksum, method) VALUES (?, ?, ?)', [file.version, file.checksum, 'baseline']);
    log(`  recorded ${file.version}`);
  }
  const remaining = files.filter((file) => file.number > through!.number);
  log(`${describeTarget}: baseline through ${through.version}.` +
    (remaining.length ? ` ${remaining.length} migration(s) still pending; run \`npm run migrate\`.` : ''));
  return 0;
}

export async function runMigrationCommand(command: string, args: string[], db: Db, context: Context): Promise<number> {
  if (command === 'up') return up(db, context);
  if (command === 'status') return status(db, context);
  if (command === 'baseline') return baseline(db, args, context);
  context.error(`Unknown command "${command}". Use up, status or baseline.`);
  return 1;
}
