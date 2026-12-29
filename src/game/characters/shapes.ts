import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothSpots, type Spot } from './bodySurface';
import { surfaceId, type Surface } from './surfaces';

/**
 * A tiny modelling kit for the characters' accessories: simple shapes (spheres, capsules, cones, rounded boxes,
 * tori), each in one flat colour, placed, turned and stretched, then merged into one geometry with vertex colours so
 * a whole head or hat is a single draw call. Big heads from simple shapes, like the reference sketches.
 */
type V3 = readonly [number, number, number];

export interface Place {
  /** Position (m) relative to whatever the shapes are built around. */
  at?: V3;
  /** Euler angles (radians, XYZ). */
  rot?: V3;
  /** Stretch per axis. */
  scale?: V3 | number;
}

const m = new Matrix4();
const q = new Quaternion();
const e = new Euler();
const s = new Vector3();
const p = new Vector3();
const c = new Color();

export class Shapes {
  private parts: BufferGeometry[] = [];
  private kind = 0;
  private fur = 0;

  /** What the shapes added from here on are made of (`fur`: how long its hair stands, m). */
  as(surface: Surface, fur = 0): this {
    this.kind = surfaceId(surface);
    this.fur = fur;
    return this;
  }

  /** The `surf` attribute (surfaces.ts): kind, fur layer, fur length, size. */
  private surf(n: number): BufferAttribute {
    const out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) out.set([this.kind, 0, this.fur, 1], i * 4);
    return new BufferAttribute(out, 4);
  }

  /** Adds any geometry in one colour, placed. */
  add(geo: BufferGeometry, color: string, place: Place = {}): this {
    const g = geo.index ? geo : geo.setIndex([...Array(geo.getAttribute('position').count).keys()]);
    g.deleteAttribute('uv');
    g.deleteAttribute('uv1');
    g.deleteAttribute('tangent');
    const sc = place.scale ?? 1;
    s.set(...((typeof sc === 'number' ? [sc, sc, sc] : sc) as [number, number, number]));
    q.setFromEuler(e.set(...((place.rot ?? [0, 0, 0]) as [number, number, number])));
    p.set(...((place.at ?? [0, 0, 0]) as [number, number, number]));
    g.applyMatrix4(m.compose(p, q, s));
    c.set(color);
    // Shapes are authored in sRGB; vertex colours are linear.
    c.convertSRGBToLinear();
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('surf', this.surf(n));
    this.parts.push(g);
    return this;
  }

  // Small shapes get few triangles by themselves: a stitch or a rivet is a pixel or two across.
  sphere(r: number, color: string, place: Place = {}, seg: [number, number] = r < 0.02 ? [7, 5] : r < 0.05 ? [12, 8] : [20, 14]): this {
    return this.add(new SphereGeometry(r, seg[0], seg[1]), color, place);
  }

  /** Part of a sphere (shells, caps, hoods): angles as three.js's SphereGeometry takes them. */
  shell(r: number, color: string, phi: [number, number], theta: [number, number], place: Place = {}, seg: [number, number] = [20, 12]): this {
    return this.add(new SphereGeometry(r, seg[0], seg[1], phi[0], phi[1], theta[0], theta[1]), color, place);
  }

  capsule(r: number, length: number, color: string, place: Place = {}): this {
    return this.add(r < 0.012 ? new CapsuleGeometry(r, length, 1, 5) : r < 0.03 ? new CapsuleGeometry(r, length, 3, 8) : new CapsuleGeometry(r, length, 5, 12), color, place);
  }

  cone(r: number, h: number, color: string, place: Place = {}, seg = 14): this {
    return this.add(new ConeGeometry(r, h, seg, 1), color, place);
  }

  cylinder(rTop: number, rBottom: number, h: number, color: string, place: Place = {}, seg = 18, open = false): this {
    return this.add(new CylinderGeometry(rTop, rBottom, h, seg, 1, open), color, place);
  }

  torus(radius: number, tube: number, color: string, place: Place = {}, arc = Math.PI * 2, seg: [number, number] = tube < 0.012 ? [5, 18] : [8, 24]): this {
    return this.add(new TorusGeometry(radius, tube, seg[0], seg[1], arc), color, place);
  }

  box(w: number, h: number, d: number, round: number, color: string, place: Place = {}): this {
    return this.add(Math.max(w, h, d) < 0.05 || Math.min(w, h, d) < 0.013 ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, Math.max(w, h, d) < 0.12 ? 1 : 2, round), color, place);
  }

  /** A flat strap along `spots`, its back on them, `width` across and standing `thick` off; `closed` makes a belt. */
  strap(spots: readonly Spot[], width: number, thick: number, color: string, closed = false): this {
    const path = smoothSpots(spots, closed);
    const n = path.length;
    const pos: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    const t = new Vector3();
    const up = new Vector3();
    const side = new Vector3();
    const v = new Vector3();
    // Across the strap: left edge, left shoulder, right shoulder, right edge (doubled, so its edges stay crisp).
    const profile: [number, number, number, number][] = [[-1, 0, -1, 0], [-1, 0.8, -1, 0], [-1, 0.8, -0.35, 1], [-0.8, 1, 0, 1], [0.8, 1, 0, 1], [1, 0.8, 0.35, 1], [1, 0.8, 1, 0], [1, 0, 1, 0]];
    for (let i = 0; i < n + (closed ? 1 : 0); i++) {
      const s0 = path[i % n];
      const a = path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)].p;
      const b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)].p;
      t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      up.set(...(s0.n as [number, number, number])).addScaledVector(t, -t.dot(up)).normalize();
      side.crossVectors(t, up);
      for (const [across, out, ns, nu] of profile) {
        v.set(...(s0.p as [number, number, number])).addScaledVector(side, (across * width) / 2).addScaledVector(up, out * thick - 0.004);
        pos.push(v.x, v.y, v.z);
        v.set(0, 0, 0).addScaledVector(side, ns).addScaledVector(up, nu).normalize();
        nor.push(v.x, v.y, v.z);
      }
    }
    const w = profile.length;
    for (let i = 0; i < (closed ? n : n - 1); i++)
      for (let k = 0; k < w - 1; k++) {
        if (k === 1 || k === 5) continue; // the doubled corners
        const a = i * w + k;
        idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setIndex(idx);
    return this.add(g, color);
  }

  /** A round tube through `points` (a hose). */
  tube(points: readonly V3[], r: number, color: string, seg = 14): this {
    return this.add(new TubeGeometry(new CatmullRomCurve3(points.map((q) => new Vector3(...q))), seg, r, 8), color);
  }

  star(r: number, color: string, place: Place = {}): this {
    return this.add(new OctahedronGeometry(r, 0), color, place);
  }

  /** Adds a copy of a geometry that already has vertex colours (another merged model), placed. */
  addColored(geo: BufferGeometry, place: Place = {}): this {
    const g = geo.clone();
    const sc = place.scale ?? 1;
    s.set(...((typeof sc === 'number' ? [sc, sc, sc] : sc) as [number, number, number]));
    q.setFromEuler(e.set(...((place.rot ?? [0, 0, 0]) as [number, number, number])));
    p.set(...((place.at ?? [0, 0, 0]) as [number, number, number]));
    g.applyMatrix4(m.compose(p, q, s));
    if (!g.getAttribute('surf')) g.setAttribute('surf', this.surf(g.getAttribute('position').count));
    this.parts.push(g);
    return this;
  }

  /**
   * A cartoon eye looking along +z: white ball, coloured iris, dark pupil (stretched for a cat), a highlight.
   * `r` is the eyeball radius.
   */
  eye(r: number, at: V3, iris: string, opts: { pupil?: [number, number]; lid?: string; look?: V3 } = {}): this {
    const [x, y, z] = at;
    const [lx, ly] = opts.look ?? [0, 0, 0];
    this.sphere(r, '#ffffff', { at, scale: [1, 1, 0.75] }, [16, 12]);
    this.sphere(r * 0.66, iris, { at: [x + lx * r, y + ly * r, z + r * 0.52], scale: [1, 1, 0.4] }, [14, 10]);
    const [px, py] = opts.pupil ?? [1, 1];
    this.sphere(r * 0.38, '#14121c', { at: [x + lx * r, y + ly * r, z + r * 0.66], scale: [px, py, 0.35] }, [12, 8]);
    this.sphere(r * 0.16, '#ffffff', { at: [x + lx * r + r * 0.22, y + ly * r + r * 0.25, z + r * 0.74] }, [8, 6]);
    if (opts.lid) this.shell(r * 1.04, opts.lid, [0, Math.PI * 2], [0, 0.9], { at, scale: [1, 1, 0.78] }, [16, 6]);
    return this;
  }

  get empty(): boolean {
    return this.parts.length === 0;
  }

  /** One merged geometry (position, normal, colour, index), or null when nothing was added. */
  build(): BufferGeometry | null {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach((x) => x.dispose());
    this.parts = [];
    if (!g) throw new Error('shapes did not merge');
    g.computeBoundingSphere();
    return g;
  }
}
