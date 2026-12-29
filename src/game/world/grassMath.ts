import { seededRandom } from './mapBuilders';
import { worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type GrassFieldDef, type Vec3 } from './mapTypes';
import { blockerTest, inRect, rectArea } from './scatterMath';
import { surfaceHeightAt } from './surface';

/** Blades per tuft and triangles per blade (a tapered quad and a pointed tip): 12 triangles a tuft. */
export const BLADES_PER_TUFT = 4;
export const TRIS_PER_TUFT = BLADES_PER_TUFT * 3;
/** Farthest a blade reaches sideways from the tuft's origin at width 1 (root spread + lean + half width). */
export const TUFT_RADIUS = 0.42;

/** One placed tuft: root position, turn about the vertical axis, height (m), width multiplier, brightness. */
export interface GrassTuft {
  position: Vec3;
  yaw: number;
  height: number;
  width: number;
  shade: number;
}

/** Tufts an entry can place at most: its area times density, times the edge boost (an upper bound). */
export function maxTufts(def: GrassFieldDef, density = 1): number {
  const area = def.areas.reduce((n, r) => n + rectArea(r), 0);
  return Math.round(area * def.density * (1 + (def.edgeBias?.strength ?? 0)) * density);
}

/**
 * Distance from (x, z) to the nearest footprint edge of a colliding solid standing near height y,
 * inside or outside the footprint, up to `width` (anything farther returns Infinity). Grid-bucketed.
 */
export function edgeDistance(map: GameMap, width: number) {
  const CELL = 8;
  const cells = new Map<string, { min: Vec3; max: Vec3 }[]>();
  for (const s of map.solids) {
    if (!hasCollider(s) || s.role === 'boundary') continue;
    const b = worldAabb(s);
    // Lawn cut into slabs round tunnel holes (map.underground): the joins between slabs are no edges.
    if (map.underground && s.role === 'ground' && !s.rotation && Math.abs(b.max[1]) < 1e-6) continue;
    for (let ix = Math.floor((b.min[0] - width) / CELL); ix <= Math.floor((b.max[0] + width) / CELL); ix++)
      for (let iz = Math.floor((b.min[2] - width) / CELL); iz <= Math.floor((b.max[2] + width) / CELL); iz++) {
        const k = `${ix},${iz}`;
        let list = cells.get(k);
        if (!list) cells.set(k, (list = []));
        list.push(b);
      }
  }
  return (x: number, y: number, z: number) => {
    let best = Infinity;
    for (const b of cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
      // Only solids at ground level here: not a catwalk overhead, not the floor of a basement below.
      if (!(b.min[1] < y + 0.5 && b.max[1] > y - 0.05)) continue;
      const dx = Math.max(b.min[0] - x, 0, x - b.max[0]);
      const dz = Math.max(b.min[2] - z, 0, z - b.max[2]);
      const d = dx > 0 || dz > 0 ? Math.hypot(dx, dz) : Math.min(x - b.min[0], b.max[0] - x, z - b.min[2], b.max[2] - z);
      if (d < best) best = d;
    }
    return best <= width ? best : Infinity;
  };
}

/**
 * Seeded placement of one grass field: the same map always gives the same tufts. Each rectangle gets
 * area × density candidates (× 1 + edge strength, thinned back to the base density away from edges);
 * a candidate is dropped in `avoid`, off any walkable surface, above `maxHeight` or (with `exclude`)
 * inside a colliding solid. So density is per m² of open ground. `density` is 0.5 with ?lowfx.
 */
export function grassTufts(map: GameMap, def: GrassFieldDef, density = 1): GrassTuft[] {
  const rand = seededRandom(def.seed ?? 1);
  const [hmin, hmax] = def.height ?? [0.25, 0.55];
  const width = def.width ?? 1;
  const jitter = def.colorJitter ?? 0.2;
  const boost = def.edgeBias ? 1 + def.edgeBias.strength : 1;
  const nearEdge = def.edgeBias ? edgeDistance(map, def.edgeBias.width) : () => Infinity;
  const blocked = (def.exclude ?? true) ? blockerTest(map) : () => false;
  const out: GrassTuft[] = [];
  for (const r of def.areas) {
    const n = Math.round(rectArea(r) * def.density * boost * density);
    for (let i = 0; i < n; i++) {
      const x = r[0] + rand() * (r[2] - r[0]);
      const z = r[1] + rand() * (r[3] - r[1]);
      // Drawn every time so a change in one place does not reshuffle the rest of the field.
      const keep = rand();
      const yaw = rand() * Math.PI * 2;
      const h = hmin + rand() * (hmax - hmin);
      const w = width * (0.8 + rand() * 0.4);
      const shade = 1 + (rand() * 2 - 1) * jitter;
      if (def.avoid?.some((a) => inRect(a, x, z))) continue;
      const y = surfaceHeightAt(map, x, z);
      if (y === undefined || (def.maxHeight !== undefined && y > def.maxHeight)) continue;
      if (boost > 1 && keep * boost > 1 && nearEdge(x, y, z) === Infinity) continue;
      if (blocked(x, y, z)) continue;
      out.push({ position: [x, y, z], yaw, height: h, width: w, shade });
    }
  }
  return out;
}

/** Largest sideways sway (m) of the tallest tuft; mirrors SWAY_VERTEX in Scatter.tsx (gust peaks at 1.2). */
export function grassSwayReach(def: GrassFieldDef): number {
  const h = (def.height ?? [0.25, 0.55])[1];
  return 1.2 * (def.sway ?? 1.5) * 0.1 * (h / (1 + 0.3 * h));
}

/** Farthest any blade can be from its cell's centre, horizontally, so whole cells are culled safely. */
export const grassCellReach = (def: GrassFieldDef, cellSize: number) =>
  (cellSize * Math.SQRT2) / 2 + TUFT_RADIUS * (def.width ?? 1) * 1.2 + grassSwayReach(def);

/** Worst-case cost of a map's grass before culling: the most tufts it can place, and their triangles. */
export function grassBudget(map: GameMap, density = 1): { tufts: number; triangles: number } {
  const tufts = (map.grass ?? []).reduce((n, def) => n + maxTufts(def, density), 0);
  return { tufts, triangles: tufts * TRIS_PER_TUFT };
}

/** Vertex data of one tuft, 1 m tall (x/z in metres at width 1): positions, upward-bent normals, height fraction, indices. */
export interface TuftData {
  positions: Float32Array;
  normals: Float32Array;
  /** 0 at the root to 1 at the tip, for the base-to-tip colour. */
  heights: Float32Array;
  indices: Uint16Array;
}

/**
 * One tuft: BLADES_PER_TUFT tapered blades spread around the root, each leaning outward along a curve,
 * 5 vertices and 3 triangles each. Normals point mostly up and a little outward, so the tuft lights
 * like a soft mound instead of flat cards (the material also skips flipping them on back faces).
 */
export function tuftData(seed = 7): TuftData {
  const rand = seededRandom(seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];
  for (let b = 0; b < BLADES_PER_TUFT; b++) {
    const around = (b / BLADES_PER_TUFT) * Math.PI * 2 + rand() * 0.8;
    const out = [Math.cos(around), Math.sin(around)];
    const root = 0.03 + rand() * 0.05;
    const lean = 0.12 + rand() * 0.16;
    const tall = 0.7 + rand() * 0.3;
    const half = 0.025 + rand() * 0.015;
    // The blade's flat side faces roughly outward, turned a little so the tuft never looks like a star.
    const turn = around + Math.PI / 2 + (rand() - 0.5) * 0.9;
    const side = [Math.cos(turn), Math.sin(turn)];
    const n = [out[0] * 0.45, 1, out[1] * 0.45];
    const nl = Math.hypot(...n);
    const base = positions.length / 3;
    const point = (t: number, s: number) => {
      const c = root + lean * t * t;
      const w = half * s * (1 - 0.55 * t);
      positions.push(out[0] * c + side[0] * w, tall * t, out[1] * c + side[1] * w);
      normals.push(n[0] / nl, n[1] / nl, n[2] / nl);
      heights.push(t);
    };
    point(0, -1);
    point(0, 1);
    point(0.55, -1);
    point(0.55, 1);
    point(1, 0);
    indices.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    heights: new Float32Array(heights),
    indices: new Uint16Array(indices),
  };
}

