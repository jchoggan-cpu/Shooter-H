import { Color } from 'three';
import { Pool, WHITE_UV, type Kit, type P3 } from './geoKit';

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
  /** Position and normal, 6 numbers a vertex. */
  verts: number[];
  faces: number[];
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
  const { verts: v, faces, dye } = made.get(cell)!;
  const colours = blob.palette.map((p) => {
    const c = new Color(p.c);
    return [Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b), p.r ?? 0.45] as const; // square roots: see geoKit
  });
  const out = new Pool();
  for (let i = 0; i < dye.length; i++) {
    const c = colours[dye[i]] ?? colours[0];
    const q = i * 6;
    out.vertex(v[q], v[q + 1], v[q + 2], v[q + 3], v[q + 4], v[q + 5], c[0], c[1], c[2], 1, WHITE_UV, WHITE_UV, c[3], 0, 0, 0);
  }
  for (let i = 0; i < faces.length; i += 3) out.face(faces[i], faces[i + 1], faces[i + 2]);
  return out;
}

interface Part {
  l: Limb;
  sx: number;
  k: number;
  lo: P3;
  hi: P3;
}
/** Every limb with its mirror twin and its bounds. */
function parts(limbs: Limb[]): Part[] {
  return limbs.flatMap((l) =>
    (l.pair ? [1, -1] : [1]).map((sx): Part => {
      const ends = [
        [l.a[0] * sx, l.a[1], l.a[2], l.ra],
        [l.b[0] * sx, l.b[1], l.b[2], l.rb],
      ];
      const box = (s: 1 | -1) => [0, 1, 2].map((i) => s * Math.max(...ends.map((e) => s * e[i] + e[3]))) as unknown as P3;
      return { l, sx, k: l.k ?? 0.04, lo: box(-1), hi: box(1) };
    }),
  );
}

/** Melts limb distance `e` into the body's `d` (quadratic smooth minimum, `k` wide). */
const melt = (d: number, e: number, k: number) => {
  const h = Math.max(0, k - Math.abs(d - e)) / k;
  return Math.min(d, e) - h * h * k * 0.25;
};
function field(list: Part[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (const p of list) d = melt(d, limbDistance(p.l, p.sx, x, y, z), p.k);
  return d;
}

/**
 * Where a straight line from `from` toward `to` meets the skin, and the way the skin faces there: for setting eyes, noses
 * and buttons exactly on a face.
 */
export function onSkin(limbs: Limb[], from: P3, to: P3): { at: P3; n: P3 } {
  const list = parts(limbs);
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const l = Math.hypot(d[0], d[1], d[2]);
  let t = 0;
  const p = (): P3 => [from[0] + (d[0] / l) * t, from[1] + (d[1] / l) * t, from[2] + (d[2] / l) * t];
  for (let i = 0; i < 60 && t < l; i++) {
    const f = field(list, ...p());
    if (f < 1e-4) break;
    t += f * 0.9;
  }
  const q = p();
  const h = 1e-3;
  const g = [0, 1, 2].map((i) => {
    const e = [0, 0, 0];
    e[i] = h;
    return field(list, q[0] + e[0], q[1] + e[1], q[2] + e[2]) - field(list, q[0] - e[0], q[1] - e[1], q[2] - e[2]);
  });
  const m = Math.hypot(g[0], g[1], g[2]) || 1;
  return { at: q, n: [g[0] / m, g[1] / m, g[2] / m] };
}

const CORNER = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => [b & 1, (b >> 1) & 1, (b >> 2) & 1]);
const EDGES: [number, number][] = [];
for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) EDGES.push([a, a | bit]);

/** Surface nets over the limbs' distance field; each limb is only worked out in the cells near it. */
function shape(limbs: Limb[], cell: number): Skin {
  const list = parts(limbs);
  const lo = [0, 1, 2].map((k) => Math.min(...list.map((p) => p.lo[k])) - cell * 1.5);
  const hi = [0, 1, 2].map((k) => Math.max(...list.map((p) => p.hi[k])) + cell * 1.5);
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1);
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const grid = new Float32Array(n[0] * n[1] * n[2]).fill(1e3);
  for (const p of list) {
    const room = p.k + cell * 2;
    const a = [0, 1, 2].map((q) => Math.max(0, Math.floor((p.lo[q] - room - lo[q]) / cell)));
    const b = [0, 1, 2].map((q) => Math.min(n[q] - 1, Math.ceil((p.hi[q] + room - lo[q]) / cell)));
    for (let k = a[2]; k <= b[2]; k++)
      for (let j = a[1]; j <= b[1]; j++)
        for (let i = a[0]; i <= b[0]; i++) {
          const o = at(i, j, k);
          grid[o] = melt(grid[o], limbDistance(p.l, p.sx, lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell), p.k);
        }
  }

  const verts: number[] = [];
  const faces: number[] = [];
  const dye: number[] = [];
  const vert = new Int32Array(grid.length).fill(-1);
  const v = [0, 0, 0, 0, 0, 0, 0, 0];
  const near: Part[] = [];
  for (let k = 0; k + 1 < n[2]; k++)
    for (let j = 0; j + 1 < n[1]; j++)
      for (let i = 0; i + 1 < n[0]; i++) {
        let inside = 0;
        for (let q = 0; q < 8; q++) {
          v[q] = grid[at(i + CORNER[q][0], j + CORNER[q][1], k + CORNER[q][2])];
          if (v[q] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let [x, y, z, m] = [0, 0, 0, 0];
        for (const [a, b] of EDGES) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          x += CORNER[a][0] + (CORNER[b][0] - CORNER[a][0]) * t;
          y += CORNER[a][1] + (CORNER[b][1] - CORNER[a][1]) * t;
          z += CORNER[a][2] + (CORNER[b][2] - CORNER[a][2]) * t;
          m++;
        }
        const px = lo[0] + (i + x / m) * cell;
        const py = lo[1] + (j + y / m) * cell;
        const pz = lo[2] + (k + z / m) * cell;
        // Only the limbs near this spot shape its normal; the closest one gives its colour.
        near.length = 0;
        let best = 1e9;
        let c = 0;
        for (const p of list) {
          const room = p.k + cell;
          if (px < p.lo[0] - room || px > p.hi[0] + room || py < p.lo[1] - room || py > p.hi[1] + room || pz < p.lo[2] - room || pz > p.hi[2] + room) continue;
          near.push(p);
          const e = limbDistance(p.l, p.sx, px, py, pz);
          if (e < best) {
            best = e;
            c = p.l.c;
          }
        }
        const h = cell * 0.4;
        const gx = field(near, px + h, py, pz) - field(near, px - h, py, pz);
        const gy = field(near, px, py + h, pz) - field(near, px, py - h, pz);
        const gz = field(near, px, py, pz + h) - field(near, px, py, pz - h);
        const l = Math.hypot(gx, gy, gz) || 1;
        vert[at(i, j, k)] = dye.length;
        verts.push(px, py, pz, gx / l, gy / l, gz / l);
        dye.push(c);
      }
  // A quad for every grid edge the skin crosses, joining the four cells round it.
  const step = [1, n[0], n[0] * n[1]];
  for (let k = 1; k + 1 < n[2]; k++)
    for (let j = 1; j + 1 < n[1]; j++)
      for (let i = 1; i + 1 < n[0]; i++) {
        const o = at(i, j, k);
        const a = grid[o] < 0;
        for (let ax = 0; ax < 3; ax++) {
          if (a === grid[o + step[ax]] < 0) continue;
          const u = step[(ax + 1) % 3];
          const w = step[(ax + 2) % 3];
          const [p, q, r, s] = [vert[o - u - w], vert[o - w], vert[o], vert[o - u]];
          if (p < 0 || q < 0 || r < 0 || s < 0) continue;
          if (a) faces.push(p, q, r, p, r, s);
          else faces.push(p, r, q, p, s, r);
        }
      }
  return { verts, faces, dye };
}

/** Shorthand for a limb. */
export const limb = (a: P3, b: P3, ra: number, rb: number, c = 0, o: Partial<Limb> = {}): Limb => ({ a, b, ra, rb, c, ...o });
/** A round lump. */
export const lump = (p: P3, r: number, c = 0, o: Partial<Limb> = {}): Limb => ({ a: p, b: p, ra: r, rb: r, c, ...o });
/** A chain of limbs through points [x, y, z, radius]. */
export const chain = (pts: readonly (readonly [number, number, number, number])[], c = 0, o: Partial<Limb> = {}): Limb[] =>
  pts.slice(1).map((q, i) => ({ a: [pts[i][0], pts[i][1], pts[i][2]] as P3, b: [q[0], q[1], q[2]] as P3, ra: pts[i][3], rb: q[3], c, ...o }));

/**
 * Two friendly eyes set on a face: glossy black buttons looking out from the skin, each with a white glint at its upper
 * edge. `at` is a point beside the head to look for the skin from (mirrored for the other eye), `head` the point inside it.
 */
export function eyes(k: Kit, limbs: Limb[], at: P3, head: P3, r: number) {
  for (const s of [1, -1]) {
    const e = onSkin(limbs, [at[0] * s, at[1], at[2]], [head[0] * s, head[1], head[2]]);
    const out = (d: number): P3 => [e.at[0] + e.n[0] * d, e.at[1] + e.n[1] * d, e.at[2] + e.n[2] * d];
    k.look({ c: '#120e10', r: 0.08 });
    const p = out(r * 0.25);
    if (r < 0.018 && k.level < 2) k.gem(r * 1.15, ...p);
    else k.ball(r, r, r, ...p, 12, 8);
    // The glint sits up and to one side, the same side on both eyes.
    const g = out(r * 1.05);
    const across = 1 - Math.abs(e.n[0]);
    k.look({ c: '#ffffff', r: 0.2, e: 0.9 }).gem(r * 0.34, g[0] + r * 0.3 * across, g[1] + r * 0.45, g[2] - r * 0.3 * (1 - across));
  }
}
/** A shiny nose where the line from `from` to `to` meets the face. */
export function nose(k: Kit, limbs: Limb[], from: P3, to: P3, r: number, c = '#1a1214') {
  const e = onSkin(limbs, from, to);
  k.look({ c, r: 0.15 });
  if (r < 0.018 && k.level < 2) k.gem(r * 1.2, ...e.at);
  else k.ball(r * 1.25, r * 0.85, r * 0.8, ...e.at, 11, 7);
}
