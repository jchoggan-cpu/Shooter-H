/**
 * Hide-and-Seek: whose turn it is to seek (pure). Nobody seeks two rounds running while someone else can, and whoever
 * has sought least goes first (then longest ago, then joining order). The paint-bots together count as one more in the
 * queue, so after every person has had a turn there is a round where all the people hide: someone playing alone
 * seeks one round and hides the next.
 */
export interface TurnBook {
  round: number;
  people: Map<string, { count: number; last: number }>;
  bots: number;
}

export const freshTurns = (): TurnBook => ({ round: 0, people: new Map(), bots: 0 });

/** How many seekers a round of `players` starts with when `wanted` are asked for: never more than half of them. */
export const seekersFor = (wanted: number, players: number): number => Math.max(0, Math.min(Math.round(wanted), Math.max(1, Math.floor(players / 2)), players - 1));

/**
 * The seekers of the next round as indices into `places` (a person's key, or null for a paint-bot), and notes them
 * down. At most half the places seek.
 */
export function pickSeekers(book: TurnBook, places: readonly (string | null)[], wanted: number, rand: () => number = Math.random): number[] {
  const round = ++book.round;
  const present = places.filter((k): k is string => k !== null);
  // Someone new starts level with whoever has had the fewest turns (never several rounds in a row to catch up).
  const known = present.flatMap((k) => (book.people.has(k) ? [book.people.get(k)!.count] : []));
  const level = known.length ? Math.min(...known) : book.people.size ? book.bots : 0;
  for (const k of present) if (!book.people.has(k)) book.people.set(k, { count: level, last: -1 });

  const bots = places.flatMap((k, i) => (k === null ? [i] : []));
  const picked: number[] = [];
  const total = seekersFor(wanted, places.length);
  while (picked.length < total) {
    const free = places.flatMap((k, i) => (k !== null && !picked.includes(i) ? [i] : []));
    const rested = free.filter((i) => book.people.get(places[i]!)!.last < round - 1);
    const turn = (i: number) => book.people.get(places[i]!)!;
    const best = (list: number[]) => list.reduce((a, b) => (turn(b).count < turn(a).count || (turn(b).count === turn(a).count && turn(b).last < turn(a).last) ? b : a));
    const person = rested.length ? best(rested) : -1;
    if (bots.length && (person < 0 || book.bots < turn(person).count)) {
      picked.push(...bots.splice(Math.floor(rand() * bots.length) % bots.length, 1));
      book.bots++;
      continue;
    }
    const i = person >= 0 ? person : best(free);
    turn(i).count++;
    turn(i).last = round;
    picked.push(i);
  }
  return picked.sort((a, b) => a - b);
}
