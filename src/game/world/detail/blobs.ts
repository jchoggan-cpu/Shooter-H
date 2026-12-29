import { Color } from 'three';
import { Pool, type P3 } from './geoKit';

/**
 * Soft creatures (carousel animals, plush toys, mannequins): a body is a list of round-ended limbs that melt into each
 * other (a signed distance field with smooth unions), turned into one smooth skin by surface nets. Built once per
 * shape when a map loads; pure maths, tested in Node.
 */

/** A limb from `a` to `b`, `ra` thick at a and `rb` at b, squashed sideways (x) by `flat`. */
export interface Limb {
  a: P3;
  b: P3;
  ra: number;
  rb: number;
  /** Which colour of the creature's palette its skin takes. */
  c: number;
  /** How softly it melts into the rest (m). Default 0.04; 0.001 keeps a crease. */
  k?: number;
  /** Draws the mirrored limb (x → -x) as well. */
  pair?: boolean;
}

export interface Blob {
  limbs: Limb[];
  /** Skin colours by index, with their shine (roughness). */
  palette: { c: string; r?: number }[];
}

/** Distance to a round cone (Inigo Quilez's formula, simplified for limbs whose ends differ little). */
function limbDistance(l: Limb, sx: number, x: number, y: number, z: number): number {
  const ax = l.a[0] * sx;
  const bx = l.b[0] * sx - ax;
  const by = l.b[1] - l.a[1];
  const bz = l.b[2] - l.a[2];
  const px = x - ax;
  const py = y - l.a[1];
  const pz = z - l.a[2];
  const len = bx * bx + by * by + bz * bz;
  const t = len > 1e-9 ? Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / len)) : 0;
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (l.ra + (l.rb - l.ra) * t);
}

interface Skin {
  pool: Pool;
  /** Palette entry of each vertex. */
  dye: number[];
}
/** Skins already made, by their limbs' list and cell: a herd in different colours is shaped once. */
const skins = new WeakMap<Limb[], Map<number, Skin>>();

/** The creature's skin as a pool, sampled every `cell` metres (0.04 fine, 0.08 coarse), in its colours. */
export function blobPool(blob: Blob, cell: number): Pool {
  if (!skins.has(blob.limbs)) skins.set(blob.limbs, new Map());
  const made = skins.get(blob.limbs)!;
  if (!made.has(cell)) made.set(cell, shape(blob.limbs, cell));
  const { pool, dye } = made.get(cell)!;
  const out = new Pool();
  Object.assign(out, { pos: pool.pos, nor: pool.nor, uv: pool.uv, base: pool.base });
  const colours = blob.palette.map((p) => {
    const c = new Color(p.c);
    return [Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b), (p.r ?? 0.45) * 255] as const; // square roots: see geoKit
  });
  for (const d of dye) {
    const c = colours[d] ?? colours[0];
    out.col.push(c[0], c[1], c[2], 1);
    out.surf.push(c[3], 0, 0, 0);
  }
  return out;
}

function shape(limbs: Limb[], cell: number): Skin {
  const flatLimbs: { l: Limb; sx: number; r: number }[] = [];
  for (const l of limbs) {
    flatLimbs.push({ l, sx: 1, r: Math.max(l.ra, l.rb) });
    if (l.pair) flatLimbs.push({ l, sx: -1, r: Math.max(l.ra, l.rb) });
  }
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { l, sx } of flatLimbs)
    for (const [p, r] of [[l.a, l.ra], [l.b, l.rb]] as const)
      for (let k = 0; k < 3; k++) {
        const v = k === 0 ? p[0] * sx : p[k];
        lo[k] = Math.min(lo[k], v - r - cell * 1.5);
        hi[k] = Math.max(hi[k], v + r + cell * 1.5);
      }
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1);

  const field = (x: number, y: number, z: number) => {
    let d = 1e9;
    for (const { l, sx } of flatLimbs) {
      const e = limbDistance(l, sx, x, y, z);
      const k = l.k ?? 0.04;
      const h = Math.max(0, k - Math.abs(d - e)) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
  const skin = (x: number, y: number, z: number) => {
    let best = 1e9;
    let c = 0;
    for (const { l, sx } of flatLimbs) {
      const e = limbDistance(l, sx, x, y, z);
      if (e < best) {
        best = e;
        c = l.c;
      }
    }
    return c;
  };

  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const grid = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) grid[at(i, j, k)] = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);

  const pool = new Pool();
  const dye: number[] = [];
  const vert = new Int32Array(grid.length).fill(-1);
  const corner = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => [b & 1, (b >> 1) & 1, (b >> 2) & 1]);
  const edges: [number, number][] = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);
  for (let k = 0; k + 1 < n[2]; k++)
    for (let j = 0; j + 1 < n[1]; j++)
      for (let i = 0; i + 1 < n[0]; i++) {
        const v = corner.map(([a, b, c]) => grid[at(i + a, j + b, k + c)]);
        const inside = v.filter((q) => q < 0).length;
        if (inside === 0 || inside === 8) continue;
        let [x, y, z, m] = [0, 0, 0, 0];
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          x += corner[a][0] + (corner[b][0] - corner[a][0]) * t;
          y += corner[a][1] + (corner[b][1] - corner[a][1]) * t;
          z += corner[a][2] + (corner[b][2] - corner[a][2]) * t;
          m++;
        }
        const px = lo[0] + (i + x / m) * cell;
        const py = lo[1] + (j + y / m) * cell;
        const pz = lo[2] + (k + z / m) * cell;
        const h = cell * 0.4;
        const g = [field(px + h, py, pz) - field(px - h, py, pz), field(px, py + h, pz) - field(px, py - h, pz), field(px, py, pz + h) - field(px, py, pz - h)];
        const l = Math.hypot(g[0], g[1], g[2]) || 1;
        vert[at(i, j, k)] = pool.vertices;
        pool.pos.push(px, py, pz);
        pool.nor.push(g[0] / l, g[1] / l, g[2] / l);
        dye.push(skin(px, py, pz));
        pool.uv.push(0.002, 0.002);
      }
  // A quad for every grid edge the skin crosses, joining the four cells round it.
  const step = [1, n[0], n[0] * n[1]];
  for (let k = 1; k + 1 < n[2]; k++)
    for (let j = 1; j + 1 < n[1]; j++)
      for (let i = 1; i + 1 < n[0]; i++) {
        const o = at(i, j, k);
        for (let ax = 0; ax < 3; ax++) {
          const a = grid[o] < 0;
          if (a === grid[o + step[ax]] < 0) continue;
          const u = step[(ax + 1) % 3];
          const w = step[(ax + 2) % 3];
          const [p, q, r, s] = [vert[o - u - w], vert[o - w], vert[o], vert[o - u]];
          if (p < 0 || q < 0 || r < 0 || s < 0) continue;
          if (a) pool.base.push(p, q, r, p, r, s);
          else pool.base.push(p, r, q, p, s, r);
        }
      }
  return { pool, dye };
}

/** Shorthand for a limb. */
export const limb = (a: P3, b: P3, ra: number, rb: number, c = 0, o: Partial<Limb> = {}): Limb => ({ a, b, ra, rb, c, ...o });
/** A round lump. */
export const lump = (p: P3, r: number, c = 0, o: Partial<Limb> = {}): Limb => ({ a: p, b: p, ra: r, rb: r, c, ...o });
/** A chain of limbs through points [x, y, z, radius]. */
export const chain = (pts: readonly (readonly [number, number, number, number])[], c = 0, o: Partial<Limb> = {}): Limb[] =>
  pts.slice(1).map((q, i) => ({ a: [pts[i][0], pts[i][1], pts[i][2]] as P3, b: [q[0], q[1], q[2]] as P3, ra: pts[i][3], rb: q[3], c, ...o }));
