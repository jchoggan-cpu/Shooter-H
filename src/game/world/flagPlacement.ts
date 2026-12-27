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
/** The space a flag on its pad takes up (m): half width of its box, from the ground up to the pole's top. */
export const FLAG_BOX = { halfWidth: 0.3, height: CTF.poleHeight } as const;

const teamSpawnPositions = (map: GameMap, team: TeamId): Vec3[] => {
  const teamed = map.spawnPoints.some((s) => s.team);
  return map.spawnPoints.filter((s) => (teamed ? s.team === team : team === 'pink' ? s.position[2] >= 0 : s.position[2] < 0)).map((s) => s.position);
};

/**
 * A team's flag spot when the map gives none: the centre of its spawns, snapped to the nearest nav node the bots can
 * reach (its cell centre and floor height). With no node near, the plain centre at the spawns' mean height.
 */
export function derivedFlagSpot(map: GameMap, team: TeamId, nav: NavGrid): Vec3 {
  const list = teamSpawnPositions(map, team);
  const n = Math.max(1, list.length);
  const cx = list.reduce((a, p) => a + p[0], 0) / n;
  const cy = list.reduce((a, p) => a + p[1], 0) / n;
  const cz = list.reduce((a, p) => a + p[2], 0) / n;
  const node = nearestNode(nav, cx, cy, cz, DERIVE_RING);
  return node >= 0 ? [nav.x[node], nav.y[node], nav.z[node]] : [cx, cy, cz];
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

/**
 * Where a dropped flag lands when its carrier is painted out at (x, y, z): on the nearest walkable nav node (the
 * flag keeps the carrier's x and z, at that node's floor height, when the node is within `CTF.dropKeep`; otherwise
 * it is moved onto the node, so a flag never hangs in the air, sits in a pit or lands outside the map). With no
 * node within `CTF.dropRing` cells, null: the flag goes home.
 */
export function flagDropSpot(nav: NavGrid, x: number, y: number, z: number): Vec3 | null {
  if (![x, y, z].every(Number.isFinite)) return null;
  const n = nearestNode(nav, x, y, z, CTF.dropRing);
  if (n < 0) return null;
  const nx = nav.x[n];
  const ny = nav.y[n];
  const nz = nav.z[n];
  return Math.hypot(nx - x, nz - z) <= CTF.dropKeep ? [x, ny, z] : [nx, ny, nz];
}

/**
 * Problems with a map's flag spots (empty: fine). `spots` defaults to the ones a round uses (`flagSpots`). Each spot
 * is inside the playable area, standing on a walkable surface, clear of colliding solids, on a nav node the bots can
 * reach from both teams' spawns, clear of every spawn point and pickup spot, and the two are `CTF.minApart` apart.
 */
export function flagProblems(map: GameMap, spots: Record<TeamId, Vec3> = flagSpots(map), nav: NavGrid = navOf(map)): string[] {
  const out: string[] = [];
  const half = map.size / 2;
  const solids = map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s) }));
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
    const w = FLAG_BOX.halfWidth;
    const box = { min: [x - w, y + 0.02, z - w] as Vec3, max: [x + w, y + FLAG_BOX.height, z + w] as Vec3 };
    for (const { s, b } of solids) if ([0, 1, 2].every((k) => box.min[k] < b.max[k] && box.max[k] > b.min[k])) out.push(`${at} sits inside "${s.id}"`);
    const n = nearestNode(nav, x, y, z, 1);
    if (n < 0 || Math.abs(nav.y[n] - y) > 0.5) out.push(`${at} is not on a spot the bots can reach`);
    else {
      if (!fromPink[n]) out.push(`${at} cannot be walked to from pink's spawns`);
      if (!fromTeal[n]) out.push(`${at} cannot be walked to from teal's spawns`);
    }
    for (const s of map.spawnPoints)
      if (Math.hypot(s.position[0] - x, s.position[2] - z) < CTF.fromSpawn) out.push(`${at} is within ${CTF.fromSpawn} m of spawn "${s.id}"`);
    (map.pickups ?? []).forEach((p, i) => {
      if (Math.hypot(p.position[0] - x, p.position[2] - z) < CTF.fromPickup) out.push(`${at} is within ${CTF.fromPickup} m of pickup[${i}]`);
    });
  }
  const apart = Math.hypot(spots.pink[0] - spots.teal[0], spots.pink[2] - spots.teal[2]);
  if (!(apart >= CTF.minApart)) out.push(`the flags are ${apart.toFixed(1)} m apart, need at least ${CTF.minApart}`);
  return out;
}
