import { MOVERS } from '../../config/constants';
import { worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type MoverDef, type Vec3 } from './mapTypes';
import { surfaceHeightAt } from './surface';

/**
 * Moving platforms (map.movers), pure: the elevator timetable (where the cabin floor is at any time), the space its
 * shaft takes, how a rider is carried, and the map checks. No three.js scene or Rapier here; moverRuntime.ts and
 * MoverCabins.tsx are the glue that moves the kinematic body and draws the cabin.
 */

/** Movers a map may have (MOVERS.max in constants). */
export const MAX_MOVERS = MOVERS.max;
/** Short names for MOVERS numbers used across the mover code (all tuning lives in constants). */
export const DEFAULT_WALL_HEIGHT = MOVERS.wallHeight;
/** The cabin floor's top slab depth (MOVERS.floorSlab). */
export const MOVER_FLOOR_SLAB = MOVERS.floorSlab;
export const SHAFT_HEADROOM = MOVERS.headroom;

/** One leg of the timetable: wait at `from`, then travel to `to`. */
export interface MoverLeg {
  from: number;
  to: number;
  wait: number;
  travel: number;
}

/**
 * The legs of a mover's cycle: up through every stop, then back down (0 → 1 → 2 → 1 → 0 for three stops),
 * each leg waiting `wait` s at its first stop and then travelling at an average of `speed` m/s.
 */
export function moverLegs(def: Pick<MoverDef, 'stops' | 'wait' | 'speed'>): MoverLeg[] {
  const n = def.stops.length;
  const order = [...Array(n).keys(), ...Array.from({ length: Math.max(0, n - 2) }, (_, i) => n - 2 - i)];
  return order.map((from, i) => {
    const to = order[(i + 1) % order.length];
    return { from, to, wait: def.wait, travel: Math.abs(def.stops[to] - def.stops[from]) / def.speed };
  });
}

/** Seconds for one full cycle of the timetable. */
export const moverCycle = (def: Pick<MoverDef, 'stops' | 'wait' | 'speed'>) => moverLegs(def).reduce((a, l) => a + l.wait + l.travel, 0);

/** Where a mover is at time t: floor height, vertical speed, and the stop it waits at (-1 while travelling). */
export interface MoverState {
  y: number;
  vy: number;
  stop: number;
  /** Seconds until it next leaves (waiting) or arrives (travelling). */
  remaining: number;
}

/**
 * The timetable: the cabin floor's height at time t (s), deterministic so every device that shares the clock draws it
 * in the same place. It eases in and out of every stop (half a cosine), so its speed changes smoothly and riders are
 * never jolted; it peaks at π/2 times the average speed halfway between stops.
 */
export function moverState(def: Pick<MoverDef, 'stops' | 'wait' | 'speed' | 'offset'>, t: number): MoverState {
  const legs = moverLegs(def);
  const cycle = legs.reduce((a, l) => a + l.wait + l.travel, 0);
  if (!(cycle > 0) || !Number.isFinite(t)) return { y: def.stops[0], vy: 0, stop: 0, remaining: 0 };
  let u = (((t + (def.offset ?? 0)) % cycle) + cycle) % cycle;
  for (const leg of legs) {
    if (u < leg.wait) return { y: def.stops[leg.from], vy: 0, stop: leg.from, remaining: leg.wait - u };
    u -= leg.wait;
    if (u < leg.travel) {
      const a = def.stops[leg.from];
      const b = def.stops[leg.to];
      const k = u / leg.travel;
      return {
        y: a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2,
        vy: ((b - a) * Math.PI * Math.sin(Math.PI * k)) / (2 * leg.travel),
        stop: -1,
        remaining: leg.travel - u,
      };
    }
    u -= leg.travel;
  }
  // Only reached through rounding at the very end of the cycle: back at the first stop.
  return { y: def.stops[legs[0].from], vy: 0, stop: legs[0].from, remaining: legs[0].wait };
}

/** The cabin floor's height at time t (see moverState). */
export const moverHeight = (def: Pick<MoverDef, 'stops' | 'wait' | 'speed' | 'offset'>, t: number) => moverState(def, t).y;

/** Half sizes of the cabin floor's footprint. */
export const moverHalf = (def: Pick<MoverDef, 'size'>) => [def.size[0] / 2, def.size[1] / 2] as const;

/**
 * The space a mover sweeps and riders use: its footprint, from just above the lowest stop up to headroom above the
 * top stop. Nothing solid may be in it (moverProblems) and the nav grid treats it as solid.
 */
export function moverShaft(def: MoverDef): { min: Vec3; max: Vec3 } {
  const [hx, hz] = moverHalf(def);
  const top = def.stops[def.stops.length - 1] + Math.max(SHAFT_HEADROOM, def.wallHeight ?? DEFAULT_WALL_HEIGHT);
  return { min: [def.x - hx, def.stops[0] + MOVERS.shaftFloorGap, def.z - hz], max: [def.x + hx, top, def.z + hz] };
}

/** How far below the floor's top the column under the cabin reaches, so the shaft below the cabin is always filled. */
export const moverColumn = (def: Pick<MoverDef, 'stops'>) => def.stops[def.stops.length - 1] - def.stops[0] + 1;

/** What riding a mover does to the player this physics step: a move to apply before their own. */
export interface Carry {
  dx: number;
  dy: number;
  dz: number;
  /** Standing on (or caught by) the cabin floor, as opposed to nudged out of its way. */
  riding: boolean;
}

const STAND_BAND = { below: MOVERS.standBelow, above: MOVERS.standAbove };
const JUMP_VY = MOVERS.jumpVy;
const NUDGE_GAP = MOVERS.nudgeGap;

/**
 * How the cabin carries a character this step, as the floor moves from `prevTop` to `curTop` (pure; Player.tsx
 * applies it before the character controller's own move, after the kinematic body has been put at `curTop`).
 *
 * - Feet over the footprint and standing on the floor (and not jumping): moved with it, up or down, kept `gap` over it
 *   (the character controller's skin offset). While the cabin travels, the rider's centre is also kept `radius + gap`
 *   inside every open side, so the capsule is never carried up or down through the glass over a landing door or the
 *   edge of a floor slab (the carry teleports the capsule; only the controller's own walk is stopped by walls).
 * - Feet over the footprint, between where the floor was and where it is now (it rose into someone falling or
 *   jumping): lifted onto it.
 * - Feet over the footprint below the floor (should not happen: the column fills the shaft): lifted out on top.
 * - Feet beside the footprint with the capsule overlapping it, below the floor's top (someone in the doorway as the
 *   cabin leaves upward, so the column below the floor would sweep through them): nudged sideways out of the shaft,
 *   never carried, so nobody rides a wall edge or gets stuck inside the column.
 * Otherwise null: not touching it.
 */
export function platformCarry(
  feet: { x: number; y: number; z: number },
  vy: number,
  radius: number,
  def: Pick<MoverDef, 'x' | 'z' | 'size'> & { closed?: MoverDef['closed'] },
  prevTop: number,
  curTop: number,
  gap = 0,
): Carry | null {
  const [hx, hz] = moverHalf(def);
  const ox = feet.x - def.x;
  const oz = feet.z - def.z;
  if (Math.abs(ox) <= hx && Math.abs(oz) <= hz) {
    // Standing on it: put exactly `gap` over the floor where it is now (the character controller's own skin, so it
    // stays grounded and free to walk, never touching or sunk into the moving floor).
    const ride = (): Carry => {
      const dy = curTop + gap - feet.y;
      if (curTop === prevTop) return { dx: 0, dy, dz: 0, riding: true };
      const [cx, cz] = keepInside(ox, oz, hx, hz, radius + gap, def.closed ?? []);
      return { dx: cx - ox, dy, dz: cz - oz, riding: true };
    };
    if (vy <= JUMP_VY && feet.y >= prevTop - STAND_BAND.below && feet.y <= prevTop + STAND_BAND.above) return ride();
    if (curTop > prevTop && feet.y >= prevTop - STAND_BAND.below && feet.y < curTop + gap) return ride();
    if (feet.y < prevTop - STAND_BAND.below) return ride();
    return null;
  }
  if (feet.y >= curTop - 0.01) return null;
  // Closest point of the footprint to the feet, and how far the capsule reaches past it.
  const cx = Math.max(-hx, Math.min(hx, ox));
  const cz = Math.max(-hz, Math.min(hz, oz));
  const ax = ox - cx;
  const az = oz - cz;
  const d = Math.hypot(ax, az);
  if (d >= radius || d === 0) return null;
  const push = radius - d + NUDGE_GAP;
  return { dx: (ax / d) * push, dy: 0, dz: (az / d) * push, riding: false };
}

const SIDES = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;
type Side = keyof typeof SIDES;

/** A point (ox, oz) relative to the footprint's centre, moved to at least `inset` inside every open side. */
function keepInside(ox: number, oz: number, hx: number, hz: number, inset: number, closed: readonly Side[]): [number, number] {
  const lim = (h: number) => Math.max(0, h - inset);
  let x = ox;
  let z = oz;
  if (!closed.includes('e')) x = Math.min(x, lim(hx));
  if (!closed.includes('w')) x = Math.max(x, -lim(hx));
  if (!closed.includes('s')) z = Math.min(z, lim(hz));
  if (!closed.includes('n')) z = Math.max(z, -lim(hz));
  return [x, z];
}

/**
 * The way out of a stopped cabin for someone who cannot walk (a bot knocked into it: bots never plan rides): the
 * horizontal move that puts the feet `radius + MOVERS.nudgeGap` outside the nearest open side, or null when the feet
 * are not over the footprint.
 */
export function moverExit(def: Pick<MoverDef, 'x' | 'z' | 'size' | 'closed'>, feet: { x: number; z: number }, radius: number): { dx: number; dz: number } | null {
  const [hx, hz] = moverHalf(def);
  const ox = feet.x - def.x;
  const oz = feet.z - def.z;
  if (Math.abs(ox) > hx || Math.abs(oz) > hz) return null;
  const out = radius + NUDGE_GAP;
  let best: { dx: number; dz: number; d: number } | null = null;
  for (const side of Object.keys(SIDES) as Side[]) {
    if (def.closed.includes(side)) continue;
    const [sx, sz] = SIDES[side];
    const move = sx ? sx * (hx + out) - ox : sz * (hz + out) - oz;
    const cand = sx ? { dx: move, dz: 0, d: Math.abs(move) } : { dx: 0, dz: move, d: Math.abs(move) };
    if (!best || cand.d < best.d) best = cand;
  }
  return best && { dx: best.dx, dz: best.dz };
}

/** Landing gate panels: how far outside the footprint they stand and how thick they are (MOVERS). */
export const GATE_OUT = MOVERS.gateOut;
export const GATE_THICK = MOVERS.gateThick;

/**
 * The landing gates of a mover: one thin panel across each open side at every stop, just outside the footprint,
 * as tall as the cabin walls. Each is shut (solid and drawn) while the cabin floor is away from its landing, so
 * nobody walks into an empty shaft (moverRuntime.ts switches them).
 */
export function moverGates(def: MoverDef): { stop: number; side: Side; center: Vec3; half: Vec3 }[] {
  const [hx, hz] = moverHalf(def);
  const h = def.wallHeight ?? DEFAULT_WALL_HEIGHT;
  const out: { stop: number; side: Side; center: Vec3; half: Vec3 }[] = [];
  def.stops.forEach((y, stop) => {
    for (const side of Object.keys(SIDES) as Side[]) {
      if (def.closed.includes(side)) continue;
      const [sx, sz] = SIDES[side];
      const d = GATE_OUT + GATE_THICK / 2;
      out.push({
        stop,
        side,
        center: [def.x + sx * (hx + d), y + h / 2, def.z + sz * (hz + d)],
        half: sx ? [GATE_THICK / 2, h / 2, hz] : [hx, h / 2, GATE_THICK / 2],
      });
    }
  });
  return out;
}

/** Whether (x, z) lies over a mover's footprint, widened by `margin` (gear that sits on the floor is refused there). */
export function overMover(map: Pick<GameMap, 'movers'>, x: number, z: number, margin = 0): boolean {
  const movers = map.movers;
  if (!movers) return false;
  // A plain loop: the player asks this on a skill press, gear on every mine or shield (no allocation).
  for (let k = 0; k < movers.length; k++) {
    const m = movers[k];
    if (Math.abs(x - m.x) < m.size[0] / 2 + margin && Math.abs(z - m.z) < m.size[1] / 2 + margin) return true;
  }
  return false;
}

/**
 * Problems with a map's movers (empty when fine or when it has none): sane numbers and materials; inside the map; the
 * shaft clear of every colliding solid; each stop level with a walkable floor just outside at least one open side;
 * and no spawn, pickup, target or flag in the shaft.
 */
export function moverProblems(map: GameMap): string[] {
  const out: string[] = [];
  const movers = map.movers ?? [];
  if (movers.length > MAX_MOVERS) out.push(`${movers.length} movers exceeds ${MAX_MOVERS}`);
  const half = map.size / 2;
  const ids = new Set<string>();
  // Every solid but the boundary, drawn-only decor too: a floor tile or trim inside the shaft would hide (or z-fight
  // with) the cabin floor as it passes.
  const solids = map.solids.filter((s) => s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s), solid: hasCollider(s) }));
  for (const m of movers) {
    const at = `mover "${m.id}"`;
    if (ids.has(m.id)) out.push(`duplicate mover id "${m.id}"`);
    ids.add(m.id);
    if (m.kind !== 'elevator') out.push(`${at} has unknown kind "${m.kind as string}"`);
    const nums = [m.x, m.z, ...m.size, ...m.stops, m.wait, m.speed, m.offset ?? 0, m.wallHeight ?? DEFAULT_WALL_HEIGHT];
    if (!nums.every(Number.isFinite)) {
      out.push(`${at} has a non-finite number`);
      continue;
    }
    if (!(m.size[0] >= MOVERS.minSize && m.size[1] >= MOVERS.minSize && m.size[0] <= MOVERS.maxSize && m.size[1] <= MOVERS.maxSize)) out.push(`${at} size must be ${MOVERS.minSize}..${MOVERS.maxSize} m each way`);
    if (m.stops.length < 2) out.push(`${at} needs at least two stops`);
    if (m.stops.some((y, i) => i > 0 && y - m.stops[i - 1] < MOVERS.minStopGap)) out.push(`${at} stops must go up, at least ${MOVERS.minStopGap} m apart`);
    if (!(m.wait >= MOVERS.minWait && m.wait <= MOVERS.maxWait)) out.push(`${at} wait must be ${MOVERS.minWait}..${MOVERS.maxWait} s`);
    if (!(m.speed > 0 && m.speed <= MOVERS.maxSpeed)) out.push(`${at} speed must be in (0, ${MOVERS.maxSpeed}] m/s`);
    const wall = m.wallHeight ?? DEFAULT_WALL_HEIGHT;
    if (!(wall >= MOVERS.minWallHeight && wall <= MOVERS.maxWallHeight)) out.push(`${at} wallHeight must be ${MOVERS.minWallHeight}..${MOVERS.maxWallHeight} m`);
    if (new Set(m.closed).size !== m.closed.length || m.closed.some((c) => !(c in SIDES))) out.push(`${at} closed must list distinct sides of n, s, e, w`);
    const open = (Object.keys(SIDES) as Side[]).filter((k) => !m.closed.includes(k));
    if (!open.length) out.push(`${at} needs at least one open side`);
    for (const [role, key] of Object.entries(m.materials)) if (key !== undefined && !map.materials[key]) out.push(`${at} ${role} uses unknown material "${key}"`);
    const [hx, hz] = moverHalf(m);
    if (Math.abs(m.x) + hx > half - 1 || Math.abs(m.z) + hz > half - 1) out.push(`${at} is outside the playable area`);
    if (m.stops.length < 2) continue;
    const shaft = moverShaft(m);
    for (const { s, b, solid } of solids)
      if ([0, 1, 2].every((k) => b.min[k] < shaft.max[k] - 1e-6 && b.max[k] > (k === 1 && !solid ? shaft.min[k] - MOVERS.decorBelow : shaft.min[k]) + 1e-6))
        out.push(`${at}'s shaft ${solid ? 'is blocked by' : 'holds decor'} "${s.id}"`);
    m.stops.forEach((y, i) => {
      const level = open.some((side) => {
        const [sx, sz] = SIDES[side];
        const px = m.x + sx * (hx + MOVERS.landingProbe);
        const pz = m.z + sz * (hz + MOVERS.landingProbe);
        const g = surfaceHeightAt(map, px, pz, y + MOVERS.landingLevel);
        return g !== undefined && Math.abs(g - y) <= MOVERS.landingLevel;
      });
      if (!level) out.push(`${at} stop ${i} (${y} m) has no walkable floor level with it outside an open side`);
    });
    const inShaft = (x: number, z: number, margin: number) => Math.abs(x - m.x) < hx + margin && Math.abs(z - m.z) < hz + margin;
    const c = MOVERS.clearance;
    for (const sp of map.spawnPoints) if (inShaft(sp.position[0], sp.position[2], c)) out.push(`${at}'s shaft holds spawn "${sp.id}"`);
    (map.pickups ?? []).forEach((p, i) => inShaft(p.position[0], p.position[2], c) && out.push(`${at}'s shaft holds pickup[${i}]`));
    (map.targets ?? []).forEach((t, i) => inShaft(t.position[0], t.position[2], c) && out.push(`${at}'s shaft holds target[${i}]`));
    if (map.flags)
      for (const team of ['pink', 'teal'] as const) if (inShaft(map.flags[team][0], map.flags[team][2], c)) out.push(`${at}'s shaft holds the ${team} flag`);
  }
  return out;
}
