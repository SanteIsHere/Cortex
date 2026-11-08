// backend/tests/recommendationHistory.test.ts
// Tests for US015 (recent recommendations). Uses a fake mysql2 pool, so no database is needed.
// Run from /backend with:  npx tsx --test "tests/*.test.ts"
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  getRecentRecommendations,
  RECENT_RECOMMENDATIONS_DEFAULT_LIMIT,
  RECENT_RECOMMENDATIONS_MAX_LIMIT,
} from '../src/services/recommendationHistory';

function fakePool(rows: any[] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return [rows, []];
    },
  } as any;
  return { pool, calls };
}

const sampleRow = {
  recommendation_id: 42,
  rank_position: 1,
  recommendation_reason: 'Short runs fit your 30-minute sessions.',
  created_at: '2026-11-05T18:00:00.000Z',
  game_id: 7,
  external_api_id: '3498',
  api_source: 'rawg',
  title: 'Hades',
  cover_image_url: 'https://example.com/hades.jpg',
  difficulty: 'Hard',
  average_playtime_hours: 22,
  release_date: '2020-09-17',
  rawg_rating: '4.40', // mysql2 returns DECIMAL columns as strings
  genres: 'Action, Indie',
  platforms: 'Nintendo Switch, PC',
};

describe('US015 getRecentRecommendations', () => {
  test('UT-008 queries only the given user and uses the default limit', async () => {
    const { pool, calls } = fakePool([sampleRow]);
    await getRecentRecommendations(pool, 5);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].params, [5, RECENT_RECOMMENDATIONS_DEFAULT_LIMIT]);
    assert.match(calls[0].sql, /WHERE r2\.user_id = \?/);
  });

  test('UT-009 shows each game once (latest recommendation per game), newest first', async () => {
    const { pool, calls } = fakePool();
    await getRecentRecommendations(pool, 5);
    assert.match(calls[0].sql, /MAX\(r2\.recommendation_id\)/);
    assert.match(calls[0].sql, /GROUP BY r2\.game_id/);
    assert.match(calls[0].sql, /ORDER BY r\.created_at DESC/);
  });

  test('UT-010 clamps the limit to 1..MAX', async () => {
    const { pool, calls } = fakePool();
    await getRecentRecommendations(pool, 5, 999);
    await getRecentRecommendations(pool, 5, 0);
    await getRecentRecommendations(pool, 5, -3);
    assert.equal(calls[0].params[1], RECENT_RECOMMENDATIONS_MAX_LIMIT);
    assert.equal(calls[1].params[1], RECENT_RECOMMENDATIONS_DEFAULT_LIMIT); // 0 falls back to default
    assert.equal(calls[2].params[1], 1);
  });

  test('UT-011 returns rows with rawg_rating converted to a number', async () => {
    const { pool } = fakePool([sampleRow, { ...sampleRow, recommendation_id: 41, rawg_rating: null }]);
    const rows = await getRecentRecommendations(pool, 5);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].rawg_rating, 4.4);
    assert.equal(rows[1].rawg_rating, null);
    assert.equal(rows[0].recommendation_reason, sampleRow.recommendation_reason);
  });

  test('UT-012 returns an empty list when the user has no recommendations', async () => {
    const { pool } = fakePool([]);
    assert.deepEqual(await getRecentRecommendations(pool, 5), []);
  });
});
