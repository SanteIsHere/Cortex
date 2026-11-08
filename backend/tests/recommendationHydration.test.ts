import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hydrateRecommendations, HydrationDependencies } from '../src/services/recommendationHydration';

function deps(events: string[] = []): HydrationDependencies {
  return {
    rawg: {
      async searchGames(title) { events.push(`search:${title}`); return { games: title === 'Missing' ? [] : [{ external_api_id: title === 'Alpha' ? '1' : '2' }] }; },
      async getGameDetails(id) { events.push(`details:${id}`); return { external_api_id: id, title: id === '1' ? 'Alpha' : 'Beta', genre: 'RPG, Action',
        platforms: 'PC, PlayStation 5', cover_image_url: `https://example.test/${id}.png`, rating: 4.5, playtime: id === '1' ? 0 : 30, description: 'About' }; },
    },
    async cacheGame(game) { events.push(`cache:${game.id}`); return Number(game.id) + 10; },
    async recordRecommendation(userId, gameId, rank) { events.push(`record:${userId}:${gameId}:${rank}`); return 500 + rank; },
    difficultyLabel: title => (title === 'Beta' ? 'Hard' : null),
    warn: () => {},
  };
}

test('route mode keeps main\'s sequential lookup → cache → history order per recommendation', async () => {
  const events: string[] = [];
  await hydrateRecommendations([{ rankPosition: 1, gameTitle: 'Alpha' }, { rankPosition: 2, gameTitle: 'Beta' }],
    { userId: 9, preferredDifficulty: 'Any' }, deps(events));
  assert.deepEqual(events, ['search:Alpha', 'details:1', 'cache:1', 'record:9:11:1', 'search:Beta', 'details:2', 'cache:2', 'record:9:12:2']);
});
test('cards carry main\'s fields and defaults', async () => {
  const [alpha, beta, missing] = await hydrateRecommendations([
    { rankPosition: 1, gameTitle: 'Alpha', matchRationale: 'Great fit', sessionLength: '20 - 40 mins' },
    { rankPosition: 2, gameTitle: 'Beta' },
    { rankPosition: 3, gameTitle: 'Missing', gameGenre: 'Puzzle', platforms: ['Switch'] },
  ], { userId: 9, preferredDifficulty: 'Normal', effectiveFilter: '< 45 Mins' }, deps());
  assert.deepEqual(alpha, { recommendationId: 501, rankPosition: 1, internalGameId: 11, rawgExternalId: '1', apiSource: 'rawg', title: 'Alpha',
    description: 'About', genre: 'RPG, Action', rating: 4.5, coverUrl: 'https://example.test/1.png', playtime: null,
    sessionLength: '20 - 40 mins', platforms: ['PC', 'PlayStation 5'], matchRationale: 'Great fit', difficulty: 'Medium' });
  assert.equal(beta.difficulty, 'Hard'); assert.equal(beta.playtime, 30); assert.equal(beta.sessionLength, '< 45 Mins');
  assert.equal(beta.matchRationale, 'Recommended based on your preferences.');
  assert.deepEqual([missing.internalGameId, missing.rawgExternalId, missing.recommendationId, missing.genre, missing.rating], [null, null, null, 'Puzzle', null]);
  assert.deepEqual(missing.platforms, ['Switch']);
});
test('guests and incognito requests are never recorded in history', async () => {
  const events: string[] = [];
  const [card] = await hydrateRecommendations([{ rankPosition: 1, gameTitle: 'Alpha' }], { userId: null, preferredDifficulty: 'Any' }, deps(events));
  assert.equal(card.recommendationId, null); assert.equal(card.internalGameId, 11);
  assert.equal(events.some(event => event.startsWith('record')), false);
});
test('lookup and database time limits degrade a card instead of stalling', async () => {
  const slow = deps();
  slow.cacheGame = () => new Promise(() => {});
  const [card] = await hydrateRecommendations([{ rankPosition: 1, gameTitle: 'Alpha' }],
    { userId: 9, preferredDifficulty: 'Any', lookupTimeoutMs: 1000, databaseTimeoutMs: 20, parallelLookups: true }, slow);
  assert.equal(card.internalGameId, null); assert.equal(card.rawgExternalId, '1'); assert.equal(card.recommendationId, null);
  const stalled = deps();
  stalled.rawg.searchGames = () => new Promise(() => {});
  const [fallback] = await hydrateRecommendations([{ rankPosition: 1, gameTitle: 'Alpha' }],
    { userId: 9, preferredDifficulty: 'Any', lookupTimeoutMs: 20, parallelLookups: true }, stalled);
  assert.equal(fallback.rawgExternalId, null); assert.equal(fallback.title, 'Alpha');
});

test('IGDB-sourced matches keep their source through details lookup, caching and the card', async () => {
  const seen: string[] = [];
  const igdb: HydrationDependencies = {
    ...deps(),
    rawg: {
      async searchGames() { return { games: [{ external_api_id: '186725', api_source: 'igdb' as const }] }; },
      async getGameDetails(id, source) { seen.push(`details:${source}:${id}`);
        return { external_api_id: id, api_source: 'igdb', title: 'Vampire Survivors', rating: 4.4, platforms: 'PC', cover_image_url: 'https://images.igdb.com/x.jpg' }; },
    },
    async cacheGame(game) { seen.push(`cache:${game.api_source}:${game.id}`); return 77; },
  };
  const [card] = await hydrateRecommendations([{ rankPosition: 1, gameTitle: 'Vampire Survivors' }], { userId: null, preferredDifficulty: 'Any' }, igdb);
  assert.deepEqual(seen, ['details:igdb:186725', 'cache:igdb:186725']);
  assert.equal(card.apiSource, 'igdb'); assert.equal(card.rawgExternalId, '186725'); assert.equal(card.rating, 4.4);
  // Older search results without a source are RAWG.
  const legacy = deps(); const calls: string[] = [];
  legacy.rawg.getGameDetails = async (id, source) => { calls.push(`${source}:${id}`); return { external_api_id: id, title: 'Alpha' }; };
  const [old] = await hydrateRecommendations([{ rankPosition: 1, gameTitle: 'Alpha' }], { userId: null, preferredDifficulty: 'Any' }, legacy);
  assert.deepEqual(calls, ['rawg:1']); assert.equal(old.apiSource, 'rawg');
});
