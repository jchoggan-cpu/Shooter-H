import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { collisionShape, halfExtents, worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type PrimitiveSolid, type Solid, type Vec3 } from './mapTypes';

/**
 * Solids you can stand on for placement purposes: static, colliding ground and structure (floors,
 * ramps, platforms, roofs, walls' tops). Cover and props (crates, cars) are left out so grass does
 * not grow on a car roof; boundary walls and decor never count.
 */
export const isWalkable = (s: Solid) => hasCollider(s) && !s.dynamic && (s.role === 'ground' || s.role === 'structure');

interface Entry {
  solid: Solid;
  shape: PrimitiveSolid;
  min: Vec3;
  max: Vec3;
  /** Inverse of the solid's rotation + translation, for rotated boxes (null when axis-aligned). */
  toLocal: Matrix4 | null;
}

/** A coarse grid over the map so each height query only tests the few solids near it. */
interface SurfaceIndex {
  cell: number;
  cells: Map<number, Entry[]>;
}

const CELL = 8;
const indexes = new WeakMap<GameMap, SurfaceIndex>();
/** Numeric cell key (no string building: the bots' nav grid asks for hundreds of thousands of heights). */
const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
const NO_ENTRIES: Entry[] = [];

function buildIndex(map: GameMap, keep: (s: Solid) => boolean = isWalkable): SurfaceIndex {
  const cells = new Map<number, Entry[]>();
  for (const s of map.solids.filter(keep)) {
    const shape = collisionShape(s);
    const { min, max } = worldAabb(s);
    const r = shape.rotation;
    const rotated = !!r && r.some((v) => v !== 0);
    const toLocal = rotated
      ? new Matrix4().compose(new Vector3(...shape.position), new Quaternion().setFromEuler(new Euler(...r)), new Vector3(1, 1, 1)).invert()
      : null;
    const entry = { solid: s, shape, min, max, toLocal };
    for (let ix = Math.floor(min[0] / CELL); ix <= Math.floor(max[0] / CELL); ix++)
      for (let iz = Math.floor(min[2] / CELL); iz <= Math.floor(max[2] / CELL); iz++) {
        const k = key(ix, iz);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k)!.push(entry);
      }
  }
  return { cell: CELL, cells };
}

const scratchO = new Vector3();
const scratchD = new Vector3();

/** Where a downward ray from (x, top, z) first enters a rotated box, as a height; undefined if it misses or starts inside. */
function rotatedBoxTop(e: Entry, x: number, z: number, top: number): number | undefined {
  const h = halfExtents(e.shape);
  const o = scratchO.set(x, top, z).applyMatrix4(e.toLocal!);
  const d = scratchD.set(0, -1, 0).transformDirection(e.toLocal!);
  let t0 = -Infinity;
  let t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const oi = o.getComponent(i);
    const di = d.getComponent(i);
    if (Math.abs(di) < 1e-9) {
      if (oi < -h[i] || oi > h[i]) return undefined;
      continue;
    }
    const a = (-h[i] - oi) / di;
    const b = (h[i] - oi) / di;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t1 < t0 || t0 < 0) return undefined;
  return top - t0;
}

/** Height of one solid's top surface at (x, z), or undefined if (x, z) is outside its footprint. */
function topAt(e: Entry, x: number, z: number, ceiling: number): number | undefined {
  if (x < e.min[0] || x > e.max[0] || z < e.min[2] || z > e.max[2]) return undefined;
  const s = e.shape;
  const r = s.rotation ?? [0, 0, 0];
  const upright = r[0] === 0 && r[2] === 0;
  if (s.shape === 'box') {
    if (!e.toLocal) return s.position[1] + s.size[1] / 2;
    return rotatedBoxTop(e, x, z, Number.isFinite(ceiling) ? ceiling : e.max[1] + 1);
  }
  // Round shapes are symmetric about their vertical axis, so a yaw changes nothing; tilted ones use their bounding box.
  if (!upright) return e.max[1];
  const d = Math.hypot(x - s.position[0], z - s.position[2]);
  switch (s.shape) {
    case 'cylinder':
      return d <= s.radius ? s.position[1] + s.height / 2 : undefined;
    case 'cone':
      return d <= s.radius ? s.position[1] - s.height / 2 + s.height * (1 - d / s.radius) : undefined;
    case 'sphere':
      return d <= s.radius ? s.position[1] + Math.sqrt(s.radius ** 2 - d ** 2) : undefined;
  }
}

/**
 * Height of the highest walkable surface (see isWalkable) at (x, z) that lies at or below `ceiling`,
 * or undefined if there is none. Exact for axis-aligned and rotated boxes (ramps, tilted roofs, model
 * collision boxes) and upright cylinders, cones and spheres; tilted round shapes use their bounding box top.
 * A box the ceiling cuts through is skipped (the point would be inside it).
 */
export function surfaceHeightAt(map: GameMap, x: number, z: number, ceiling = Infinity): number | undefined {
  let index = indexes.get(map);
  if (!index) indexes.set(map, (index = buildIndex(map)));
  const entries = index.cells.get(key(Math.floor(x / index.cell), Math.floor(z / index.cell))) ?? NO_ENTRIES;
  let best: number | undefined;
  for (const e of entries) {
    const y = topAt(e, x, z, ceiling);
    if (y !== undefined && y <= ceiling + 1e-6 && (best === undefined || y > best)) best = y;
  }
  return best;
}

/** Everything solid that stays put (cover and props too, unlike `isWalkable`), for what is underfoot or was hit. */
const solidIndexes = new WeakMap<GameMap, SurfaceIndex>();
const staysPut = (s: Solid) => hasCollider(s) && !s.dynamic && s.role !== 'boundary';
function solidsNear(map: GameMap, x: number, z: number): Entry[] {
  let index = solidIndexes.get(map);
  if (!index) solidIndexes.set(map, (index = buildIndex(map, staysPut)));
  return index.cells.get(key(Math.floor(x / index.cell), Math.floor(z / index.cell))) ?? NO_ENTRIES;
}

/** The solid someone with feet at (x, y, z) stands on: the one whose top is nearest their feet, within `reach` m; or null. */
export function solidUnder(map: GameMap, x: number, y: number, z: number, reach = 0.4): Solid | null {
  let best: Solid | null = null;
  let bestD = reach;
  for (const e of solidsNear(map, x, z)) {
    const top = topAt(e, x, z, y + 0.6);
    if (top === undefined) continue;
    const d = Math.abs(top - y);
    // On equal terms the later one: thin floors are laid over the ground they lie on.
    if (d <= bestD) {
      best = e.solid;
      bestD = d;
    }
  }
  return best;
}

/** The smallest solid whose bounding box touches (x, y, z), give or take `slack` m (what a paintball just hit); or null. */
export function solidTouching(map: GameMap, x: number, y: number, z: number, slack = 0.06): Solid | null {
  let best: Solid | null = null;
  let bestSize = Infinity;
  for (const e of solidsNear(map, x, z)) {
    const { min, max } = e;
    if (x < min[0] - slack || x > max[0] + slack || y < min[1] - slack || y > max[1] + slack || z < min[2] - slack || z > max[2] + slack) continue;
    const size = (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]);
    if (size < bestSize) {
      best = e.solid;
      bestSize = size;
    }
  }
  return best;
}
