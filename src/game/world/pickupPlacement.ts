import { GEAR } from '../../config/constants';
import { buildNavGrid, nearestNode, type NavGrid } from '../bots/navGrid';
import { worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type Vec3 } from './mapTypes';
import { surfaceHeightAt } from './surface';

/** The space a resting pickup (pedestal and the item hovering over it) takes up (m). */
export const PICKUP_BOX = { halfWidth: 0.45, height: 1.6 } as const;

const navCache = new WeakMap<GameMap, NavGrid>();
const navOf = (map: GameMap) => {
  let g = navCache.get(map);
  if (!g) navCache.set(map, (g = buildNavGrid(map)));
  return g;
};

/** Items the arena keeps at once (GEAR.counts), and the spots a map needs for them plus spares. */
export const itemTotal = () => Object.values(GEAR.counts).reduce((a, b) => a + b, 0);
export const spotsNeeded = () => itemTotal() + GEAR.spareSpots;

/**
 * Which side of the map a point is on and which of three lanes it is in, measured along the line from the pink base
 * to the teal base (the spawn centres): `side` < 0 is the pink half; `lane` is -1, 0 or 1 across the map.
 */
export function laneOf(map: GameMap, x: number, z: number): { side: number; lane: number } {
  const centre = (team: string) => {
    const list = map.spawnPoints.filter((s) => s.team === team);
    const n = Math.max(1, list.length);
    return [list.reduce((a, s) => a + s.position[0], 0) / n, list.reduce((a, s) => a + s.position[2], 0) / n];
  };
  const [px, pz] = centre('pink');
  const [tx, tz] = centre('teal');
  let ax = tx - px;
  let az = tz - pz;
  const len = Math.hypot(ax, az) || 1;
  ax /= len;
  az /= len;
  const mx = (px + tx) / 2;
  const mz = (pz + tz) / 2;
  const along = (x - mx) * ax + (z - mz) * az;
  const across = (x - mx) * -az + (z - mz) * ax;
  const third = map.size / 6;
  return { side: along, lane: across < -third ? -1 : across > third ? 1 : 0 };
}

/**
 * Problems with a map's pickup spots (an empty list means they are fine; every registered map must have them, see
 * maps.test.ts): enough of them for the arena's items plus
 * spares; each inside the playable area, standing on a walkable surface, clear of colliding solids, away from every
 * spawn and from each other, and on a nav-grid node the bots can reach from the spawns; spread fairly (each half
 * within one spot of the other) and across the lanes (every lane has at least two).
 */
export function pickupProblems(map: GameMap): string[] {
  const out: string[] = [];
  const spots = map.pickups ?? [];
  const half = map.size / 2;
  if (spots.length && spots.length < spotsNeeded()) out.push(`needs at least ${spotsNeeded()} pickup spots (${itemTotal()} items + ${GEAR.spareSpots} spare), has ${spots.length}`);
  const solids = map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s) }));
  const nav = spots.length ? navOf(map) : null;
  const lanes = new Map<number, number>();
  let pinkSide = 0;
  let tealSide = 0;
  spots.forEach((sp, i) => {
    const at = `pickup[${i}]`;
    const [x, y, z] = sp.position;
    if (!sp.position.every(Number.isFinite)) {
      out.push(`${at} has a non-finite position`);
      return;
    }
    if (Math.abs(x) > half - 1.5 || Math.abs(z) > half - 1.5) out.push(`${at} is outside the playable area`);
    const ground = surfaceHeightAt(map, x, z, y + 0.05);
    if (ground === undefined || Math.abs(ground - y) > 0.05) out.push(`${at} is not standing on a walkable surface`);
    const w = PICKUP_BOX.halfWidth;
    const box = { min: [x - w, y + 0.02, z - w] as Vec3, max: [x + w, y + PICKUP_BOX.height, z + w] as Vec3 };
    for (const { s, b } of solids)
      if ([0, 1, 2].every((k) => box.min[k] < b.max[k] && box.max[k] > b.min[k])) out.push(`${at} sits inside "${s.id}"`);
    for (const s of map.spawnPoints)
      if (Math.hypot(s.position[0] - x, s.position[2] - z) < GEAR.spotFromSpawn) out.push(`${at} is within ${GEAR.spotFromSpawn} m of spawn "${s.id}"`);
    spots.forEach((o, j) => {
      if (j > i && Math.hypot(o.position[0] - x, o.position[2] - z) < GEAR.spotSpacing) out.push(`${at} is within ${GEAR.spotSpacing} m of pickup[${j}]`);
    });
    if (nav) {
      const n = nearestNode(nav, x, y, z, 1);
      if (n < 0 || Math.abs(nav.y[n] - y) > 0.5) out.push(`${at} is not on a spot the bots can reach`);
    }
    const l = laneOf(map, x, z);
    lanes.set(l.lane, (lanes.get(l.lane) ?? 0) + 1);
    if (l.side < -1) pinkSide++;
    else if (l.side > 1) tealSide++;
  });
  if (spots.length) {
    if (Math.abs(pinkSide - tealSide) > 1) out.push(`pickups favour one half (${pinkSide} on pink's, ${tealSide} on teal's)`);
    for (const lane of [-1, 0, 1]) if ((lanes.get(lane) ?? 0) < 2) out.push(`lane ${lane} has fewer than 2 pickup spots`);
  }
  return out;
}

/**
 * Problems with a map's capture-the-flag spots (empty when fine or when the map has none): each inside the playable
 * area, standing on a walkable surface, on a nav-grid node the bots can reach, and in its own team's half.
 */
export function flagSpotProblems(map: GameMap): string[] {
  const out: string[] = [];
  if (!map.flagSpots) return out;
  const half = map.size / 2;
  const nav = navOf(map);
  for (const team of ['pink', 'teal'] as const) {
    const at = `flagSpots.${team}`;
    const [x, y, z] = map.flagSpots[team];
    if (![x, y, z].every(Number.isFinite)) {
      out.push(`${at} has a non-finite position`);
      continue;
    }
    if (Math.abs(x) > half - 1.5 || Math.abs(z) > half - 1.5) out.push(`${at} is outside the playable area`);
    const ground = surfaceHeightAt(map, x, z, y + 0.05);
    if (ground === undefined || Math.abs(ground - y) > 0.05) out.push(`${at} is not standing on a walkable surface`);
    const n = nearestNode(nav, x, y, z, 1);
    if (n < 0 || Math.abs(nav.y[n] - y) > 0.5) out.push(`${at} is not on a spot the bots can reach`);
    const { side } = laneOf(map, x, z);
    if (team === 'pink' ? side >= 0 : side <= 0) out.push(`${at} is not in the ${team} half`);
  }
  return out;
}
