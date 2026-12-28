import { BOUNCE_PADS, FFA } from '../../config/constants';
import { nearestNode, type NavGrid } from '../bots/navGrid';
import { flagSpots } from './flagPlacement';
import { worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type SpawnPoint, type Vec3 } from './mapTypes';
import { overMover } from './movers';
import { navOf } from './pickupPlacement';
import { surfaceHeightAt } from './surface';

/**
 * Free-for-All spawn spots (pure): a map's own `map.ffaSpawns`, or spots derived from its nav grid, and the map
 * checks both pass (`ffaSpawnProblems`). Every rule's number is in `FFA` (constants.ts).
 */

/** The space someone standing on a spawn spot takes up (m): half width of the box, and its height. */
export const FFA_SPAWN_BOX = { halfWidth: 0.6, height: 2 } as const;
/** Spots stay this far (m) inside the map's edge. */
const EDGE = 1.5;
/** A spot this far (m) or less from an elevator's footprint counts as on its path. */
const MOVER_MARGIN = 0.5;

const flat = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

type Solids = { id: string; min: Vec3; max: Vec3 }[];
const collidingSolids = (map: GameMap): Solids =>
  map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ id: s.id, ...worldAabb(s) }));

/** The first colliding solid someone standing at (x, y, z) would be inside, or null. */
function solidAt(solids: Solids, x: number, y: number, z: number): string | null {
  const w = FFA_SPAWN_BOX.halfWidth;
  for (const b of solids)
    if (x - w < b.max[0] && x + w > b.min[0] && y + 0.05 < b.max[1] && y + FFA_SPAWN_BOX.height > b.min[1] && z - w < b.max[2] && z + w > b.min[2]) return b.id;
  return null;
}

/** Everything a spot keeps away from, worked out once per check. */
interface Keep {
  solids: Solids;
  flags: Vec3[];
}
const keepOf = (map: GameMap, nav: NavGrid): Keep => ({ solids: collidingSolids(map), flags: Object.values(flagSpots(map, nav)) });

/**
 * Why a spot at (x, y, z) fails the single-spot rules ('' when it passes): inside the map, standing on walkable
 * ground on a nav node the bots can reach, clear of solids, pickups, flag pads, bounce pads and elevators.
 */
function spotProblem(map: GameMap, nav: NavGrid, keep: Keep, x: number, y: number, z: number): string {
  const half = map.size / 2 - EDGE;
  if (Math.abs(x) > half || Math.abs(z) > half) return 'is outside the playable area';
  const ground = surfaceHeightAt(map, x, z, y + 0.05);
  if (ground === undefined || Math.abs(ground - y) > 0.05) return 'is not standing on a walkable surface';
  const n = nearestNode(nav, x, y, z, 1);
  if (n < 0 || !nav.reachable[n] || Math.abs(nav.y[n] - y) > 0.5) return 'is not on a spot the bots can reach';
  const inside = solidAt(keep.solids, x, y, z);
  if (inside) return `sits inside "${inside}"`;
  for (const [i, p] of (map.pickups ?? []).entries())
    if (Math.abs(p.position[1] - y) < FFA.sameFloor && flat(p.position[0], p.position[2], x, z) < FFA.fromPickup) return `is within ${FFA.fromPickup} m of pickup[${i}]`;
  for (const f of keep.flags)
    if (Math.abs(f[1] - y) < FFA.sameFloor && flat(f[0], f[2], x, z) < FFA.fromFlag) return `is within ${FFA.fromFlag} m of a flag pad`;
  for (const [i, pad] of (map.bouncePads ?? []).entries())
    if (flat(pad.position[0], pad.position[2], x, z) < pad.radius + BOUNCE_PADS.clearance) return `is on or beside bounce pad ${i}`;
  if (overMover(map, x, z, MOVER_MARGIN)) return 'is on or under an elevator';
  return '';
}

/** Whether a spot is "away from the team bases": at least `FFA.fromBase` m from every team spawn. */
const awayFromBases = (map: GameMap, x: number, z: number) => map.spawnPoints.every((s) => flat(s.position[0], s.position[2], x, z) >= FFA.fromBase);

/**
 * Problems with Free-for-All spawn spots (empty: fine). Given spots (`map.ffaSpawns`) are checked by validateMap; the
 * derived ones of every map are checked by maps.test.ts. The rules: at least `FFA.minSpawns`; no `team`; each at least
 * `FFA.spawnApart` m (flat) from every other; on walkable ground the bots can reach; clear of solids; `FFA.fromPickup`
 * m from pickups and `FFA.fromFlag` m from the flag pads in use (same floor); off bounce pads; not on or under an
 * elevator; and at least half of them `FFA.fromBase` m from every team spawn (mostly away from the bases).
 */
export function ffaSpawnProblems(map: GameMap, spots: readonly SpawnPoint[] = ffaSpots(map), nav: NavGrid = navOf(map)): string[] {
  const out: string[] = [];
  const keep = keepOf(map, nav);
  if (spots.length < FFA.minSpawns) out.push(`free-for-all needs at least ${FFA.minSpawns} spawn spots, has ${spots.length}`);
  for (const s of spots) {
    const at = `free-for-all spawn "${s.id}"`;
    const [x, y, z] = s.position;
    if (![x, y, z, s.yaw].every(Number.isFinite)) {
      out.push(`${at} has a non-finite position or yaw`);
      continue;
    }
    if (s.team) out.push(`${at} must not have a team`);
    const p = spotProblem(map, nav, keep, x, y, z);
    if (p) out.push(`${at} ${p}`);
  }
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++) {
      const [a, b] = [spots[i].position, spots[j].position];
      const d = flat(a[0], a[2], b[0], b[2]);
      if (!(d >= FFA.spawnApart)) out.push(`free-for-all spawns "${spots[i].id}" and "${spots[j].id}" are ${d.toFixed(1)} m apart, need ${FFA.spawnApart}`);
    }
  const away = spots.filter((s) => awayFromBases(map, s.position[0], s.position[2])).length;
  if (spots.length && away * 2 < spots.length) out.push(`only ${away} of ${spots.length} free-for-all spawns are ${FFA.fromBase} m from the team bases (need half)`);
  return out;
}

const derivedCache = new WeakMap<GameMap, SpawnPoint[]>();

/**
 * Free-for-All spots when the map gives none: farthest-point sampling over the nav nodes where a spot passes every
 * single-spot rule. It starts at the fitting node nearest the map's centre, then keeps adding the node farthest
 * (flat) from every spot so far, until `FFA.deriveCount` spots or the farthest left is under `FFA.spawnApart`. Nodes
 * near a team base count as only 60% as far, so most spots land away from the bases. Each faces the map's centre.
 * Built once per map.
 */
export function derivedFfaSpawns(map: GameMap, nav: NavGrid = navOf(map)): SpawnPoint[] {
  const cached = derivedCache.get(map);
  if (cached) return cached;
  const keep = keepOf(map, nav);
  const cand: number[] = [];
  const cy = new Float32Array(nav.count);
  for (let n = 0; n < nav.count; n++) {
    if (!nav.reachable[n]) continue;
    const ground = surfaceHeightAt(map, nav.x[n], nav.z[n], nav.y[n] + 0.3);
    if (ground === undefined || Math.abs(ground - nav.y[n]) > 0.3) continue;
    if (spotProblem(map, nav, keep, nav.x[n], ground, nav.z[n])) continue;
    cy[n] = ground;
    cand.push(n);
  }
  const chosen: number[] = [];
  if (cand.length) {
    let first = cand[0];
    for (const n of cand) if (Math.hypot(nav.x[n], nav.z[n]) < Math.hypot(nav.x[first], nav.z[first])) first = n;
    chosen.push(first);
    const minD = new Float64Array(cand.length).fill(Infinity);
    while (chosen.length < FFA.deriveCount) {
      const last = chosen[chosen.length - 1];
      let best = -1;
      let bestScore = -1;
      let bestD = 0;
      for (let k = 0; k < cand.length; k++) {
        const n = cand[k];
        minD[k] = Math.min(minD[k], flat(nav.x[n], nav.z[n], nav.x[last], nav.z[last]));
        const score = minD[k] * (awayFromBases(map, nav.x[n], nav.z[n]) ? 1 : 0.6);
        if (score > bestScore) {
          bestScore = score;
          best = n;
          bestD = minD[k];
        }
      }
      if (best < 0 || bestD < FFA.spawnApart) break;
      chosen.push(best);
    }
  }
  const spots = chosen.map((n, i): SpawnPoint => {
    const x = +nav.x[n].toFixed(2);
    const z = +nav.z[n].toFixed(2);
    return { id: `ffa-${i + 1}`, position: [x, +cy[n].toFixed(3), z], yaw: Math.atan2(x, z) };
  });
  derivedCache.set(map, spots);
  return spots;
}

/** The Free-for-All spawn spots a round uses: the map's own, or derived from its nav grid. */
export function ffaSpots(map: GameMap, nav: NavGrid = navOf(map)): SpawnPoint[] {
  return map.ffaSpawns?.length ? map.ffaSpawns : derivedFfaSpawns(map, nav);
}

/**
 * A round's start seed, the same on every device with no network data: a hash (FNV-1a) of the roster's names in
 * order and the round number. Guests work out their own start spot (`startSpawn(me)`), so it must not be random.
 */
export function ffaStartSeed(names: readonly string[], round = 0): number {
  let h = 0x811c9dc5;
  const text = `${round}|${names.join('|')}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Where everyone starts a Free-for-All round: place 0 gets spot `seed` (mod the count, `ffaStartSeed`), then place k
 * the spot farthest from the spots already handed out, so a small round still starts spread out. More places than
 * spots wrap round.
 */
export function ffaStartSpots(spots: readonly SpawnPoint[], count: number, seed = 0): SpawnPoint[] {
  const out: SpawnPoint[] = [];
  const used = new Set<number>();
  for (let k = 0; k < count && spots.length; k++) {
    if (used.size === spots.length) used.clear();
    if (k === 0) {
      // The first place starts on a spot picked by the seed (not always the first in the list, often the middle).
      const first = (((seed >>> 0) % spots.length) + spots.length) % spots.length;
      used.add(first);
      out.push(spots[first]);
      continue;
    }
    let best = -1;
    let bestD = -1;
    spots.forEach((s, i) => {
      if (used.has(i)) return;
      let d = Infinity;
      for (const o of out) d = Math.min(d, flat(o.position[0], o.position[2], s.position[0], s.position[2]));
      if (d > bestD + 1e-9) {
        bestD = d;
        best = i;
      }
    });
    used.add(best);
    out.push(spots[best]);
  }
  return out;
}
