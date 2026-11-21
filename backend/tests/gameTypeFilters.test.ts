import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IGDB_STANDALONE_GAME_FILTER, IGDB_STANDALONE_GAME_TYPES, isNonGameTitle } from '../src/services/gameTypeFilters';
import { RANKED_RECOMMENDATION_INSTRUCTION } from '../src/services/vectorPrompt';

const source = (file: string) => readFileSync(resolve(__dirname, '../src/services', file), 'utf8');

test('IGDB keeps standalone games and leaves out DLC, expansions, bundles, mods, episodes and packs', () => {
  for (const kept of [0, 4, 8, 9, 10, 11]) assert.ok((IGDB_STANDALONE_GAME_TYPES as readonly number[]).includes(kept), `type ${kept} kept`);
  for (const excluded of [1, 2, 3, 5, 6, 7, 12, 13, 14]) assert.ok(!(IGDB_STANDALONE_GAME_TYPES as readonly number[]).includes(excluded), `type ${excluded} excluded`);
  assert.equal(IGDB_STANDALONE_GAME_FILTER, 'game_type = (0,4,8,9,10,11)');
});
test('both IGDB queries (search and genre browse) apply the standalone-game filter', () => {
  const igdb = source('igdbService.ts');
  assert.match(igdb, /where version_parent = null & \$\{IGDB_STANDALONE_GAME_FILTER\};/);
  assert.match(igdb, /version_parent = null & \$\{IGDB_STANDALONE_GAME_FILTER\} & cover\.image_id != null/);
});
test('RAWG requests exclude additions and use the shared non-game title check', () => {
  const rawg = source('rawgService.ts');
  assert.match(rawg, /params\.set\('exclude_additions', 'true'\)/);
  assert.match(rawg, /isNonGameTitle\(game\.name/);
});
test('non-game titles are caught without catching real games', () => {
  for (const title of ['Hades Original Soundtrack', 'Destiny 2: Season Pass', 'Cyberpunk 2077 - DLC', 'Skyrim Add-On Bundle',
    'Halo OST', 'The Sims 4 Expansion Pack', 'Street Fighter 6 Costume Pack']) assert.equal(isNonGameTitle(title), true, title);
  for (const title of ['Ghost of Tsushima', 'Uncharted: The Lost Legacy', 'Hollow Knight', 'Ghostrunner', 'Hades II',
    'The Witcher 3: Wild Hunt', 'Addonis', 'Postal']) assert.equal(isNonGameTitle(title), false, title);
});
test('the Vector prompt enforces stated time limits and handles ambiguous dislikes', () => {
  assert.match(RANKED_RECOMMENDATION_INSTRUCTION, /every recommendation's typical session must fit within it/);
  assert.match(RANKED_RECOMMENDATION_INSTRUCTION, /aim for sessions of about 30 minutes or less/);
  assert.match(RANKED_RECOMMENDATION_INSTRUCTION, /never the full game length/);
  assert.match(RANKED_RECOMMENDATION_INSTRUCTION, /say in "reply" which aspect you assumed they disliked/);
});
test('the Vector prompt tells Gemini to recommend only standalone games', () => {
  assert.match(RANKED_RECOMMENDATION_INSTRUCTION, /Only recommend full, standalone games/);
  assert.match(RANKED_RECOMMENDATION_INSTRUCTION, /NEVER recommend DLC, expansions, add-ons/);
});
