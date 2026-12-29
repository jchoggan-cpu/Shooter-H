import { HIDE, type BotLevelId } from '../../config/constants';
import type { BallPitDef } from '../world/mapTypes';
import { nextGoal, setGoal, yawToward, wrapAngle, type BotMemory } from './botBrain';
import type { FlagGoal } from './botFlag';
import type { TeamGoals } from './botGoals';
import { chooseSpot, type HideSpot } from './hideSpots';

/**
 * Hide-and-Seek bots (pure). Nobody cheats: a seeker bot is never told where anyone hides. It walks from place to place
 * (nearest unchecked first, sharing with the other seeker bots which are done), looks round at each, follows noises
 * to roughly where they came from, and notices someone only after they have been in clear sight for a moment (longer when
 * they are far off or keep still). Once it has noticed someone, the usual brain (`think`) aims, chases and fires.
 *
 * A hider bot walks to a tucked-away spot and keeps still. When a seeker comes close but looks elsewhere it may
 * slip away; when one has clearly seen it, it runs for another spot.
 */
export type HideBotLevel = { readonly [K in keyof (typeof HIDE.bots)[BotLevelId]]: number };

/** Bot level `id` on this map: a small one would be far too easy to search otherwise. */
export function hideLevelOn(id: BotLevelId, map: { id: string; size: number }): HideBotLevel {
  const l = HIDE.bots[id];
  const k = (HIDE.botsSize / map.size) ** HIDE.smallMap;
  const ease = HIDE.mapEase[map.id] ?? 1;
  return { ...l, notice: (l.notice * k) / ease, follow: (l.follow / Math.max(1, k)) * Math.min(1, ease) };
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/** What the seeker bots have checked so far, shared by all of them (they would call it out to each other). */
export class SearchBoard {
  readonly points: Point[] = [];
  readonly checkedAt: number[] = [];
  /** Which bot is on its way there (-1: nobody). */
  readonly claimed: number[] = [];

  add(list: readonly Point[]): void {
    for (const p of list) {
      if (this.points.some((q) => Math.hypot(q.x - p.x, q.z - p.z, (q.y - p.y) * 2) < HIDE.checkRadius)) continue;
      this.points.push({ x: p.x, y: p.y, z: p.z });
      this.checkedAt.push(-Infinity);
      this.claimed.push(-1);
    }
  }

  /** Somebody searching stands at (x, y, z): the places right there are checked. */
  visit(x: number, y: number, z: number, time: number): void {
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      if (Math.abs(p.y - y) < 1.5 && Math.hypot(p.x - x, p.z - z) < HIDE.checkRadius) this.checkedAt[i] = time;
    }
  }

  /** The next place for bot `who`: unchecked ones first, near ones first, never one another bot is heading for. */
  next(who: number, from: Point, rand: () => number): number {
    this.release(who);
    let best = -1;
    let bestV = Infinity;
    for (let i = 0; i < this.points.length; i++) {
      if (this.claimed[i] >= 0) continue;
      const p = this.points[i];
      // A flight of stairs is a detour; a checked place waits until everything else is done (the oldest first).
      const d = Math.hypot(p.x - from.x, p.z - from.z) + Math.abs(p.y - from.y) * 3;
      const v = d * (0.75 + rand() * 0.5) + (this.checkedAt[i] > -Infinity ? 1000 + this.checkedAt[i] : 0);
      if (v < bestV) {
        bestV = v;
        best = i;
      }
    }
    if (best >= 0) this.claimed[best] = who;
    return best;
  }

  release(who: number): void {
    for (let i = 0; i < this.claimed.length; i++) if (this.claimed[i] === who) this.claimed[i] = -1;
  }
}

export interface SeekerMind {
  /** Board place it is heading for (-1: none, or following a noise). */
  place: number;
  goal: Point;
  following: boolean;
  /** Gives up on reaching the place after this time, and looks round there until this time (0: not there yet). */
  giveUpAt: number;
  lookUntil: number;
  lookFrom: number;
  /** Per participant: how nearly noticed (0..1). */
  notice: number[];
}
export const freshSeeker = (places: number): SeekerMind => ({ place: -1, goal: { x: 0, y: 0, z: 0 }, following: false, giveUpAt: -1, lookUntil: 0, lookFrom: 0, notice: Array.from({ length: places }, () => 0) });

/** Seconds of clear sight before a seeker bot notices someone `d` m away. */
export function noticeTime(level: HideBotLevel, d: number, moving: boolean, crouched: boolean): number {
  if (d < 2.5) return level.notice * 0.3;
  return level.notice * (0.4 + d / level.view) * (moving ? 0.5 : 1.5) * (crouched ? 1.3 : 1);
}

/** Notices someone a little more (in clear sight) or forgets slowly; true once they are noticed. */
export function noticing(m: SeekerMind, i: number, inSight: boolean, need: number, dt: number): boolean {
  m.notice[i] = inSight ? Math.min(1, m.notice[i] + dt / Math.max(0.05, need)) : Math.max(0, m.notice[i] - dt * 0.4);
  return inSight && m.notice[i] >= 1;
}

/** A hider's noise at `at`: the bot may go and look, roughly there. Returns whether it does. */
export function hearNoise(m: SeekerMind, board: SearchBoard, who: number, from: Point, at: Point, level: HideBotLevel, time: number, rand: () => number): boolean {
  if (Math.hypot(at.x - from.x, at.z - from.z, at.y - from.y) > level.hear || rand() >= level.follow) return false;
  board.release(who);
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(rand()) * level.hearError;
  m.place = -1;
  m.following = true;
  m.goal = { x: at.x + Math.cos(a) * r, y: at.y, z: at.z + Math.sin(a) * r };
  m.lookUntil = 0;
  m.giveUpAt = time + 25;
  return true;
}

/** Where the seeker goes now, into `out` (the brain follows it like a flag goal). */
export function searchGoal(m: SeekerMind, board: SearchBoard, who: number, from: Point, level: HideBotLevel, time: number, rand: () => number, out: FlagGoal): FlagGoal {
  const there = (m.place >= 0 || m.following) && Math.hypot(m.goal.x - from.x, m.goal.z - from.z) < 1.6 && Math.abs(m.goal.y - from.y) < 2;
  if (there && !m.lookUntil) {
    m.lookUntil = time + level.lookTime * (0.8 + rand() * 0.4);
    m.lookFrom = time;
  }
  if ((m.place < 0 && !m.following) || (m.lookUntil && time >= m.lookUntil) || time >= m.giveUpAt) {
    if (m.place >= 0) board.checkedAt[m.place] = time;
    m.following = false;
    m.lookUntil = 0;
    m.giveUpAt = time + 30;
    m.place = board.next(who, from, rand);
    if (m.place >= 0) m.goal = board.points[m.place];
  }
  out.active = m.place >= 0 || m.following;
  out.kind = 'search';
  out.x = m.goal.x;
  out.y = m.goal.y;
  out.z = m.goal.z;
  out.urgent = false;
  out.hold = true;
  out.detour = false;
  return out;
}

/**
 * Where to stand in a ball pit to look through its balls (someone ducked down in there only shows from
 * `BALL_PIT.seeWithin` m): the middles of its quarters.
 */
export function pitLooks(pits: readonly BallPitDef[] | undefined): Point[] {
  return (pits ?? []).flatMap(({ rect: [x0, z0, x1, z1], floor }) =>
    [0.25, 0.75].flatMap((i) => [0.25, 0.75].map((k) => ({ x: x0 + (x1 - x0) * i, y: floor, z: z0 + (z1 - z0) * k }))),
  );
}

/** The pit whose balls somebody walking by at `p` glances into (index), or -1: right beside it or in it. */
export function pitBeside(pits: readonly BallPitDef[] | undefined, p: Point): number {
  if (!pits) return -1;
  return pits.findIndex(({ rect: [x0, z0, x1, z1], floor, surface }) => p.y < surface + 1 && p.y > floor - 0.5 && Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(z0 - p.z, 0, p.z - z1)) < HIDE.pitGlance);
}

/** The way (yaw) a seeker faces while looking round at a place: once all the way round. */
export const lookRoundYaw = (m: SeekerMind, start: number, time: number): number => start + ((time - m.lookFrom) / Math.max(0.1, m.lookUntil - m.lookFrom)) * Math.PI * 2;

export interface HiderMind {
  /** The spot it goes to or sits in. */
  spot: (Point & Pick<HideSpot, 'lookX' | 'lookZ'>) | null;
  serial: number;
  /** Since when it has been in its spot (Infinity: still on the way), and since when a seeker has clearly seen it. */
  since: number;
  seenSince: number;
  running: boolean;
}
export const freshHider = (): HiderMind => ({ spot: null, serial: -1, since: Infinity, seenSince: Infinity, running: false });

/** A seeker as a hider bot sees it. `clear`: nothing solid in between. */
export interface Threat extends Point {
  yaw: number;
  clear: boolean;
}

export interface HiderInput extends Point {
  time: number;
  /** Seconds since its last decision. */
  dt: number;
  speed: number;
  /** Seconds left to hide (0 once the seeking is on). */
  hideLeft: number;
  threats: readonly Threat[];
  spots: readonly HideSpot[];
  taken: readonly Point[];
}

/** How directly `t` looks at (x, z): 0 (straight at it) .. PI (away). */
export const lookingAway = (t: Threat, x: number, z: number): number => Math.abs(wrapAngle(yawToward(x - t.x, z - t.z) - t.yaw));

/**
 * A hider bot's decision, written into its brain's memory (`m.goal…`, `m.out`). Never aims or fires. A bot with no spot
 * once the seeking is on (it took over from a person) stays where it is.
 */
export function thinkHider(h: HiderMind, m: BotMemory, inp: HiderInput, goals: TeamGoals, level: HideBotLevel, rand: () => number): void {
  const o = m.out;
  o.mode = m.mode = 'guard';
  o.fire = o.reload = o.hasAim = o.hasLook = o.backOff = false;
  o.strafe = 0;
  m.target = -1;
  const go = (reach: number) => {
    const near = inp.threats.filter((t) => Math.hypot(t.x - inp.x, t.z - inp.z) < 40);
    // On to somewhere else: never the spot it is already in.
    const i = chooseSpot(inp.spots, inp, near, h.spot ? [...inp.taken, h.spot] : inp.taken, reach, level.spotShare, rand);
    if (i < 0) return false;
    const s = inp.spots[i];
    h.spot = { ...s };
    h.since = Infinity;
    h.serial = -1;
    return true;
  };

  if (!h.spot) {
    if (inp.hideLeft > 0) {
      // On foot the way is longer than the straight line; leave a little time to settle.
      if (inp.spots.length && !go(Math.max(8, inp.speed * inp.hideLeft * 0.6))) h.spot = { x: inp.x, y: inp.y, z: inp.z };
    } else h.spot = { x: inp.x, y: inp.y, z: inp.z };
    if (!h.spot) {
      // The spots are still being worked out: wander off meanwhile.
      if (m.goalKind === 'none') nextGoal(m, goals, inp.time, rand);
      o.hold = false;
      return;
    }
  }

  // Seekers about.
  let seen = false;
  let close = false;
  for (const t of inp.threats) {
    const d = Math.hypot(t.x - inp.x, t.z - inp.z, t.y - inp.y);
    const away = lookingAway(t, inp.x, inp.z);
    if (t.clear && d < HIDE.alertRange * 1.6 && away < 0.35) seen = true;
    if (d < HIDE.alertRange && away > 1.7) close = true;
  }
  if (!seen) h.seenSince = Infinity;
  else if (h.seenSince === Infinity) h.seenSince = inp.time;
  const settled = inp.time - h.since;
  if (inp.hideLeft <= 0) {
    if (seen && !h.running && inp.time - h.seenSince >= level.react) h.running = go(45);
    else if (close && !seen && settled > HIDE.calmTime && rand() < 1 - (1 - level.slip) ** inp.dt) go(35);
  }

  const there = Math.hypot(h.spot.x - inp.x, h.spot.z - inp.z) < 0.6 && Math.abs(h.spot.y - inp.y) < 1.5;
  if (there && h.since === Infinity) {
    h.since = inp.time;
    h.running = false;
  }
  o.hold = there;
  // Shaken loose (stuck, no path): somewhere else that can be reached.
  if (h.serial >= 0 && m.goalSerial !== h.serial && !there) go(40);
  if (h.serial !== m.goalSerial && !there) {
    setGoal(m, 'hide', h.spot);
    h.serial = m.goalSerial;
  }
  if (there) {
    // Keeps an eye on the way in, or on the nearest seeker it can see.
    let best = Infinity;
    if (h.spot.lookX !== undefined && h.spot.lookZ !== undefined) {
      o.hasLook = true;
      o.lookX = h.spot.lookX;
      o.lookZ = h.spot.lookZ;
    }
    for (const t of inp.threats) {
      const d = Math.hypot(t.x - inp.x, t.z - inp.z);
      if (!t.clear || d >= best) continue;
      best = d;
      o.hasLook = true;
      o.lookX = t.x;
      o.lookZ = t.z;
    }
  }
}
