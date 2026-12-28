/**
 * Free-for-All words and picks for the HUD and results (pure): place numbers ("2nd"), the two scoreboard pills, the
 * winner line, and a readable text colour on each paint colour.
 */

/** One place as the HUD and results show it (gameStore's BoardRow / RankLine fit). */
export interface PlaceRow {
  index: number;
  place: number;
  name: string;
  color: string;
  points: number;
}

/** 1 → "1st", 2 → "2nd", 3 → "3rd", 4 → "4th", 11 → "11th", 22 → "22nd". */
export function ordinal(n: number): string {
  const k = Math.abs(Math.trunc(n));
  const teen = k % 100 >= 11 && k % 100 <= 13;
  const suffix = teen ? 'th' : k % 10 === 1 ? 'st' : k % 10 === 2 ? 'nd' : k % 10 === 3 ? 'rd' : 'th';
  return `${Math.trunc(n)}${suffix}`;
}

/** "1 pt" / "4 pts". */
export const points = (n: number) => `${n} ${n === 1 ? 'pt' : 'pts'}`;

/** Your place and points as one short line: "2nd · 4 pts" (a shared place reads the same: "1st · 3 pts"). */
export const placeLine = (row: Pick<PlaceRow, 'place' | 'points'>) => `${ordinal(row.place)} · ${points(row.points)}`;

/**
 * The scoreboard's two pills: `mine` is this device's own place (null while only watching); `other` is the leader,
 * or when you lead (alone or shared), the best of everyone else, so you always see who is chasing. Watching: the
 * leader and the next one. `board` is best first.
 */
export function boardPills<R extends PlaceRow>(board: readonly R[], myIndex: number): { mine: R | null; other: R | null } {
  const mine = board.find((r) => r.index === myIndex) ?? null;
  if (!mine) return { mine: board[0] ?? null, other: board[1] ?? null };
  const other = board.find((r) => r.index !== myIndex) ?? null;
  return { mine, other };
}

/**
 * The top `n` places plus you when you are further down (the desktop leaderboard row), best first, nobody twice.
 */
export function topAndMe<R extends PlaceRow>(board: readonly R[], myIndex: number, n = 3): R[] {
  const top = board.slice(0, n);
  const mine = board.find((r) => r.index === myIndex);
  return mine && !top.includes(mine) ? [...top, mine] : top;
}

/** The results headline: "You win!", "Ana wins!", or for a shared first place "It's a tie between Ana and Pip!". */
export function winnerLine(ranking: readonly Pick<PlaceRow, 'index' | 'place' | 'name' | 'points'>[], myIndex: number): string {
  if (!ranking.some((r) => r.points > 0)) return "Nobody scored – it's a tie!";
  const first = ranking.filter((r) => r.place === 1);
  if (!first.length) return "It's a tie!";
  if (first.length === 1) return first[0].index === myIndex ? 'You win!' : `${first[0].name} wins!`;
  const names = first.map((r) => (r.index === myIndex ? 'You' : r.name));
  const list = names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `It's a tie between ${list}!`;
}

/**
 * The results podium: up to three places that scored (best first); everyone else, and everyone in a round where
 * nobody scored, goes in the list below it.
 */
export function podiumSplit<R extends Pick<PlaceRow, 'points'>>(ranking: readonly R[]): { podium: R[]; rest: R[] } {
  const scored = ranking.filter((r) => r.points > 0).slice(0, 3);
  return { podium: scored, rest: ranking.filter((r) => !scored.includes(r)) };
}

/** Dark text on light paint colours (yellow, lime, white), white text on the rest, so names stay readable. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const v = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
  // Pick the text with the better contrast ratio against the colour.
  return (lum + 0.05) / (0.0144 + 0.05) > 1.05 / (lum + 0.05) ? '#1b1030' : '#ffffff';
}
