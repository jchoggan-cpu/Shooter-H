import { describe, expect, it } from 'vitest';
import { FFA, MATCH } from '../../config/constants';
import { addSkillShow, awards, bestOf, captureScored, createMatch, ffaAwards, ffaRanking, recordFlagFeed, spreadAward, formatClock, leader, plural, recordHit, recordPaintOut, recordSplat, tickMatch, type MatchRules } from './matchState';
import { buildFfaRoster, buildRoster } from './teams';

const RULES: MatchRules = { scoreToWin: MATCH.scoreToWin, duration: MATCH.duration, feedSize: MATCH.feedSize };
const roster = buildRoster(4, { level: 'rookie', playerHits: 3, botHits: 3 }, () => 0.5);
// Indices 0-3 are Pink (0 = the player), 4-7 Teal.

describe('Team Splat match', () => {
  it('scores a paint-out for the shooter’s team and feeds it', () => {
    const m = createMatch(8, RULES);
    expect(recordPaintOut(m, 0, 5, roster, RULES)).toBe(false);
    recordPaintOut(m, 6, 1, roster, RULES);
    expect(m.scores).toEqual({ pink: 1, teal: 1 });
    expect(m.stats[0].paintOuts).toBe(1);
    expect(m.stats[5].timesOut).toBe(1);
    expect(m.feed.map((f) => [f.by, f.victim])).toEqual([
      [0, 5],
      [6, 1],
    ]);
  });

  it('keeps only the last few feed lines', () => {
    const m = createMatch(8, RULES);
    for (let i = 0; i < 9; i++) recordPaintOut(m, 4, 1, roster, RULES);
    expect(m.feed).toHaveLength(RULES.feedSize);
    expect(m.feed.at(-1)!.id).toBe(9);
  });

  it('ends when a team reaches the target score, and ignores anything after', () => {
    const m = createMatch(8, RULES);
    for (let i = 0; i < RULES.scoreToWin - 1; i++) expect(recordPaintOut(m, 2, 7, roster, RULES)).toBe(false);
    expect(m.over).toBe(false);
    expect(recordPaintOut(m, 3, 4, roster, RULES)).toBe(true);
    expect(m).toMatchObject({ over: true, winner: 'pink', endReason: 'score' });
    expect(recordPaintOut(m, 4, 0, roster, RULES)).toBe(false);
    expect(m.scores).toEqual({ pink: 25, teal: 0 });
    expect(tickMatch(m, 1)).toBe(false);
  });

  it('ends when the clock runs out: the higher score wins', () => {
    const m = createMatch(8, RULES);
    recordPaintOut(m, 5, 0, roster, RULES);
    let ended = 0;
    for (let i = 0; i < RULES.duration * 60 + 5; i++) if (tickMatch(m, 1 / 60)) ended++;
    expect(ended).toBe(1);
    expect(m).toMatchObject({ over: true, winner: 'teal', endReason: 'time', timeLeft: 0 });
    expect(m.elapsed).toBeCloseTo(RULES.duration, 1);
  });

  it('is a tie when the clock runs out on equal scores', () => {
    const m = createMatch(8, RULES);
    recordPaintOut(m, 5, 0, roster, RULES);
    recordPaintOut(m, 0, 5, roster, RULES);
    expect(tickMatch(m, RULES.duration + 1)).toBe(true);
    expect(m.winner).toBe('tie');
    expect(leader({ pink: 0, teal: 0 })).toBe('tie');
  });

  it('hands out awards: most paint-outs, most paint spread, best teammate', () => {
    const m = createMatch(8, RULES);
    recordPaintOut(m, 6, 0, roster, RULES);
    recordPaintOut(m, 6, 0, roster, RULES);
    recordPaintOut(m, 1, 6, roster, RULES);
    for (let i = 0; i < 12; i++) recordSplat(m, 3);
    recordHit(m, 6);
    for (const i of [1, 2, 3, 4, 5, 7]) recordPaintOut(m, 0, i, roster, RULES);
    const a = awards(m);
    expect(a.map((x) => x.title)).toEqual(['Most Paint-Outs', 'Most Paint Spread', 'Best Teammate']);
    expect(a[0]).toMatchObject({ winner: 0, value: 6 });
    expect(a[1]).toMatchObject({ winner: 3, value: 12 });
    // Never painted out, with the most paint-outs among those: Teal's index 6 has 2... but was painted out once.
    // Indices 0 (out twice) and 6 (out once) are out; others were painted out by the player except none: 7 was too.
    expect(m.stats[a[2].winner].timesOut).toBe(Math.min(...m.stats.map((s) => s.timesOut)));
  });

  it('gives nobody an award that would only be a 0', () => {
    const m = createMatch(8, RULES);
    expect(awards(m).map((a) => a.winner)).toEqual([-1, -1, -1]);
    recordSplat(m, 5);
    const a = awards(m);
    expect(a[0].winner).toBe(-1);
    expect(a[1]).toMatchObject({ winner: 5, value: 1 });
    expect(a[2].winner).toBe(-1);
    recordPaintOut(m, 6, 2, roster, RULES);
    expect(awards(m)[2]).toMatchObject({ winner: 6, value: 0 });
  });

  it('formats the clock', () => {
    expect(formatClock(300)).toBe('5:00');
    expect(formatClock(187.2)).toBe('3:08');
    expect(formatClock(9)).toBe('0:09');
    expect(formatClock(0)).toBe('0:00');
  });
});

describe('plural', () => {
  it('uses the singular word only for exactly one', () => {
    expect(plural(1, 'splat', 'splats')).toBe('splat');
    expect(plural(0, 'splat', 'splats')).toBe('splats');
    expect(plural(2, 'time', 'times')).toBe('times');
  });
});

describe('addSkillShow', () => {
  const show = (kind: string, index: number, at: number) => ({ kind, index, at });
  it('past the cap the oldest go, never the new one', () => {
    const list: ReturnType<typeof show>[] = [];
    for (let k = 0; k < 30; k++) addSkillShow(list, show('stomp', k % 4, k), MATCH.maxSkillShows);
    expect(list.length).toBe(MATCH.maxSkillShows);
    expect(list.at(-1)!.at).toBe(29);
    expect(list[0].at).toBe(30 - MATCH.maxSkillShows);
  });
  it("a new pad replaces the same person's old pad only", () => {
    const list = [show('pad', 1, 0), show('pad', 2, 1), show('stomp', 1, 2)];
    addSkillShow(list, show('pad', 1, 3), 24);
    expect(list.map((s) => `${s.kind}${s.index}@${s.at}`)).toEqual(['pad2@1', 'stomp1@2', 'pad1@3']);
  });
});

describe('Capture the Flag scoring (matchState)', () => {
  const FLAG_RULES: MatchRules = { scoreToWin: 3, duration: 300, feedSize: MATCH.feedSize, paintOutsScore: false };

  it('counts paint-outs in the stats and feed but never scores them', () => {
    const m = createMatch(8, FLAG_RULES);
    for (let i = 0; i < 10; i++) expect(recordPaintOut(m, 0, 5, roster, FLAG_RULES)).toBe(false);
    expect(m.scores).toEqual({ pink: 0, teal: 0 });
    expect(m.stats[0].paintOuts).toBe(10);
    expect(m.over).toBe(false);
    expect(m.feed.at(-1)).toMatchObject({ by: 0, victim: 5 });
  });

  it('ends at the target once the captures (counted into the scores by the flag rules) reach it', () => {
    const m = createMatch(8, FLAG_RULES);
    m.scores.teal = 2;
    expect(captureScored(m, 'teal', FLAG_RULES)).toBe(false);
    expect(m.over).toBe(false);
    m.scores.teal = 3;
    expect(captureScored(m, 'teal', FLAG_RULES)).toBe(true);
    expect(m).toMatchObject({ over: true, winner: 'teal', endReason: 'score', scores: { pink: 0, teal: 3 } });
    m.scores.pink = 3;
    expect(captureScored(m, 'pink', FLAG_RULES)).toBe(false);
    expect(m.winner).toBe('teal');
  });

  it('a level score when time runs out is a tie', () => {
    const m = createMatch(8, FLAG_RULES);
    m.scores.pink = 1;
    m.scores.teal = 1;
    expect(tickMatch(m, 301)).toBe(true);
    expect(m.winner).toBe('tie');
  });

  it('adds flag lines to the same feed, with their kind and flag', () => {
    const m = createMatch(8, FLAG_RULES);
    recordFlagFeed(m, 'grab', 4, 'pink', FLAG_RULES);
    recordFlagFeed(m, 'home', -1, 'pink', FLAG_RULES);
    expect(m.feed.map((f) => [f.kind, f.by, f.flag, f.victim])).toEqual([
      ['grab', 4, 'pink', -1],
      ['home', -1, 'pink', -1],
    ]);
  });

  it('Team Splat rules without paintOutsScore still score paint-outs', () => {
    const m = createMatch(8, RULES);
    recordPaintOut(m, 0, 5, roster, RULES);
    expect(m.scores.pink).toBe(1);
  });
});

describe('bestOf and spreadAward', () => {
  it('compares item by item and gives full ties to the lower index', () => {
    const scores = [
      [1, 5],
      [2, 0],
      [2, 0],
    ];
    expect(bestOf(3, (i) => scores[i])).toBe(1);
    expect(bestOf(1, () => [0])).toBe(0);
  });

  it('Most Paint Spread goes to nobody at 0', () => {
    const m = createMatch(4, RULES);
    expect(spreadAward(m).winner).toBe(-1);
    recordSplat(m, 2);
    expect(spreadAward(m)).toMatchObject({ winner: 2, value: 1, detail: 'splat placed' });
  });
});

describe('Free-for-All match', () => {
  const FFA_RULES: MatchRules = { scoreToWin: FFA.scoreToWin, duration: FFA.duration, feedSize: MATCH.feedSize, perPlace: true };
  const ffa = buildFfaRoster(6, { level: 'rookie', playerHits: 3, botHits: 3 }, () => 0.5);

  it('scores a paint-out for the shooter themselves, never a team, and feeds it', () => {
    const m = createMatch(6, FFA_RULES);
    // 0 and 2 are both "pink" in the roster, but nobody shares a side in Free-for-All.
    expect(ffa[0].team).toBe(ffa[2].team);
    expect(recordPaintOut(m, 0, 2, ffa, FFA_RULES)).toBe(false);
    recordPaintOut(m, 3, 0, ffa, FFA_RULES);
    recordPaintOut(m, 3, 5, ffa, FFA_RULES);
    expect(m.points).toEqual([1, 0, 0, 2, 0, 0]);
    expect(m.scores).toEqual({ pink: 0, teal: 0 });
    expect(m.feed.map((f) => [f.by, f.victim])).toEqual([
      [0, 2],
      [3, 0],
      [3, 5],
    ]);
  });

  it('ends when someone reaches the target, with them alone in first place, and ignores anything after', () => {
    const m = createMatch(6, FFA_RULES);
    for (let i = 0; i < FFA.scoreToWin - 1; i++) expect(recordPaintOut(m, 4, i % 2 ? 1 : 2, ffa, FFA_RULES)).toBe(false);
    recordPaintOut(m, 1, 4, ffa, FFA_RULES);
    expect(recordPaintOut(m, 4, 3, ffa, FFA_RULES)).toBe(true);
    expect(m).toMatchObject({ over: true, endReason: 'score' });
    expect(recordPaintOut(m, 0, 4, ffa, FFA_RULES)).toBe(false);
    expect(m.points[4]).toBe(FFA.scoreToWin);
    expect(m.points[0]).toBe(0);
  });

  it('at the bell the highest points win; equal top points share first place', () => {
    const m = createMatch(6, FFA_RULES);
    recordPaintOut(m, 2, 0, ffa, FFA_RULES);
    recordPaintOut(m, 5, 0, ffa, FFA_RULES);
    recordPaintOut(m, 1, 0, ffa, FFA_RULES);
    recordPaintOut(m, 5, 3, ffa, FFA_RULES);
    recordPaintOut(m, 2, 3, ffa, FFA_RULES);
    expect(tickMatch(m, FFA.duration)).toBe(true);
    expect(m).toMatchObject({ over: true, endReason: 'time' });
    const firsts = ffaRanking(m.points, m.stats).filter((r) => r.place === 1).map((r) => r.index).sort();
    expect(firsts).toEqual([2, 5]);
  });

  it('without stats (the HUD on every device) ranks by points, then the lower index', () => {
    expect(ffaRanking([2, 5, 2, 0], []).map((r) => [r.index, r.place])).toEqual([
      [1, 1],
      [0, 2],
      [2, 2],
      [3, 4],
    ]);
  });

  it('ranks by points, then fewer times painted out, then splats landed, then the lower index; equal points share a place', () => {
    const st = (timesOut: number, splatsLanded = 0) => ({ paintOuts: 0, timesOut, splatsPlaced: 0, splatsLanded });
    const r = ffaRanking([3, 5, 3, 0, 3], [st(2), st(9), st(1), st(0), st(2, 4)]);
    expect(r.map((x) => x.index)).toEqual([1, 2, 4, 0, 3]);
    expect(r.map((x) => x.place)).toEqual([1, 2, 2, 2, 5]);
    expect(ffaRanking([2, 2], [st(0), st(0)]).map((x) => [x.index, x.place])).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it('awards Most Paint-Outs, Most Paint Spread and Best Dodger (fewest times painted out among those who scored)', () => {
    const m = createMatch(6, FFA_RULES);
    expect(ffaAwards(m).map((a) => [a.title, a.winner])).toEqual([
      ['Most Paint-Outs', -1],
      ['Most Paint Spread', -1],
      ['Best Dodger', -1],
    ]);
    recordPaintOut(m, 1, 0, ffa, FFA_RULES);
    recordPaintOut(m, 1, 2, ffa, FFA_RULES);
    recordPaintOut(m, 2, 1, ffa, FFA_RULES);
    recordPaintOut(m, 5, 1, ffa, FFA_RULES);
    // 3 never scored and was never painted out: no Best Dodger for standing still.
    recordSplat(m, 2);
    recordSplat(m, 2);
    const a = ffaAwards(m);
    expect(a[0]).toMatchObject({ title: 'Most Paint-Outs', winner: 1, value: 2 });
    expect(a[1]).toMatchObject({ title: 'Most Paint Spread', winner: 2, value: 2 });
    // 5 scored and was never painted out (2 was once, 1 twice).
    expect(a[2]).toMatchObject({ title: 'Best Dodger', winner: 5, value: 0, detail: 'times painted out' });
    for (const x of a) expect(`${x.title} ${x.detail}`).not.toMatch(/kill|die|damage/i);
  });
});
