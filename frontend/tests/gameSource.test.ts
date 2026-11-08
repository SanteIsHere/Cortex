import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameDetailsUrl, gameSource } from '../src/utils/gameSource';

test('games without a source are RAWG (saved before IGDB became primary)', () => {
  assert.equal(gameSource({}), 'rawg'); assert.equal(gameSource(null), 'rawg');
  assert.equal(gameSource({ api_source: 'rawg' }), 'rawg'); assert.equal(gameSource({ api_source: 'igdb' }), 'igdb');
  assert.equal(gameSource({ api_source: 'custom' }), 'rawg');
});
test('details URLs always say which provider the id belongs to', () => {
  assert.equal(gameDetailsUrl('http://x/api', '186725', 'igdb'), 'http://x/api/games/186725?source=igdb');
  assert.equal(gameDetailsUrl('http://x/api', 'a/b', 'rawg'), 'http://x/api/games/a%2Fb?source=rawg');
});
