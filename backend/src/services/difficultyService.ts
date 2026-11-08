

import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

export interface GameDifficultyRatings {
  gameTitle: string;
  simple: number;
  easy: number;
  justRight: number;
  tough: number;
  unforgiving: number;
}

const difficultyDatabase = new Map<string, GameDifficultyRatings>();
const normalizedDatabase = new Map<string, GameDifficultyRatings[]>();

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function loadDifficultyData(): void {
  const filePath = path.resolve(
    __dirname,
    '../../data/game_difficulty.csv'
  );

  const csvContent = fs.readFileSync(filePath, 'utf8');

  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
  }) as Record<string, string>[];

  difficultyDatabase.clear();
  normalizedDatabase.clear();

  for (const record of records) {
    const gameTitle = record.game_title?.trim();
    if (!gameTitle) continue;

    const difficulty: GameDifficultyRatings = {
      gameTitle,
      simple: Number(record.Difficulty_Simple),
      easy: Number(record.Difficulty_Easy),
      justRight: Number(record.Difficulty_Just_Right),
      tough: Number(record.Difficulty_Tough),
      unforgiving: Number(record.Difficulty_Unforgiving),
    };

    difficultyDatabase.set(gameTitle.toLowerCase(), difficulty);

    const normalized = normalizeTitle(gameTitle);
    const matches = normalizedDatabase.get(normalized) ?? [];
    matches.push(difficulty);
    normalizedDatabase.set(normalized, matches);
  }

  console.log(
    `Loaded ${difficultyDatabase.size} game difficulty records.`
  );
}

export function getGameDifficulty(title: string): GameDifficultyRatings | null {
  if (!title) return null;
  const cleanTitle = title.trim().toLowerCase();

  // 1. Direct exact lookup
  const exactMatch = difficultyDatabase.get(cleanTitle);
  if (exactMatch) return exactMatch;

  // 2. Normalized title lookup
  const normalized = normalizeTitle(cleanTitle);
  const matches = normalizedDatabase.get(normalized);
  if (matches && matches.length > 0) return matches[0];

  // 3. Subtitle / base title fallback (e.g., "Dark Souls: Remastered" -> "Dark Souls")
  const baseTitle = cleanTitle.split(/[:\-\–\—\(\]]/)[0].trim();
  const baseNormalized = normalizeTitle(baseTitle);
  const baseMatches = normalizedDatabase.get(baseNormalized);
  if (baseMatches && baseMatches.length > 0) return baseMatches[0];

  return null;
}


export type DifficultyPreference = 'Easy' | 'Normal' | 'Hard' | 'Any';

export function calculateDifficultyMatch(
  ratings: GameDifficultyRatings,
  preference: DifficultyPreference
): number {
  switch (preference) {
    case 'Easy':
      return ratings.simple + ratings.easy;

    case 'Normal':
      return ratings.justRight;

    case 'Hard':
      return ratings.tough + ratings.unforgiving;

    case 'Any':
      return 100;
  }
}


export interface DifficultyRankedGame {
  title: string;
  difficulty: GameDifficultyRatings | null;
  matchScore: number | null;
}

export function rankGamesByDifficulty(
  games: { title: string }[],
  preference: DifficultyPreference
): DifficultyRankedGame[] {

  // No difficulty preference: preserve the original game order.
  if (preference === 'Any') {
    return games.map((game) => ({
      title: game.title,
      difficulty: getGameDifficulty(game.title),
      matchScore: null,
    }));
  }

  return games
    .map((game) => {
      const difficulty = getGameDifficulty(game.title);

      return {
        title: game.title,
        difficulty,
        matchScore: difficulty
          ? calculateDifficultyMatch(difficulty, preference)
          : null,
      };
    })
    .sort((a, b) => {
      // Games with known difficulty come first.
      if (a.matchScore === null && b.matchScore === null) return 0;
      if (a.matchScore === null) return 1;
      if (b.matchScore === null) return -1;

      // Higher difficulty matches come first.
      return b.matchScore - a.matchScore;
    });
}


export function buildDifficultyContext(
  games: { title: string }[],
  preference: DifficultyPreference
): string {
  const rankedGames = rankGamesByDifficulty(games, preference);

  return rankedGames
    .filter((game) => game.difficulty !== null)
    .slice(0, 10)
    .map((game) => {
      const ratings = game.difficulty!;

      const easyScore = calculateDifficultyMatch(ratings, 'Easy');
      const normalScore = calculateDifficultyMatch(ratings, 'Normal');
      const hardScore = calculateDifficultyMatch(ratings, 'Hard');

      return [
        `Game: ${game.title}`,
        `Easy match: ${easyScore.toFixed(1)}%`,
        `Normal match: ${normalScore.toFixed(1)}%`,
        `Hard match: ${hardScore.toFixed(1)}%`,
      ].join(' | ');
    })
    .join('\n');
}

/** Evidence-backed label only; callers decide their own legacy fallback policy. */
export function knownGameDifficulty(title: string): 'Easy' | 'Medium' | 'Hard' | null {
  const data = getGameDifficulty(title);
  if (!data) return null;
  const easy = data.simple + data.easy, normal = data.justRight, hard = data.tough + data.unforgiving;
  if (![easy, normal, hard].every(Number.isFinite)) return null;
  if (hard > normal && hard > easy) return 'Hard';
  if (easy > normal && easy > hard) return 'Easy';
  return 'Medium';
}
