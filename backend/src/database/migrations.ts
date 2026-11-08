// Pure helpers for the migration runner (scripts/migrate.ts). No database or filesystem
// access here, so everything can be unit tested.
import { createHash } from 'node:crypto';

export interface MigrationFile {
  /** File name, e.g. "002_game_metadata.sql". Recorded as schema_migrations.version. */
  version: string;
  number: number;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  version: string;
  checksum: string;
}

const FILE_PATTERN = /^(\d{3,})_[a-z0-9_]+\.sql$/;

/** Line endings are normalized so a checkout on Windows doesn't look like an edited migration. */
export function checksum(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

/** Orders migration files by number and rejects bad names or duplicate numbers. */
export function loadMigrations(files: { name: string; sql: string }[]): MigrationFile[] {
  const migrations: MigrationFile[] = [];
  const seen = new Map<number, string>();
  for (const file of files) {
    const match = FILE_PATTERN.exec(file.name);
    if (!match) throw new Error(`Migration file "${file.name}" must be named NNN_lowercase_name.sql`);
    const number = Number(match[1]);
    if (seen.has(number)) throw new Error(`Migrations "${seen.get(number)}" and "${file.name}" share number ${match[1]}`);
    seen.set(number, file.name);
    migrations.push({ version: file.name, number, sql: file.sql, checksum: checksum(file.sql) });
  }
  return migrations.sort((a, b) => a.number - b.number);
}

/**
 * Splits a migration into single statements. Semicolons inside quotes, backticks and
 * comments are ignored. Comment-only fragments are dropped.
 */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let quote: "'" | '"' | '`' | null = null;
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i], next = sql[i + 1];
    if (quote) {
      current += char;
      if (char === '\\' && quote !== '`' && i + 1 < sql.length) { current += next; i++; continue; }
      if (char === quote) {
        if (next === quote) { current += next; i++; } // doubled quote escape
        else quote = null;
      }
      continue;
    }
    if (char === '-' && next === '-' && (i + 2 >= sql.length || /\s/.test(sql[i + 2]))) {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end - 1;
      continue;
    }
    if (char === '#') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end - 1;
      continue;
    }
    if (char === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) throw new Error('Unterminated /* comment in migration');
      i = end + 1;
      current += ' ';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; current += char; continue; }
    if (char === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (quote) throw new Error('Unterminated quoted string in migration');
  if (current.trim()) statements.push(current.trim());
  return statements;
}

export interface MigrationPlan {
  pending: MigrationFile[];
  /** Applied migrations whose file content changed since they ran. */
  changed: MigrationFile[];
  /** Recorded as applied but no longer present on disk. */
  missingFiles: string[];
  /** Pending migrations numbered below the newest applied one (out of order). */
  outOfOrder: MigrationFile[];
}

export function planMigrations(files: MigrationFile[], applied: AppliedMigration[]): MigrationPlan {
  const appliedByVersion = new Map(applied.map((row) => [row.version, row]));
  const pending = files.filter((file) => !appliedByVersion.has(file.version));
  const changed = files.filter((file) => {
    const row = appliedByVersion.get(file.version);
    return row !== undefined && row.checksum !== file.checksum;
  });
  const known = new Set(files.map((file) => file.version));
  const missingFiles = applied.map((row) => row.version).filter((version) => !known.has(version));
  const newestApplied = Math.max(0, ...files.filter((file) => appliedByVersion.has(file.version)).map((file) => file.number));
  const outOfOrder = pending.filter((file) => file.number < newestApplied);
  return { pending, changed, missingFiles, outOfOrder };
}

export interface SchemaShape {
  /** table -> column names */
  columns: Map<string, Set<string>>;
  /** Named indexes and constraints, as "table.name". */
  named: Set<string>;
}

const NON_COLUMN = new Set(['PRIMARY', 'CONSTRAINT', 'INDEX', 'UNIQUE', 'KEY', 'FOREIGN', 'CHECK', 'FULLTEXT', 'SPATIAL']);

function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, '').replace(/#[^\n]*/g, '');
}

/** Body of a CREATE TABLE (...) split on top-level commas. */
function tableDefinitions(body: string): string[] {
  const parts: string[] = [];
  let depth = 0, current = '';
  for (const char of body) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (char === ',' && depth === 0) { parts.push(current.trim()); current = ''; continue; }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Tables, columns and named indexes/constraints produced by a sequence of SQL scripts
 * (CREATE TABLE, ALTER TABLE ... ADD/DROP COLUMN/INDEX/CONSTRAINT, CREATE INDEX, DROP TABLE).
 * Enough to compare migrations against schema.sql and a live database; not a SQL parser.
 */
export function schemaShape(...scripts: string[]): SchemaShape {
  const columns = new Map<string, Set<string>>();
  const named = new Set<string>();
  const unquote = (name: string) => name.replace(/`/g, '').toLowerCase();
  for (const statement of scripts.flatMap((sql) => splitStatements(stripComments(sql)))) {
    const create = /^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(`?\w+`?)\s*\(([\s\S]*)\)[^)]*$/i.exec(statement);
    if (create) {
      const table = unquote(create[1]);
      const tableColumns = columns.get(table) ?? new Set<string>();
      for (const definition of tableDefinitions(create[2])) {
        const word = /^(`?\w+`?)/.exec(definition)?.[1] ?? '';
        if (!NON_COLUMN.has(word.toUpperCase())) { tableColumns.add(unquote(word)); continue; }
        const name = /^(?:CONSTRAINT|(?:UNIQUE\s+)?(?:INDEX|KEY)|UNIQUE)\s+(`?\w+`?)\s*(?:\(|CHECK|UNIQUE|FOREIGN|PRIMARY)/i.exec(definition);
        if (name) named.add(`${table}.${unquote(name[1])}`);
      }
      columns.set(table, tableColumns);
      continue;
    }
    const createIndex = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(`?\w+`?)\s+ON\s+(`?\w+`?)/i.exec(statement);
    if (createIndex) { named.add(`${unquote(createIndex[2])}.${unquote(createIndex[1])}`); continue; }
    const drop = /^DROP TABLE\s+(?:IF EXISTS\s+)?(`?\w+`?)/i.exec(statement);
    if (drop) {
      const table = unquote(drop[1]);
      columns.delete(table);
      for (const name of [...named]) if (name.startsWith(`${table}.`)) named.delete(name);
      continue;
    }
    const alter = /^ALTER TABLE\s+(`?\w+`?)\s+([\s\S]*)$/i.exec(statement);
    if (alter) {
      const table = unquote(alter[1]);
      const tableColumns = columns.get(table) ?? new Set<string>();
      for (const clause of tableDefinitions(alter[2])) {
        let match;
        if ((match = /^ADD\s+(?:COLUMN\s+)?(`?\w+`?)\s/i.exec(clause)) && !NON_COLUMN.has(match[1].toUpperCase())) {
          tableColumns.add(unquote(match[1]));
        } else if ((match = /^DROP\s+(?:COLUMN\s+)?(`?\w+`?)$/i.exec(clause)) && !NON_COLUMN.has(match[1].toUpperCase())) {
          tableColumns.delete(unquote(match[1]));
        } else if ((match = /^ADD\s+(?:CONSTRAINT|(?:UNIQUE\s+)?(?:INDEX|KEY))\s+(`?\w+`?)/i.exec(clause))) {
          named.add(`${table}.${unquote(match[1])}`);
        } else if ((match = /^DROP\s+(?:CONSTRAINT|INDEX|KEY|CHECK)\s+(`?\w+`?)/i.exec(clause))) {
          named.delete(`${table}.${unquote(match[1])}`);
        }
      }
      columns.set(table, tableColumns);
    }
  }
  return { columns, named };
}

export interface ColumnRow { table: string; column: string }

/** Columns the expected schema has but the database lacks (extra database columns are ignored). */
export function missingColumns(expected: SchemaShape, actual: ColumnRow[]): ColumnRow[] {
  const present = new Set(actual.map((row) => `${row.table.toLowerCase()}.${row.column.toLowerCase()}`));
  const missing: ColumnRow[] = [];
  for (const [table, tableColumns] of expected.columns) {
    for (const column of tableColumns) if (!present.has(`${table}.${column}`)) missing.push({ table, column });
  }
  return missing.sort((a, b) => a.table.localeCompare(b.table) || a.column.localeCompare(b.column));
}

/**
 * For an existing database with no migration history: the highest migration whose
 * cumulative columns (001..N) all exist. Used by `migrate:baseline`.
 */
export function detectBaseline(files: MigrationFile[], actual: ColumnRow[]): MigrationFile | null {
  let baseline: MigrationFile | null = null;
  for (let i = 0; i < files.length; i++) {
    const shape = schemaShape(...files.slice(0, i + 1).map((file) => file.sql));
    if (missingColumns(shape, actual).length) break;
    baseline = files[i];
  }
  return baseline;
}
