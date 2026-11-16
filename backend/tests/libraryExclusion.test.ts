import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excludeLibraryGames, normalizeTitle } from '../src/services/libraryExclusion';

const picks = (...titles: string[]) => titles.map((gameTitle, i) => ({ rankPosition: i + 1, gameTitle }));

test('completed, dropped and playing games are removed; backlog games stay', () => {
  const library = [{ title: 'A', status: 'completed' }, { title: 'B', status: 'dropped' }, { title: 'C', status: 'playing' }, { title: 'D', status: 'backlog' }];
  assert.deepEqual(excludeLibraryGames(picks('A', 'B', 'C', 'D', 'E'), library).map(p => p.gameTitle), ['D', 'E']);
});
test('remaining picks are re-ranked from 1 in their original order', () => {
  const result = excludeLibraryGames(picks('Hades', 'Celeste', 'Hollow Knight'), [{ title: 'Hades', status: 'completed' }]);
  assert.deepEqual(result, [{ rankPosition: 1, gameTitle: 'Celeste' }, { rankPosition: 2, gameTitle: 'Hollow Knight' }]);
});
test('matching ignores case, punctuation, accents and spacing', () => {
  assert.equal(normalizeTitle("Baldur's  Gate 3"), 'baldur s gate 3');
  assert.equal(normalizeTitle('Pokémon: Scarlet'), 'pokemon scarlet');
  const library = [{ title: "Baldur's Gate 3", status: 'completed' }, { title: 'Pokémon Scarlet', status: 'dropped' }, { title: 'HADES II', status: 'playing' }];
  assert.deepEqual(excludeLibraryGames(picks("Baldur's Gate 3", 'Pokemon Scarlet', 'Hades: II', 'Hades'), library).map(p => p.gameTitle), ['Hades']);
});
test('an empty library or no excluded statuses returns the picks unchanged', () => {
  const original = [{ rankPosition: 3, gameTitle: 'X' }];
  assert.equal(excludeLibraryGames(original, []), original);
  assert.equal(excludeLibraryGames(original, [{ title: 'X', status: 'backlog' }]), original);
  assert.equal(excludeLibraryGames(original), original);
});
test('similar but different titles are not removed', () => {
  assert.deepEqual(excludeLibraryGames(picks('Hades II'), [{ title: 'Hades', status: 'completed' }]).map(p => p.gameTitle), ['Hades II']);
});
