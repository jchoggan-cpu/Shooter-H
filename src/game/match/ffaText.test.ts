import { describe, expect, it } from 'vitest';
import { FFA } from '../../config/constants';
import { boardPills, ordinal, placeLine, podiumSplit, points, textOn, topAndMe, winnerLine, type PlaceRow } from './ffaText';

const row = (index: number, place: number, pts: number, name = `P${index}`): PlaceRow => ({ index, place, name, color: FFA.colors[index], points: pts });
const board = [row(3, 1, 7, 'Ana'), row(0, 2, 4, 'You'), row(5, 2, 4, 'Pip'), row(1, 4, 2, 'Bo'), row(2, 5, 0, 'Cy')];

describe('Free-for-All words', () => {
  it('says places the friendly way', () => {
    expect([1, 2, 3, 4, 8, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '8th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st']);
    expect([points(0), points(1), points(4)]).toEqual(['0 pts', '1 pt', '4 pts']);
    expect(placeLine({ place: 2, points: 4 })).toBe('2nd · 4 pts');
  });

  it('the scoreboard shows your place and the leader, or who is chasing when you lead; watching shows the top two', () => {
    expect(boardPills(board, 0)).toEqual({ mine: board[1], other: board[0] });
    expect(boardPills(board, 3)).toEqual({ mine: board[0], other: board[1] });
    expect(boardPills(board, -1)).toEqual({ mine: board[0], other: board[1] });
    expect(boardPills([], 0)).toEqual({ mine: null, other: null });
    expect(boardPills([row(0, 1, 0)], 0)).toEqual({ mine: row(0, 1, 0), other: null });
  });

  it('the leaderboard row is the top three plus you when further down, nobody twice', () => {
    expect(topAndMe(board, 0).map((r) => r.index)).toEqual([3, 0, 5]);
    expect(topAndMe(board, 2).map((r) => r.index)).toEqual([3, 0, 5, 2]);
    expect(topAndMe(board, -1).map((r) => r.index)).toEqual([3, 0, 5]);
  });

  it('names the winner, you, or everyone sharing first place', () => {
    expect(winnerLine(board, 0)).toBe('Ana wins!');
    expect(winnerLine(board, 3)).toBe('You win!');
    expect(winnerLine([row(1, 1, 5, 'Ana'), row(2, 1, 5, 'Pip'), row(0, 3, 1)], 0)).toBe("It's a tie between Ana and Pip!");
    expect(winnerLine([row(1, 1, 2, 'Ana'), row(2, 1, 2, 'Pip'), row(4, 1, 2, 'Bo')], 0)).toBe("It's a tie between Ana, Pip and Bo!");
    expect(winnerLine([row(1, 1, 2, 'Ana'), row(0, 1, 2, 'Gus')], 0)).toBe("It's a tie between Ana and You!");
    // Nobody scored at all: no list of everyone.
    expect(winnerLine([row(1, 1, 0, 'Ana'), row(2, 1, 0, 'Pip'), row(0, 1, 0, 'Bo')], 0)).toBe("Nobody scored – it's a tie!");
    expect(winnerLine([], 0)).toBe("Nobody scored – it's a tie!");
    for (const s of [winnerLine(board, 0), winnerLine(board, 3)]) expect(s).not.toMatch(/kill|die|damage/i);
  });

  it('puts up to three places that scored on the podium, everyone else below it', () => {
    const r = [row(3, 1, 5), row(0, 2, 2), row(5, 3, 1), row(2, 4, 0), row(1, 4, 0)];
    expect(podiumSplit(r).podium.map((x) => x.index)).toEqual([3, 0, 5]);
    expect(podiumSplit(r).rest.map((x) => x.index)).toEqual([2, 1]);
    const one = [row(3, 1, 1), row(0, 2, 0), row(5, 2, 0)];
    expect(podiumSplit(one).podium.map((x) => x.index)).toEqual([3]);
    const none = [row(0, 1, 0), row(1, 1, 0)];
    expect(podiumSplit(none)).toEqual({ podium: [], rest: none });
  });

  it('keeps names readable on every paint colour: dark text on the light ones', () => {
    const dark = FFA.colors.filter((c) => textOn(c) !== '#ffffff');
    // Yellow and Lime at least get dark text; Purple and Blue white.
    for (const name of ['Yellow', 'Lime']) expect(dark).toContain(FFA.colors[FFA.colorNames.indexOf(name)]);
    for (const name of ['Purple', 'Blue']) expect(textOn(FFA.colors[FFA.colorNames.indexOf(name)])).toBe('#ffffff');
    expect(textOn('nonsense')).toBe('#ffffff');
  });
});
