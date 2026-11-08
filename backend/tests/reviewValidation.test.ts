// backend/tests/reviewValidation.test.ts
// Unit tests for the review input schema (US014). No database or network needed.
// Run from /backend with:  npx tsx --test "tests/*.test.ts"
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { reviewInput } from '../src/database/validation';

describe('US014 reviewInput validation', () => {
  test('UT-005 accepts a 4-star rating with review text', () => {
    const r = reviewInput.safeParse({ rating: 4, reviewText: 'Great co-op game.' });
    assert.equal(r.success, true);
    if (r.success) assert.equal(r.data.isReviewPublic, true); // public by default
  });

  test('UT-006 rejects empty or whitespace-only review text', () => {
    assert.equal(reviewInput.safeParse({ rating: 4, reviewText: '' }).success, false);
    assert.equal(reviewInput.safeParse({ rating: 4, reviewText: '   ' }).success, false);
  });

  test('UT-007 rejects ratings outside 1-5 and non-integers', () => {
    for (const rating of [0, 6, 3.5]) {
      assert.equal(reviewInput.safeParse({ rating, reviewText: 'ok' }).success, false, `rating ${rating}`);
    }
  });
});
