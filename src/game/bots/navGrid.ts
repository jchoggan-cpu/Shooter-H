import { Euler, Matrix4, Quaternion } from 'three';
import { CHARACTER, NAV } from '../../config/constants';
import { collisionShape, halfExtents, worldAabb } from '../world/mapGeometry';
import { hasCollider, type GameMap, type Vec3 } from '../world/mapTypes';
import { surfaceHeightAt } from '../world/surface';
import { moverShaft } from '../world/movers';
import { beltSpeedAt } from '../world/escalatorRide';

/**
 * The paint-bots' navigation grid (pure: map data in, typed arrays out; no three.js scene or Rapier).
 *
 * The map is cut into square cells (NAV.cell, 1 m). A cell can hold several floors stacked above each other (the
 * creek bed under a bridge, the gatehouse's covered crossing under its deck): each floor is a node. A node exists
 * where `surfaceHeightAt` finds a walkable surface, the floor carries on under the whole footprint (its four
 * corners, NAV.clearance out, are within a step of the centre, so nodes keep off ledges, bridge edges and the sides of
 * ramps), and a column around the cell centre (NAV.clearance wide, from NAV.stepClear above the floor to
 * NAV.headroom) is free of colliders, so walls, cover, props and low ceilings leave holes. Neighbouring nodes (8 directions) are linked when the character controller could walk between them:
 * the floor is sampled every quarter cell and no rise between samples is taller than the controller's step height
 * (so stairs and ramps link, ledges and wall tops do not), and the column halfway is clear too (a thin wall exactly
 * between two cell centres). Diagonal links need both L-shaped routes around them, so paths never cut corners.
 * Finally only nodes reachable from the spawn points are kept (`reachable`): wall tops and roofs drop out.
 */
export interface NavGrid {
  cell: number;
  cols: number;
  rows: number;
  /** World x / z of the grid's corner (cell (0, 0) spans minX..minX + cell). */
  minX: number;
  minZ: number;
  /** Nodes of cell c are cellStart[c] .. cellStart[c + 1] - 1, lowest floor first. */
  cellStart: Int32Array;
  /** Node centre (x, z) and floor height (y). */
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  cellOf: Int32Array;
  /** Neighbour node per direction (DIRS order), or -1. */
  adj: Int32Array;
  /** Escalators: which way along x the steps under a node run (1, -1; 0: solid ground); null on maps without any. */
  belt: Int8Array | null;
  /** 1 for nodes that can be walked to from a spawn point. */
  reachable: Uint8Array;
  count: number;
  reachableCount: number;
}

/** (dx, dz) per direction: E, SE, S, SW, W, NW, N, NE (S is +z). The opposite of d is (d + 4) % 8. */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

export interface NavOptions {
  cell: number;
  clearance: number;
  stepClear: number;
  headroom: number;
  maxLayers: number;
  stepHeight: number;
}

export const DEFAULT_NAV_OPTIONS: NavOptions = {
  cell: NAV.cell,
  clearance: NAV.clearance,
  stepClear: NAV.stepClear,
  headroom: NAV.headroom,
  maxLayers: NAV.maxLayers,
  stepHeight: CHARACTER.stepHeight,
};

// ---------------------------------------------------------------------------------------------
// Obstacles: every static collider, as an axis-aligned box or (rotated) an oriented box.
// ---------------------------------------------------------------------------------------------

interface Obstacle {
  min: Vec3;
  max: Vec3;
  /** Oriented box for rotated shapes: centre, unit axes (3 × 3, row per axis) and half sizes; null = the AABB is exact. */
  obb: { c: Vec3; axes: number[]; h: Vec3 } | null;
}

const BUCKET = 4;

class ObstacleIndex {
  private readonly buckets = new Map<number, Obstacle[]>();
  private static key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

  constructor(map: GameMap) {
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    for (const s of map.solids) {
      if (!hasCollider(s) || s.dynamic) continue; // loose props get pushed out of the way
      const shape = collisionShape(s);
      const { min, max } = worldAabb(s);
      const r = shape.rotation;
      let obb: Obstacle['obb'] = null;
      if (r && r.some((v) => v !== 0)) {
        m.makeRotationFromQuaternion(q.setFromEuler(e.set(r[0], r[1], r[2])));
        const el = m.elements; // column-major: axis i is (el[4i], el[4i+1], el[4i+2])
        obb = { c: [...shape.position] as Vec3, axes: [el[0], el[1], el[2], el[4], el[5], el[6], el[8], el[9], el[10]], h: halfExtents(shape) };
      }
      this.add({ min, max, obb });
    }
    // Moving platforms (glass elevators): their whole shaft counts as solid, so bots never walk into it or count the
    // cabin as floor (they do not ride it).
    for (const mover of map.movers ?? []) {
      const { min, max } = moverShaft(mover);
      this.add({ min: [min[0], min[1] - 1, min[2]], max, obb: null });
    }
  }

  private add(o: Obstacle) {
    for (let ix = Math.floor(o.min[0] / BUCKET); ix <= Math.floor(o.max[0] / BUCKET); ix++)
      for (let iz = Math.floor(o.min[2] / BUCKET); iz <= Math.floor(o.max[2] / BUCKET); iz++) {
        const k = ObstacleIndex.key(ix, iz);
        let list = this.buckets.get(k);
        if (!list) this.buckets.set(k, (list = []));
        list.push(o);
      }
  }

  /** Whether any obstacle overlaps the axis-aligned box [x0..x1] × [y0..y1] × [z0..z1]. */
  blocked(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    for (let ix = Math.floor(x0 / BUCKET); ix <= Math.floor(x1 / BUCKET); ix++)
      for (let iz = Math.floor(z0 / BUCKET); iz <= Math.floor(z1 / BUCKET); iz++) {
        const list = this.buckets.get(ObstacleIndex.key(ix, iz));
        if (!list) continue;
        for (const o of list) {
          if (o.max[0] <= x0 || o.min[0] >= x1 || o.max[1] <= y0 || o.min[1] >= y1 || o.max[2] <= z0 || o.min[2] >= z1) continue;
          if (!o.obb || obbOverlapsBox(o.obb, x0, y0, z0, x1, y1, z1)) return true;
        }
      }
    return false;
  }
}

const AXES = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Separating-axis test between an oriented box and an axis-aligned box (15 axes). */
export function obbOverlapsBox(obb: { c: Vec3; axes: number[]; h: Vec3 }, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  const bc = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const bh = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2];
  const t = [obb.c[0] - bc[0], obb.c[1] - bc[1], obb.c[2] - bc[2]];
  const u = obb.axes;
  const separated = (lx: number, ly: number, lz: number) => {
    const len = Math.hypot(lx, ly, lz);
    if (len < 1e-6) return false; // parallel edges: the face axes already cover it
    const ra = bh[0] * Math.abs(lx) + bh[1] * Math.abs(ly) + bh[2] * Math.abs(lz);
    let rb = 0;
    for (let j = 0; j < 3; j++) rb += obb.h[j] * Math.abs(lx * u[j * 3] + ly * u[j * 3 + 1] + lz * u[j * 3 + 2]);
    return Math.abs(t[0] * lx + t[1] * ly + t[2] * lz) > ra + rb + 1e-9 * len;
  };
  for (let i = 0; i < 3; i++) {
    if (separated(AXES[i * 3], AXES[i * 3 + 1], AXES[i * 3 + 2])) return false;
    if (separated(u[i * 3], u[i * 3 + 1], u[i * 3 + 2])) return false;
  }
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const ax = AXES[i * 3], ay = AXES[i * 3 + 1], az = AXES[i * 3 + 2];
      const bx = u[j * 3], by = u[j * 3 + 1], bz = u[j * 3 + 2];
      if (separated(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)) return false;
    }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------------------------

/** Builds the grid for a map; `seeds` are the points (spawns) reachability is measured from. */
export function buildNavGrid(map: GameMap, seeds: readonly Vec3[] = map.spawnPoints.map((s) => s.position), opts: NavOptions = DEFAULT_NAV_OPTIONS): NavGrid {
  const { cell, clearance: r, stepClear, headroom, maxLayers, stepHeight } = opts;
  const half = map.size / 2;
  const cols = Math.ceil(map.size / cell);
  const rows = cols;
  const minX = -half;
  const minZ = -half;
  const obstacles = new ObstacleIndex(map);
  /** Bots never plan through tunnels under the ground (map.underground). */
  const lowest = map.underground?.below ?? -Infinity;
  const columnClear = (x: number, z: number, h: number) => !obstacles.blocked(x - r, h + stepClear, z - r, x + r, h + headroom, z + r);
  /** The floor at height h carries on under all four corners of the footprint (no ledge right next to the centre). */
  const footprintSolid = (x: number, z: number, h: number) => {
    for (let k = 0; k < 4; k++) {
      const hc = surfaceHeightAt(map, x + (k & 1 ? r : -r), z + (k & 2 ? r : -r), h + stepHeight + 0.05);
      if (hc === undefined || Math.abs(hc - h) > stepHeight) return false;
    }
    return true;
  };

  // Floors per cell, lowest first.
  const cellStart = new Int32Array(cols * rows + 1);
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const cellOfList: number[] = [];
  const layers: number[] = [];
  for (let iz = 0; iz < rows; iz++)
    for (let ix = 0; ix < cols; ix++) {
      const c = iz * cols + ix;
      cellStart[c] = ys.length;
      const x = minX + (ix + 0.5) * cell;
      const z = minZ + (iz + 0.5) * cell;
      layers.length = 0;
      let ceiling = Infinity;
      for (let k = 0; k < maxLayers; k++) {
        const h = surfaceHeightAt(map, x, z, ceiling);
        if (h === undefined || h < lowest) break;
        if (columnClear(x, z, h) && footprintSolid(x, z, h)) layers.push(h);
        ceiling = h - headroom;
      }
      for (let k = layers.length - 1; k >= 0; k--) {
        xs.push(x);
        ys.push(layers[k]);
        zs.push(z);
        cellOfList.push(c);
      }
    }
  cellStart[cols * rows] = ys.length;
  const count = ys.length;
  const grid: NavGrid = {
    cell,
    cols,
    rows,
    minX,
    minZ,
    cellStart,
    x: Float32Array.from(xs),
    y: Float32Array.from(ys),
    z: Float32Array.from(zs),
    cellOf: Int32Array.from(cellOfList),
    adj: new Int32Array(count * 8).fill(-1),
    belt: map.detail?.escalators?.length ? Int8Array.from(xs, (x, i) => Math.sign(beltSpeedAt(map, x, ys[i], zs[i]))) : null,
    reachable: new Uint8Array(count),
    count,
    reachableCount: 0,
  };

  // Straight links (E and S; W and N are their mirrors).
  const samples = [0.25, 0.5, 0.75];
  const maxEdgeRise = stepHeight * 4;
  for (let a = 0; a < count; a++) {
    const c = grid.cellOf[a];
    const ix = c % cols;
    const iz = (c - ix) / cols;
    for (const d of [0, 2]) {
      const [dx, dz] = DIRS[d];
      const nx = ix + dx;
      const nz = iz + dz;
      if (nx >= cols || nz >= rows) continue;
      const nc = nz * cols + nx;
      let best = -1;
      let bestDy = Infinity;
      for (let b = cellStart[nc]; b < cellStart[nc + 1]; b++) {
        const dy = Math.abs(grid.y[b] - grid.y[a]);
        if (dy > maxEdgeRise || dy >= bestDy) continue;
        // Walk the floor between the two centres in quarter-cell samples, staying on this pair's floor.
        const top = Math.max(grid.y[a], grid.y[b]) + stepHeight + 0.05;
        let prev = grid.y[a];
        let ok = true;
        let mid = prev;
        for (const t of samples) {
          const h = surfaceHeightAt(map, grid.x[a] + dx * cell * t, grid.z[a] + dz * cell * t, top);
          if (h === undefined || Math.abs(h - prev) > stepHeight) {
            ok = false;
            break;
          }
          if (t === 0.5) mid = h;
          prev = h;
        }
        if (!ok || Math.abs(grid.y[b] - prev) > stepHeight) continue;
        if (!columnClear(grid.x[a] + dx * cell * 0.5, grid.z[a] + dz * cell * 0.5, mid)) continue;
        best = b;
        bestDy = dy;
      }
      if (best >= 0) {
        grid.adj[a * 8 + d] = best;
        grid.adj[best * 8 + ((d + 4) % 8)] = a;
      }
    }
  }
  // Diagonals (SE and SW): only where both L-shaped routes exist and meet at the same node, and the corner is clear.
  for (let a = 0; a < count; a++)
    for (const [d, first, second] of [
      [1, 0, 2],
      [3, 4, 2],
    ] as const) {
      const viaFirst = grid.adj[a * 8 + first];
      const viaSecond = grid.adj[a * 8 + second];
      if (viaFirst < 0 || viaSecond < 0) continue;
      const b1 = grid.adj[viaFirst * 8 + second];
      const b2 = grid.adj[viaSecond * 8 + first];
      if (b1 < 0 || b1 !== b2) continue;
      const [dx, dz] = DIRS[d];
      if (!columnClear(grid.x[a] + dx * cell * 0.5, grid.z[a] + dz * cell * 0.5, Math.min(grid.y[a], grid.y[b1]))) continue;
      grid.adj[a * 8 + d] = b1;
      grid.adj[b1 * 8 + ((d + 4) % 8)] = a;
    }

  // Reachability: flood from the nodes nearest each seed.
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;
  for (const s of seeds) {
    const n = nearestNode(grid, s[0], s[1], s[2], 3, true);
    if (n >= 0 && !grid.reachable[n]) {
      grid.reachable[n] = 1;
      queue[tail++] = n;
    }
  }
  while (head < tail) {
    const a = queue[head++];
    for (let d = 0; d < 8; d++) {
      const b = grid.adj[a * 8 + d];
      if (b >= 0 && !grid.reachable[b]) {
        grid.reachable[b] = 1;
        queue[tail++] = b;
      }
    }
  }
  grid.reachableCount = tail;
  return grid;
}

// ---------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------

/** Cell index of world (x, z), or -1 outside the grid. */
export function cellAt(g: NavGrid, x: number, z: number): number {
  const ix = Math.floor((x - g.minX) / g.cell);
  const iz = Math.floor((z - g.minZ) / g.cell);
  if (ix < 0 || iz < 0 || ix >= g.cols || iz >= g.rows) return -1;
  return iz * g.cols + ix;
}

/**
 * The reachable node nearest (x, y, z): searched ring by ring out to `maxRing` cells. Height differences count
 * `yWeight` times (4 by default), so a bot in the creek bed snaps to the bed, not the bridge above it. -1 if none.
 * `any` also accepts unreachable nodes (used while building).
 */
export function nearestNode(g: NavGrid, x: number, y: number, z: number, maxRing = 6, any = false, yWeight = 4): number {
  const cx = Math.floor((x - g.minX) / g.cell);
  const cz = Math.floor((z - g.minZ) / g.cell);
  let best = -1;
  let bestD = Infinity;
  for (let ring = 0; ring <= maxRing; ring++) {
    // Every node in this ring is at least (ring - 1) cells away: none can beat the best found so far.
    if (best >= 0 && ((ring - 1) * g.cell) ** 2 > bestD) break;
    for (let iz = cz - ring; iz <= cz + ring; iz++)
      for (let ix = cx - ring; ix <= cx + ring; ix++) {
        if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) !== ring) continue;
        if (ix < 0 || iz < 0 || ix >= g.cols || iz >= g.rows) continue;
        const c = iz * g.cols + ix;
        for (let n = g.cellStart[c]; n < g.cellStart[c + 1]; n++) {
          if (!any && !g.reachable[n]) continue;
          const dx = g.x[n] - x;
          const dz = g.z[n] - z;
          const dy = (g.y[n] - y) * yWeight;
          const d = dx * dx + dz * dz + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = n;
          }
        }
      }
  }
  return best;
}
