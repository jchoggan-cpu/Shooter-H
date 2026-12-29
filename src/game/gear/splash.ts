import { rivalSides, type Side } from '../match/teams';

/**
 * How gear paint turns into splats (pure), so that every item counts the same way as the starter: 3 splats paint
 * someone out (or their character's number), no friendly fire, and an area of paint counts at most one splat per
 * person per hit.
 *
 * - `splashVictims`: a water balloon or mine splash: everyone of the other team whose body is within the radius
 *   (each once).
 * - `BlastTally`: a Bloop Pump blast: the first pellet on someone counts a splat, `closeHits` pellets a second.
 * - `soakHit` / `drySoak`: Hose Sprayer droplets soak in a little each; a full soak is one splat; it dries off.
 */

export interface SplashPerson {
  index: number;
  /** The owner's side (`sideOf`: their team, or in Free-for-All the owner's own): only rivals count. */
  team: Side;
  /** Feet position, body height and radius (m). */
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
  /** Painted out people are skipped (spawn shields are left to the match rules, which bounce the paint). */
  out: boolean;
}

/**
 * Distance (m) from (px, py, pz) to the surface of a person's body (a vertical capsule from their feet up to
 * `height`), 0 when inside it.
 */
export function distanceToBody(px: number, py: number, pz: number, p: SplashPerson): number {
  const lo = p.y + p.radius;
  const hi = p.y + Math.max(p.radius, p.height - p.radius);
  const cy = Math.min(hi, Math.max(lo, py));
  return Math.max(0, Math.hypot(px - p.x, py - cy, pz - p.z) - p.radius);
}

/**
 * People of a team other than `team` whose body is within `radius` of the splash point, each listed once (indices
 * written into `out`; returns how many). `clear(i)` may veto someone behind a wall or a shield.
 */
export function splashVictims(
  px: number,
  py: number,
  pz: number,
  radius: number,
  team: Side,
  people: readonly SplashPerson[],
  out: number[],
  clear: (person: SplashPerson) => boolean = () => true,
): number {
  let n = 0;
  for (const p of people) {
    if (!rivalSides(p.team, team) || p.out) continue;
    if (distanceToBody(px, py, pz, p) > radius) continue;
    if (!clear(p)) continue;
    out[n++] = p.index;
  }
  return n;
}

/** The splash size (m) the splat counts in constants (`GEAR.splashSplats`, `splashSplatSize`) are for: a mine's. */
const SPLASH_REFERENCE = 2.6;
export interface SplashLook {
  /** Splats on the ground, their size (times a normal splat), droplets thrown up, and how fast (times normal). */
  splats: number;
  size: number;
  droplets: number;
  speed: number;
}
/** How a splash of `radius` m is drawn, so its paint covers the ground it reaches: bigger ones get more, bigger splats. */
export function splashLook(radius: number, splats: number, size: number, droplets: number): SplashLook {
  const k = radius / SPLASH_REFERENCE;
  return { splats: Math.max(1, Math.round(splats * k * k)), size: size * Math.sqrt(k), droplets: Math.round(droplets * k * k), speed: 1.8 * k };
}
/** Where splat `i` of `n` goes: the share of the splash's radius from its middle (0 for the first), in a ring near and a ring far. */
export const splashRing = (i: number, n: number, r: number): number => (i === 0 ? 0 : i % 2 && n > 6 ? 0.3 + r * 0.15 : 0.45 + r * 0.25 + (n > 6 ? 0.05 : -0.07));

/**
 * Pellets of each Bloop Pump blast that hit each person, so a blast counts one splat for its first pellet on someone
 * and a second one for its `closeHits`-th (a point-blank blast), and never more. A small ring of recent blasts is
 * kept (pellets of one blast land within half a second), so it never grows or allocates.
 */
export class BlastTally {
  private blast: Int32Array;
  private victim: Int16Array;
  private hits: Uint8Array;
  private cursor = 0;

  constructor(readonly capacity = 64) {
    this.blast = new Int32Array(capacity).fill(-1);
    this.victim = new Int16Array(capacity);
    this.hits = new Uint8Array(capacity);
  }

  /** A pellet of blast `blast` hit `victim`: the splats this pellet adds (0, or 1 for the first and the `closeHits`-th). */
  hit(blast: number, victim: number, closeHits: number): number {
    for (let i = 0; i < this.capacity; i++) {
      if (this.blast[i] !== blast || this.victim[i] !== victim) continue;
      const h = Math.min(255, this.hits[i] + 1);
      this.hits[i] = h;
      return h === closeHits ? 1 : 0;
    }
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.blast[i] = blast;
    this.victim[i] = victim;
    this.hits[i] = 1;
    return closeHits <= 1 ? 2 : 1;
  }
}

/** A soak meter per person: Hose Sprayer droplets add `amount` each; every whole 1 is a splat. Returns the splats. */
export function soakHit(soak: Float32Array, victim: number, amount: number): number {
  const v = soak[victim] + amount;
  const splats = Math.floor(v + 1e-6);
  soak[victim] = v - splats;
  return splats;
}

/** Soak dries off at `rate` per second (so a few stray droplets now and then never add up to a splat). */
export function drySoak(soak: Float32Array, dt: number, rate: number): void {
  for (let i = 0; i < soak.length; i++) if (soak[i] > 0) soak[i] = Math.max(0, soak[i] - rate * dt);
}
