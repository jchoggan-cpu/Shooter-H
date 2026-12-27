import type { Vec3 } from '../world/mapTypes';
import { bestOf, captureScored, plural, recordFlagFeed, spreadAward, type Award, type MatchRules, type MatchState } from './matchState';
import { otherTeam, TEAMS, type TeamId } from './teams';

/**
 * Capture the Flag rules (pure). Each team has one flag; it is at home on its base pad, carried by someone of the
 * other team, or dropped on the ground with a timer. The functions update the state passed in and allocate nothing
 * per tick (like matchState.ts), so the 60 Hz step stays garbage-free; what happened is told through `emit`.
 *
 * - Anyone in play (not painted out, not away) walking within `grabRadius` of the other team's flag, at home or
 *   dropped, picks it up and carries it.
 * - Carrying it to within `captureRadius` of their own flag's home while their own flag is at home captures it:
 *   their team +1 and the flag goes home. Not while their own flag is away: get it back first.
 * - A carrier painted out (or leaving) drops it (`dropFlag`; where it lands is the caller's `land`, see
 *   flagPlacement.ts; with nowhere to land it goes home). A carrier whose feet jump further than `jumpDrop` in one
 *   step (put somewhere else without being painted out: a fall out of the map, a stuck bot moved) drops it where they
 *   last were. Whoever dropped a flag can't pick it up again until they have stepped out of reach (a paint-bot taking
 *   over a person's place doesn't just grab it back).
 * - A dropped flag touched by its own team goes home at once; touched by the other team it is picked up again;
 *   untouched for `returnTime` it goes home by itself.
 * - The first team to `capturesToWin` captures wins (`flagWinner`); the clock (matchState.ts) decides otherwise.
 *   `captures` is the match's own `scores` object when the runtime builds it (one count, never two to keep in step).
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
  /** Participant index that dropped it and may not pick it up again until they have been out of reach (-1: none). */
  noGrab: number;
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
  /** A carrier whose feet move further than this (m) in one step was put somewhere else: the flag drops. */
  jumpDrop: number;
}

export interface FlagMatchState {
  flags: Record<TeamId, FlagState>;
  /** Captures per team: the match's `scores` object itself when the runtime builds it (see `createFlags`). */
  captures: Record<TeamId, number>;
  stats: FlagStats[];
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
/** Where a flag dropped at (x, y, z) lands: writes the spot into `out` and returns true, or false (nowhere: it goes home). */
export type FlagLander = (x: number, y: number, z: number, out: [number, number, number]) => boolean;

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
  noGrab: -1,
});

/**
 * Both flags at home. `captures`: the object to count captures in; the runtime passes its match's `scores`, so the
 * score is stored once (Capture the Flag never scores paint-outs, so nothing else writes it).
 */
export function createFlags(homes: Record<TeamId, Vec3>, participants: number, captures: Record<TeamId, number> = { pink: 0, teal: 0 }): FlagMatchState {
  return {
    flags: { pink: freshFlag('pink', homes.pink), teal: freshFlag('teal', homes.teal) },
    captures,
    stats: Array.from({ length: participants }, () => ({ grabs: 0, captures: 0, returns: 0, carrierStops: 0 })),
  };
}

/** The team that reached `capturesToWin`, or null. */
export function flagWinner(s: FlagMatchState, rules: FlagRules): TeamId | null {
  for (const t of TEAMS) if (s.captures[t] >= rules.capturesToWin) return t;
  return null;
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

/** Puts a flag back on its pad (status, position, timer). The caller tells `emit` (return / home / capture). */
function sendHome(f: FlagState): void {
  f.status = 'home';
  f.carrier = -1;
  f.x = f.homeX;
  f.y = f.homeY;
  f.z = f.homeZ;
  f.returnIn = 0;
  f.noGrab = -1;
}

/** A landing spot, reused (no allocation per drop). */
const landed: [number, number, number] = [0, 0, 0];

/**
 * The carrier `index` drops the flag they carry at (x, y, z), with the return timer started; `land` (if given) moves
 * the spot onto the ground (flagPlacement.ts), and with nowhere to land the flag goes home at once ('drop' then
 * 'home' are told). `by`: who painted them out (-1 if nobody, e.g. they left); it counts as a carrier stop. The one
 * who dropped it can't pick it up again until they have been out of reach. Returns whether they carried a flag.
 */
export function dropFlag(s: FlagMatchState, index: number, x: number, y: number, z: number, by: number, rules: FlagRules, emit?: FlagListener, land?: FlagLander): boolean {
  const team = carriedBy(s, index);
  if (!team) return false;
  const f = s.flags[team];
  let home = false;
  if (land) {
    if (land(x, y, z, landed)) {
      x = landed[0];
      y = landed[1];
      z = landed[2];
    } else home = true;
  }
  f.status = 'dropped';
  f.carrier = -1;
  f.x = x;
  f.y = y;
  f.z = z;
  f.returnIn = rules.returnTime;
  f.noGrab = index;
  if (by >= 0 && s.stats[by]) s.stats[by].carrierStops++;
  emit?.('drop', team, index);
  if (home) {
    sendHome(f);
    emit?.('home', team, -1);
  }
  return true;
}

/**
 * One step of the flag rules: dropped flags' timers, carried flags following their carriers, then everyone in play
 * (in index order, so the lower index wins a tie) grabbing, returning and capturing. A carrier who is no longer in
 * play drops the flag where they stand (the runtime normally drops it first); one whose feet jumped further than
 * `jumpDrop` since the last step drops it where they last were; one who is gone from the list sends it home. Every
 * change is told through `emit`. Returns true on the step a team reaches `capturesToWin`. Does nothing once a team
 * has won.
 */
export function stepFlags(s: FlagMatchState, people: readonly FlagPerson[], dt: number, rules: FlagRules, emit?: FlagListener, land?: FlagLander): boolean {
  if (flagWinner(s, rules)) return false;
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
      if (!c) {
        sendHome(f);
        emit?.('home', t, -1);
      } else if (!c.inPlay) dropFlag(s, f.carrier, c.x, c.y, c.z, -1, rules, emit, land);
      else if ((c.x - f.x) * (c.x - f.x) + (c.y - f.y) * (c.y - f.y) + (c.z - f.z) * (c.z - f.z) > rules.jumpDrop * rules.jumpDrop)
        // Put somewhere else in one step (not by a paint-out): the flag stays where they last were.
        dropFlag(s, f.carrier, f.x, f.y, f.z, -1, rules, emit, land);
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
    // The other team's flag, at home or dropped: picked up (not by the one who just dropped it, until they step away).
    const reach = enemy.status !== 'carried' && withinReach(p.x, p.y, p.z, enemy.x, enemy.y, enemy.z, rules.grabRadius, rules.reachHeight);
    if (enemy.noGrab === i && !reach) enemy.noGrab = -1;
    if (reach && enemy.noGrab !== i) {
      enemy.status = 'carried';
      enemy.carrier = i;
      enemy.returnIn = 0;
      enemy.noGrab = -1;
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
      if (s.captures[p.team] >= rules.capturesToWin) return true;
    }
  }
  return false;
}

/**
 * What a flag event does to the match (the runtime's glue, pure): a feed line for a grab, capture, return or a flag
 * going home by itself (a drop has none), and a capture ending the match when it reaches the target (the capture is
 * already counted, as `captures` is the match's scores object). Returns true when the match was won.
 */
export function flagEventToMatch(m: MatchState, kind: FlagEventKind, team: TeamId, by: number, rules: MatchRules): boolean {
  if (kind === 'drop') return false;
  recordFlagFeed(m, kind, by, team, rules);
  return kind === 'capture' && captureScored(m, otherTeam(team), rules);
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
