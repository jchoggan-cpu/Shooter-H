import { BOUNCE_PADS, PHYSICS } from '../../config/constants';
import { jumpSpeed } from '../player/movementMath';
import { worldAabb } from './mapGeometry';
import { moverShaft } from './movers';
import { hasCollider, type BouncePadDef, type GameMap } from './mapTypes';
import { surfaceHeightAt } from './surface';

type PadTuning = Pick<typeof BOUNCE_PADS, 'below' | 'above'>;

/**
 * Which of a map's bounce pads someone with feet at (x, y, z) and vertical speed `vy` bounces on, or -1: falling
 * or standing (vy <= 0), not held down (`held`: crouching, or painted out), within the pad's radius and from `below` under its top to `above` over it.
 */
export function bouncePadUnder(
  pads: readonly BouncePadDef[] | undefined,
  x: number,
  y: number,
  z: number,
  vy: number,
  held = false,
  cfg: PadTuning = BOUNCE_PADS,
): number {
  if (!pads || vy > 0 || held) return -1;
  for (let i = 0; i < pads.length; i++) {
    const [px, py, pz] = pads[i].position;
    if (y >= py - cfg.below && y <= py + cfg.above && Math.hypot(x - px, z - pz) <= pads[i].radius) return i;
  }
  return -1;
}

/**
 * Take-off speed (m/s) that makes the fixed-step arc peak `launch` metres up under `gravity` (negative, m/s²), with
 * the same half-step correction as a jump (stepVertical): the first step moves at the full speed.
 */
export function padLaunchSpeed(launch: number, gravity: number = PHYSICS.gravity[1], dt = 0): number {
  return jumpSpeed(Math.max(0, launch), gravity) + (gravity * dt) / 2;
}

/**
 * The bounce for one physics step: the new vertical speed when feet at (x, y, z) moving at `vy` land on (or stand on)
 * one of the pads, else null. Always worked out with the world's full gravity, whatever gravity the player feels
 * this step (Super Jump's hover lowers it while falling), so every pad throws everyone to its own height.
 */
export function padBounce(pads: readonly BouncePadDef[] | undefined, x: number, y: number, z: number, vy: number, held: boolean, dt: number): number | null {
  const i = bouncePadUnder(pads, x, y, z, vy, held);
  return i < 0 ? null : padLaunchSpeed(pads![i].launch, PHYSICS.gravity[1], dt);
}

/** Distance in x / z from (x, z) to the rectangle [x0..x1] × [z0..z1] (0 inside it). */
const toRect = (x: number, z: number, x0: number, z0: number, x1: number, z1: number) =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

/**
 * Problems with a map's bounce pads (empty when fine or when it has none): finite numbers, radius and launch within
 * BOUNCE_PADS; the whole rim inside the playable area; flat walkable ground under the centre and all round the rim
 * (no overhanging a ledge, no slope); no collider through the pad or anywhere over it up to the launch height plus
 * the tallest body (nobody bounces into a roof); and clear of other pads, spawns, pickups, flags, targets and
 * elevator shafts by BOUNCE_PADS.clearance.
 */
export function bouncePadProblems(map: GameMap): string[] {
  const out: string[] = [];
  const pads = map.bouncePads ?? [];
  const half = map.size / 2;
  const cfg = BOUNCE_PADS;
  const tol = cfg.groundTolerance;
  const solids = pads.length ? map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s) })) : [];
  const near = (x: number, z: number, px: number, pz: number, r: number) => Math.hypot(px - x, pz - z) < r + cfg.clearance;
  pads.forEach((p, i) => {
    const at = `bouncePads[${i}]`;
    const [x, y, z] = p.position;
    const r = p.radius;
    if (![x, y, z, r, p.launch].every(Number.isFinite)) {
      out.push(`${at} has a non-finite number`);
      return;
    }
    if (r < cfg.minRadius || r > cfg.maxRadius) out.push(`${at} radius must be ${cfg.minRadius}..${cfg.maxRadius} m`);
    if (p.launch < cfg.minLaunch || p.launch > cfg.maxLaunch) out.push(`${at} launch must be ${cfg.minLaunch}..${cfg.maxLaunch} m`);
    if (Math.abs(x) + r > half - cfg.edgeMargin || Math.abs(z) + r > half - cfg.edgeMargin) out.push(`${at} is outside the playable area`);
    const samples: [number, number][] = [[x, z]];
    for (let k = 0; k < cfg.rimSamples; k++) {
      const t = (k / cfg.rimSamples) * Math.PI * 2;
      samples.push([x + Math.cos(t) * r, z + Math.sin(t) * r]);
    }
    const flat = samples.every(([sx, sz]) => {
      const g = surfaceHeightAt(map, sx, sz, y + tol);
      return g !== undefined && Math.abs(g - y) <= tol;
    });
    if (!flat) out.push(`${at} is not set into flat walkable ground all round its rim`);
    const top = y + p.launch + cfg.bodyHeight;
    for (const { s, b } of solids)
      if (b.min[1] < top && b.max[1] > y + tol && toRect(x, z, b.min[0], b.min[2], b.max[0], b.max[2]) < r) out.push(`${at} has "${s.id}" in it or over it`);
    pads.forEach((o, j) => {
      if (j > i && Math.hypot(o.position[0] - x, o.position[2] - z) < o.radius + r + cfg.clearance) out.push(`${at} is too close to bouncePads[${j}]`);
    });
    for (const sp of map.spawnPoints) if (near(x, z, sp.position[0], sp.position[2], r)) out.push(`${at} is too close to spawn "${sp.id}"`);
    (map.pickups ?? []).forEach((pk, j) => {
      if (near(x, z, pk.position[0], pk.position[2], r)) out.push(`${at} is too close to pickup[${j}]`);
    });
    (map.targets ?? []).forEach((t, j) => {
      if (near(x, z, t.position[0], t.position[2], r)) out.push(`${at} is too close to target[${j}]`);
    });
    for (const [team, f] of Object.entries(map.flags ?? {})) if (near(x, z, f[0], f[2], r)) out.push(`${at} is too close to the ${team} flag`);
    for (const m of map.movers ?? []) {
      const { min, max } = moverShaft(m);
      if (toRect(x, z, min[0], min[2], max[0], max[2]) < r + cfg.clearance) out.push(`${at} is too close to mover "${m.id}"`);
    }
  });
  return out;
}
