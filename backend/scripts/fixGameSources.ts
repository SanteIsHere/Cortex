/**
 * One-off repair: games saved with an IGDB id but labelled api_source 'rawg'.
 * (See src/services/gameSourceRepair.ts for how that happened.) Uses the same .env as the server.
 *
 *   npm run repair:game-sources              Dry run: look every game up and print what would change.
 *   npm run repair:game-sources -- --apply   Make the changes.
 *   ... -- --all                             Check every cached RAWG game, not only ones in a
 *                                            library or recommendation history (many more API calls).
 *
 * For each mislabelled game:
 *   - no IGDB row with that id yet: relabel it (api_source = 'igdb');
 *   - an IGDB row already exists: move library entries and recommendations onto it (keeping the
 *     user's status, rating and review), then delete the mislabelled row.
 * Rows whose lookups fail, or whose title matches neither source, are reported and left alone.
 */
import 'dotenv/config';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import pool from '../src/config/dbConn';
import { transaction } from '../src/database/transaction';
import { getGameDetails } from '../src/services/rawgService';
import { classify, lookup, titlesMatch } from '../src/services/gameSourceRepair';

const APPLY = process.argv.includes('--apply');
const ALL = process.argv.includes('--all');
const PAUSE_MS = 300; // IGDB allows 4 requests/second

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface GameRow extends RowDataPacket {
  game_id: number;
  external_api_id: string;
  title: string;
  library_entries: number;
  recommendations: number;
}

async function mergeInto(db: PoolConnection, fromId: number, toId: number) {
  // Library: a user may already have the correct IGDB game too; keep that row and fill gaps from the old one
  const [entries] = await db.query<RowDataPacket[]>(
    'SELECT library_id, user_id, status, rating, review_text, sentiment, is_review_public FROM user_game_library WHERE game_id = ?',
    [fromId]
  );
  for (const entry of entries) {
    const [existing] = await db.query<RowDataPacket[]>(
      'SELECT library_id FROM user_game_library WHERE user_id = ? AND game_id = ?',
      [entry.user_id, toId]
    );
    if (existing.length) {
      await db.execute(
        `UPDATE user_game_library
            SET rating = COALESCE(rating, ?), review_text = COALESCE(review_text, ?)
          WHERE library_id = ?`,
        [entry.rating, entry.review_text, existing[0].library_id]
      );
      await db.execute('DELETE FROM user_game_library WHERE library_id = ?', [entry.library_id]);
    } else {
      await db.execute('UPDATE user_game_library SET game_id = ? WHERE library_id = ?', [toId, entry.library_id]);
    }
  }
  await db.execute('UPDATE recommendations SET game_id = ? WHERE game_id = ?', [toId, fromId]);
  // Genres/platforms of the old row are removed by ON DELETE CASCADE
  await db.execute('DELETE FROM games WHERE game_id = ?', [fromId]);
}

async function main() {
  const [rows] = await pool.query<GameRow[]>(
    `SELECT g.game_id, g.external_api_id, g.title,
            (SELECT COUNT(*) FROM user_game_library l WHERE l.game_id = g.game_id) AS library_entries,
            (SELECT COUNT(*) FROM recommendations r WHERE r.game_id = g.game_id) AS recommendations
       FROM games g
      WHERE g.api_source = 'rawg'
      ORDER BY g.game_id`
  );
  const games = ALL ? rows : rows.filter((g) => Number(g.library_entries) + Number(g.recommendations) > 0);

  console.log(`${APPLY ? 'APPLY' : 'DRY RUN'}: checking ${games.length} game(s) labelled 'rawg'${ALL ? '' : ' (in a library or recommendation history)'}\n`);

  const fixes: { game: GameRow; igdbTitle: string; rawgTitle: string | null }[] = [];
  const unverified: { game: GameRow; reason: string }[] = [];

  for (const game of games) {
    const rawg = await lookup(async () => (await getGameDetails(game.external_api_id, 'rawg'))?.title);
    let igdb = null;
    // Only ask IGDB when RAWG doesn't already confirm the stored title
    if (!(rawg.kind === 'found' && titlesMatch(game.title, rawg.title))) {
      await pause(PAUSE_MS);
      igdb = await lookup(async () => (await getGameDetails(game.external_api_id, 'igdb'))?.title);
    }
    const verdict = classify(game.title, rawg, igdb);
    if (verdict.kind === 'mislabelled') fixes.push({ game, igdbTitle: verdict.igdbTitle, rawgTitle: verdict.rawgTitle });
    if (verdict.kind === 'unverified') unverified.push({ game, reason: verdict.reason });
    await pause(PAUSE_MS);
  }

  console.log(`Mislabelled (IGDB id stored as RAWG): ${fixes.length}`);
  for (const { game, rawgTitle } of fixes) {
    console.log(
      `  #${game.game_id} "${game.title}" id ${game.external_api_id}  ` +
        `(RAWG has: ${rawgTitle ?? 'no such id'})  library: ${game.library_entries}, recs: ${game.recommendations}`
    );
  }
  console.log(`\nUnverified, left alone: ${unverified.length}`);
  for (const { game, reason } of unverified) console.log(`  #${game.game_id} "${game.title}": ${reason}`);

  if (!APPLY) {
    console.log(`\nNothing was changed. Re-run with -- --apply to fix the ${fixes.length} game(s) above.`);
    return;
  }

  let relabelled = 0;
  let merged = 0;
  for (const { game } of fixes) {
    await transaction(pool, async (db) => {
      const [existing] = await db.query<RowDataPacket[]>(
        "SELECT game_id FROM games WHERE api_source = 'igdb' AND external_api_id = ? FOR UPDATE",
        [game.external_api_id]
      );
      if (existing.length) {
        await mergeInto(db, game.game_id, Number(existing[0].game_id));
        merged += 1;
      } else {
        await db.execute("UPDATE games SET api_source = 'igdb' WHERE game_id = ? AND api_source = 'rawg'", [game.game_id]);
        relabelled += 1;
      }
    });
  }
  console.log(`\nDone: ${relabelled} relabelled, ${merged} merged into an existing IGDB entry.`);
}

main()
  .catch((error) => {
    console.error('Repair failed:', error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
