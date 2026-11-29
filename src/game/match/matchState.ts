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

export interface FeedEntry {
  /** Increasing id, so the HUD can key and fade each line. */
  id: number;
  by: number;
  victim: number;
  /** Match time it happened (s since the start). */
  at: number;
}

export type MatchWinner = TeamId | 'tie';

export interface MatchState {
  elapsed: number;
  timeLeft: number;
  scores: Record<TeamId, number>;
  stats: ParticipantStats[];
  feed: FeedEntry[];
  feedSerial: number;
  over: boolean;
  winner: MatchWinner | null;
  /** Why it ended: a team reached the score, or the timer ran out. */
  endReason: 'score' | 'time' | null;
}

export function createMatch(participants: number, rules: MatchRules): MatchState {
  return {
    elapsed: 0,
    timeLeft: rules.duration,
    scores: { pink: 0, teal: 0 },
    stats: Array.from({ length: participants }, () => ({ paintOuts: 0, timesOut: 0, splatsPlaced: 0, splatsLanded: 0 })),
    feed: [],
    feedSerial: 0,
    over: false,
    winner: null,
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
  m.scores[team]++;
  m.stats[shooter].paintOuts++;
  m.stats[victim].timesOut++;
  m.feed.push({ id: ++m.feedSerial, by: shooter, victim, at: m.elapsed });
  if (m.feed.length > rules.feedSize) m.feed.splice(0, m.feed.length - rules.feedSize);
  if (m.scores[team] < rules.scoreToWin) return false;
  m.over = true;
  m.winner = team;
  m.endReason = 'score';
  return true;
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
 * End-of-round awards: Most Paint-Outs, Most Paint Spread (splats placed anywhere) and Best Teammate (painted out
 * the fewest times among those who painted someone out; ties go to more paint-outs, then to the lower index so the
 * player wins a tie with a bot). An award nobody has earned (a 0, or nobody painted out) has winner -1.
 */
export function awards(m: MatchState): Award[] {
  const idx = m.stats.map((_, i) => i);
  const best = (score: (i: number) => number[]) =>
    idx.reduce((a, b) => {
      const sa = score(a);
      const sb = score(b);
      for (let k = 0; k < sa.length; k++) if (sb[k] !== sa[k]) return sb[k] > sa[k] ? b : a;
      return a;
    });
  const outs = best((i) => [m.stats[i].paintOuts, m.stats[i].splatsLanded]);
  const spread = best((i) => [m.stats[i].splatsPlaced]);
  // Best Teammate only counts players who painted someone out (otherwise standing still would win it).
  const mate = best((i) => [m.stats[i].paintOuts > 0 ? 1 : 0, -m.stats[i].timesOut, m.stats[i].paintOuts]);
  const outsValue = m.stats[outs].paintOuts;
  const spreadValue = m.stats[spread].splatsPlaced;
  const mateValue = m.stats[mate].timesOut;
  return [
    { title: 'Most Paint-Outs', detail: plural(outsValue, 'paint-out', 'paint-outs'), winner: outsValue > 0 ? outs : -1, value: outsValue },
    { title: 'Most Paint Spread', detail: plural(spreadValue, 'splat placed', 'splats placed'), winner: spreadValue > 0 ? spread : -1, value: spreadValue },
    {
      title: 'Best Teammate',
      detail: `${plural(mateValue, 'time', 'times')} painted out`,
      winner: m.stats[mate].paintOuts > 0 ? mate : -1,
      value: mateValue,
    },
  ];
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
