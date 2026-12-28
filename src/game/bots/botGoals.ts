import { BOT_GOALS } from '../../config/constants';
import type { Vec3 } from '../world/mapTypes';
import { nearestNode, type NavGrid } from './navGrid';

/**
 * Where a team's bots go (pure, built once per match from the nav grid): lanes across the middle of the map, push
 * points on the enemy half (never close to the enemy spawns, so nobody camps them), and guard points on their own
 * half. Lanes are spread across the map's width, so pushes come down varied routes. Fractions in `BOT_GOALS`.
 */
export interface TeamGoals {
  /** Middle-of-the-map points, west to east as seen from this team's base. */
  lanes: Vec3[];
  /** Points on the enemy half to push to (at least `keepOut` from every enemy spawn), each paired with the lane it is reached through (same index range). */
  attack: Vec3[];
  attackLane: number[];
  /** Points on the team's own half to hold. */
  guard: Vec3[];
  home: Vec3;
  enemyHome: Vec3;
  /** How far goals stay from the enemy spawns (m): push points are chosen outside it, and chase, approach and flank
   *  points are moved out of it (`keepOutOfBase`). */
  keepOut: number;
  enemySpawns: Vec3[];
  /** Free-for-All: refilling with someone in sight backs off straight away from them (there is no home to go to). */
  retreatAway?: boolean;
}

const node = (g: NavGrid, n: number): Vec3 => [g.x[n], g.y[n], g.z[n]];

export function buildTeamGoals(
  g: NavGrid,
  mapSize: number,
  ownSpawns: readonly Vec3[],
  enemySpawns: readonly Vec3[],
  opts: { lanes: number; spawnKeepOut: number },
): TeamGoals {
  const centre = (list: readonly Vec3[]): Vec3 => [list.reduce((a, p) => a + p[0], 0) / list.length, 0, list.reduce((a, p) => a + p[2], 0) / list.length];
  const home = centre(ownSpawns);
  const enemyHome = centre(enemySpawns);
  const ax = enemyHome[0] - home[0];
  const az = enemyHome[2] - home[2];
  const len = Math.hypot(ax, az) || 1;
  const fx = ax / len;
  const fz = az / len;
  // Sideways: to the right when facing the enemy base.
  const sx = -fz;
  const sz = fx;
  const reach = mapSize * BOT_GOALS.laneReach;
  const at = (along: number, side: number): number => {
    const x = home[0] + fx * len * along + sx * side;
    const z = home[2] + fz * len * along + sz * side;
    return nearestNode(g, x, 0, z, BOT_GOALS.snapRing);
  };
  // Small maps (Training Ground) scale the keep-out down so there is still an enemy half to push into.
  const keepOut = Math.min(opts.spawnKeepOut, len * BOT_GOALS.keepOutShare);
  const farFromEnemySpawns = (n: number) => enemySpawns.every((p) => Math.hypot(g.x[n] - p[0], g.z[n] - p[2]) >= keepOut);
  const unique = (list: number[]) => list.filter((n, i) => n >= 0 && list.indexOf(n) === i);

  const lanes: Vec3[] = [];
  const attack: Vec3[] = [];
  const attackLane: number[] = [];
  const guard: Vec3[] = [];
  for (let k = 0; k < opts.lanes; k++) {
    const side = opts.lanes === 1 ? 0 : -reach + (2 * reach * k) / (opts.lanes - 1);
    const lane = at(BOT_GOALS.laneAt, side);
    if (lane < 0) continue;
    const laneIndex = lanes.length;
    lanes.push(node(g, lane));
    for (const n of unique(BOT_GOALS.attackAt.map(([along, share]) => at(along, side * share))))
      if (farFromEnemySpawns(n)) {
        attack.push(node(g, n));
        attackLane.push(laneIndex);
      }
    for (const n of unique(BOT_GOALS.guardAt.map(([along, share]) => at(along, side * share)))) guard.push(node(g, n));
  }
  return { lanes, attack, attackLane, guard, home, enemyHome, keepOut, enemySpawns: enemySpawns.map((p) => [p[0], p[1], p[2]]) };
}

/**
 * Moves a goal point (in place) out of the enemy base: if it is within `keepOut` of an enemy spawn, it is pushed
 * straight away from that spawn to the edge (a few passes, for spawns close together). Returns whether it moved.
 */
export function keepOutOfBase(goals: Pick<TeamGoals, 'keepOut' | 'enemySpawns'>, p: { x: number; z: number }): boolean {
  let moved = false;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const s of goals.enemySpawns) {
      const dx = p.x - s[0];
      const dz = p.z - s[2];
      const d = Math.hypot(dx, dz);
      if (d >= goals.keepOut - 1e-6) continue;
      // Exactly on a spawn: out along an arbitrary but fixed direction.
      const ux = d > 1e-6 ? dx / d : 1;
      const uz = d > 1e-6 ? dz / d : 0;
      p.x = s[0] + ux * goals.keepOut;
      p.z = s[2] + uz * goals.keepOut;
      changed = moved = true;
    }
    if (!changed) break;
  }
  return moved;
}

/**
 * Free-for-All goals (pure, built once per match): there are no bases or lanes, so the bots roam points spread over
 * the whole map. `count` points are farthest-point sampled over the reachable nav nodes that are at least `keepOut`
 * from every spawn spot (so nobody hangs about where others come back), starting nearest the map's centre; the first
 * `lanes` of them are the "lanes" a bot heads for first, every point is an "attack" point tied to its nearest lane.
 * No guard points; "home" is the map's centre and spawn spots are the keep-out (`keepOutOfBase` moves chase points
 * out of them). Refilling bots back off away from whoever they see.
 */
export function buildFfaGoals(g: NavGrid, spawns: readonly Vec3[], opts: { count: number; lanes: number; keepOut: number }): TeamGoals {
  const clearOfSpawns = (n: number) => spawns.every((p) => Math.hypot(g.x[n] - p[0], g.z[n] - p[2]) >= opts.keepOut);
  const cand: number[] = [];
  for (let n = 0; n < g.count; n++) if (g.reachable[n] && clearOfSpawns(n)) cand.push(n);
  const chosen: number[] = [];
  if (cand.length) {
    let first = cand[0];
    for (const n of cand) if (Math.hypot(g.x[n], g.z[n]) < Math.hypot(g.x[first], g.z[first])) first = n;
    chosen.push(first);
    const minD = new Float64Array(cand.length).fill(Infinity);
    while (chosen.length < opts.count) {
      const last = chosen[chosen.length - 1];
      let best = -1;
      let bestD = 0;
      for (let k = 0; k < cand.length; k++) {
        const n = cand[k];
        // Height counts a little, so a second floor gets its own points.
        minD[k] = Math.min(minD[k], Math.hypot(g.x[n] - g.x[last], g.z[n] - g.z[last], (g.y[n] - g.y[last]) * 2));
        if (minD[k] > bestD) {
          bestD = minD[k];
          best = n;
        }
      }
      if (best < 0 || bestD < 1) break;
      chosen.push(best);
    }
  }
  const points = chosen.map((n) => node(g, n));
  const lanes = points.slice(0, Math.max(1, Math.min(opts.lanes, points.length)));
  const attackLane = points.map((p) => {
    let best = 0;
    lanes.forEach((l, i) => {
      if (Math.hypot(l[0] - p[0], l[2] - p[2]) < Math.hypot(lanes[best][0] - p[0], lanes[best][2] - p[2])) best = i;
    });
    return best;
  });
  return {
    lanes: points.length ? lanes : [],
    attack: points,
    attackLane,
    guard: [],
    home: [0, 0, 0],
    enemyHome: [0, 0, 0],
    keepOut: opts.keepOut,
    enemySpawns: spawns.map((p) => [p[0], p[1], p[2]]),
    retreatAway: true,
  };
}
