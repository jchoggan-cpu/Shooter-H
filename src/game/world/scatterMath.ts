import { seededRandom } from './mapBuilders';
import { modelInfo, scatterVariants, worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type Rect, type ScatterDef, type Vec3 } from './mapTypes';
import { surfaceHeightAt } from './surface';

/** One placed copy: base position, turn about the vertical axis, uniform scale, which variant, brightness. */
export interface ScatterInstance {
  position: Vec3;
  yaw: number;
  scale: number;
  /** Index into scatterVariants(def.model). */
  variant: number;
  /** Colour multiplier around 1 (see ScatterDef.colorJitter). */
  shade: number;
}

/** Area-scatter attempts per wanted instance before giving up (points landing in solids are retried). */
const ATTEMPTS_PER_INSTANCE = 4;
/** A plant counts as inside a solid when the solid reaches this far above the surface it stands on. */
const CLEARANCE = 0.05;

export const inRect = (r: Rect, x: number, z: number) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
export const rectArea = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);

/**
 * Whether a plant at (x, y, z) would be inside a colliding cover, prop or structure: the solid's
 * footprint holds the point and it reaches above the surface. Bucketed in a grid for speed.
 */
export function blockerTest(map: GameMap) {
  const CELL = 8;
  const cells = new Map<string, { min: Vec3; max: Vec3 }[]>();
  for (const s of map.solids) {
    if (!hasCollider(s) || s.role === 'ground' || s.role === 'boundary') continue;
    const b = worldAabb(s);
    for (let ix = Math.floor(b.min[0] / CELL); ix <= Math.floor(b.max[0] / CELL); ix++)
      for (let iz = Math.floor(b.min[2] / CELL); iz <= Math.floor(b.max[2] / CELL); iz++) {
        const k = `${ix},${iz}`;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k)!.push(b);
      }
  }
  return (x: number, y: number, z: number) =>
    (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some(
      (b) => x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.min[1] < y + CLEARANCE && b.max[1] > y + CLEARANCE,
    );
}

/** Instances an entry asks for at a given density (1 normally, 0.5 with ?lowfx): the area count scaled, plus every point. */
export const wantedInstances = (def: ScatterDef, density = 1) => Math.round((def.count ?? 0) * density) + (def.points?.length ?? 0);

/**
 * Seeded placement of one scatter entry: the same map always gives the same plants. Area points stand
 * on the highest walkable surface (surfaceHeightAt), skip `avoid` rectangles, surfaces above
 * `maxHeight` and (with `exclude`, the default) anything inside a colliding cover, prop or structure.
 * Explicit `points` are placed as given, on whatever surface is there.
 */
export function scatterInstances(map: GameMap, def: ScatterDef, density = 1): ScatterInstance[] {
  const rand = seededRandom(def.seed ?? 1);
  const variants = scatterVariants(def.model).length;
  const [smin, smax] = def.scale ?? [0.8, 1.2];
  const jitter = def.colorJitter ?? 0.15;
  const blocked = (def.exclude ?? true) ? blockerTest(map) : () => false;
  const out: ScatterInstance[] = [];
  const place = (x: number, y: number, z: number) =>
    out.push({
      position: [x, y, z],
      yaw: (def.randomYaw ?? true) ? rand() * Math.PI * 2 : 0,
      scale: smin + rand() * (smax - smin),
      variant: Math.min(variants - 1, Math.floor(rand() * variants)),
      shade: 1 + (rand() * 2 - 1) * jitter,
    });

  const areas = (def.areas ?? []).filter((r) => rectArea(r) > 0);
  const total = areas.reduce((n, r) => n + rectArea(r), 0);
  const wanted = Math.round((def.count ?? 0) * density);
  for (let attempt = 0, placed = 0; placed < wanted && attempt < wanted * ATTEMPTS_PER_INSTANCE && total > 0; attempt++) {
    // Pick an area weighted by its size, then a point inside it.
    let pick = rand() * total;
    const r = areas.find((a) => (pick -= rectArea(a)) <= 0) ?? areas[areas.length - 1];
    const x = r[0] + rand() * (r[2] - r[0]);
    const z = r[1] + rand() * (r[3] - r[1]);
    if (def.avoid?.some((a) => inRect(a, x, z))) continue;
    const y = surfaceHeightAt(map, x, z);
    if (y === undefined || (def.maxHeight !== undefined && y > def.maxHeight)) continue;
    if (blocked(x, y, z)) continue;
    place(x, y, z);
    placed++;
  }
  for (const [x, z] of def.points ?? []) {
    const y = surfaceHeightAt(map, x, z);
    if (y !== undefined) place(x, y, z);
  }
  return out;
}

/** A square spatial cell of scatter instances: its index and bounds, so it can be culled on its own. */
export interface ScatterCell<T> {
  ix: number;
  iz: number;
  /** Geometric centre of the cell (x, z), whatever the instances inside. */
  centre: [number, number];
  items: T[];
}

/** Groups instances into square cells of `size` metres, so each cell can be frustum- and distance-culled on its own. */
export function chunkInstances<T extends { position: Vec3 }>(instances: T[], size: number): ScatterCell<T>[] {
  const cells = new Map<string, ScatterCell<T>>();
  for (const inst of instances) {
    const ix = Math.floor(inst.position[0] / size);
    const iz = Math.floor(inst.position[2] / size);
    const k = `${ix},${iz}`;
    let cell = cells.get(k);
    if (!cell) cells.set(k, (cell = { ix, iz, centre: [(ix + 0.5) * size, (iz + 0.5) * size], items: [] }));
    cell.items.push(inst);
  }
  return [...cells.values()];
}

/**
 * Farthest any part of an instance can be from its cell's centre, horizontally: half the cell diagonal
 * plus the largest horizontal reach of any variant at the largest scale, plus the sway. Used to decide
 * when a whole cell is beyond the draw distance, so lopsided cells never pop out early.
 */
export function cellReach(def: ScatterDef, cellSize: number): number {
  const scale = (def.scale ?? [0.8, 1.2])[1];
  const reach = Math.max(
    0,
    ...scatterVariants(def.model).map((ref) => {
      const b = modelInfo(ref);
      return b ? Math.max(...[b.min[0], b.max[0], b.min[2], b.max[2]].map(Math.abs)) * Math.SQRT2 : 0;
    }),
  );
  return (cellSize * Math.SQRT2) / 2 + reach * scale + swayReach(def);
}

/** Largest sideways sway (m) of an entry's tallest variant; mirrors SWAY_VERTEX in Scatter.tsx (gust peaks at 1.2). */
export function swayReach(def: ScatterDef): number {
  const h = Math.max(0, ...scatterVariants(def.model).map((ref) => modelInfo(ref)?.max[1] ?? 0)) * (def.scale ?? [0.8, 1.2])[1];
  return 1.2 * (def.sway ?? 1) * 0.1 * (h / (1 + 0.3 * h));
}

/** Average triangles of an entry's variants (instances pick variants uniformly). */
export function averageTriangles(def: ScatterDef): number {
  const tris = scatterVariants(def.model).map((ref) => modelInfo(ref)?.triangles ?? 0);
  return tris.length ? tris.reduce((a, b) => a + b, 0) / tris.length : 0;
}

/**
 * Worst-case cost of a map's scatter before any culling: instances asked for, and those times their
 * models' triangles. Validation keeps both within MAP_LIMITS without generating the points.
 */
export function scatterBudget(map: GameMap, density = 1): { instances: number; triangles: number } {
  let instances = 0;
  let triangles = 0;
  for (const def of map.scatter ?? []) {
    const n = wantedInstances(def, density);
    instances += n;
    // Shadow casters are drawn again into the shadow map.
    triangles += n * averageTriangles(def) * (def.castShadow ? 2 : 1);
  }
  return { instances, triangles: Math.round(triangles) };
}
