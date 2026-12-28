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
