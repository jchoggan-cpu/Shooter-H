/**
 * Step 3b (pure): the host's rules for what guests send, kept out of the scene so they can be unit-tested.
 *
 * - `PoseClock`: a guest's pose times (its own clock, ms) mapped onto the host's clock, and the real time between
 *   poses (for the pose guard).
 * - `ShotGate`: a guest's fire events checked against the fire rate and the Paint Popper's tank (generously: a slow
 *   page fires a few shots in one frame), and `nearBody` for where a shot may start.
 * - `pausedFire`: which fire events count at a pause boundary.
 * - Lag compensation: `PositionHistory` (where everyone was, about the last second of match time), `rewindFor`
 *   (how far to look back for a guest's shot) and `segmentHitsCapsule` (a paint segment against a body there).
 */
import type { InterpBuffer, MotionSample } from './interpolation';

// ---------------------------------------------------------------------------------------------------------------
// Pose times
// ---------------------------------------------------------------------------------------------------------------

/**
 * One guest's pose clock. `push(tMs, arrival)` with each pose (its send time on the guest's clock in ms, wrapping at
 * 2^32, and the host time it arrived, s) returns the seconds since the previous pose on the guest's clock (-1 for
 * an old or repeated pose, which is dropped), and `host` is then that pose's time on the host's clock: the guest's
 * time plus the smallest delay seen (so a pose held up on the network is still placed where it belongs in time).
 */
export class PoseClock {
  private known = false;
  private last = 0;
  /** The guest's time in seconds (unwrapped) of the newest pose. */
  private seconds = 0;
  private offset = 0;
  /** The newest pose's time on the host's clock (s). */
  host = 0;

  constructor(
    /** How fast the offset may creep up when the delay really grows (share per pose). */
    readonly creep = 0.01,
  ) {}

  reset(): void {
    this.known = false;
  }

  push(tMs: number, arrival: number): number {
    const t = tMs >>> 0;
    let gap = 0;
    if (this.known) {
      const d = (t - this.last) | 0; // signed difference across the wrap
      if (d <= 0) return -1;
      gap = d / 1000;
      this.seconds += gap;
    } else this.seconds = 0;
    this.last = t;
    const seen = arrival - this.seconds;
    if (!this.known || seen < this.offset) this.offset = seen;
    else this.offset += (seen - this.offset) * this.creep;
    this.known = true;
    this.host = this.seconds + this.offset;
    return gap;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Fire events
// ---------------------------------------------------------------------------------------------------------------

export interface GateRules {
  /** Paint Popper: shots in a full tank, shots per second, and the refill time (s). */
  tankSize: number;
  fireRate: number;
  reloadTime: number;
}

/** Generosity: shots may come this much faster than the rate (clock smoothing), and this many at once (a slow frame). */
export const GATE_SLACK = 1.3;
export const GATE_BURST = 4;

/** A token bucket on fire-event times: `rate` per second, up to `burst` at once. */
class Bucket {
  tokens = GATE_BURST;
  last = -Infinity;
  take(t: number, rate: number): boolean {
    if (this.last > -Infinity) this.tokens = Math.min(GATE_BURST, this.tokens + Math.max(0, t - this.last) * rate * GATE_SLACK);
    this.last = Math.max(this.last, t);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export type GateResult = 'ok' | 'rate' | 'tank';

/** One guest's fire events as the host checks them (times are the events' own stamps, s of match time). */
export class ShotGate {
  private starterBucket = new Bucket();
  private mainBucket = new Bucket();
  private paint: number;
  private lastStarter = -Infinity;

  constructor(readonly rules: GateRules) {
    this.paint = rules.tankSize;
  }

  /** A Paint Popper ball at time `t`. The tank refills after `reloadTime` without a shot (R, or running dry). */
  starter(t: number): GateResult {
    const r = this.rules;
    if (t - this.lastStarter >= r.reloadTime * 0.8) this.paint = r.tankSize;
    if (!this.starterBucket.take(t, r.fireRate)) return 'rate';
    if (this.paint < 1) return 'tank';
    this.paint -= 1;
    this.lastStarter = Math.max(this.lastStarter, t);
    return 'ok';
  }

  /** A pickup blaster's shot (its own rate; its paint is the host's inventory, checked by the caller). */
  main(t: number, rate: number): GateResult {
    return this.mainBucket.take(t, rate) ? 'ok' : 'rate';
  }
}

/** Whether a shot starting at (ox, oy, oz) is near the body with feet at (fx, fy, fz) and that `height`. */
export function nearBody(ox: number, oy: number, oz: number, fx: number, fy: number, fz: number, height: number, reach: number): boolean {
  if (![ox, oy, oz].every(Number.isFinite)) return false;
  const cy = Math.max(fy, Math.min(fy + height, oy));
  return Math.hypot(ox - fx, oy - cy, oz - fz) <= reach;
}

/**
 * The pause boundary: fire events still arriving while the round is paused count when the guest fired them before
 * the pause (stamped no later than the paused match time, plus `slack`): their paint waits in the air with the rest
 * until the round goes on. Later ones (none should come: a paused guest can't fire) are dropped.
 */
export function pausedFire(t: number, pausedAt: number, slack: number): boolean {
  return Number.isFinite(t) && t <= pausedAt + slack;
}

// ---------------------------------------------------------------------------------------------------------------
// Lag compensation
// ---------------------------------------------------------------------------------------------------------------

/**
 * How far back (s) to judge a guest's shot fired at match time `firedAt` (its synced clock), when the host is at
 * `now`: the guest saw everyone else `interpDelay` s behind its clock. Never forward, at most `cap` s.
 */
export function rewindFor(now: number, firedAt: number, interpDelay: number, cap: number): number {
  if (!Number.isFinite(firedAt)) return 0;
  return Math.max(0, Math.min(cap, now - (firedAt - interpDelay)));
}

/** Where someone was: feet, body height and whether they were in play. */
export interface PastBody {
  x: number;
  y: number;
  z: number;
  height: number;
  out: boolean;
}

/** Everyone's body over about the last second (a ring of samples per person, time in match seconds). */
export class PositionHistory {
  private readonly t: Float64Array;
  private readonly v: Float32Array;
  private readonly n: Uint16Array;
  private readonly head: Uint16Array;

  constructor(
    readonly people: number,
    readonly size = 64,
  ) {
    this.t = new Float64Array(people * size);
    this.v = new Float32Array(people * size * 5);
    this.n = new Uint16Array(people);
    this.head = new Uint16Array(people);
  }

  clear(): void {
    this.n.fill(0);
    this.head.fill(0);
  }

  /** Records person `i` at match time `t` (a time not after the newest is ignored: the clock stood still). */
  record(i: number, t: number, x: number, y: number, z: number, height: number, out: boolean): void {
    if (i < 0 || i >= this.people) return;
    const S = this.size;
    const count = this.n[i];
    if (count && t <= this.t[i * S + ((this.head[i] + S - 1) % S)]) return;
    const k = i * S + this.head[i];
    this.t[k] = t;
    this.v[k * 5] = x;
    this.v[k * 5 + 1] = y;
    this.v[k * 5 + 2] = z;
    this.v[k * 5 + 3] = height;
    this.v[k * 5 + 4] = out ? 1 : 0;
    this.head[i] = (this.head[i] + 1) % S;
    if (count < S) this.n[i] = count + 1;
  }

  /** Person `i` at match time `t` (between two samples: blended; before the oldest: the oldest). False if none. */
  at(i: number, t: number, out: PastBody): boolean {
    if (i < 0 || i >= this.people) return false;
    const S = this.size;
    const count = this.n[i];
    if (!count) return false;
    const slot = (back: number) => i * S + ((this.head[i] + S - 1 - back) % S);
    let newer = slot(0);
    if (t >= this.t[newer]) return this.read(newer, newer, 0, out);
    for (let b = 1; b < count; b++) {
      const older = slot(b);
      if (this.t[older] <= t) {
        const span = this.t[newer] - this.t[older];
        return this.read(older, newer, span > 0 ? (t - this.t[older]) / span : 0, out);
      }
      newer = older;
    }
    return this.read(newer, newer, 0, out);
  }

  private read(a: number, b: number, k: number, out: PastBody): boolean {
    const v = this.v;
    out.x = v[a * 5] + (v[b * 5] - v[a * 5]) * k;
    out.y = v[a * 5 + 1] + (v[b * 5 + 1] - v[a * 5 + 1]) * k;
    out.z = v[a * 5 + 2] + (v[b * 5 + 2] - v[a * 5 + 2]) * k;
    out.height = v[a * 5 + 3];
    out.out = v[(k < 0.5 ? a : b) * 5 + 4] === 1;
    return true;
  }
}

/**
 * Distance along a paint segment (from (ox, oy, oz) along the unit direction (dx, dy, dz), `len` long) to an upright
 * capsule with feet at (fx, fy, fz), `height` tall and `radius` wide, or -1 if it misses.
 */
export function segmentHitsCapsule(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number, fx: number, fy: number, fz: number, height: number, radius: number): number {
  const r = Math.max(0.01, radius);
  const lo = fy + r;
  const hi = Math.max(lo, fy + height - r);
  let best = Infinity;
  // The side: a circle in x / z, between the two end spheres' centres.
  const px = ox - fx;
  const pz = oz - fz;
  const a = dx * dx + dz * dz;
  const c = px * px + pz * pz - r * r;
  if (c <= 0 && oy >= lo && oy <= hi) return 0;
  if (a > 1e-12) {
    const b = 2 * (px * dx + pz * dz);
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      const y = oy + dy * t;
      if (t >= 0 && t <= len && y >= lo && y <= hi) best = t;
    }
  }
  // The two ends (no array per call: this runs for every guest shot against every body).
  for (let end = 0; end < 2; end++) {
    const cy = end === 0 ? lo : hi;
    const qx = ox - fx;
    const qy = oy - cy;
    const qz = oz - fz;
    const b = qx * dx + qy * dy + qz * dz;
    const cc = qx * qx + qy * qy + qz * qz - r * r;
    if (cc <= 0) return 0;
    const disc = b * b - cc;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t <= len && t < best) best = t;
  }
  return best === Infinity ? -1 : best;
}

/**
 * A guest's skill request (bubble shield, stomp) as the host checks it: only for the skill that person's character
 * has, and not again before its cooldown has passed in match time (less `slack` s: the guest's own cooldown
 * started at its press, and requests can arrive bunched up by the network).
 */
export class SkillGate {
  private last = new Map<number, number>();

  constructor(readonly slack: number) {}

  /** Whether `index` may use `skill` at match time `t`; counts the use when it may. */
  take(index: number, skill: string, owned: string | null | undefined, t: number, cooldown: number): boolean {
    if (owned !== skill) return false;
    const prev = this.last.get(index);
    if (prev !== undefined && t >= prev && t - prev < cooldown - this.slack) return false;
    this.last.set(index, t);
    return true;
  }

  /** A new round (match time starts over). */
  clear(): void {
    this.last.clear();
  }
}

/**
 * Where a guest's poses put it at `t` (into `out`), or false for "stays where it is": no poses yet, or `held` (a
 * Hide-and-Seek seeker while the others hide), when what arrives is thrown away so nothing of it counts later either.
 */
export function guestMoves(held: boolean, buffer: InterpBuffer, t: number, out: MotionSample): boolean {
  if (held) {
    buffer.clear();
    return false;
  }
  return buffer.sample(t, out) !== 'empty';
}
