import type { RosterEntry, TeamId } from './teams';

/**
 * Team Splat scoring and timer (pure). The functions update the state passed in (so the 60 Hz tick never
 * allocates) and touch nothing else, so they are tested like the rest of the game logic.
 */
export interface MatchRules {
  scoreToWin: number;
  /** Round length (s). */
  duration: number;
  feedSize: number;
  /**
   * Whether a paint-out scores a point for the shooter's team (Team Splat). False in Capture the Flag, where only
   * captures score (`captureScored`); paint-outs still count in the stats, awards and feed. Default true.
   */
  paintOutsScore?: boolean;
  /**
   * Free-for-All: a paint-out scores 1 point for the shooter themselves (`MatchState.points`), not a team; the first
   * to `scoreToWin` wins, at the bell the highest points (equal top points share first place). Default false.
   */
  perPlace?: boolean;
}

export interface ParticipantStats {
  /** Paint-outs scored. */
  paintOuts: number;
  /** Times painted out. */
  timesOut: number;
  /** Paintballs that left a splat anywhere (walls, floors, other players). */
  splatsPlaced: number;
  /** Splats landed on the other team. */
  splatsLanded: number;
}

/** Capture the Flag feed lines: someone grabbed, captured or returned a flag, or a dropped flag went home by itself. */
export type FlagFeedKind = 'grab' | 'capture' | 'return' | 'home';

export interface FeedEntry {
  /** Increasing id, so the HUD can key and fade each line. */
  id: number;
  /** Who did it (-1 for a flag going home by itself). */
  by: number;
  /** Who was painted out (-1 on flag lines). */
  victim: number;
  /** Absent: a paint-out. Otherwise a Capture the Flag line about the `flag` team's flag. */
  kind?: FlagFeedKind;
  flag?: TeamId;
  /** Match time it happened (s since the start). */
  at: number;
}

export type MatchWinner = TeamId | 'tie';

export interface MatchState {
  elapsed: number;
  timeLeft: number;
  scores: Record<TeamId, number>;
  /** Free-for-All: each place's points (paint-outs scored), by roster index; all 0 and unused in team modes. */
  points: number[];
  stats: ParticipantStats[];
  feed: FeedEntry[];
  feedSerial: number;
  over: boolean;
  winner: MatchWinner | null;
  /** Free-for-All: the places that finished first (one, or several sharing the top points), set when it ends. */
  leaders: number[];
  /** Why it ended: a team (or in Free-for-All someone) reached the score, or the timer ran out. */
  endReason: 'score' | 'time' | null;
}

export function createMatch(participants: number, rules: MatchRules): MatchState {
  return {
    elapsed: 0,
    timeLeft: rules.duration,
    scores: { pink: 0, teal: 0 },
    points: Array.from({ length: participants }, () => 0),
    stats: Array.from({ length: participants }, () => ({ paintOuts: 0, timesOut: 0, splatsPlaced: 0, splatsLanded: 0 })),
    feed: [],
    feedSerial: 0,
    over: false,
    winner: null,
    leaders: [],
    endReason: null,
  };
}

/** Higher score wins; equal scores are a tie. */
export const leader = (scores: Record<TeamId, number>): MatchWinner =>
  scores.pink > scores.teal ? 'pink' : scores.teal > scores.pink ? 'teal' : 'tie';

/** Runs the clock. Returns true on the tick the match ends because time ran out. */
export function tickMatch(m: MatchState, dt: number): boolean {
  if (m.over) return false;
  m.elapsed += dt;
  m.timeLeft = Math.max(0, m.timeLeft - dt);
  if (m.timeLeft > 1e-9) return false;
  m.timeLeft = 0;
  m.over = true;
  m.winner = leader(m.scores);
  m.leaders = topPlaces(m.points);
  m.endReason = 'time';
  return true;
}

/** A paintball from `shooter` left a splat somewhere (a wall, the floor, a player). */
export function recordSplat(m: MatchState, shooter: number): void {
  if (!m.over && m.stats[shooter]) m.stats[shooter].splatsPlaced++;
}

/** A splat that counted on the other team (`victim` is still in play or was just painted out). */
export function recordHit(m: MatchState, shooter: number): void {
  if (!m.over && m.stats[shooter]) m.stats[shooter].splatsLanded++;
}

/**
 * `shooter` painted out `victim`: the shooter's team scores, both get stats, a feed line is added. Returns true when
 * this paint-out wins the match. Ignored once the match is over.
 */
export function recordPaintOut(m: MatchState, shooter: number, victim: number, roster: readonly RosterEntry[], rules: MatchRules): boolean {
  if (m.over) return false;
  const team = roster[shooter].team;
  m.stats[shooter].paintOuts++;
  m.stats[victim].timesOut++;
  pushFeed(m, { id: ++m.feedSerial, by: shooter, victim, at: m.elapsed }, rules);
  if (rules.paintOutsScore === false) return false;
  if (rules.perPlace) {
    m.points[shooter]++;
    if (m.points[shooter] < rules.scoreToWin) return false;
    m.over = true;
    m.winner = 'tie';
    m.leaders = [shooter];
    m.endReason = 'score';
    return true;
  }
  m.scores[team]++;
  return reachedScore(m, team, rules);
}

/** Free-for-All: the places with the most points (all of them while everyone has the same; empty with nobody). */
export function topPlaces(points: readonly number[]): number[] {
  let best = -Infinity;
  for (const p of points) best = Math.max(best, p);
  const out: number[] = [];
  points.forEach((p, i) => {
    if (p === best) out.push(i);
  });
  return out;
}

/**
 * Free-for-All ranking (pure): every place, best first, by points, then fewer times painted out, then more splats
 * landed, then the lower index. Places with equal points share a place number (1, 1, 3 ...): points alone decide
 * who shares first.
 */
export function ffaRanking(points: readonly number[], stats: readonly ParticipantStats[]): { index: number; place: number }[] {
  const order = points.map((_, i) => i);
  const st = (i: number) => stats[i] ?? { paintOuts: 0, timesOut: 0, splatsPlaced: 0, splatsLanded: 0 };
  order.sort((a, b) => points[b] - points[a] || st(a).timesOut - st(b).timesOut || st(b).splatsLanded - st(a).splatsLanded || a - b);
  const out: { index: number; place: number }[] = [];
  order.forEach((index, k) => {
    const place = k > 0 && points[order[k - 1]] === points[index] ? out[k - 1].place : k + 1;
    out.push({ index, place });
  });
  return out;
}

/**
 * Free-for-All awards: Most Paint-Outs, Most Paint Spread and Best Dodger (painted out the fewest times among those
 * who scored; ties go to more points, then the lower index). An award nobody has earned has winner -1.
 */
export function ffaAwards(m: MatchState): Award[] {
  const best = (score: (i: number) => number[]) => bestOf(m.stats.length, score);
  const outs = best((i) => [m.stats[i].paintOuts, m.stats[i].splatsLanded]);
  const dodger = best((i) => [(m.points[i] ?? 0) > 0 ? 1 : 0, -m.stats[i].timesOut, m.points[i] ?? 0]);
  const outsValue = m.stats[outs]?.paintOuts ?? 0;
  const dodgeValue = m.stats[dodger]?.timesOut ?? 0;
  return [
    { title: 'Most Paint-Outs', detail: plural(outsValue, 'paint-out', 'paint-outs'), winner: outsValue > 0 ? outs : -1, value: outsValue },
    spreadAward(m),
    {
      title: 'Best Dodger',
      detail: `${plural(dodgeValue, 'time', 'times')} painted out`,
      winner: (m.points[dodger] ?? 0) > 0 ? dodger : -1,
      value: dodgeValue,
    },
  ];
}

/** Adds a line to the feed, keeping only the newest `rules.feedSize`. */
function pushFeed(m: MatchState, entry: FeedEntry, rules: MatchRules): void {
  m.feed.push(entry);
  if (m.feed.length > rules.feedSize) m.feed.splice(0, m.feed.length - rules.feedSize);
}

/** Ends the match when `team` has reached the target score; returns whether it did. */
function reachedScore(m: MatchState, team: TeamId, rules: MatchRules): boolean {
  if (m.scores[team] < rules.scoreToWin) return false;
  m.over = true;
  m.winner = team;
  m.endReason = 'score';
  return true;
}

/**
 * Capture the Flag: `team` captured a flag. The capture is already counted in `m.scores` (flagState.ts counts
 * captures straight into the match's scores object, so the score lives in one place); this ends the match when it
 * reaches the target. Returns true when that wins the match. Ignored once it is over.
 */
export function captureScored(m: MatchState, team: TeamId, rules: MatchRules): boolean {
  if (m.over) return false;
  return reachedScore(m, team, rules);
}

/** Capture the Flag: a feed line about the `flag` team's flag (`by` -1 when it went home by itself). */
export function recordFlagFeed(m: MatchState, kind: FlagFeedKind, by: number, flag: TeamId, rules: MatchRules): void {
  if (m.over && kind !== 'capture') return;
  pushFeed(m, { id: ++m.feedSerial, by, victim: -1, kind, flag, at: m.elapsed }, rules);
}

export interface Award {
  title: string;
  /** What it is for, in a few friendly words. */
  detail: string;
  /** Participant index, or -1 when nobody has earned it yet (it would only be a 0). */
  winner: number;
  value: number;
}

/**
 * The index (0..count-1) with the best score list, compared item by item (the first difference decides); full
 * ties go to the lower index, so the player wins a tie with a bot.
 */
export function bestOf(count: number, score: (i: number) => number[]): number {
  let a = 0;
  for (let b = 1; b < count; b++) {
    const sa = score(a);
    const sb = score(b);
    for (let k = 0; k < sa.length; k++)
      if (sb[k] !== sa[k]) {
        if (sb[k] > sa[k]) a = b;
        break;
      }
  }
  return a;
}

/**
 * End-of-round awards: Most Paint-Outs, Most Paint Spread (splats placed anywhere) and Best Teammate (painted out
 * the fewest times among those who painted someone out; ties go to more paint-outs, then to the lower index so the
 * player wins a tie with a bot). An award nobody has earned (a 0, or nobody painted out) has winner -1.
 */
export function awards(m: MatchState): Award[] {
  const best = (score: (i: number) => number[]) => bestOf(m.stats.length, score);
  const outs = best((i) => [m.stats[i].paintOuts, m.stats[i].splatsLanded]);
  // Best Teammate only counts players who painted someone out (otherwise standing still would win it).
  const mate = best((i) => [m.stats[i].paintOuts > 0 ? 1 : 0, -m.stats[i].timesOut, m.stats[i].paintOuts]);
  const outsValue = m.stats[outs].paintOuts;
  const mateValue = m.stats[mate].timesOut;
  return [
    { title: 'Most Paint-Outs', detail: plural(outsValue, 'paint-out', 'paint-outs'), winner: outsValue > 0 ? outs : -1, value: outsValue },
    spreadAward(m),
    {
      title: 'Best Teammate',
      detail: `${plural(mateValue, 'time', 'times')} painted out`,
      winner: m.stats[mate].paintOuts > 0 ? mate : -1,
      value: mateValue,
    },
  ];
}

/** Most Paint Spread: the most splats placed anywhere (shared by every game mode's awards). */
export function spreadAward(m: MatchState): Award {
  const spread = bestOf(m.stats.length, (i) => [m.stats[i].splatsPlaced]);
  const value = m.stats[spread]?.splatsPlaced ?? 0;
  return { title: 'Most Paint Spread', detail: plural(value, 'splat placed', 'splats placed'), winner: value > 0 ? spread : -1, value };
}

/** The word for a count, without the number: plural(1, 'splat', 'splats') is 'splat'. */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** "3:07" for the HUD timer. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Adds a skill effect to the ones showing: a new bounce pad from the same person replaces their old one, and past
 * `cap` the oldest effects make room (never the new one).
 */
export function addSkillShow<T extends { kind: string; index: number }>(list: T[], show: T, cap: number): void {
  if (show.kind === 'pad') {
    for (let k = list.length - 1; k >= 0; k--) if (list[k].kind === 'pad' && list[k].index === show.index) list.splice(k, 1);
  }
  const extra = list.length + 1 - cap;
  if (extra > 0) list.splice(0, extra);
  list.push(show);
}
