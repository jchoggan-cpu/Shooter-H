import { CTF } from '../../config/constants';
import { DIRS, nearestNode, type NavGrid } from '../bots/navGrid';
import { worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type TeamId, type Vec3 } from './mapTypes';
import { navOf } from './pickupPlacement';
import { surfaceHeightAt } from './surface';

/**
 * Capture the Flag spots (pure): where each team's flag stands, where a dropped flag lands, and the map checks.
 * A map may give `map.flags` (mapTypes.ts); without it each team's spot is derived from its team spawns, so any
 * map with team spawns works with no extra data.
 */

const TEAMS: readonly TeamId[] = ['pink', 'teal'];
/** How far (cells) the centre of a team's spawns may be from the nav node its derived flag spot snaps to. */
const DERIVE_RING = 12;
/** How far (cells) from its target a derived flag spot is searched for. */
const DERIVE_SEARCH = 24;
/** A dropped flag keeps the carrier's x / z only when the ground there is within this (m) of the nav node's floor. */
const DROP_FLOOR = 0.3;
/** The space a flag on its pad takes up (m): half width of its box, from the ground up to the pole's top. */
export const FLAG_BOX = { halfWidth: 0.3, height: CTF.poleHeight } as const;

const teamSpawnPositions = (map: GameMap, team: TeamId): Vec3[] => {
  const teamed = map.spawnPoints.some((s) => s.team);
  return map.spawnPoints.filter((s) => (teamed ? s.team === team : team === 'pink' ? s.position[2] >= 0 : s.position[2] < 0)).map((s) => s.position);
};

/**
 * A team's flag spot when the map gives none: the centre of its spawns moved `CTF.deriveInward` m towards the other
 * team's (less when the map is small, keeping the flags `CTF.minApart` apart), then the nearest nav node the bots can
 * reach, no further towards the other team than that, where a flag fits: on walkable ground, clear of solids, at least `CTF.fromSpawn` from every spawn point and
 * `CTF.fromPickup` from every pickup spot. So a grab is never made in the middle of a crowd of defenders just back
 * with their spawn shields. With no such node near, the nearest node to the centre (or the plain centre).
 */
export function derivedFlagSpot(map: GameMap, team: TeamId, nav: NavGrid): Vec3 {
  const [cx, cy, cz] = centreOf(teamSpawnPositions(map, team));
  const [ex, , ez] = centreOf(teamSpawnPositions(map, team === 'pink' ? 'teal' : 'pink'));
  const apart = Math.hypot(ex - cx, ez - cz);
  const inward = Math.max(0, Math.min(CTF.deriveInward, (apart - CTF.minApart) / 2 - 1));
  const ux = apart > 1e-6 ? (ex - cx) / apart : 0;
  const uz = apart > 1e-6 ? (ez - cz) / apart : 0;
  const tx = cx + ux * inward;
  const tz = cz + uz * inward;
  const solids = collidingSolids(map);
  const g = nav;
  const ix = Math.floor((tx - g.minX) / g.cell);
  const iz = Math.floor((tz - g.minZ) / g.cell);
  let best = -1;
  let bestD = Infinity;
  for (let ring = 0; ring <= DERIVE_SEARCH; ring++) {
    if (best >= 0 && ((ring - 1) * g.cell) ** 2 > bestD) break;
    for (let z = iz - ring; z <= iz + ring; z++)
      for (let x = ix - ring; x <= ix + ring; x++) {
        if (Math.max(Math.abs(x - ix), Math.abs(z - iz)) !== ring || x < 0 || z < 0 || x >= g.cols || z >= g.rows) continue;
        const c = z * g.cols + x;
        for (let n = g.cellStart[c]; n < g.cellStart[c + 1]; n++) {
          // Sideways or back is fine; no further towards the other team than the target (the flags stay apart).
          if (!g.reachable[n] || (g.x[n] - cx) * ux + (g.z[n] - cz) * uz > inward + 1) continue;
          const d = (g.x[n] - tx) ** 2 + (g.z[n] - tz) ** 2 + ((g.y[n] - cy) * 4) ** 2;
          if (d >= bestD || !flagFits(map, solids, g.x[n], g.y[n], g.z[n])) continue;
          bestD = d;
          best = n;
        }
      }
  }
  if (best >= 0) return [g.x[best], g.y[best], g.z[best]];
  const node = nearestNode(nav, cx, cy, cz, DERIVE_RING);
  return node >= 0 ? [nav.x[node], nav.y[node], nav.z[node]] : [cx, cy, cz];
}

function centreOf(list: readonly Vec3[]): Vec3 {
  const n = Math.max(1, list.length);
  return [list.reduce((a, p) => a + p[0], 0) / n, list.reduce((a, p) => a + p[1], 0) / n, list.reduce((a, p) => a + p[2], 0) / n];
}

const collidingSolids = (map: GameMap) => map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s) }));

/** The first solid a flag on its pad at (x, y, z) would sit inside, or null. */
function solidAt(solids: ReturnType<typeof collidingSolids>, x: number, y: number, z: number) {
  const w = FLAG_BOX.halfWidth;
  const min = [x - w, y + 0.02, z - w];
  const max = [x + w, y + FLAG_BOX.height, z + w];
  for (const e of solids) if ([0, 1, 2].every((k) => min[k] < e.b.max[k] && max[k] > e.b.min[k])) return e.s;
  return null;
}

/** Whether a flag could stand at (x, y, z): inside the map, on walkable ground, clear of solids, spawns and pickups. */
function flagFits(map: GameMap, solids: ReturnType<typeof collidingSolids>, x: number, y: number, z: number): boolean {
  const half = map.size / 2 - 1.5;
  if (Math.abs(x) > half || Math.abs(z) > half) return false;
  for (const sp of map.spawnPoints) if (Math.hypot(sp.position[0] - x, sp.position[2] - z) < CTF.fromSpawn + 0.25) return false;
  for (const p of map.pickups ?? []) if (Math.hypot(p.position[0] - x, p.position[2] - z) < CTF.fromPickup + 0.25) return false;
  const ground = surfaceHeightAt(map, x, z, y + 0.05);
  if (ground === undefined || Math.abs(ground - y) > 0.05) return false;
  return !solidAt(solids, x, y, z);
}

/** Both teams' flag spots: the map's own (`map.flags`), or derived from the team spawns. */
export function flagSpots(map: GameMap, nav: NavGrid = navOf(map)): Record<TeamId, Vec3> {
  if (map.flags) return { pink: [...map.flags.pink], teal: [...map.flags.teal] };
  return { pink: derivedFlagSpot(map, 'pink', nav), teal: derivedFlagSpot(map, 'teal', nav) };
}

/** Nav nodes reachable (walking) from the nodes nearest `seeds`: 1 per reachable node. */
export function reachableFrom(nav: NavGrid, seeds: readonly Vec3[]): Uint8Array {
  const seen = new Uint8Array(nav.count);
  const queue = new Int32Array(nav.count);
  let head = 0;
  let tail = 0;
  for (const s of seeds) {
    const n = nearestNode(nav, s[0], s[1], s[2], 3);
    if (n >= 0 && !seen[n]) {
      seen[n] = 1;
      queue[tail++] = n;
    }
  }
  while (head < tail) {
    const n = queue[head++];
    for (let d = 0; d < DIRS.length; d++) {
      const m = nav.adj[n * DIRS.length + d];
      if (m >= 0 && !seen[m]) {
        seen[m] = 1;
        queue[tail++] = m;
      }
    }
  }
  return seen;
}

/** The nearest reachable node `ok` accepts within `reach` m sideways, heights counting `yWeight` times; -1 if none. */
function nodeNear(nav: NavGrid, x: number, y: number, z: number, reach: number, yWeight: number, ok: (n: number) => boolean): number {
  let best = -1;
  let bestD = Infinity;
  for (let n = 0; n < nav.count; n++) {
    if (!nav.reachable[n]) continue;
    const dx = nav.x[n] - x;
    const dz = nav.z[n] - z;
    if (Math.max(Math.abs(dx), Math.abs(dz)) > reach) continue;
    const dy = (nav.y[n] - y) * yWeight;
    const d = dx * dx + dz * dz + dy * dy;
    if (d < bestD && ok(n)) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/** Where the tunnels come up on to open ground (map.underground): just beyond the top of each ladder out. */
export const tunnelExits = (map: GameMap): Vec3[] =>
  map.underground
    ? (map.climbs ?? [])
        .filter((c) => c.position[1] < map.underground!.below && c.position[1] + c.height > -0.1)
        .map((c) => [c.position[0] + c.into[0], c.position[1] + c.height, c.position[2] + c.into[1]] as Vec3)
    : [];

/** Sideways this far off (m), a floor straight below is a better home for a flag than one at the same height. */
const DROP_FAR = 3;

/**
 * Where a dropped flag lands when its carrier is painted out at (x, y, z): on the nearest walkable nav node, moved
 * onto it (so a flag never hangs in the air, sits in a pit or lands outside the map). The flag keeps the carrier's x
 * and z, at that node's floor height, only when the node is within `CTF.dropKeep` and (given the `map`) the ground
 * under the carrier's feet is that same floor: a carrier on a crate's edge or beside a drop has the node's own x / z,
 * never a spot inside the crate or over the edge. Up somewhere bots can't walk (a crow's nest) it falls to the floor
 * below; from a tunnel it comes up by the nearest way out; from a ball pit it lies beside it. With no node within
 * `CTF.dropRing` cells, null: the flag goes home.
 */
export function flagDropSpot(nav: NavGrid, x: number, y: number, z: number, map?: GameMap): Vec3 | null {
  if (![x, y, z].every(Number.isFinite)) return null;
  const reach = CTF.dropRing * nav.cell;
  const dry = (n: number) => !map?.ballPits?.some(({ rect }) => nav.x[n] > rect[0] - 0.6 && nav.x[n] < rect[2] + 0.6 && nav.z[n] > rect[1] - 0.6 && nav.z[n] < rect[3] + 0.6);
  if (map?.underground && y < map.underground.below) {
    let out: Vec3 | null = null;
    for (const e of tunnelExits(map)) if (!out || Math.hypot(e[0] - x, e[2] - z) < Math.hypot(out[0] - x, out[2] - z)) out = e;
    const n = out ? nodeNear(nav, out[0], out[1], out[2], reach, 4, dry) : -1;
    if (n >= 0) return [nav.x[n], nav.y[n], nav.z[n]];
  }
  let n = nodeNear(nav, x, y, z, reach, 4, dry);
  if (n < 0) return null;
  if (Math.hypot(nav.x[n] - x, nav.z[n] - z) > DROP_FAR) {
    // Nothing near at this height: straight down instead (the small weight picks the upper of two floors).
    const below = nodeNear(nav, x, y, z, reach, 0.1, (k) => nav.y[k] < y + 0.5 && dry(k));
    if (below >= 0) n = below;
  }
  const nx = nav.x[n];
  const ny = nav.y[n];
  const nz = nav.z[n];
  if (Math.hypot(nx - x, nz - z) > CTF.dropKeep) return [nx, ny, nz];
  if (map) {
    const ground = surfaceHeightAt(map, x, z, Math.max(y, ny) + DROP_FLOOR);
    if (ground === undefined || Math.abs(ground - ny) > DROP_FLOOR) return [nx, ny, nz];
  }
  return [x, ny, z];
}

/**
 * Problems with a map's flag spots (empty: fine). `spots` defaults to the ones a round uses (`flagSpots`). Each spot
 * is inside the playable area, standing on a walkable surface, clear of colliding solids, on a nav node the bots can
 * reach from both teams' spawns, clear of every spawn point on its floor (within `CTF.otherFloor` up or down) and of
 * every pickup spot, and the two are `CTF.minApart` apart.
 */
export function flagProblems(map: GameMap, spots: Record<TeamId, Vec3> = flagSpots(map), nav: NavGrid = navOf(map)): string[] {
  const out: string[] = [];
  const half = map.size / 2;
  const solids = collidingSolids(map);
  const fromPink = reachableFrom(nav, teamSpawnPositions(map, 'pink'));
  const fromTeal = reachableFrom(nav, teamSpawnPositions(map, 'teal'));
  for (const team of TEAMS) {
    const at = `${team} flag`;
    const [x, y, z] = spots[team];
    if (![x, y, z].every(Number.isFinite)) {
      out.push(`${at} has a non-finite position`);
      continue;
    }
    if (Math.abs(x) > half - 1.5 || Math.abs(z) > half - 1.5) out.push(`${at} is outside the playable area`);
    const ground = surfaceHeightAt(map, x, z, y + 0.05);
    if (ground === undefined || Math.abs(ground - y) > 0.05) out.push(`${at} is not standing on a walkable surface`);
    const inside = solidAt(solids, x, y, z);
    if (inside) out.push(`${at} sits inside "${inside.id}"`);
    const n = nearestNode(nav, x, y, z, 1);
    if (n < 0 || Math.abs(nav.y[n] - y) > 0.5) out.push(`${at} is not on a spot the bots can reach`);
    else {
      if (!fromPink[n]) out.push(`${at} cannot be walked to from pink's spawns`);
      if (!fromTeal[n]) out.push(`${at} cannot be walked to from teal's spawns`);
    }
    for (const s of map.spawnPoints)
      if (Math.abs(s.position[1] - y) < CTF.otherFloor && Math.hypot(s.position[0] - x, s.position[2] - z) < CTF.fromSpawn) out.push(`${at} is within ${CTF.fromSpawn} m of spawn "${s.id}"`);
    (map.pickups ?? []).forEach((p, i) => {
      if (Math.hypot(p.position[0] - x, p.position[2] - z) < CTF.fromPickup) out.push(`${at} is within ${CTF.fromPickup} m of pickup[${i}]`);
    });
  }
  const apart = Math.hypot(spots.pink[0] - spots.teal[0], spots.pink[2] - spots.teal[2]);
  if (!(apart >= CTF.minApart)) out.push(`the flags are ${apart.toFixed(1)} m apart, need at least ${CTF.minApart}`);
  return out;
}
