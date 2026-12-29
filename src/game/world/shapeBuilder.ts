import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from './mapTypes';

/** Smooth-ish pseudo noise in 3D, -1..1: cheap lumps for foliage, bark and rock (the same on every device). */
export const lumps = (x: number, y: number, z: number) =>
  (Math.sin(x * 1.7 + Math.sin(y * 1.3 + 0.7) * 1.4) + Math.sin(y * 2.1 + Math.sin(z * 1.6 + 2.1) * 1.3) + Math.sin(z * 1.9 + Math.sin(x * 1.5 + 4.2) * 1.5)) / 3;

/** Puts coloured primitives together into one geometry with vertex colours (one draw call however many parts). */
export class ShapeBuilder {
  private readonly parts: BufferGeometry[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();

  /** Adds any geometry, coloured `color` (a multiplier of the material's own), turned and placed. */
  add(g: BufferGeometry, color: string | null, at: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0], scale: number | Vec3 = 1): this {
    const s = typeof scale === 'number' ? new Vector3(scale, scale, scale) : new Vector3(...scale);
    g.applyMatrix4(this.m.compose(new Vector3(...at), this.q.setFromEuler(this.e.set(...rot)), s));
    g.deleteAttribute('uv');
    if (color !== null) {
      const c = new Color(color);
      const n = g.getAttribute('position').count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new BufferAttribute(colors, 3));
    }
    this.parts.push(g);
    return this;
  }
  box(size: Vec3, color: string, at: Vec3, rot?: Vec3) {
    return this.add(new BoxGeometry(...size), color, at, rot);
  }
  cyl(r0: number, r1: number, h: number, color: string, at: Vec3, rot?: Vec3, sides = 10, open = false) {
    return this.add(new CylinderGeometry(r1, r0, h, sides, 1, open), color, at, rot);
  }
  cone(r: number, h: number, color: string, at: Vec3, rot?: Vec3, sides = 12) {
    return this.add(new ConeGeometry(r, h, sides), color, at, rot);
  }
  /** A ball or egg; small ones get fewer triangles. */
  ball(r: number | Vec3, color: string, at: Vec3, rot?: Vec3, seg = Math.max(...[r].flat()) < 0.09 ? 5 : Math.max(...[r].flat()) < 0.25 ? 8 : 11) {
    return this.add(new SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.65))), color, at, rot, r);
  }
  ring(r: number, tube: number, color: string, at: Vec3, rot?: Vec3, arc = Math.PI * 2, seg = 18, sides = 5) {
    return this.add(new TorusGeometry(r, tube, sides, seg, arc), color, at, rot);
  }
  /** A straight round bar from a to b, tapering from r0 to r1. */
  bar(a: Vec3, b: Vec3, r0: number, color: string, r1 = r0, sides = 7) {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    this.q.setFromUnitVectors(new Vector3(0, 1, 0), d.divideScalar(len || 1));
    const e = new Euler().setFromQuaternion(this.q);
    return this.add(new CylinderGeometry(r1, r0, len, sides), color, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [e.x, e.y, e.z]);
  }
  build(): BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    if (!g) throw new Error('kit shape parts do not merge');
    for (const p of this.parts) p.dispose();
    g.computeBoundingSphere();
    return g;
  }
}

/** A lumpy ball (foliage, cloud, rock): `rough` is how far the lumps stand out; shaded darker underneath. */
export function lump(detail: number, rough: number, seed: number, freq = 2.4): BufferGeometry {
  const ico = new IcosahedronGeometry(1, detail);
  ico.deleteAttribute('uv');
  ico.deleteAttribute('normal');
  const g = mergeVertices(ico);
  ico.dispose();
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + rough * (lumps(x * freq + seed, y * freq + seed * 1.7, z * freq - seed) + 0.45 * lumps(x * freq * 2.3 - seed, y * freq * 2.3, z * freq * 2.3 + seed));
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  g.setAttribute('uv', new BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}

/** Colours a finished cluster by height and by how far out each point is: dark and cool inside and below, sunlit on top. */
export function shadeCluster(g: BufferGeometry, centre: Vec3, low: string, high: string, soften: number): BufferGeometry {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const a = new Color(low);
  const b = new Color(high);
  const c = new Color();
  const v = new Vector3();
  const w = new Vector3();
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - centre[0], p.getY(i) - centre[1], p.getZ(i) - centre[2]);
    const out = Math.min(1, v.length() / Math.max(0.1, (max.x - min.x) / 2));
    const up = (p.getY(i) - min.y) / Math.max(0.01, max.y - min.y);
    w.set(n.getX(i), n.getY(i), n.getZ(i));
    const t = Math.max(0, Math.min(1, 0.45 * up + 0.3 * (w.y * 0.5 + 0.5) + 0.35 * out * out - 0.12 + 0.16 * lumps(p.getX(i) * 5, p.getY(i) * 5, p.getZ(i) * 5)));
    c.lerpColors(a, b, t);
    colors.set([c.r, c.g, c.b], i * 3);
    // Normals leaning out from the middle: one soft crown instead of a bunch of hard balls.
    w.lerp(v.normalize(), soften).normalize();
    n.setXYZ(i, w.x, w.y, w.z);
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  return g;
}

/**
 * Lumpy balls ([x, y, z, radius]) as one shell: triangles buried well inside another ball are left out, so a crown costs
 * little more than what can be seen of it.
 */
export function cluster(blobs: readonly (readonly [number, number, number, number])[], detail: number, rough: number, seed: number, squash = 0.88): BufferGeometry {
  const parts = blobs.map(([x, y, z, s], k) => {
    const g = lump(s < 0.75 ? Math.min(1, detail) : detail, rough, k * 3.1 + seed).scale(s, s * squash, s).translate(x, y, z);
    const p = g.getAttribute('position');
    // Depth inside the nearest other ball, 1 at its rim: the lumps reach a little in and out of it.
    const buried = (i: number) => blobs.some(([bx, by, bz, bs], j) => j !== k && Math.hypot(p.getX(i) - bx, (p.getY(i) - by) / squash, p.getZ(i) - bz) < bs * (1 - rough * 1.2));
    const index = g.getIndex()!;
    const keep: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
      const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
      if (!(buried(a) && buried(b) && buried(c))) keep.push(a, b, c);
    }
    g.setIndex(keep);
    return g;
  });
  const out = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return out;
}
