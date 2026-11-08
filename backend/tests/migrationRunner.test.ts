import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadMigrations, MigrationFile, schemaShape } from '../src/database/migrations';
import { Db, runMigrationCommand } from '../src/database/migrationRunner';

const dir = resolve(__dirname, '../database/migrations');
const realFiles = () => loadMigrations(readdirSync(dir).filter((n) => n.endsWith('.sql')).map((name) => ({ name, sql: readFileSync(resolve(dir, name), 'utf8') })));

/** In-memory stand-in for TiDB: tracks the schema produced by executed DDL. */
function fakeDb(initialScripts: string[] = []) {
  const executed = [...initialScripts];
  const history: { version: string; checksum: string; method: string }[] = [];
  let historyTable = false;
  const shape = () => schemaShape(...executed);
  const db: Db = {
    async query(sql: string, values: unknown[] = []): Promise<[any, unknown]> {
      if (sql.includes('information_schema.TABLES')) {
        const table = String(values[0]);
        return [(table === 'schema_migrations' ? historyTable : shape().columns.has(table)) ? [{ 1: 1 }] : [], null];
      }
      if (sql.includes('information_schema.COLUMNS')) {
        return [[...shape().columns].flatMap(([t, cols]) => [...cols].map((c) => ({ t, c }))), null];
      }
      if (sql.includes('information_schema.STATISTICS')) {
        return [[...shape().named].filter((n) => !n.includes('.chk_')).map((n) => ({ t: n.split('.')[0], i: n.split('.')[1] })), null];
      }
      if (sql.startsWith('CREATE TABLE IF NOT EXISTS schema_migrations')) { historyTable = true; return [[], null]; }
      if (sql.startsWith('SELECT version, checksum FROM schema_migrations')) return [history.map(({ version, checksum }) => ({ version, checksum })), null];
      if (sql.startsWith('INSERT INTO schema_migrations')) {
        history.push({ version: String(values[0]), checksum: String(values[1]), method: String(values[2])}); return [[], null];
      }
      if (sql === 'SHOW WARNINGS') return [[], null];
      if (sql.includes('FAIL_HERE')) throw Object.assign(new Error('boom'), { code: 'ER_PARSE_ERROR', sqlMessage: 'syntax error' });
      // Real MySQL rejects re-adding an existing column; mimic that for ALTER ... ADD COLUMN.
      const add = /^ALTER TABLE\s+(\w+)\s+([\s\S]*)$/i.exec(sql);
      if (add) for (const m of add[2].matchAll(/ADD COLUMN\s+(\w+)/gi)) {
        if (shape().columns.get(add[1].toLowerCase())?.has(m[1].toLowerCase())) {
          throw Object.assign(new Error('dup'), { code: 'ER_DUP_FIELDNAME', sqlMessage: `Duplicate column name '${m[1]}'` });
        }
      }
      executed.push(sql + ';');
      return [[], null];
    },
  };
  return { db, history, shape };
}
function context(files: MigrationFile[]) {
  const out: string[] = [];
  return { out, ctx: { files, target: 'test_db on fake', log: (m: string) => out.push(m), warn: (m: string) => out.push(m), error: (m: string) => out.push(m) } };
}

test('a new database is built from the migrations and recorded; re-running is a no-op', async () => {
  const files = realFiles(), f = fakeDb(), c = context(files);
  assert.equal(await runMigrationCommand('up', [], f.db, c.ctx), 0);
  assert.deepEqual(f.history.map((h) => [h.version, h.method]), files.map((file) => [file.version, 'applied']));
  assert.ok(f.shape().columns.get('games')?.has('rawg_rating'));
  c.out.length = 0;
  assert.equal(await runMigrationCommand('up', [], f.db, c.ctx), 0);
  assert.match(c.out.join('\n'), /up to date/);
  assert.equal(await runMigrationCommand('status', [], f.db, c.ctx), 0);
});
test('an existing database without history must be baselined first, then nothing is re-run', async () => {
  const files = realFiles(), f = fakeDb(files.map((file) => file.sql)), c = context(files);
  assert.equal(await runMigrationCommand('up', [], f.db, c.ctx), 1);
  assert.match(c.out.join('\n'), /migrate:baseline/);
  assert.equal(await runMigrationCommand('baseline', [], f.db, c.ctx), 0);
  assert.deepEqual(f.history.map((h) => h.method), files.map(() => 'baseline'));
  assert.equal(await runMigrationCommand('up', [], f.db, c.ctx), 0);
  assert.equal(await runMigrationCommand('status', [], f.db, c.ctx), 0);
});
test('a database that skipped 002 (like chat_manual_test) is baselined at 001 and the gap is reported clearly', async () => {
  const [m1, m2, m3] = realFiles();
  const f = fakeDb([m1.sql, m3.sql]), c = context([m1, m2, m3]);
  assert.equal(await runMigrationCommand('baseline', [], f.db, c.ctx), 0);
  assert.deepEqual(f.history.map((h) => h.version), [m1.version]);
  c.out.length = 0;
  // 002 applies; 003 fails because rawg_rating already exists -> clear message, 003 not recorded.
  assert.equal(await runMigrationCommand('up', [], f.db, c.ctx), 1);
  assert.deepEqual(f.history.map((h) => h.version), [m1.version, m2.version]);
  assert.match(c.out.join('\n'), /Failed in 003_rawg_rating\.sql, statement 1 of 1/);
  assert.match(c.out.join('\n'), /Duplicate column name 'rawg_rating'/);
  // Once the database is confirmed complete, recording 003 by hand finishes the job.
  assert.equal(await runMigrationCommand('baseline', ['--through', '3'], f.db, c.ctx), 0);
  assert.equal(await runMigrationCommand('status', [], f.db, c.ctx), 0);
});
test('edited applied migrations, mid-file failures and unknown baselines are refused', async () => {
  const files = realFiles(), f = fakeDb(), c = context(files);
  await runMigrationCommand('up', [], f.db, c.ctx);
  const edited = files.map((file, i) => (i === 1 ? { ...file, checksum: 'edited' } : file));
  assert.equal(await runMigrationCommand('up', [], f.db, context(edited).ctx), 1);

  const broken = loadMigrations([...files.map((file) => ({ name: file.version, sql: file.sql })),
    { name: '009_broken.sql', sql: 'ALTER TABLE games ADD COLUMN ok_one INT;\nFAIL_HERE;' }]);
  const b = context(broken);
  assert.equal(await runMigrationCommand('up', [], f.db, b.ctx), 1);
  assert.match(b.out.join('\n'), /statement 2 of 2/);
  assert.match(b.out.join('\n'), /Statements 1-1 of 009_broken\.sql were already applied/);
  assert.equal(f.history.some((h) => h.version === '009_broken.sql'), false);

  assert.equal(await runMigrationCommand('baseline', ['--through', '42'], fakeDb().db, context(files).ctx), 1);
  assert.equal(await runMigrationCommand('baseline', [], fakeDb().db, context(files).ctx), 1);
  assert.equal(await runMigrationCommand('down', [], f.db, context(files).ctx), 1);
});
