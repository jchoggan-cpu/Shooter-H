import { BufferAttribute, BufferGeometry, Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';

/**
 * A small modelling kit for detail props (map.detail): bevelled boxes, turned shapes, tubes, extrusions and flat
 * panels, written into one vertex pool with the surface look (colour, roughness, metalness, glow, picture tile) stored
 * per vertex. Everything a map draws with it therefore shares one material (detailMaterial.ts) and merges into a few
 * draw calls. Pure geometry: no canvas, no WebGL, so props are unit-tested in Node.
 */

/** Atlas tile rectangle in uv space: [u0, v0, u1, v1] (v up). */
export type UvRect = readonly [number, number, number, number];

/** The look of the shapes drawn next. */
export interface Look {
  /** sRGB hex colour (multiplies the picture, if any). */
  c: string;
  /** Roughness and metalness, 0..1. */
  r: number;
  m: number;
  /** Glow: how much of the colour is emitted, 0..8 (above about 1 it blooms; lettering and bulbs 3 to 5). */
  e: number;
  /** Opacity below 1 goes to the see-through mesh. */
  a: number;
  /** Picture tile, or the plain white one. */
  uv?: UvRect;
  /** Animation of a glowing part (see FX). */
  fx: number;
}

/**
 * `fx` codes stored per vertex and played by the detail shader from the shared clock:
 * 0 still; 1 a four-frame picture strip (frames side by side, the tile naming the first); 2 a slow flicker (a tired
 * tube); 10..41 a running light, the code giving its place in the chase.
 */
export const FX = { none: 0, strip: 1, flicker: 2, chase: 10, chaseSteps: 32 } as const;

export const PLAIN: Look = { c: '#ffffff', r: 0.7, m: 0, e: 0, a: 1, fx: 0 };

type Numbers = Float32Array | Int8Array | Uint8Array | Uint16Array | Uint32Array;

/** A typed array that grows by doubling, so building thousands of props leaves little rubbish behind. */
class Grow<A extends Numbers> {
  n = 0;
  constructor(private a: A) {}
  /** Makes room for `k` more and returns the array to write into, from index `n` on. */
  room(k: number): A {
    if (this.n + k > this.a.length) {
      const bigger = new (this.a.constructor as new (n: number) => A)(Math.max(this.a.length * 2, this.n + k));
      bigger.set(this.a.subarray(0, this.n) as never);
      this.a = bigger;
    }
    return this.a;
  }
  get view(): A {
    return this.a.subarray(0, this.n) as A;
  }
  /** Its own copy, exactly as long as needed. */
  copy(): A {
    return this.a.slice(0, this.n) as A;
  }
}

const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));
const signed = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127);

/**
 * Growable vertex pool with three index lists: always drawn (and met by paint); close-up only; and seen from afar only
 * (a picture standing in for the close-up goods). 28 bytes a vertex, in the form the graphics card takes.
 */
export class Pool {
  private readonly p = new Grow(new Float32Array(96));
  private readonly n = new Grow(new Int8Array(128));
  private readonly c = new Grow(new Uint8Array(128));
  private readonly t = new Grow(new Uint16Array(64));
  private readonly s = new Grow(new Uint8Array(128));
  private readonly b = new Grow(new Uint32Array(96));
  private readonly f = new Grow(new Uint32Array(8));
  private readonly d = new Grow(new Uint32Array(8));
  /** Vertices of mere light (halos, pools on the floor): seen, never hit. */
  readonly airy = new Set<number>();

  /** Positions, 3 a vertex. */
  get pos() {
    return this.p.view;
  }
  /** Normals, 4 a vertex (the last unused), -127..127. */
  get nor() {
    return this.n.view;
  }
  /** Square roots of the linear colour, and opacity: 4 a vertex, 0..255. */
  get col() {
    return this.c.view;
  }
  /** Picture place, 2 a vertex, 0..65535. */
  get uv() {
    return this.t.view;
  }
  /** Roughness, metalness, glow, animation: 4 a vertex. */
  get surf() {
    return this.s.view;
  }
  get base() {
    return this.b.view;
  }
  get fine() {
    return this.f.view;
  }
  get distant() {
    return this.d.view;
  }
  get vertices() {
    return this.p.n / 3;
  }
  /** Triangles of the full close-up model. */
  get triangles() {
    return (this.b.n + this.f.n) / 3;
  }
  /** Triangles of the model seen from afar. */
  get farTriangles() {
    return (this.b.n + this.d.n) / 3;
  }

  /** Adds a vertex; returns its index. Colours are square roots (0..1); `rough`, `metal` 0..1; `glow` 0..8. */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, a: number, u: number, v: number, rough: number, metal: number, glow: number, fx: number): number {
    const p = this.p.room(3);
    const i = this.p.n;
    p[i] = x;
    p[i + 1] = y;
    p[i + 2] = z;
    this.p.n += 3;
    const n = this.n.room(4);
    const j = this.n.n;
    n[j] = signed(nx);
    n[j + 1] = signed(ny);
    n[j + 2] = signed(nz);
    n[j + 3] = 0;
    this.n.n += 4;
    const c = this.c.room(4);
    c[j] = byte(r);
    c[j + 1] = byte(g);
    c[j + 2] = byte(b);
    c[j + 3] = byte(a);
    this.c.n += 4;
    const s = this.s.room(4);
    s[j] = byte(rough);
    s[j + 1] = byte(metal);
    s[j + 2] = byte(glow / 8);
    s[j + 3] = fx;
    this.s.n += 4;
    const t = this.t.room(2);
    t[this.t.n] = Math.round(u * 65535);
    t[this.t.n + 1] = Math.round(v * 65535);
    this.t.n += 2;
    return i / 3;
  }

  /** Adds a triangle to a list: always drawn, close-up only, or from afar only. */
  face(a: number, b: number, c: number, when: 'base' | 'fine' | 'distant' = 'base'): void {
    const g = when === 'base' ? this.b : when === 'fine' ? this.f : this.d;
    const t = g.room(3);
    t[g.n] = a;
    t[g.n + 1] = b;
    t[g.n + 2] = c;
    g.n += 3;
  }

  /** Appends another pool moved by `m` (rotation, translation and uniform scale); `close`: all of it close-up only. */
  append(o: Pool, m?: Matrix4, close = false): void {
    const at = this.vertices;
    const count = o.vertices;
    const src = o.pos;
    const p = this.p.room(src.length);
    const n = this.n.room(count * 4);
    if (m) {
      const e = m.elements;
      const s = Math.hypot(e[0], e[1], e[2]) || 1;
      const nor = o.nor;
      for (let i = 0, q = this.p.n, k = this.n.n; i < src.length; i += 3, q += 3, k += 4) {
        const x = src[i];
        const y = src[i + 1];
        const z = src[i + 2];
        p[q] = e[0] * x + e[4] * y + e[8] * z + e[12];
        p[q + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        p[q + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        const j = (i / 3) * 4;
        n[k] = Math.round((e[0] * nor[j] + e[4] * nor[j + 1] + e[8] * nor[j + 2]) / s);
        n[k + 1] = Math.round((e[1] * nor[j] + e[5] * nor[j + 1] + e[9] * nor[j + 2]) / s);
        n[k + 2] = Math.round((e[2] * nor[j] + e[6] * nor[j + 1] + e[10] * nor[j + 2]) / s);
        n[k + 3] = 0;
      }
    } else {
      p.set(src, this.p.n);
      n.set(o.nor, this.n.n);
    }
    this.p.n += src.length;
    this.n.n += count * 4;
    this.c.room(count * 4).set(o.col, this.c.n);
    this.c.n += count * 4;
    this.s.room(count * 4).set(o.surf, this.s.n);
    this.s.n += count * 4;
    this.t.room(count * 2).set(o.uv, this.t.n);
    this.t.n += count * 2;
    const index = (from: Uint32Array, to: Grow<Uint32Array>) => {
      const t = to.room(from.length);
      for (let i = 0; i < from.length; i++) t[to.n + i] = from[i] + at;
      to.n += from.length;
    };
    index(o.base, close ? this.f : this.b);
    index(o.fine, this.f);
    index(o.distant, this.d);
    for (const v of o.airy) this.airy.add(v + at);
  }

  /** append, returning the pool. */
  appended(o: Pool, m?: Matrix4): this {
    this.append(o, m);
    return this;
  }

  /** The model seen from afar: without the close-up parts (nor their vertices), with their stand-in pictures. */
  afar(): Pool {
    const out = new Pool();
    const to = new Int32Array(this.vertices).fill(-1);
    const [pos, nor, col, uv, surf] = [this.pos, this.nor, this.col, this.uv, this.surf];
    const at = (v: number) => {
      if (to[v] < 0) {
        const [i, j, k] = [v * 3, v * 4, v * 2];
        to[v] = out.vertex(pos[i], pos[i + 1], pos[i + 2], nor[j] / 127, nor[j + 1] / 127, nor[j + 2] / 127, col[j] / 255, col[j + 1] / 255, col[j + 2] / 255, col[j + 3] / 255, uv[k] / 65535, uv[k + 1] / 65535, surf[j] / 255, surf[j + 1] / 255, (surf[j + 2] / 255) * 8, surf[j + 3]);
      }
      return to[v];
    };
    for (const list of [this.base, this.distant]) for (let i = 0; i < list.length; i += 3) out.face(at(list[i]), at(list[i + 1]), at(list[i + 2]));
    return out;
  }

  /** The close-up model as a buffer geometry. */
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.p.copy(), 3));
    g.setAttribute('normal', new BufferAttribute(this.n.copy(), 4, true));
    g.setAttribute('color', new BufferAttribute(this.c.copy(), 4, true));
    g.setAttribute('uv', new BufferAttribute(this.t.copy(), 2, true));
    g.setAttribute('aSurf', new BufferAttribute(this.s.copy(), 4, false));
    const index = this.vertices > 65535 ? new Uint32Array(this.b.n + this.f.n) : new Uint16Array(this.b.n + this.f.n);
    index.set(this.base);
    index.set(this.fine, this.b.n);
    g.setIndex(new BufferAttribute(index, 1));
    return g;
  }

  /** Only what paint and sight meet: the always-drawn triangles (not the glow drawn in the air), positions and normals. */
  proxy(): BufferGeometry {
    const [base, pos, nor] = [this.base, this.pos, this.nor];
    const to = new Int32Array(this.vertices).fill(-1);
    let [v, n] = [0, 0];
    for (let i = 0; i < base.length; i++) {
      if (this.airy.has(base[i - (i % 3)])) continue;
      n++;
      if (to[base[i]] < 0) to[base[i]] = v++;
    }
    const p = new Float32Array(v * 3);
    const q = new Int8Array(v * 4);
    to.forEach((t, i) => {
      if (t < 0) return;
      p.set(pos.subarray(i * 3, i * 3 + 3), t * 3);
      q.set(nor.subarray(i * 4, i * 4 + 4), t * 4);
    });
    const index = v > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    let k = 0;
    for (let i = 0; i < base.length; i++) if (!this.airy.has(base[i - (i % 3)])) index[k++] = to[base[i]];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('normal', new BufferAttribute(q, 4, true));
    g.setIndex(new BufferAttribute(index, 1));
    return g;
  }

  /** Empties the pool, keeping its memory for the next model. */
  clear(): this {
    for (const g of [this.p, this.n, this.c, this.t, this.s, this.b, this.f, this.d]) g.n = 0;
    this.airy.clear();
    return this;
  }
}

const colourCache = new Map<string, [number, number, number]>();
function linear(hex: string): [number, number, number] {
  let c = colourCache.get(hex);
  if (!c) {
    const k = new Color(hex); // three converts to its linear working space
    // Square roots, so dark colours keep their shade in 8 bits (the shader squares them).
    colourCache.set(hex, (c = [Math.sqrt(k.r), Math.sqrt(k.g), Math.sqrt(k.b)]));
  }
  return c;
}

export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];

/** How finely things are built: 2 the high quality tier's close-up model, 1 medium's, 0 low's, -1 a bare shell for afar. */
export type DetailLevel = -1 | 0 | 1 | 2;

/**
 * Draws shapes into a solid and a glass pool. Shapes stand where `at` moved the origin; `look` sets their surface;
 * inside `fine(...)` they are only drawn close up, inside `extra(...)` only on the high tier.
 */
export class Kit {
  readonly solid = new Pool();
  readonly glass = new Pool();
  private m = new Matrix4();
  private readonly stack: Matrix4[] = [];
  private look_: Look = { ...PLAIN };
  private when: 'base' | 'fine' | 'distant' = 'base';
  private rgb: [number, number, number] = [1, 1, 1];

  constructor(readonly level: DetailLevel = 2) {}

  /** Sets the look; what is left out goes back to plain. */
  look(l: Partial<Look>): this {
    this.look_ = { ...PLAIN, ...l };
    this.rgb = linear(this.look_.c);
    return this;
  }

  /** Runs `f` with the origin moved, then turned (Euler XYZ), then scaled. */
  at(x: number, y: number, z: number, f: () => void, rx = 0, ry = 0, rz = 0, s = 1): this {
    this.stack.push(this.m);
    this.m = this.m.clone().multiply(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(s, s, s)));
    f();
    this.m = this.stack.pop()!;
    return this;
  }

  /** Small goods and trims: drawn only when the camera is near; left out on the low tier. */
  fine(f: () => void): this {
    if (this.level <= 0) return this;
    const was = this.when;
    this.when = 'fine';
    f();
    this.when = was;
    return this;
  }

  /** What stands in for the close-up goods when they are not drawn: from afar, and always on the low tier. */
  afar(f: () => void): this {
    const was = this.when;
    this.when = this.level <= 0 ? 'base' : 'distant';
    f();
    this.when = was;
    return this;
  }

  /** Left out of the bare shell. */
  part(f: () => void): this {
    if (this.level >= 0) f();
    return this;
  }

  /** The smallest touches: high tier only, close up only. */
  extra(f: () => void): this {
    return this.level < 2 ? this : this.fine(f);
  }

  /** One of four values by how finely this is built: shell, low, medium, high. */
  by<T>(shell: T, low: T, medium: T, high: T): T {
    return [shell, low, medium, high][this.level + 1];
  }

  /** Whether a piece this size (m, its largest or thickest) is left off a shell: far off it would not cover a pixel. */
  private lost(size: number, least: number): boolean {
    return this.level < 0 && size < least && this.look_.e < 1.8;
  }

  /** Round segments for this tier. */
  seg(n: number): number {
    return this.level < 0 ? Math.max(4, Math.min(14, Math.round(n * 0.3))) : Math.max(5, Math.round(n * [0.45, 0.62, 1][this.level]));
  }

  private get pool() {
    return this.look_.a < 1 ? this.glass : this.solid;
  }

  /** One vertex in local space; returns its index. */
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0.5, w = 0.5): number {
    const e = this.m.elements;
    const a = e[0] * nx + e[4] * ny + e[8] * nz;
    const b = e[1] * nx + e[5] * ny + e[9] * nz;
    const c = e[2] * nx + e[6] * ny + e[10] * nz;
    const l = Math.hypot(a, b, c) || 1;
    const k = this.look_;
    const t = k.uv;
    return this.pool.vertex(
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14],
      a / l,
      b / l,
      c / l,
      this.rgb[0],
      this.rgb[1],
      this.rgb[2],
      k.a,
      t ? t[0] + (t[2] - t[0]) * u : WHITE_UV,
      t ? t[1] + (t[3] - t[1]) * w : WHITE_UV,
      k.r,
      k.m,
      Math.min(8, k.e),
      k.fx,
    );
  }

  tri(a: number, b: number, c: number): void {
    this.pool.face(a, b, c, this.when);
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** A box centred at (x, y, z) with softly rounded edges (a bevel shaded smooth). `bevel` 0 gives plain edges. */
  box(w: number, h: number, d: number, x = 0, y = 0, z = 0, bevel = 0.015): this {
    if (this.lost(Math.max(w, h, d), 0.2)) return this;
    const hx = w / 2;
    const hy = h / 2;
    const hz = d / 2;
    // Bevels cost 32 more triangles: only where they show (never on the low tier, on phones only on chunky pieces).
    const min = Math.min(w, h, d);
    const worth = this.level === 2 ? min >= 0.03 : this.level === 1 ? min >= 0.16 : false;
    const b = worth ? Math.min(bevel, hx * 0.9, hy * 0.9, hz * 0.9) : 0;
    const faces: [P3, P3, P3][] = [
      [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
      [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
    ];
    const half = [hx, hy, hz];
    // Vertex index by face and corner signs, so bevel strips can join neighbouring faces.
    const ids = new Map<string, number>();
    faces.forEach(([n, uAx, vAx], f) => {
      const c: number[] = [];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const s = [0, 1, 2].map((k) => n[k] + su * uAx[k] + sv * vAx[k]);
        const q = s.map((sg, k) => sg * (n[k] !== 0 ? half[k] : half[k] - b));
        const i = this.v(x + q[0], y + q[1], z + q[2], n[0], n[1], n[2], (su + 1) / 2, (sv + 1) / 2);
        c.push(i);
        ids.set(`${f}|${s.map((g) => (g > 0 ? '+' : '-')).join('')}`, i);
      }
      this.quad(c[0], c[1], c[2], c[3]);
    });
    if (b <= 0) return this;
    const face = (axis: number, sign: number) => faces.findIndex(([n]) => n[axis] === sign);
    // Edges: each pair of faces meeting along the third axis.
    for (const [a1, a2, along] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]] as const)
      for (const s1 of [1, -1])
        for (const s2 of [1, -1]) {
          const id = (f: number, sg: number) => {
            const s = [0, 0, 0];
            s[a1] = s1;
            s[a2] = s2;
            s[along] = sg;
            return ids.get(`${f}|${s.map((g) => (g > 0 ? '+' : '-')).join('')}`)!;
          };
          const f1 = face(a1, s1);
          const f2 = face(a2, s2);
          const [p, q, r, t] = [id(f1, -1), id(f2, -1), id(f2, 1), id(f1, 1)];
          if (s1 * s2 > 0) this.quad(p, q, r, t);
          else this.quad(t, r, q, p);
        }
    for (const sx of [1, -1])
      for (const sy of [1, -1])
        for (const sz of [1, -1]) {
          const key = [sx, sy, sz].map((g) => (g > 0 ? '+' : '-')).join('');
          const [p, q, r] = [ids.get(`${face(0, sx)}|${key}`)!, ids.get(`${face(1, sy)}|${key}`)!, ids.get(`${face(2, sz)}|${key}`)!];
          if (sx * sy * sz > 0) this.tri(p, q, r);
          else this.tri(p, r, q);
        }
    return this;
  }

  /** A box given by its lowest point: stands on `y`. */
  block(w: number, h: number, d: number, x = 0, y = 0, z = 0, bevel = 0.015): this {
    return this.box(w, h, d, x, y + h / 2, z, bevel);
  }

  /**
   * A turned shape round the y axis from [radius, height] points, bottom to top. A point given twice makes a sharp
   * edge there. `arc` (radians) and `from` draw only part of the turn.
   */
  lathe(points: readonly P2[], seg = 16, x = 0, y = 0, z = 0, arc = Math.PI * 2, from = 0): this {
    if (this.level < 0 && this.lost(Math.max(...points.map(([r]) => r)) * 2 + Math.abs(points[points.length - 1][1] - points[0][1]), 0.3)) return this;
    const n = this.seg(seg);
    const row: number[][] = [];
    points.forEach(([r, h], i) => {
      // The normal comes from the neighbours on this point's own side of a sharp edge.
      const same = (j: number) => points[j] && points[j][0] === r && points[j][1] === h;
      const a = i > 0 && !same(i - 1) ? points[i - 1] : [r, h];
      const b = i < points.length - 1 && !same(i + 1) ? points[i + 1] : [r, h];
      const dr = b[0] - a[0];
      const dh = b[1] - a[1];
      const l = Math.hypot(dr, dh) || 1;
      const ids: number[] = [];
      for (let k = 0; k <= n; k++) {
        const t = from + (arc * k) / n;
        const c = Math.cos(t);
        const s = Math.sin(t);
        ids.push(this.v(x + r * c, y + h, z + r * s, (dh / l) * c, -dr / l, (dh / l) * s, k / n, points.length > 1 ? i / (points.length - 1) : 0));
      }
      row.push(ids);
    });
    for (let i = 0; i + 1 < points.length; i++) {
      if (points[i][0] === points[i + 1][0] && points[i][1] === points[i + 1][1]) continue;
      for (let k = 0; k < n; k++) {
        if (points[i][0] > 1e-6) this.tri(row[i][k], row[i + 1][k + 1], row[i][k + 1]);
        if (points[i + 1][0] > 1e-6) this.tri(row[i][k], row[i + 1][k], row[i + 1][k + 1]);
      }
    }
    return this;
  }

  /** An upright cylinder or cone standing on `y`, with a soft edge at both ends. */
  cyl(r0: number, r1: number, h: number, x = 0, y = 0, z = 0, seg = 14, caps = true): this {
    const pts: P2[] = [];
    if (caps) pts.push([0, 0], [r0, 0]);
    pts.push([r0, 0], [r1, h]);
    if (caps) pts.push([r1, h], [0, h]);
    return this.lathe(pts, seg, x, y, z);
  }

  /** An ellipsoid centred at (x, y, z). */
  ball(rx: number, ry = rx, rz = rx, x = 0, y = 0, z = 0, seg = 12, rows = Math.max(4, Math.round(seg * 0.6))): this {
    if (this.lost(Math.max(rx, ry, rz) * 2, 0.18)) return this;
    const n = this.seg(seg);
    const m = Math.max(4, Math.round((rows * this.seg(seg)) / seg));
    const ids: number[][] = [];
    for (let j = 0; j <= m; j++) {
      const t = -Math.PI / 2 + (Math.PI * j) / m;
      const line: number[] = [];
      for (let k = 0; k <= n; k++) {
        const a = (Math.PI * 2 * k) / n;
        const [cx, cy, cz] = [Math.cos(t) * Math.cos(a), Math.sin(t), Math.cos(t) * Math.sin(a)];
        line.push(this.v(x + cx * rx, y + cy * ry, z + cz * rz, cx / rx, cy / ry, cz / rz, k / n, j / m));
      }
      ids.push(line);
    }
    for (let j = 0; j < m; j++)
      for (let k = 0; k < n; k++) {
        if (j > 0) this.tri(ids[j][k], ids[j + 1][k + 1], ids[j][k + 1]);
        if (j < m - 1) this.tri(ids[j][k], ids[j + 1][k], ids[j + 1][k + 1]);
      }
    return this;
  }

  /** A tiny bulb or bead: eight faces shaded round. */
  gem(r: number, x: number, y: number, z: number): this {
    if (this.level < 0) {
      // From afar four faces will do.
      const [p, q, s, t] = ([[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]] as const).map((n) => this.v(x + n[0] * r * 0.8, y + n[1] * r * 0.8, z + n[2] * r * 0.8, n[0], n[1], n[2]));
      for (const [a, b, c] of [[p, t, s], [p, q, t], [p, s, q], [q, s, t]]) this.tri(a, b, c);
      return this;
    }
    const [a, b, c, d, e, f] = ([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const).map((n) => this.v(x + n[0] * r, y + n[1] * r, z + n[2] * r, n[0], n[1], n[2]));
    for (const [p, q, s] of [[a, c, e], [e, c, b], [b, c, f], [f, c, a], [e, d, a], [b, d, e], [f, d, b], [a, d, f]]) this.tri(p, q, s);
    return this;
  }

  /** A round tube along a path; `r` may change along it (function of 0..1). `closed` joins the ends. */
  tube(path: readonly P3[], r: number | ((t: number) => number), seg = 6, closed = false): this {
    if (this.lost(typeof r === 'number' ? r : r(0.5), 0.03)) return this;
    const n = this.level < 0 ? 3 : Math.max(3, [Math.min(4, seg - 2), Math.min(5, seg - 1), seg][this.level]);
    const pts = path.map((p) => new Vector3(...p));
    const count = pts.length;
    if (count < 2) return this;
    const tangent = (i: number) => {
      const a = closed ? pts[(i - 1 + count) % count] : pts[Math.max(0, i - 1)];
      const b = closed ? pts[(i + 1) % count] : pts[Math.min(count - 1, i + 1)];
      return b.clone().sub(a).normalize();
    };
    let side = new Vector3();
    const rings: number[][] = [];
    const total = closed ? count + 1 : count;
    for (let q = 0; q < total; q++) {
      const i = q % count;
      const t = tangent(i);
      if (q === 0) side = Math.abs(t.y) < 0.9 ? new Vector3(0, 1, 0).cross(t).normalize() : new Vector3(1, 0, 0).cross(t).normalize();
      else side.sub(t.clone().multiplyScalar(side.dot(t))).normalize(); // carried along, so the tube never twists
      const up = t.clone().cross(side);
      const rad = typeof r === 'number' ? r : r(q / (total - 1));
      const ring: number[] = [];
      for (let k = 0; k <= n; k++) {
        const a = (Math.PI * 2 * k) / n;
        const nx = side.x * Math.cos(a) + up.x * Math.sin(a);
        const ny = side.y * Math.cos(a) + up.y * Math.sin(a);
        const nz = side.z * Math.cos(a) + up.z * Math.sin(a);
        ring.push(this.v(pts[i].x + nx * rad, pts[i].y + ny * rad, pts[i].z + nz * rad, nx, ny, nz, k / n, q / (total - 1)));
      }
      rings.push(ring);
    }
    for (let q = 0; q + 1 < total; q++) for (let k = 0; k < n; k++) this.quad(rings[q][k], rings[q][k + 1], rings[q + 1][k + 1], rings[q + 1][k]);
    if (!closed && this.look_.e === 0)
      for (const [q, f] of [[0, 1], [total - 1, -1]] as const) {
        const t = tangent(q % count).multiplyScalar(-f);
        const p = pts[q % count];
        const c = this.v(p.x, p.y, p.z, t.x, t.y, t.z);
        for (let k = 0; k < n; k++) {
          if (f > 0) this.tri(c, rings[q][k + 1], rings[q][k]);
          else this.tri(c, rings[q][k], rings[q][k + 1]);
        }
      }
    return this;
  }

  /** A ring lying flat (its axis y) at height y. */
  ring(radius: number, r: number, x = 0, y = 0, z = 0, around = 20, seg = 6): this {
    const n = this.seg(around);
    return this.tube(Array.from({ length: n }, (_, i): P3 => [x + Math.cos((i / n) * Math.PI * 2) * radius, y, z + Math.sin((i / n) * Math.PI * 2) * radius]), r, seg, true);
  }

  /**
   * A flat outline in the x-y plane (counter-clockwise seen from +z), given depth along z from z0 to z1. Outlines must
   * be star-shaped seen from `core` (default: their middle), which every prop here is. `soft` smooths the rim's shading.
   */
  extrude(outline: readonly P2[], z0: number, z1: number, soft = false, core?: P2): this {
    const n = outline.length;
    const c = core ?? ([outline.reduce((a, p) => a + p[0], 0) / n, outline.reduce((a, p) => a + p[1], 0) / n] as const);
    for (const [z, s] of [[z1, 1], [z0, -1]] as const) {
      const mid = this.v(c[0], c[1], z, 0, 0, s);
      const ids = outline.map((p) => this.v(p[0], p[1], z, 0, 0, s));
      for (let i = 0; i < n; i++) {
        if (s > 0) this.tri(mid, ids[i], ids[(i + 1) % n]);
        else this.tri(mid, ids[(i + 1) % n], ids[i]);
      }
    }
    const normal = (i: number): P2 => {
      const a = outline[i % n];
      const b = outline[(i + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    };
    for (let i = 0; i < n; i++) {
      const p = outline[i];
      const q = outline[(i + 1) % n];
      const f = normal(i);
      const mix = (g: P2): P2 => (soft && f[0] * g[0] + f[1] * g[1] > 0.4 ? [f[0] + g[0], f[1] + g[1]] : f);
      const np = mix(normal(i + n - 1));
      const nq = mix(normal(i + 1));
      this.quad(this.v(p[0], p[1], z0, np[0], np[1], 0), this.v(q[0], q[1], z0, nq[0], nq[1], 0), this.v(q[0], q[1], z1, nq[0], nq[1], 0), this.v(p[0], p[1], z1, np[0], np[1], 0));
    }
    return this;
  }

  /** A flat upright panel facing -z (toward whoever stands in front of a prop), centred at (x, y, z). */
  panel(w: number, h: number, x = 0, y = 0, z = 0): this {
    this.quad(
      this.v(x + w / 2, y - h / 2, z, 0, 0, -1, 0, 0),
      this.v(x - w / 2, y - h / 2, z, 0, 0, -1, 1, 0),
      this.v(x - w / 2, y + h / 2, z, 0, 0, -1, 1, 1),
      this.v(x + w / 2, y + h / 2, z, 0, 0, -1, 0, 1),
    );
    return this;
  }

  /** A flat panel lying down, facing up, its picture's top toward +z. */
  flat(w: number, d: number, x = 0, y = 0, z = 0): this {
    this.quad(
      this.v(x + w / 2, y, z - d / 2, 0, 1, 0, 0, 0),
      this.v(x - w / 2, y, z - d / 2, 0, 1, 0, 1, 0),
      this.v(x - w / 2, y, z + d / 2, 0, 1, 0, 1, 1),
      this.v(x + w / 2, y, z + d / 2, 0, 1, 0, 0, 1),
    );
    return this;
  }

  /** A sheet through a grid of points (rows of the same length), seen from both sides when `twoSided`. */
  sheet(rows: readonly (readonly P3[])[], twoSided = true): this {
    const at = (j: number, i: number) => rows[Math.max(0, Math.min(rows.length - 1, j))][Math.max(0, Math.min(rows[0].length - 1, i))];
    for (const s of twoSided ? [1, -1] : [1]) {
      const ids = rows.map((row, j) =>
        row.map((p, i) => {
          const a = at(j, i + 1);
          const b = at(j, i - 1);
          const c = at(j + 1, i);
          const d = at(j - 1, i);
          const [ux, uy, uz] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
          const [vx, vy, vz] = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
          return this.v(p[0], p[1], p[2], s * (uy * vz - uz * vy), s * (uz * vx - ux * vz), s * (ux * vy - uy * vx), i / (row.length - 1), j / (rows.length - 1));
        }),
      );
      for (let j = 0; j + 1 < rows.length; j++)
        for (let i = 0; i + 1 < rows[0].length; i++) {
          const [a, b, c, d] = [ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i]];
          if (s > 0) this.quad(a, b, c, d);
          else this.quad(d, c, b, a);
        }
    }
    return this;
  }

  /** Copies in a ready-made pool (an animal, say), tinted by nothing: it brings its own colours. */
  stamp(p: Pool): this {
    (this.look_.a < 1 ? this.glass : this.solid).append(p, this.m, this.when === 'fine');
    return this;
  }
}

/** The atlas keeps a plain white patch here (its corner), for everything without a picture. */
export const WHITE_UV = 0.002;

/** Points along an arc in the x-y plane, for outlines and paths. */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number, ry = r): P2[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * ry] as const;
  });
}

/** A rectangle with round corners, counter-clockwise. */
export function roundRect(w: number, h: number, r: number, n = 3, cx = 0, cy = 0): P2[] {
  const [x, y] = [w / 2 - r, h / 2 - r];
  const q = Math.PI / 2;
  return [...arc(cx + x, cy + y, r, 0, q, n), ...arc(cx - x, cy + y, r, q, 2 * q, n), ...arc(cx - x, cy - y, r, 2 * q, 3 * q, n), ...arc(cx + x, cy - y, r, 3 * q, 4 * q, n)];
}
