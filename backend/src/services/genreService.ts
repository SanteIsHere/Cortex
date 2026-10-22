
const genreMappings: Record<string, string> = {
  'rpg': 'role-playing-games-rpg',
  'role-playing': 'role-playing-games-rpg',
  'role-playing game': 'role-playing-games-rpg',
  'action': 'action',
  'adventure': 'adventure',
  'strategy': 'strategy',
  'puzzle': 'puzzle',
  'racing': 'racing',
  'shooter': 'shooter',
  'simulation': 'simulation',
  'sports': 'sports',
  'platformer': 'platformer',
  'fighting': 'fighting',
  'arcade': 'arcade',
  'casual': 'casual',
  'indie': 'indie',
  'family': 'family',
  'board games': 'board-games',
  'educational': 'educational',
  'card': 'card',
  'massively multiplayer': 'massively-multiplayer',
};

export function getRawgGenreSlug(
  genre: string | null | undefined
): string | null {
  if (!genre) return null;

  const normalizedGenre = genre.toLowerCase().trim();

  return genreMappings[normalizedGenre] ?? null;
}

export function detectGenreFromMessage(
  message: string
): string | null {
  const genrePatterns: [RegExp, string][] = [
    [/\b(rpgs?|role.playing games?)\b/i, 'RPG'],
    [/\b(action games?)\b/i, 'Action'],
    [/\b(adventure games?)\b/i, 'Adventure'],
    [/\b(strategy games?)\b/i, 'Strategy'],
    [/\b(puzzle games?|puzzles)\b/i, 'Puzzle'],
    [/\b(racing games?|racers?)\b/i, 'Racing'],
    [/\b(shooter games?|shooters?|fps)\b/i, 'Shooter'],
    [/\b(simulation games?|simulators?)\b/i, 'Simulation'],
    [/\b(sports games?)\b/i, 'Sports'],
    [/\b(platformers?|platforming games?)\b/i, 'Platformer'],
    [/\b(fighting games?|fighters?)\b/i, 'Fighting'],
  ];

  for (const [pattern, genre] of genrePatterns) {
    if (pattern.test(message)) {
      return genre;
    }
  }

  return null;
}
