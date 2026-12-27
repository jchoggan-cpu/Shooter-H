import type { Vec3 } from '../world/mapTypes';
import { bestOf, plural, spreadAward, type Award, type MatchState } from './matchState';
import { TEAMS, type TeamId } from './teams';

/**
 * Capture the Flag rules (pure). Each team has one flag; it is at home on its base pad, carried by someone of the
 * other team, or dropped on the ground with a timer. The functions update the state passed in and allocate nothing
 * per tick (like matchState.ts), so the 60 Hz step stays garbage-free; what happened is told through `emit`.
 *
 * - Anyone in play (not painted out, not away) walking within `grabRadius` of the other team's flag, at home or
 *   dropped, picks it up and carries it.
 * - Carrying it to within `captureRadius` of their own flag's home while their own flag is at home captures it:
 *   their team +1 and the flag goes home. Not while their own flag is away: get it back first.
 * - A carrier painted out (or leaving) drops it (`dropFlag`; where it lands is the caller's, see flagPlacement.ts).
 * - A dropped flag touched by its own team goes home at once; touched by the other team it is picked up again;
 *   untouched for `returnTime` it goes home by itself.
 * - The first team to `capturesToWin` captures wins (`winner`); the clock (matchState.ts) decides otherwise.
 */
export type FlagStatus = 'home' | 'carried' | 'dropped';

export interface FlagState {
  /** The team this flag belongs to. */
  team: TeamId;
  status: FlagStatus;
  /** Participant index carrying it (-1 unless carried). */
  carrier: number;
  /** Where it is now: its home spot, the carrier's feet, or where it lies. */
  x: number;
  y: number;
  z: number;
  /** Its home spot on the team's base pad. */
  homeX: number;
  homeY: number;
  homeZ: number;
  /** Seconds until a dropped flag goes home by itself (0 unless dropped). */
  returnIn: number;
}

export interface FlagStats {
  /** Times this one picked up the other team's flag. */
  grabs: number;
  captures: number;
  /** Times this one touched their own dropped flag and sent it home. */
  returns: number;
  /** Paint-outs of the other team's carrier (the flag dropped). */
  carrierStops: number;
}

export interface FlagRules {
  grabRadius: number;
  captureRadius: number;
  /** Up or down (m) still within reach of a flag. */
  reachHeight: number;
  returnTime: number;
  capturesToWin: number;
}

export interface FlagMatchState {
  flags: Record<TeamId, FlagState>;
  captures: Record<TeamId, number>;
  stats: FlagStats[];
  /** The team that reached `capturesToWin` (null until then). */
  winner: TeamId | null;
}

/** Someone as the flag rules see them (the runtime keeps one reused object per participant). */
export interface FlagPerson {
  team: TeamId;
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  /** Not painted out and not away. */
  inPlay: boolean;
}

/** What happened: `team` is the flag's team, `by` who did it (-1 when nobody did, e.g. a flag going home by itself). */
export type FlagEventKind = 'grab' | 'capture' | 'return' | 'home' | 'drop';
export type FlagListener = (kind: FlagEventKind, team: TeamId, by: number) => void;

const freshFlag = (team: TeamId, home: Vec3): FlagState => ({
  team,
  status: 'home',
  carrier: -1,
  x: home[0],
  y: home[1],
  z: home[2],
  homeX: home[0],
  homeY: home[1],
  homeZ: home[2],
  returnIn: 0,
});

export function createFlags(homes: Record<TeamId, Vec3>, participants: number): FlagMatchState {
  return {
    flags: { pink: freshFlag('pink', homes.pink), teal: freshFlag('teal', homes.teal) },
    captures: { pink: 0, teal: 0 },
    stats: Array.from({ length: participants }, () => ({ grabs: 0, captures: 0, returns: 0, carrierStops: 0 })),
    winner: null,
  };
}

/** Within reach: horizontally within `radius` and within `reachHeight` up or down. */
export const withinReach = (px: number, py: number, pz: number, x: number, y: number, z: number, radius: number, reachHeight: number): boolean =>
  (px - x) * (px - x) + (pz - z) * (pz - z) <= radius * radius && Math.abs(py - y) <= reachHeight;

/** The team whose flag participant `index` carries, or null. */
export function carriedBy(s: FlagMatchState, index: number): TeamId | null {
  if (index < 0) return null;
  for (const t of TEAMS) if (s.flags[t].status === 'carried' && s.flags[t].carrier === index) return t;
  return null;
}

/** Sends a flag home (status, position, timer), telling `emit` with `kind` (return / home / capture are the caller's). */
function sendHome(f: FlagState): void {
  f.status = 'home';
  f.carrier = -1;
  f.x = f.homeX;
  f.y = f.homeY;
  f.z = f.homeZ;
  f.returnIn = 0;
}

/**
 * The carrier `index` drops the flag they carry at (x, y, z) (already snapped to the ground by the caller), with
 * the return timer started. `by`: who painted them out (-1 if nobody, e.g. they left); it counts as a carrier stop.
 * Returns whether they carried a flag.
 */
export function dropFlag(s: FlagMatchState, index: number, x: number, y: number, z: number, by: number, rules: FlagRules, emit?: FlagListener): boolean {
  const team = carriedBy(s, index);
  if (!team) return false;
  const f = s.flags[team];
  f.status = 'dropped';
  f.carrier = -1;
  f.x = x;
  f.y = y;
  f.z = z;
  f.returnIn = rules.returnTime;
  if (by >= 0 && s.stats[by]) s.stats[by].carrierStops++;
  emit?.('drop', team, index);
  return true;
}

/**
 * One step of the flag rules: dropped flags' timers, carried flags following their carriers, then everyone in play
 * (in index order, so the lower index wins a tie) grabbing, returning and capturing. A carrier who is no longer in
 * play drops the flag where they stand (the runtime normally drops it first, at a spot on the nav grid). Returns
 * true on the step a team reaches `capturesToWin`. Does nothing once a team has won.
 */
export function stepFlags(s: FlagMatchState, people: readonly FlagPerson[], dt: number, rules: FlagRules, emit?: FlagListener): boolean {
  if (s.winner) return false;
  for (const t of TEAMS) {
    const f = s.flags[t];
    if (f.status === 'dropped') {
      f.returnIn = Math.max(0, f.returnIn - dt);
      if (f.returnIn <= 1e-9) {
        sendHome(f);
        emit?.('home', t, -1);
      }
    } else if (f.status === 'carried') {
      const c = people[f.carrier];
      if (!c) sendHome(f);
      else if (!c.inPlay) dropFlag(s, f.carrier, c.x, c.y, c.z, -1, rules, emit);
      else {
        f.x = c.x;
        f.y = c.y;
        f.z = c.z;
      }
    }
  }
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (!p.inPlay) continue;
    const own = s.flags[p.team];
    const enemyTeam: TeamId = p.team === 'pink' ? 'teal' : 'pink';
    const enemy = s.flags[enemyTeam];
    // Own flag lying on the ground: touched, it goes home.
    if (own.status === 'dropped' && withinReach(p.x, p.y, p.z, own.x, own.y, own.z, rules.grabRadius, rules.reachHeight)) {
      sendHome(own);
      if (s.stats[i]) s.stats[i].returns++;
      emit?.('return', p.team, i);
    }
    // The other team's flag, at home or dropped: picked up.
    if (enemy.status !== 'carried' && withinReach(p.x, p.y, p.z, enemy.x, enemy.y, enemy.z, rules.grabRadius, rules.reachHeight)) {
      enemy.status = 'carried';
      enemy.carrier = i;
      enemy.returnIn = 0;
      enemy.x = p.x;
      enemy.y = p.y;
      enemy.z = p.z;
      if (s.stats[i]) s.stats[i].grabs++;
      emit?.('grab', enemyTeam, i);
    }
    // Carrying it home while their own flag is home: a capture.
    if (
      enemy.status === 'carried' &&
      enemy.carrier === i &&
      own.status === 'home' &&
      withinReach(p.x, p.y, p.z, own.homeX, own.homeY, own.homeZ, rules.captureRadius, rules.reachHeight)
    ) {
      sendHome(enemy);
      s.captures[p.team]++;
      if (s.stats[i]) s.stats[i].captures++;
      emit?.('capture', enemyTeam, i);
      if (s.captures[p.team] >= rules.capturesToWin) {
        s.winner = p.team;
        return true;
      }
    }
  }
  return false;
}

/**
 * Capture the Flag awards: Flag Hero (most captures; ties go to more grabs), Best Defender (most returns plus
 * paint-outs of the other team's carrier; ties go to more returns) and Most Paint Spread. Full ties go to the lower
 * index (the player wins a tie with a bot); an award nobody has earned (a 0) has winner -1.
 */
export function flagAwards(m: MatchState, s: FlagMatchState): Award[] {
  const n = Math.min(m.stats.length, s.stats.length);
  const st = s.stats;
  const hero = bestOf(n, (i) => [st[i].captures, st[i].grabs]);
  const defender = bestOf(n, (i) => [st[i].returns + st[i].carrierStops, st[i].returns]);
  const h = st[hero] ?? { captures: 0, grabs: 0, returns: 0, carrierStops: 0 };
  const d = st[defender] ?? { captures: 0, grabs: 0, returns: 0, carrierStops: 0 };
  const defended = d.returns + d.carrierStops;
  return [
    {
      title: 'Flag Hero',
      detail: h.captures > 0 ? plural(h.captures, 'capture', 'captures') : plural(h.grabs, 'grab', 'grabs'),
      winner: h.captures > 0 || h.grabs > 0 ? hero : -1,
      value: h.captures > 0 ? h.captures : h.grabs,
    },
    { title: 'Best Defender', detail: `${plural(defended, 'flag save', 'flag saves')}`, winner: defended > 0 ? defender : -1, value: defended },
    spreadAward(m),
  ];
}
