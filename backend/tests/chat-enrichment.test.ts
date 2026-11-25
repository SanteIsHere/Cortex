import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { integrated } from './chatVectorFixture';
import { DatabaseError } from '../src/database/errors';
import { validate, libraryInput } from '../src/database/validation';
import { recommendationSnapshot, CHAT_RECOMMENDATION_MAX_BYTES } from '../src/database/chatValidation';
import { vectorResult } from '../src/database/vectorValidation';
import { fitRecommendationSnapshot, sanitizeRawgMetadata } from '../src/services/chatRecommendation';
import { VECTOR_SYSTEM_INSTRUCTION } from '../src/services/vectorPrompt';
const alice = { uid: 'alice' };
const request = (expectedLastTurnNo = 0) => ({ requestId: randomUUID(), expectedLastTurnNo,
  message: expectedLastTurnNo ? 'Something similar but easier, on Switch' : 'A short puzzle game', filter: '< 30 Mins' });
async function create(h: ReturnType<typeof integrated>) {
  return (await h.f.service.create(alice, { creationKey: randomUUID() })).conversation.conversationId;
}
function assertSaveable(card: any) {
  return validate(libraryInput, { status: 'backlog', game: { id: card.external_api_id, name: card.title,
    description_raw: card.description, background_image: card.coverUrl, difficulty: card.difficulty,
    genres: card.genre ? [{ name: card.genre }] : [], platforms: card.platforms.map((name: string) => ({ platform: { name } })) } });
}
const raw = { external_api_id: '42', title: 'Woodle', description: 'Real synopsis', genre: 'Puzzle',
  platforms: 'PC, Nintendo Switch', cover_image_url: 'https://example.test/woodle.png', rating: 4.2 };

test('optional game-cache write throwing after model and RAWG success still durably completes a saveable card', async () => {
  const h = integrated(), events: string[] = [];
  const generate = h.deps.generate;
  h.deps.generate = async input => { events.push('generate'); return generate(input); };
  h.deps.hydration.rawg.searchGames = async () => { events.push('search'); return { games: [{ external_api_id: '42' }] }; };
  h.deps.hydration.rawg.getGameDetails = async () => { events.push('details'); return raw; };
  h.deps.hydration.cacheGame = async game => { events.push('lookup'); assert.equal(game.id, '42'); throw new DatabaseError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'private SQL details'); };
  const id = await create(h), sent = request();
  const completed = await h.f.service.send(alice, id, sent);
  assert.deepEqual(events, ['generate', 'search', 'details', 'lookup']);
  assert.equal(completed.status, 'completed'); assert.equal(completed.messages[1].content, 'Try Woodle.');
  const card = completed.messages[1].recommendations[0]!;
  assert.equal(card.gameId, null); assert.equal(card.external_api_id, '42'); assert.equal(card.coverUrl, raw.cover_image_url);
  assertSaveable(card); assert.equal(h.f.messages.length, 2);
  const restored = await h.f.service.retrieveTurn(alice, id, sent.requestId);
  assert.deepEqual(restored.messages[1].recommendations[0], card);
  await h.f.service.send(alice, id, sent); assert.equal(h.requests.length, 1);
});
test('optional game-cache timeout also degrades without repeating generation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = integrated(); let entered!: () => void;
  const started = new Promise<void>(done => { entered = done; });
  h.deps.hydration.rawg.getGameDetails = async () => raw;
  h.deps.hydration.cacheGame = async () => { entered(); return new Promise(() => {}); };
  const id = await create(h), pending = h.f.service.send(alice, id, request());
  await started; t.mock.timers.tick(2000);
  const completed = await pending;
  assert.equal(completed.status, 'completed'); assert.equal(completed.messages[1].recommendations[0]!.gameId, null);
  assert.equal(h.requests.length, 1);
});
test('oversized synopsis preserves valid ID, title, image and platforms in a completed Library-compatible snapshot', async () => {
  const h = integrated(); h.deps.hydration.rawg.getGameDetails = async () => ({ ...raw, description: '🌲'.repeat(25000) });
  const id = await create(h), completed = await h.f.service.send(alice, id, request());
  assert.equal(completed.status, 'completed'); const card = completed.messages[1].recommendations[0]!;
  assert.equal(card.external_api_id, '42'); assert.equal(card.title, 'Woodle'); assert.equal(card.coverUrl, raw.cover_image_url);
  assert.deepEqual(card.platforms, ['PC', 'Nintendo Switch']);
  assert.ok(card.description && '🌲'.repeat(25000).startsWith(card.description));
  assert.ok(card.description!.length <= 12000); assert.equal(card.description!.endsWith('🌲'), true);
  assert.ok(Buffer.byteLength(JSON.stringify(card), 'utf8') <= CHAT_RECOMMENDATION_MAX_BYTES);
  assertSaveable(card);
});
test('malformed optional RAWG fields are independently omitted while valid essentials remain saveable', async () => {
  for (const corruption of [{ description: { html: 'bad' } }, { genre: ['bad shape'] }, { rating: '4.2' },
    { cover_image_url: 'not a URL' }, { platforms: { name: 'wrong shape' } }]) {
    const h = integrated(); h.deps.hydration.rawg.getGameDetails = async () => ({ ...raw, ...corruption });
    const completed = await h.f.service.send(alice, await create(h), request());
    assert.equal(completed.status, 'completed'); const card = completed.messages[1].recommendations[0]!;
    assert.equal(card.external_api_id, '42'); assert.equal(card.title, 'Woodle'); assertSaveable(card);
    if (!('cover_image_url' in corruption)) assert.equal(card.coverUrl, raw.cover_image_url);
    if (!('platforms' in corruption)) assert.deepEqual(card.platforms, ['PC', 'Nintendo Switch']);
    if ('rating' in corruption) assert.equal(card.rating, null);
    // Same fallback as /api/recommendations/chat: a malformed RAWG genre falls back to the model's genre.
    if ('genre' in corruption) assert.equal(card.genre, 'Puzzle');
    if ('description' in corruption) assert.equal(card.description, undefined);
    if ('cover_image_url' in corruption) assert.equal(card.coverUrl, undefined);
  }
});
test('platform arrays and fields are bounded independently and invalid cache IDs remain null', async () => {
  const metadata = sanitizeRawgMetadata({ ...raw, platforms: [null, {}, 'PC', 'PC', ...Array.from({ length: 50 }, (_, i) => `Platform ${i}`)],
    title: 'W'.repeat(500), genre: 'G'.repeat(700) })!;
  assert.equal(metadata.externalId, '42'); assert.equal(metadata.title!.length, 255); assert.equal(metadata.genre!.length, 100);
  assert.equal(metadata.platforms.length, 30); assert.equal(metadata.platforms[0], 'PC');
  for (const gameId of [101.5, -1, 2147483648, '101']) {
    const h = integrated(); h.deps.hydration.rawg.getGameDetails = async () => raw;
    h.deps.hydration.cacheGame = async () => gameId as any;
    const completed = await h.f.service.send(alice, await create(h), request());
    assert.equal(completed.messages[1].recommendations[0]!.gameId, null);
    assert.equal(completed.messages[1].recommendations[0]!.external_api_id, '42');
  }
});
test('invalid external IDs never fabricate an identifier on the saved card', async () => {
  const h = integrated(); h.deps.hydration.rawg.getGameDetails = async () => ({ ...raw, external_api_id: 'invalid' });
  h.deps.hydration.cacheGame = async () => null;
  const turn = await h.f.service.send(alice, await create(h), request()), card = turn.messages[1].recommendations[0]!;
  assert.equal(turn.status, 'completed'); assert.equal(card.gameId, null); assert.equal(card.external_api_id, null);
  assert.equal(card.coverUrl, raw.cover_image_url);
});
test('aggregate snapshot limits trim optional text without losing model reply or saveable identifiers', async () => {
  const h = integrated();
  h.deps.generate = async req => { h.requests.push(req); return { text: JSON.stringify({ reply: 'Keep this full assistant reply.', recommendations: [{ gameTitle: 'Woodle',
    gameGenre: 'Puzzle', matchRationale: '\u0001'.repeat(4000), sessionLength: '20 mins', platforms: ['PC'] }] }) }; };
  h.deps.hydration.rawg.getGameDetails = async () => ({ ...raw, description: '🌲'.repeat(20000), genre: 'G'.repeat(700),
    platforms: Array.from({ length: 30 }, (_, i) => `${i}-` + '\u0001'.repeat(95)) });
  const completed = await h.f.service.send(alice, await create(h), request());
  assert.equal(completed.status, 'completed'); assert.equal(completed.messages[1].content, 'Keep this full assistant reply.');
  const card = completed.messages[1].recommendations[0]!;
  // Each card is capped so three fit one stored message: optional text and then platforms are trimmed first.
  assert.equal(card.external_api_id, '42'); assert.equal(card.coverUrl, raw.cover_image_url); assert.ok(card.platforms.length >= 1);
  assert.ok(Buffer.byteLength(JSON.stringify(card), 'utf8') <= CHAT_RECOMMENDATION_MAX_BYTES);
  assert.equal(recommendationSnapshot.safeParse(card).success, true); assertSaveable(card);
});
test('snapshot fitting does not mutate source input and counts JSON escaping bytes', () => {
  const card = { gameId: null, external_api_id: '42', title: 'Woodle', rating: null, sessionLength: null,
    platforms: ['PC'], matchRationale: '\u0001'.repeat(4000), description: '\u0001'.repeat(12000),
    coverUrl: raw.cover_image_url };
  const before = structuredClone(card); const result = fitRecommendationSnapshot(card);
  assert.deepEqual(card, before); assert.ok(Buffer.byteLength(JSON.stringify(result), 'utf8') <= 32768);
  assert.equal(result.external_api_id, '42'); assert.equal(result.coverUrl, card.coverUrl);
});
test('realistic multi-turn model examples use the same ranked schema as the requested response', async () => {
  const h = integrated(); h.deps.hydration.rawg.getGameDetails = async () => raw;
  const modelOutputs: unknown[] = [];
  h.deps.generate = async req => {
    h.requests.push(structuredClone(req));
    assert.ok(req.config.systemInstruction.startsWith(VECTOR_SYSTEM_INSTRUCTION));
    const models = req.contents.filter(content => content.role === 'model');
    for (const model of models) {
      const parsed = JSON.parse(model.parts[0].text); modelOutputs.push(parsed);
      assert.equal(vectorResult.safeParse(parsed).success, true);
      assert.deepEqual(Object.keys(parsed).sort(), ['recommendations', 'reply']);
      assert.equal(parsed.recommendations[0].gameTitle, 'Woodle'); assert.equal(parsed.recommendations[0].rankPosition, 1);
    }
    return { text: JSON.stringify({ reply: models.length ? 'Try another short puzzle game.' : 'Try Woodle.', recommendations: [{ rankPosition: 1, gameTitle: 'Woodle',
      gameGenre: 'Puzzle', matchRationale: 'Short puzzle sessions.', sessionLength: '20 mins', platforms: ['PC', 'Nintendo Switch'] }] }) };
  };
  const id = await create(h);
  assert.equal((await h.f.service.send(alice, id, request())).status, 'completed');
  const secondInput = {...request(1),message:'Suggest Woodle again'}, second = await h.f.service.send(alice, id, secondInput);
  assert.equal(second.status, 'completed'); assert.equal(second.messages[1].content, 'Try another short puzzle game.');
  assert.equal(modelOutputs.length, 1);
  const contents = h.requests[1].contents;
  assert.deepEqual(contents.map(content => content.role), ['user', 'model', 'user']);
  assert.equal(JSON.parse(contents[2].parts[0].text).message, secondInput.message);
  assert.equal(JSON.stringify(contents).split(secondInput.message).length - 1, 1);
  assertSaveable(second.messages[1].recommendations[0]);
});
