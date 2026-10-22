import vm from 'node:vm';
import ts from 'typescript';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { databaseOptions } from '../src/database/config';
import { libraryInput, profileSchema, validate } from '../src/database/validation';
import { DatabaseError } from '../src/database/errors';
import { databaseFailure } from '../src/database/http';
import { prepareGame } from '../src/services/gameCache';
import { persistRecommendation } from '../src/services/recommendationPersistence';
import { transaction } from '../src/database/transaction';
import type { Pool } from 'mysql2/promise';
const local = { DATABASE_MODE: 'local-test', DATABASE_LOCAL_TEST: 'true', DATABASE_HOST: '127.0.0.1', DATABASE_PORT: '3307', DATABASE_NAME: 'gamefinder_test', DATABASE_USER: 'gamefinder_test', DATABASE_PASSWORD: 'synthetic-password', DATABASE_SSL: 'false' };
test('configuration rejects missing, root, ambiguous ports, and all nonlocal test targets', () => {
  assert.throws(() => databaseOptions({}));
  for (const change of [{ DATABASE_HOST: '192.0.2.1' }, { DATABASE_PORT: '3306' }, { DATABASE_PORT: '3307junk' }, { DATABASE_NAME: 'existing' }, { DATABASE_USER: 'root' }, { DATABASE_LOCAL_TEST: 'false' }, { DATABASE_SSL: 'true' }, { NODE_ENV: 'production' }]) assert.throws(() => databaseOptions({ ...local, ...change }));
  assert.equal(databaseOptions(local).ssl, undefined);
  assert.throws(() => databaseOptions({ ...local, DATABASE_MODE: 'cloud-sql-proxy' }));
  assert.equal(databaseOptions({ ...local, DATABASE_MODE: 'cloud-sql-proxy', DATABASE_PROXY_CONFIRMED: 'true' }).host, '127.0.0.1');
  assert.throws(() => databaseOptions({ ...local, DATABASE_MODE: 'cloud-sql-proxy', DATABASE_PROXY_CONFIRMED: 'true', DATABASE_HOST: 'remote.invalid' }));
});
test('direct mode verifies certificate and hostname; password file is supported without exposing its contents', () => {
  const dir = mkdtempSync(resolve('.test-config-'));
  try {
    const ca = join(dir, 'ca.pem'), password = join(dir, 'password');
    writeFileSync(ca, 'synthetic CA configuration fixture'); writeFileSync(password, 'file-secret\n', { mode: 0o600 });
    const options = databaseOptions({ ...local, DATABASE_MODE: 'cloud-sql-direct', DATABASE_HOST: 'db.example.test', DATABASE_SSL: 'true', DATABASE_TLS_SERVER_NAME: 'db.example.test', DATABASE_SSL_CA_FILE: ca });
    assert.equal(typeof options.ssl === 'object' && options.ssl.rejectUnauthorized, true);
    assert.equal(typeof options.ssl === 'object' && options.ssl.verifyIdentity, true);
    assert.throws(() => databaseOptions({ ...local, DATABASE_MODE: 'cloud-sql-direct', DATABASE_HOST: 'db.example.test', DATABASE_SSL: 'true', DATABASE_TLS_SERVER_NAME: 'wrong.example.test', DATABASE_SSL_CA_FILE: ca }));
    assert.equal(databaseOptions({ ...local, DATABASE_PASSWORD_FILE: password }).password, 'file-secret');
  } finally { rmSync(dir, { recursive: true }); }
});
test('input validation returns 400 before SQL and normalizes RAWG IDs', () => {
  assert.equal(validate(libraryInput, { game: { id: 3498, name: 'Fixture' } }).game.id, '3498');
  assert.equal(validate(profileSchema, { first_name: '', last_name: null }).first_name, undefined);
  assert.throws(() => validate(profileSchema, { first_name: 123 }));
  for (const value of [{ game: { id: 1, name: 'Fixture' }, status: 'invalid' }, { game: { id: 'internal-7', name: 'Fixture' } }, { game: { id: 1, name: 'Fixture', metacritic: 101 } }, { game: { id: 1, name: 'Fixture', released: '2025-02-30' } }]) assert.throws(() => validate(libraryInput, value), error => error instanceof DatabaseError && error.status === 400);
});
test('metadata fetch occurs before transactions, and validates returned values', async () => {
  let called = false;
  const game = await prepareGame({ id: 1, name: 'Fixture' }, async () => { called = true; return { metacritic: 90, website: 'https://example.test', playtime: 0 }; });
  assert(called); assert.equal(game.metacritic, 90); assert.equal(game.playtime, 0);
});
test('transaction always rolls back and releases on failure', async () => {
  const events: string[] = [];
  const connection = { beginTransaction: async () => { events.push('begin'); }, rollback: async () => { events.push('rollback'); }, commit: async () => { events.push('commit'); }, release: () => events.push('release') };
  await assert.rejects(() => transaction({ getConnection: async () => connection } as unknown as Pool, async () => { throw Error('fixture failure'); }));
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
});
test('recommendations never fabricate IDs or touch SQL for anonymous/unavailable games', async () => {
  const never = new Proxy({}, { get() { throw Error('Must not access SQL'); } }) as Pool;
  assert.deepEqual(await persistRecommendation(never, null, {}, 'reason', async () => ({})), { gameId: null, recommendationId: null, persistence: 'not_requested' });
  assert.equal((await persistRecommendation(never, 1, null, 'reason', async () => ({}))).persistence, 'not_available');
  const failed = await persistRecommendation(never, 1, { id: 1, name: 'Fixture', cover_image_url: 'fixture' }, 'reason', async () => ({}));
  assert.equal(failed.gameId, null); assert.equal(failed.persistence, 'failed');
});
test('HTTP errors expose status/code but never driver details', () => {
  const response = { statusCode: 200, body: {} as any, status(n: number) { this.statusCode = n; return this; }, json(body: any) { this.body = body; } };
  databaseFailure(response as any, new DatabaseError(409, 'EMAIL_IDENTITY_CONFLICT', 'Identity conflict')); assert.equal(response.statusCode, 409);
  databaseFailure(response as any, new Error('sensitive SQL values')); assert.equal(response.statusCode, 500); assert(!JSON.stringify(response.body).includes('sensitive'));
});
test('cache enrichment never erases a supplied image when fetched metadata is missing or partial', async () => {
  for (const details of [{}, { cover_image_url: null }, { cover_image_url: '' }, { cover_image_url: '   ' }, { cover_image_url: 123 }]) {
    const game = await prepareGame({ id: 3498, name: 'Fixture', cover_image_url: 'https://example.test/supplied.png' }, async () => details);
    assert.equal(game.cover_image_url, 'https://example.test/supplied.png');
  }
  const failed = await prepareGame({ id: 3498, name: 'Fixture', cover_image_url: 'https://example.test/supplied.png' }, async () => { throw Error('Synthetic fetch failure'); });
  assert.equal(failed.cover_image_url, 'https://example.test/supplied.png');
  const enriched = await prepareGame({ id: 3498, name: 'Fixture', cover_image_url: '  ', background_image: '' }, async () => ({ cover_image_url: 'https://example.test/fetched.png' }));
  assert.equal(enriched.cover_image_url, 'https://example.test/fetched.png');
  const background = await prepareGame({ id: 3498, name: 'Fixture', background_image: 'https://example.test/background.png' }, async () => ({ cover_image_url: '' }));
  assert.equal(background.background_image, 'https://example.test/background.png');
  assert.equal(background.cover_image_url, 'https://example.test/background.png');
});
test('cache enrichment merges fetched and supplied relationships without duplicates or losing supplied spelling', async () => {
  const game = await prepareGame({ id: 3498, name: 'Fixture', genres: [{ name: 'Action' }], platforms: [{ platform: { name: 'PC' } }] }, async () => ({
    genre: 'action, RPG, RPG', genres: [{ name: 'Adventure' }, null, { name: '' }],
    platforms: [{ platform: { name: 'pc' } }, { name: 'PlayStation' }, 'Nintendo Switch', null],
  }));
  assert.deepEqual(game.genres, [{ name: 'Action' }, { name: 'RPG' }, { name: 'Adventure' }]);
  assert.deepEqual(game.platforms, ['PC', 'PlayStation', 'Nintendo Switch'].map(name => ({ platform: { name } })));
  const partial = await prepareGame({ id: 3498, name: 'Fixture', genres: [{ name: 'Puzzle' }], platforms: [{ platform: { name: 'PC' } }] }, async () => ({ genre: null, platforms: [null, {}] }));
  assert.deepEqual(partial.genres, [{ name: 'Puzzle' }]);
  assert.deepEqual(partial.platforms, [{ platform: { name: 'PC' } }]);
  const fetched = await prepareGame({ id: 3498, name: 'Fixture', metacritic: null, website: null, cover_image_url: 'fixture' }, async () => ({ genre: 'Action, RPG', platforms: 'PC, PlayStation' }));
  assert.equal(fetched.genres?.length, 2); assert.equal(fetched.platforms?.length, 2);
});


test('disposable database profile rejects alternate targets and cannot disable direct TLS', () => {
  const disposable = { ...local, DATABASE_DISPOSABLE_TEST: 'true', DATABASE_PORT: '3308', DATABASE_NAME: 'cortex_disposable', DATABASE_USER: 'cortex_disposable' };
  assert.equal(databaseOptions(disposable).port, 3308);
  for (const change of [{ DATABASE_HOST: 'remote.invalid' }, { DATABASE_PORT: '3307' }, { DATABASE_NAME: 'gamefinder_test' }, { DATABASE_USER: 'gamefinder_test' }, { DATABASE_DISPOSABLE_TEST: 'false' }, { NODE_ENV: 'production' }]) assert.throws(() => databaseOptions({ ...disposable, ...change }));
  assert.throws(() => databaseOptions({ ...disposable, DATABASE_MODE: 'cloud-sql-direct' }));
  assert.throws(() => databaseOptions({ ...disposable, DATABASE_MODE: 'cloud-sql-proxy' }));
});

test('Firebase emulator initialization fails closed outside exact development targets', () => {
  const backend = { NODE_ENV: 'development', FIREBASE_LOCAL_TEST: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9100', FIREBASE_PROJECT_ID: 'demo-gamefinder-local', DATABASE_MODE: 'local-test', DATABASE_DISPOSABLE_TEST: 'true', DATABASE_LOCAL_TEST: 'true', DATABASE_HOST: '127.0.0.1', DATABASE_PORT: '3308', DATABASE_NAME: 'cortex_disposable', DATABASE_USER: 'cortex_disposable', DATABASE_SSL: 'false' };
  const frontend = { NODE_ENV: 'development', EXPO_PUBLIC_FIREBASE_LOCAL_TEST: 'true', EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'demo-gamefinder-local', EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9100', EXPO_PUBLIC_API_URL: 'http://127.0.0.1:5052/api', EXPO_PUBLIC_FIREBASE_API_KEY: 'demo-local-key' };
  function run(file: string, env: Record<string, string | undefined>, existing = false) {
    const events: unknown[] = [];
    const app = { options: {} };
    const sdk = { getApps: () => existing ? [app] : [], getApp: () => app,
      initializeApp: (options: unknown) => { events.push(options); return app; },
      cert: () => { throw Error('Emulator must never load service credentials'); },
      getAuth: () => ({}), connectAuthEmulator: (_auth: unknown, url: string) => events.push(url) };
    const source = ts.transpileModule(readFileSync(resolve(file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
    vm.runInNewContext(source, { exports: {}, process: { env }, console, require: (name: string) => name === 'dotenv' ? { config() {} } : sdk });
    return events;
  }
  assert.deepEqual(JSON.parse(JSON.stringify(run('src/config/firebase.ts', backend))), [{ projectId: 'demo-gamefinder-local' }]);
  const frontendFile = '../frontend/src/services/firebase.ts';
  assert.equal(run(frontendFile, frontend)[1], 'http://127.0.0.1:9100');
  for (const change of [{ NODE_ENV: 'production' }, { NODE_ENV: undefined }, { FIREBASE_LOCAL_TEST: 'false' }, { FIREBASE_PROJECT_ID: 'real-project' }, { FIREBASE_AUTH_EMULATOR_HOST: 'remote.invalid:9100' }, { FIREBASE_CLIENT_EMAIL: 'synthetic@example.test' }, { FIREBASE_PRIVATE_KEY: 'synthetic' }, { GOOGLE_APPLICATION_CREDENTIALS: 'synthetic.json' }, { DATABASE_HOST: 'remote.invalid' }, { DATABASE_PORT: '3307' }, { DATABASE_LOCAL_TEST: 'false' }]) assert.throws(() => run('src/config/firebase.ts', { ...backend, ...change }));
  for (const change of [{ NODE_ENV: 'production' }, { NODE_ENV: undefined }, { EXPO_PUBLIC_FIREBASE_LOCAL_TEST: 'false' }, { EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'real-project' }, { EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: 'https://remote.invalid' }, { EXPO_PUBLIC_API_URL: 'https://remote.invalid/api' }, { EXPO_PUBLIC_FIREBASE_API_KEY: '' }]) assert.throws(() => run(frontendFile, { ...frontend, ...change }));
  assert.throws(() => run('src/config/firebase.ts', backend, true));
  assert.throws(() => run(frontendFile, frontend, true));
});
