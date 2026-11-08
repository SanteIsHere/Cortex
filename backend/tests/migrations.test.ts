import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  checksum, detectBaseline, loadMigrations, missingColumns, planMigrations, schemaShape, splitStatements,
} from '../src/database/migrations';

const dir = resolve(__dirname, '../database');
const onDisk = () => loadMigrations(readdirSync(resolve(dir, 'migrations')).filter((n) => n.endsWith('.sql'))
  .map((name) => ({ name, sql: readFileSync(resolve(dir, 'migrations', name), 'utf8') })));

test('the migrations on disk rebuild exactly the tables, columns and named indexes in schema.sql', () => {
  const fromMigrations = schemaShape(...onDisk().map((file) => file.sql));
  const fromSchema = schemaShape(readFileSync(resolve(dir, 'schema.sql'), 'utf8'));
  const flat = (shape: ReturnType<typeof schemaShape>) =>
    [...shape.columns].flatMap(([table, columns]) => [...columns].map((column) => `${table}.${column}`)).sort();
  assert.deepEqual(flat(fromMigrations), flat(fromSchema),
    'schema.sql and migrations disagree: update schema.sql whenever you add a migration');
  assert.deepEqual([...fromMigrations.named].sort(), [...fromSchema.named].sort());
  assert.ok(fromSchema.columns.get('games')?.has('rawg_rating'));
});
test('migration files are numbered uniquely and named NNN_name.sql', () => {
  const files = onDisk();
  assert.ok(files.length >= 3);
  assert.deepEqual(files.map((file) => file.number), [...files.map((file) => file.number)].sort((a, b) => a - b));
  assert.throws(() => loadMigrations([{ name: '002_a.sql', sql: '' }, { name: '002_b.sql', sql: '' }]), /share number/);
  assert.throws(() => loadMigrations([{ name: 'add_column.sql', sql: '' }]), /must be named/);
});
test('statements split on semicolons outside quotes and comments', () => {
  assert.deepEqual(splitStatements(`
    -- a comment; with a semicolon
    CREATE TABLE t (a VARCHAR(10) DEFAULT 'x;y', b TEXT COMMENT "it's; fine");
    /* block; comment */ ALTER TABLE \`t;\` ADD COLUMN c INT;
    # hash comment;
    INSERT INTO t (a) VALUES ('O''Brien; Jr'), ('back\\\\slash;');
  `), [
    `CREATE TABLE t (a VARCHAR(10) DEFAULT 'x;y', b TEXT COMMENT "it's; fine")`,
    'ALTER TABLE `t;` ADD COLUMN c INT',
    `INSERT INTO t (a) VALUES ('O''Brien; Jr'), ('back\\\\slash;')`,
  ]);
  assert.deepEqual(splitStatements('-- only a comment\n'), []);
  assert.throws(() => splitStatements("SELECT 'unterminated"), /Unterminated/);
});
test('checksums ignore Windows line endings but catch real edits', () => {
  assert.equal(checksum('ALTER TABLE t\r\nADD COLUMN a INT;'), checksum('ALTER TABLE t\nADD COLUMN a INT;'));
  assert.notEqual(checksum('ADD COLUMN a INT;'), checksum('ADD COLUMN b INT;'));
});
test('plan reports pending, edited, missing and out-of-order migrations', () => {
  const files = loadMigrations([
    { name: '001_init.sql', sql: 'CREATE TABLE a (id INT);' },
    { name: '002_more.sql', sql: 'ALTER TABLE a ADD COLUMN b INT;' },
    { name: '003_last.sql', sql: 'ALTER TABLE a ADD COLUMN c INT;' },
  ]);
  const plan = planMigrations(files, [
    { version: '001_init.sql', checksum: 'not-the-same' },
    { version: '003_last.sql', checksum: files[2].checksum },
    { version: '000_deleted.sql', checksum: 'x' },
  ]);
  assert.deepEqual(plan.pending.map((f) => f.version), ['002_more.sql']);
  assert.deepEqual(plan.changed.map((f) => f.version), ['001_init.sql']);
  assert.deepEqual(plan.missingFiles, ['000_deleted.sql']);
  assert.deepEqual(plan.outOfOrder.map((f) => f.version), ['002_more.sql']);
  assert.deepEqual(planMigrations(files, []).pending.length, 3);
});
test('schema shape follows ALTER/DROP and missing columns are reported', () => {
  const shape = schemaShape(
    'CREATE TABLE a (id INT PRIMARY KEY, old INT, CONSTRAINT chk_a CHECK (id > 0), INDEX idx_a (id));',
    'ALTER TABLE a ADD COLUMN b DECIMAL(3, 2) NULL, ADD CONSTRAINT chk_b CHECK (b BETWEEN 0 AND 5), DROP COLUMN old;',
    'CREATE INDEX idx_b ON a (b);', 'CREATE TABLE gone (x INT);', 'DROP TABLE gone;');
  assert.deepEqual([...shape.columns.get('a')!].sort(), ['b', 'id']);
  assert.equal(shape.columns.has('gone'), false);
  assert.deepEqual([...shape.named].sort(), ['a.chk_a', 'a.chk_b', 'a.idx_a', 'a.idx_b']);
  assert.deepEqual(missingColumns(shape, [{ table: 'A', column: 'ID' }, { table: 'a', column: 'extra' }]), [{ table: 'a', column: 'b' }]);
});
test('baseline detection finds the last migration whose columns all exist (e.g. a database missing 002)', () => {
  const files = onDisk();
  const columnsUpTo = (n: number) => {
    const shape = schemaShape(...files.filter((f) => f.number <= n).map((f) => f.sql));
    return [...shape.columns].flatMap(([table, columns]) => [...columns].map((column) => ({ table, column })));
  };
  assert.equal(detectBaseline(files, columnsUpTo(3))?.version, '003_rawg_rating.sql');
  assert.equal(detectBaseline(files, columnsUpTo(1))?.version, '001_initial.sql');
  // Like chat_manual_test: has 003's rawg_rating but not 002's metacritic/website -> baseline stops at 001.
  const skipped002 = columnsUpTo(3).filter((row) => !(row.table === 'games' && ['metacritic', 'website'].includes(row.column)));
  assert.equal(detectBaseline(files, skipped002)?.version, '001_initial.sql');
  assert.equal(detectBaseline(files, []), null);
});
