import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mysql, { Pool, RowDataPacket } from 'mysql2/promise';
import express from 'express';
import { migrate, baseline, initializeLedger, schemaSnapshot, statements } from '../src/database/migrations';
import { userService } from '../src/services/userService';
import { cacheGame } from '../src/services/gameCache';
import { libraryService } from '../src/services/libraryService';
import { persistRecommendation } from '../src/services/recommendationPersistence';
import { createLibraryRouter } from '../src/routes/libraryRouter';
import { DatabaseError } from '../src/database/errors';

// Never accepts an existing database URL or credentials. Always owns its new tmpfs-backed container.
test('disposable MySQL 8.4: migrations, identities, transactions and Library HTTP contracts', { skip: process.env.CORTEX_DISPOSABLE_MYSQL_TEST !== 'true', timeout: 180000 }, async t => {
  const runId = randomUUID();
  const name = `cortex-db-test-${runId}`;
  const dir = mkdtempSync(resolve('.test-runtime-'));
  chmodSync(dir, 0o700);
  const password = randomBytes(32).toString('hex'), rootPassword = randomBytes(32).toString('hex');
  for (const [file, value] of [['password', password], ['root-password', rootPassword], ['root.cnf', `[client]\nuser=root\npassword=${rootPassword}\n`]]) writeFileSync(resolve(dir, file), value, { mode: 0o600 });
  const docker = (...args: string[]) => execFileSync('docker', ['--context', 'desktop-linux', ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000 }).trim();
  const pools: Pool[] = [];
  let created = false;
  try {
    const endpoint = JSON.parse(docker('context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'));
    assert(endpoint.startsWith('unix://'), 'Tests refuse remote Docker engines');
    docker('run', '--pull=never', '-d', '--name', name, '--label', `cortex-test-run=${runId}`,
      '--tmpfs', '/var/lib/mysql:rw', '-p', '127.0.0.1::3306',
      '--mount', `type=bind,src=${dir},dst=/run/test-secrets,readonly`,
      '-e', 'MYSQL_ROOT_PASSWORD_FILE=/run/test-secrets/root-password', '-e', 'MYSQL_PASSWORD_FILE=/run/test-secrets/password',
      '-e', 'MYSQL_USER=gamefinder_test', '-e', 'MYSQL_DATABASE=gamefinder_test', 'mysql:8.4');
    created = true;
    const info = JSON.parse(docker('inspect', '--format', '{{json .}}', name));
    assert.equal(info.Config.Labels['cortex-test-run'], runId);
    const binding = info.NetworkSettings.Ports['3306/tcp'];
    assert.equal(binding.length, 1); assert.equal(binding[0].HostIp, '127.0.0.1');
    const port = Number(binding[0].HostPort);
    const makePool = (database: string) => { const pool = mysql.createPool({ host: '127.0.0.1', port, user: 'gamefinder_test', password, database, connectionLimit: 12, connectTimeout: 2000 }); pools.push(pool); return pool; };
    const pool = makePool('gamefinder_test');
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { await pool.query('SELECT 1'); ready = true; break; } catch { await delay(500); }
    }
    assert(ready, 'Disposable MySQL did not become ready');
    docker('exec', name, 'mysql', '--defaults-extra-file=/run/test-secrets/root.cnf', '-e',
      "CREATE DATABASE cortex_upgrade; CREATE DATABASE cortex_template; GRANT ALL ON cortex_upgrade.* TO 'gamefinder_test'@'%'; GRANT ALL ON cortex_template.* TO 'gamefinder_test'@'%';");
    const upgrade = makePool('cortex_upgrade'), template = makePool('cortex_template');
    await t.test('fresh install, migration ledger, checksum refusal and schema template parity', async () => {
      const connection = await pool.getConnection();
      try { await migrate(connection); await migrate(connection); } finally { connection.release(); }
      const [tables] = await pool.query<RowDataPacket[]>('SHOW TABLES'); assert.equal(tables.length, 12);
      const [columns] = await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM games WHERE Field IN ('metacritic', 'website')"); assert.equal(columns.length, 2);
      for (const sql of statements(readFileSync(resolve('database/schema.sql'), 'utf8'))) await template.query(sql);
      const a = await pool.getConnection(), b = await template.getConnection();
      try {
        const normalize = (value: string) => {
          const object = JSON.parse(value);
          for (const key of Object.keys(object)) object[key].sort((x: unknown, y: unknown) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
          return object;
        };
        assert.deepEqual(normalize((await schemaSnapshot(a)).snapshot), normalize((await schemaSnapshot(b)).snapshot));
        await pool.query("UPDATE schema_migrations SET checksum = REPEAT('0', 64) WHERE name = '002_game_metadata.sql'");
        await assert.rejects(() => migrate(a), /ledger/);
        const files = await import('../src/database/migrations');
        await pool.execute('UPDATE schema_migrations SET checksum = ? WHERE name = ?', [files.migrationFiles()[1].checksum, '002_game_metadata.sql']);
      } finally { a.release(); b.release(); }
    });
    await t.test('existing populated database requires reviewed baseline; upgrade preserves IDs/data', async () => {
      const connection = await upgrade.getConnection();
      try {
        for (const sql of statements(readFileSync(resolve('database/migrations/001_initial.sql'), 'utf8'))) await connection.query(sql);
        await connection.query("INSERT INTO users (user_id,email,firebase_id,first_name,last_name) VALUES (77,'legacy@example.test','legacy-uid','Legacy','User')");
        await connection.query("INSERT INTO games (game_id,api_source,external_api_id,title) VALUES (88,'rawg','3498','Legacy game')");
        await connection.query("INSERT INTO user_game_library (user_id,game_id,status) VALUES (77,88,'playing')");
        await assert.rejects(() => migrate(connection), /baseline/);
        await assert.rejects(() => baseline(connection, 'not-reviewed'), /fingerprint/);
        const reviewed = await schemaSnapshot(connection);
        await baseline(connection, reviewed.fingerprint);
        await migrate(connection);
        const [rows] = await connection.query<RowDataPacket[]>('SELECT u.user_id,g.game_id,g.title,g.metacritic,ugl.status FROM user_game_library ugl JOIN users u ON u.user_id=ugl.user_id JOIN games g ON g.game_id=ugl.game_id');
        assert.equal(rows[0].user_id,77); assert.equal(rows[0].game_id,88); assert.equal(rows[0].title,'Legacy game'); assert.equal(rows[0].status,'playing'); assert.equal(rows[0].metacritic,null);
        const afterUpgrade = await schemaSnapshot(connection);
        await assert.rejects(() => baseline(connection, afterUpgrade.fingerprint));
      } finally { connection.release(); }
    });
    const users = userService(pool);
    let userId: number;
    await t.test('concurrent canonical UID provisioning, email collision, profile and inactive policy', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => users.ensure('uid-a', 'a@example.test', { first_name: 'Synthetic', last_name: 'Tester' })));
      userId = results[0].user.user_id;
      assert(results.every(result => result.user.user_id === userId)); assert.equal(results.filter(result => result.created).length,1);
      await assert.rejects(() => users.ensure('UID-A','different@example.test'), error => error instanceof DatabaseError && error.status === 409);
      assert.equal(await users.find('UID-A'), null);
      await assert.rejects(() => users.ensure('uid-b','a@example.test'), error => error instanceof DatabaseError && error.status === 409);
      const sync = await users.sync('uid-a','a@example.test',{ first_name:'Updated' }); assert.equal(sync.user.first_name,'Updated'); assert.equal(sync.user.last_name,'Tester');
      await assert.rejects(() => users.sync('uid-a','a@example.test',{first_name:123}), error => error instanceof DatabaseError && error.status === 400);
      await pool.query('UPDATE users SET is_active=FALSE WHERE user_id=?',[userId]);
      await assert.rejects(() => users.checkActive('uid-a'), error => error instanceof DatabaseError && error.status === 403);
      await assert.rejects(() => users.sync('uid-a','a@example.test',{}), error => error instanceof DatabaseError && error.status === 403);
      await pool.query('UPDATE users SET is_active=TRUE WHERE user_id=?',[userId]);
    });
    const fetcher = async () => ({ description: 'Synthetic metadata', playtime: 0, metacritic: 90, website: 'https://example.test', release_date: '2025-01-01', developers:'Test Studio', publishers:'Test Publisher' });
    const fixture = { id:'500001', name:'Controlled fixture', genres:[{name:'Action'}],platforms:[{platform:{name:'PC'}}] };
    const library = libraryService(pool, fetcher);
    await t.test('concurrent caching, metadata enrichment/preservation and cache+Library rollback', async () => {
      const ids = await Promise.all(Array.from({length:8},()=>cacheGame(pool,fixture,fetcher)));
      assert(ids.every(id=>id===ids[0]));
      await cacheGame(pool,{...fixture,description_raw:'Replacement must not overwrite',metacritic:1},fetcher);
      const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM games WHERE game_id=?',[ids[0]]);
      assert.equal(rows[0].description,'Synthetic metadata'); assert.equal(rows[0].metacritic,90); assert.equal(rows[0].average_playtime_hours,0); assert.equal(rows[0].website,'https://example.test'); assert.equal(rows[0].release_date.getFullYear(),2025);
      await assert.rejects(()=>library.save(2147483647,{game:{...fixture,id:'500002',genres:[{name:'RollbackOnly'}]},status:'backlog'}));
      const [rollback] = await pool.query<RowDataPacket[]>("SELECT game_id FROM games WHERE external_api_id='500002'"); assert.equal(rollback.length,0);
      const [lookup] = await pool.query<RowDataPacket[]>("SELECT genre_id FROM genres WHERE name='RollbackOnly'"); assert.equal(lookup.length,0);
      const result = await persistRecommendation(pool,2147483647,{...fixture,id:'500003'},'Fixture',fetcher); assert.equal(result.persistence,'failed'); assert.equal(result.gameId,null);
      const [recRollback] = await pool.query<RowDataPacket[]>("SELECT game_id FROM games WHERE external_api_id='500003'"); assert.equal(recRollback.length,0);
      assert.equal((await persistRecommendation(pool,userId,fixture,'Fixture',fetcher)).persistence,'saved');
    });
    await t.test('cache regressions: preserve covers and enrich normalized relationships on existing games', async () => {
      const id = await cacheGame(pool, { id: '600001', name: 'Metadata regression',
        description_raw: 'Keep this description', cover_image_url: 'https://example.test/original.png',
        genres: [{ name: 'Regression Action' }], platforms: [{ platform: { name: 'Regression PC' } }],
      }, async () => ({ cover_image_url: null }));
      const enriched = await cacheGame(pool, { id: '600001', name: 'Must not replace title' }, async () => ({
        cover_image_url: '', description: 'Must not replace description', metacritic: 88, website: 'https://example.test',
        genre: 'regression action, Regression RPG, Regression RPG',
        platforms: 'regression pc, Regression Console, Regression Console',
      }));
      assert.equal(enriched, id);
      await Promise.all(Array.from({ length: 4 }, () => cacheGame(pool, { id: '600001', name: 'Metadata regression' }, async () => ({
        cover_image_url: null, genre: 'Regression RPG', platforms: [{ platform: { name: 'Regression Console' } }],
      }))));
      const [rows] = await pool.query<RowDataPacket[]>('SELECT title,description,cover_image_url,metacritic,website FROM games WHERE game_id=?', [id]);
      assert.equal(rows[0].title, 'Metadata regression'); assert.equal(rows[0].description, 'Keep this description');
      assert.equal(rows[0].cover_image_url, 'https://example.test/original.png'); assert.equal(rows[0].metacritic, 88);
      assert.equal(rows[0].website, 'https://example.test');
      const [genres] = await pool.query<RowDataPacket[]>('SELECT gen.name FROM game_genres gg JOIN genres gen ON gen.genre_id=gg.genre_id WHERE gg.game_id=? ORDER BY gen.name', [id]);
      const [platforms] = await pool.query<RowDataPacket[]>('SELECT p.name FROM game_platforms gp JOIN platforms p ON p.platform_id=gp.platform_id WHERE gp.game_id=? ORDER BY p.name', [id]);
      assert.deepEqual(genres.map(row => row.name), ['Regression Action', 'Regression RPG']);
      assert.deepEqual(platforms.map(row => row.name), ['Regression Console', 'Regression PC']);
      const noMetadataId = await cacheGame(pool, { id: '600002', name: 'No metadata', cover_image_url: 'https://example.test/supplied.png',
        genres: [{ name: 'Regression Supplied' }], platforms: [{ platform: { name: 'Regression Supplied Platform' } }],
      }, async () => { throw Error('Synthetic fetch failure'); });
      const [preserved] = await pool.query<RowDataPacket[]>('SELECT cover_image_url FROM games WHERE game_id=?', [noMetadataId]);
      assert.equal(preserved[0].cover_image_url, 'https://example.test/supplied.png');
    });
    await t.test('Library HTTP: validate, save, duplicate update, read, wrong ID, ownership, delete', async () => {
      const app = express(); app.use(express.json());
      // Authentication adapter is synthetic and local; no Firebase SDK is imported or called.
      app.use('/api/library',createLibraryRouter((req:any,res,next)=>{ if(req.headers.authorization!=='Bearer disposable'){res.status(401).json({error:'Unauthorized'});return;}req.user={uid:'uid-a',email:'a@example.test'};next();},users,library));
      const server = app.listen(0,'127.0.0.1'); await new Promise<void>(resolve=>server.once('listening',resolve));
      const address = server.address() as {port:number};
      const call = async(path:string,method='GET',body?:unknown)=> { const response=await fetch(`http://127.0.0.1:${address.port}/api/library${path}`,{method,headers:{authorization:'Bearer disposable','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json() as any}; };
      try {
        assert.equal((await call('','POST',{game:fixture,status:'invalid'})).status,400);
        const save=await call('','POST',{game:fixture,status:'backlog'});assert.equal(save.status,200);const id=save.body.game_id; assert.notEqual(String(id),fixture.id);
        assert.equal((await call('','POST',{game:fixture,status:'playing'})).status,200);
        const list=await call(''); assert.equal(list.body.library.length,1);assert.equal(list.body.library[0].status,'playing');assert.equal(list.body.library[0].playtime,0);assert.equal(list.body.library[0].metacritic,90);
        assert.equal((await call('/not-an-id','DELETE')).status,400);
        // No unrelated entries exist in this disposable user's Library.
        assert.equal((await call('/'+fixture.id,'DELETE')).status,404);
        const other=(await users.ensure('uid-c','c@example.test')).user;
        await assert.rejects(()=>library.remove(other.user_id,id),error=>error instanceof DatabaseError&&error.status===404);
        assert.equal((await call('/'+id,'DELETE')).status,200); assert.equal((await call('/'+id,'DELETE')).status,404);
        assert.equal((await call('')).body.library.length,0);
      } finally { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
    });
  } finally {
    for (const pool of pools) await pool.end();
    if (created) {
      const info = JSON.parse(docker('inspect','--format','{{json .}}',name));
      assert.equal(info.Config.Labels['cortex-test-run'],runId);
      docker('rm','-f',name); // Only this test-owned tmpfs container, never an existing resource.
    }
    rmSync(dir,{recursive:true,force:true});
  }
});
