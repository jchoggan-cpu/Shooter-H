import { ESCALATOR, MOVERS } from '../../config/constants';
import type { EscalatorDef } from './detail/escalator';
import type { GameMap } from './mapTypes';

/**
 * Escalators that really carry people (pure): whoever stands on the steps moves with them, along the slope, at the speed
 * they are drawn at. `stepRide` says how far this step; `escalatorMove.ts` hands that to the character controller (so
 * nobody is ever pushed into a wall, a rail or somebody else) before their own walking, which therefore adds to it or
 * works against it by itself.
 *
 * Stepping on takes a moment to get up to speed, a jump keeps the speed while in the air, and past the last step the
 * rider rolls on a little and stops clear of the end. Nothing here moves while the shared clock stands still.
 */
export interface Ride {
  /** Speed along world x it was given by the steps (m/s). */
  vx: number;
  /** The escalator it is on or was on last (index), or -1; and whether its feet are on the steps now. */
  last: number;
  on: boolean;
  /** This step's carry (m). */
  dx: number;
  dy: number;
  /** How long somebody or something has held it up on the steps (s), and whether it goes through people for now. */
  held: number;
  through: boolean;
  /** Against the rail on this side (world z, 1 or -1; 0: neither). */
  rail: number;
}
export const freshRide = (): Ride => ({ vx: 0, last: -1, on: false, dx: 0, dy: 0, held: 0, through: false, rail: 0 });
export function endRide(r: Ride): void {
  r.vx = r.dx = r.dy = r.held = r.rail = 0;
  r.through = false;
  r.last = -1;
  r.on = false;
}

/** The steps' speed along world x (m/s). */
export const beltSpeed = (d: Pick<EscalatorDef, 'dir' | 'travel'>): number => d.dir * (d.travel === 'up' ? ESCALATOR.speed : -ESCALATOR.speed);
/** How far along the run a world x is (0 at the lower end). */
const along = (d: EscalatorDef, x: number) => (x - d.position[0]) * d.dir;

/** The escalator whose steps are under feet at (x, y, z), or -1. */
export function beltUnder(defs: readonly EscalatorDef[] | undefined, x: number, y: number, z: number): number {
  if (!defs) return -1;
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const s = along(d, x);
    if (s < 0 || s > d.run || Math.abs(z - d.position[2]) > d.width / 2) continue;
    const over = y - d.position[1] - (s * d.rise) / d.run;
    if (over >= -ESCALATOR.below && over <= ESCALATOR.above) return i;
  }
  return -1;
}
/** Speed along world x of what is under the feet: 0 anywhere but on an escalator. */
export function beltSpeedAt(map: Pick<GameMap, 'detail'>, x: number, y: number, z: number): number {
  const defs = map.detail?.escalators;
  const i = beltUnder(defs, x, y, z);
  return i < 0 ? 0 : beltSpeed(defs![i]);
}

/** How much of a move `unwalked` (m along x, their own walking taken off) the steps can have made, moving `belt` m. */
export const carriedBy = (belt: number, unwalked: number): number => (belt > 0 ? Math.min(belt, Math.max(0, unwalked)) : Math.max(belt, Math.min(0, unwalked)));

/** Whether feet at (x, y, z) are on an escalator or within `ESCALATOR.mingle` m of either end. */
export function nearBelt(defs: readonly EscalatorDef[], x: number, y: number, z: number): boolean {
  for (const d of defs) {
    const s = along(d, x);
    if (s < -ESCALATOR.mingle || s > d.run + ESCALATOR.mingle || Math.abs(z - d.position[2]) > d.width) continue;
    if (Math.abs(y - d.position[1] - (Math.min(d.run, Math.max(0, s)) * d.rise) / d.run) < 1) return true;
  }
  return false;
}

const toward = (v: number, to: number, by: number) => (Math.abs(to - v) <= by ? to : v + Math.sign(to - v) * by);

/**
 * One physics step for someone with feet at (x, y, z): writes the carry into `r`. `dt` is how far the shared clock moved
 * (0: it stands still, and so does everyone). Returns whether there is anything to carry.
 */
export function stepRide(r: Ride, defs: readonly EscalatorDef[], x: number, y: number, z: number, vy: number, grounded: boolean, dt: number): boolean {
  r.dx = r.dy = 0;
  const t = Math.min(ESCALATOR.maxCarry, Math.max(0, dt));
  const standing = grounded && vy <= MOVERS.jumpVy;
  const i = beltUnder(defs, x, y, z);
  r.on = standing && i >= 0;
  if (t === 0) return false;
  if (r.on) {
    const d = defs[i];
    r.last = i;
    r.vx = toward(r.vx, beltSpeed(d), ESCALATOR.grip * t);
    r.dx = r.vx * t;
    // Along the slope, and level past either end.
    const s = along(d, x);
    const to = Math.min(d.run, Math.max(0, s + r.dx * d.dir));
    r.dy = ((to - s) * d.rise) / d.run;
  } else if (r.vx !== 0) {
    if (standing) {
      // Off the steps. Walked off against them: that speed would only pull them back on, so it goes at once.
      const s = r.last < 0 ? 0 : along(defs[r.last], x);
      const v = r.last < 0 ? 0 : r.vx * defs[r.last].dir;
      if ((s < 0 && v > 0) || (r.last >= 0 && s > defs[r.last].run && v < 0)) r.vx = 0;
      else if (!r.through) r.vx = toward(r.vx, 0, ESCALATOR.glide * t);
    }
    r.dx = r.vx * t;
  }
  return r.dx !== 0 || r.dy !== 0;
}

/** Whether gear put down at (x, y, z) would lie on an escalator's steps, or within `margin` m of their ends. */
export function overBelt(map: Pick<GameMap, 'detail'>, x: number, y: number, z: number, margin: number = ESCALATOR.gearGap): boolean {
  return (map.detail?.escalators ?? NONE).some((d) => {
    const s = along(d, x);
    if (s < -margin || s > d.run + margin || Math.abs(z - d.position[2]) > d.width / 2) return false;
    const over = y - d.position[1] - (Math.min(d.run, Math.max(0, s)) * d.rise) / d.run;
    return Math.abs(over) < 1;
  });
}
const NONE: EscalatorDef[] = [];
