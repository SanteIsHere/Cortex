import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMetadataRouter, parsePrimarySource, MetadataProvider, MetadataSource } from '../src/services/gameMetadata';
import { gameInputSchema } from '../src/database/validation';

type Calls = string[];
function provider(source: MetadataSource, calls: Calls, state: { down: boolean }): MetadataProvider<string, string> {
  const run = async (kind: string, arg: string) => {
    calls.push(`${source}:${kind}:${arg}`);
    if (state.down) throw new Error(`${source} down`);
    return `${source}-${kind}-${arg}`;
  };
  return {
    search: (query) => run('search', query),
    browse: (genres) => run('browse', genres ?? ''),
    details: (id) => run('details', id),
  };
}
function setup(primary?: MetadataSource) {
  const calls: Calls = [], igdb = { down: false }, rawg = { down: false };
  let clock = 1_000;
  const router = createMetadataRouter({ igdb: provider('igdb', calls, igdb), rawg: provider('rawg', calls, rawg) },
    { primary, cooldownMs: 60_000, now: () => clock, warn: () => {} });
  return { router, calls, igdb, rawg, advance: (ms: number) => { clock += ms; } };
}

test('IGDB is primary by default; RAWG is only used when IGDB fails', async () => {
  const h = setup();
  assert.equal(h.router.primary, 'igdb');
  assert.equal(await h.router.search('Hades', 1, 20, {}), 'igdb-search-Hades');
  h.igdb.down = true;
  assert.equal(await h.router.browse('action', 1, 20, {}), 'rawg-browse-action');
  assert.deepEqual(h.calls, ['igdb:search:Hades', 'igdb:browse:action', 'rawg:browse:action']);
});
test('a failed provider is skipped during its cooldown, so an outage costs one timeout, then retried', async () => {
  const h = setup(); h.igdb.down = true;
  await h.router.search('A', 1, 20, {});
  h.calls.length = 0;
  await h.router.search('B', 1, 20, {});
  assert.deepEqual(h.calls, ['rawg:search:B']); // IGDB not attempted while cooling down
  h.igdb.down = false; h.advance(60_000);
  assert.equal(await h.router.search('C', 1, 20, {}), 'igdb-search-C');
  assert.equal(h.router.isAvailable('igdb'), true);
});
test('cooling-down providers are still tried as a last resort; the first error is reported when all fail', async () => {
  const h = setup(); h.igdb.down = true; h.rawg.down = true;
  await assert.rejects(h.router.search('X', 1, 20, {}), /igdb down/);
  h.rawg.down = false; h.calls.length = 0;
  assert.equal(await h.router.search('Y', 1, 20, {}), 'rawg-search-Y');
  // RAWG has been failing for a cooldown too, so the order is [igdb, rawg]: both are tried, RAWG answers.
  assert.deepEqual(h.calls, ['igdb:search:Y', 'rawg:search:Y']);
});
test('details are routed strictly by source and never sent to the other provider', async () => {
  const h = setup();
  assert.equal(await h.router.details('186725', 'igdb'), 'igdb-details-186725');
  assert.equal(await h.router.details('3328', 'rawg'), 'rawg-details-3328');
  h.rawg.down = true; h.calls.length = 0;
  await assert.rejects(h.router.details('3328', 'rawg'), /rawg down/);
  assert.deepEqual(h.calls, ['rawg:details:3328']);
  await assert.rejects(h.router.details('1', 'steam' as MetadataSource), /Unknown metadata source/);
});
test('GAME_METADATA_PRIMARY=rawg restores RAWG-first; anything else means IGDB', async () => {
  assert.equal(parsePrimarySource(' RAWG '), 'rawg');
  for (const value of [undefined, '', 'steam', 'igdb']) assert.equal(parsePrimarySource(value), 'igdb');
  const h = setup('rawg');
  assert.equal(await h.router.search('Hades', 1, 20, {}), 'rawg-search-Hades');
});
test('library saves default to RAWG for older clients and accept IGDB ids', () => {
  const base = { id: '186725', name: 'Hades' };
  assert.equal(gameInputSchema.parse(base).api_source, 'rawg');
  assert.equal(gameInputSchema.parse({ ...base, api_source: 'igdb' }).api_source, 'igdb');
  assert.equal(gameInputSchema.safeParse({ ...base, api_source: 'steam' }).success, false);
});
