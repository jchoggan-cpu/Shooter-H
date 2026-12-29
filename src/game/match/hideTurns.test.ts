import { describe, expect, it } from 'vitest';
import { freshTurns, pickSeekers } from './hideTurns';

const rand = () => 0.5;
const rounds = (places: (string | null)[], wanted: number, n: number) => {
  const book = freshTurns();
  return Array.from({ length: n }, () => pickSeekers(book, places, wanted, rand));
};

describe('whose turn it is to seek', () => {
  it('alone with paint-bots: seeks one round, hides the next', () => {
    expect(rounds(['me', null, null, null], 1, 6).map((r) => r.includes(0))).toEqual([true, false, true, false, true, false]);
    // Two seekers: never two rounds running either.
    const two = rounds(['me', null, null, null, null, null], 2, 6);
    expect(two.map((r) => r.length)).toEqual([2, 2, 2, 2, 2, 2]);
    for (let i = 1; i < two.length; i++) expect(two[i].includes(0) && two[i - 1].includes(0)).toBe(false);
  });

  it('takes everyone in turn, then a round where all the people hide', () => {
    expect(rounds(['a', 'b', 'c', null], 1, 8)).toEqual([[0], [1], [2], [3], [0], [1], [2], [3]]);
  });

  it('is fair among eight people without paint-bots', () => {
    const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    for (const wanted of [1, 2, 3]) {
      const count = people.map(() => 0);
      for (const r of rounds(people, wanted, 40)) {
        expect(new Set(r).size).toBe(wanted);
        for (const i of r) count[i]++;
      }
      expect(Math.max(...count) - Math.min(...count)).toBeLessThanOrEqual(1);
    }
    expect(rounds(['a', 'b'], 1, 4)).toEqual([[0], [1], [0], [1]]);
  });

  it('never has more than half the players seek', () => {
    expect(rounds(['a', 'b'], 3, 1)[0]).toHaveLength(1);
    expect(rounds(['a', null, null], 3, 1)[0]).toHaveLength(1);
    expect(rounds(['a', null, null, null], 3, 1)[0]).toHaveLength(2);
    expect(rounds(['a', 'b', null, null, null, null], 3, 1)[0]).toHaveLength(3);
  });

  it('starts a newcomer level with the others, and knows people by who they are', () => {
    const book = freshTurns();
    for (let i = 0; i < 8; i++) pickSeekers(book, ['a', 'b', null], 1, rand);
    const next = Array.from({ length: 4 }, () => pickSeekers(book, ['new', 'b', 'a', null], 1, rand)[0]);
    // Not the newcomer again and again.
    expect(next.filter((i) => i === 0).length).toBeLessThanOrEqual(2);
    expect(new Set(next).size).toBe(4);
  });
});
