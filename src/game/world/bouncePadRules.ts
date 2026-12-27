import { BOUNCE_PADS, PHYSICS } from '../../config/constants';
import { jumpSpeed } from '../player/movementMath';
import { worldAabb } from './mapGeometry';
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
 * Problems with a map's bounce pads (empty when fine or when it has none): finite numbers, radius and launch within
 * BOUNCE_PADS, inside the playable area, set into a walkable surface, headroom above the middle free of colliders,
 * and no pad overlapping another pad, a spawn point or a pickup spot.
 */
export function bouncePadProblems(map: GameMap): string[] {
  const out: string[] = [];
  const pads = map.bouncePads ?? [];
  const half = map.size / 2;
  const cfg = BOUNCE_PADS;
  const solids = pads.length ? map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s) })) : [];
  pads.forEach((p, i) => {
    const at = `bouncePads[${i}]`;
    const [x, y, z] = p.position;
    if (![x, y, z, p.radius, p.launch].every(Number.isFinite)) {
      out.push(`${at} has a non-finite number`);
      return;
    }
    if (p.radius < cfg.minRadius || p.radius > cfg.maxRadius) out.push(`${at} radius must be ${cfg.minRadius}..${cfg.maxRadius} m`);
    if (p.launch < cfg.minLaunch || p.launch > cfg.maxLaunch) out.push(`${at} launch must be ${cfg.minLaunch}..${cfg.maxLaunch} m`);
    if (Math.abs(x) + p.radius > half - 0.5 || Math.abs(z) + p.radius > half - 0.5) out.push(`${at} is outside the playable area`);
    const ground = surfaceHeightAt(map, x, z, y + 0.05);
    if (ground === undefined || Math.abs(ground - y) > 0.05) out.push(`${at} is not set into a walkable surface`);
    const w = p.radius * 0.5;
    const top = y + Math.min(cfg.headroom, p.launch);
    for (const { s, b } of solids)
      if (b.min[0] < x + w && b.max[0] > x - w && b.min[2] < z + w && b.max[2] > z - w && b.min[1] < top && b.max[1] > y + 0.05)
        out.push(`${at} has "${s.id}" over it`);
    pads.forEach((o, j) => {
      if (j > i && Math.hypot(o.position[0] - x, o.position[2] - z) < o.radius + p.radius) out.push(`${at} overlaps bouncePads[${j}]`);
    });
    for (const sp of map.spawnPoints)
      if (Math.hypot(sp.position[0] - x, sp.position[2] - z) < p.radius + 1) out.push(`${at} is too close to spawn "${sp.id}"`);
    (map.pickups ?? []).forEach((pk, j) => {
      if (Math.hypot(pk.position[0] - x, pk.position[2] - z) < p.radius + 1) out.push(`${at} is too close to pickup[${j}]`);
    });
  });
  return out;
}
