import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, lookup, titlesMatch } from '../src/services/gameSourceRepair';

const found = (title: string) => ({ kind: 'found' as const, title });
const notFound = { kind: 'not_found' as const };
const failed = { kind: 'error' as const, message: 'RAWG API request failed with status 503' };

test('titles match across case, punctuation and edition suffixes', () => {
  assert.ok(titlesMatch('Batman: Arkham City', 'batman arkham city'));
  assert.ok(titlesMatch('Batman: Arkham City', 'Batman: Arkham City - Game of the Year Edition'));
  assert.ok(titlesMatch('Pokémon Scarlet', 'Pokemon Scarlet'));
  assert.ok(!titlesMatch('Batman: Arkham City', 'Atelier Shallie Plus: Alchemists of the Dusk Sea'));
  assert.ok(titlesMatch('The Witcher 3: Wild Hunt', 'The Witcher 3: Wild Hunt – Complete Edition'));
  // Sequels and subtitles are different games
  assert.ok(!titlesMatch('Portal', 'Portal 2'));
  assert.ok(!titlesMatch('Hades', 'Hades II'));
  assert.ok(!titlesMatch('Batman: Arkham City', 'Batman: Arkham City Lockdown'));
  assert.ok(!titlesMatch('', 'Anything'));
});

test('a RAWG game with the stored title is left alone', () => {
  assert.deepEqual(classify('Hades', found('Hades'), null), { kind: 'ok' });
});

test('different RAWG game + matching IGDB game = mislabelled', () => {
  assert.deepEqual(
    classify('Batman: Arkham City', found('Atelier Shallie Plus: Alchemists of the Dusk Sea'), found('Batman: Arkham City')),
    { kind: 'mislabelled', igdbTitle: 'Batman: Arkham City', rawgTitle: 'Atelier Shallie Plus: Alchemists of the Dusk Sea' }
  );
});

test('id missing on RAWG + matching IGDB game = mislabelled', () => {
  assert.equal(classify('Metal: Hellsinger', notFound, found('Metal: Hellsinger')).kind, 'mislabelled');
});

test('API errors are never treated as evidence', () => {
  assert.equal(classify('Batman: Arkham City', failed, found('Batman: Arkham City')).kind, 'unverified');
  assert.equal(
    classify('Batman: Arkham City', found('Something Else'), { kind: 'error', message: 'timeout' }).kind,
    'unverified'
  );
});

test('a title that matches neither source is left alone', () => {
  const verdict = classify('My Custom Game', found('Something Else'), found('Another Game'));
  assert.equal(verdict.kind, 'unverified');
});

test('lookup turns 404s into not_found and other failures into errors', async () => {
  assert.deepEqual(await lookup(async () => 'Hades'), found('Hades'));
  assert.deepEqual(
    await lookup(async () => { throw new Error('RAWG API request failed with status 404'); }),
    notFound
  );
  assert.deepEqual(await lookup(async () => { throw new Error('Game ID 5 not found in IGDB'); }), notFound);
  assert.equal((await lookup(async () => { throw new Error('fetch failed'); })).kind, 'error');
});
