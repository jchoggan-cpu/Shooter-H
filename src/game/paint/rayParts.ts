import { BufferAttribute, BufferGeometry, Sphere, Vector3, type Matrix4 } from 'three';

/** A run of a geometry's index whose triangles lie close together, with their bounding ball (local space). */
export interface RayPart {
  start: number;
  count: number;
  sphere: Sphere;
}

/** Most triangles in one part: a ray that misses a part's ball skips them all. */
export const PART_TRIANGLES = 160;

/**
 * Sorts an indexed geometry's triangles into nearby bunches (halving along the longest side), so paint and sight rays
 * test a bunch or two instead of a whole big model. The shape does not change; the bunches go in `userData.rayParts`.
 */
export function splitForRays(geometry: BufferGeometry, max = PART_TRIANGLES): BufferGeometry {
  const index = geometry.index!.array as Uint16Array | Uint32Array;
  const pos = geometry.getAttribute('position').array;
  const n = index.length / 3;
  const mid = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let a = 0; a < 3; a++) mid[t * 3 + a] = (pos[index[t * 3] * 3 + a] + pos[index[t * 3 + 1] * 3 + a] + pos[index[t * 3 + 2] * 3 + a]) / 3;
  const order = Uint32Array.from({ length: n }, (_, t) => t);
  const parts: RayPart[] = [];
  const cut = (from: number, to: number) => {
    if (to <= from) return;
    if (to - from <= max) {
      parts.push({ start: from * 3, count: (to - from) * 3, sphere: new Sphere() });
      return;
    }
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++)
      for (let a = 0; a < 3; a++) {
        const v = mid[order[i] * 3 + a];
        if (v < lo[a]) lo[a] = v;
        if (v > hi[a]) hi[a] = v;
      }
    const size = lo.map((v, a) => hi[a] - v);
    const axis = size.indexOf(Math.max(...size));
    const half = (from + to) >> 1;
    order.subarray(from, to).sort((p, q) => mid[p * 3 + axis] - mid[q * 3 + axis] || p - q);
    cut(from, half);
    cut(half, to);
  };
  cut(0, n);
  const sorted = index.slice();
  order.forEach((t, i) => {
    for (let a = 0; a < 3; a++) sorted[i * 3 + a] = index[t * 3 + a];
  });
  geometry.setIndex(new BufferAttribute(sorted, 1));
  const p = new Vector3();
  for (const part of parts) {
    const lo = new Vector3(Infinity, Infinity, Infinity);
    const hi = new Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = part.start; i < part.start + part.count; i++) {
      p.fromArray(pos, sorted[i] * 3);
      lo.min(p);
      hi.max(p);
    }
    part.sphere.center.addVectors(lo, hi).multiplyScalar(0.5);
    let far = 0;
    for (let i = part.start; i < part.start + part.count; i++) far = Math.max(far, p.fromArray(pos, sorted[i] * 3).distanceToSquared(part.sphere.center));
    part.sphere.radius = Math.sqrt(far);
  }
  if (parts.length > 1) geometry.userData.rayParts = parts;
  return geometry;
}

export const rayPartsOf = (geometry: BufferGeometry) => geometry.userData.rayParts as RayPart[] | undefined;

const near = new BufferGeometry();
const all: RayPart[] = [{ start: 0, count: 0, sphere: new Sphere() }];
const centre = new Vector3();
const inverse = { m: null as Matrix4 | null };

/**
 * Only the triangles of `geometry` (standing at `matrix`) that come near a ball in world space, sharing its
 * attributes: a splat is cut from these instead of from the whole model. Reused by the next call.
 */
export function nearTriangles(geometry: BufferGeometry, matrix: Matrix4, point: Vector3, radius: number): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const index = geometry.index;
  if (!index) return geometry;
  const m = (inverse.m ??= matrix.clone()).copy(matrix).invert();
  const c = centre.copy(point).applyMatrix4(m);
  const e = m.elements;
  // The largest stretch of the inverse, so the local ball never comes out too small.
  const r = radius * Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
  all[0].count = index.count;
  const parts = rayPartsOf(geometry);
  const picked: number[] = [];
  for (const part of parts ?? all) {
    if (parts && part.sphere.center.distanceToSquared(c) > (part.sphere.radius + r) ** 2) continue;
    for (let i = part.start; i < part.start + part.count; i += 3) {
      const [a, b, d] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const [ax, bx, dx] = [pos.getX(a), pos.getX(b), pos.getX(d)];
      if (Math.min(ax, bx, dx) > c.x + r || Math.max(ax, bx, dx) < c.x - r) continue;
      const [ay, by, dy] = [pos.getY(a), pos.getY(b), pos.getY(d)];
      if (Math.min(ay, by, dy) > c.y + r || Math.max(ay, by, dy) < c.y - r) continue;
      const [az, bz, dz] = [pos.getZ(a), pos.getZ(b), pos.getZ(d)];
      if (Math.min(az, bz, dz) > c.z + r || Math.max(az, bz, dz) < c.z - r) continue;
      picked.push(a, b, d);
    }
  }
  near.setAttribute('position', pos);
  if (geometry.getAttribute('normal')) near.setAttribute('normal', geometry.getAttribute('normal'));
  else near.deleteAttribute('normal');
  near.setIndex(picked);
  return near;
}
