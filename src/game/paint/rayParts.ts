import { BufferAttribute, BufferGeometry, Matrix4, Sphere, Vector3, type Intersection } from 'three';

/** A run of a geometry's index whose triangles lie close together, with their bounding ball (local space). */
export interface RayPart {
  start: number;
  count: number;
  sphere: Sphere;
}

/** Most triangles in one part: a ray that misses a part's ball skips them all. */
export const PART_TRIANGLES = 64;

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

const from = new Vector3();
const way = new Vector3();
const normal = new Vector3();

/**
 * The nearest front face of a split geometry (standing at `matrix`) on a ray, within `far` metres; `any`: the first one
 * found will do. The same answer as three's own ray cast, without a call per bunch.
 */
export function castParts(geometry: BufferGeometry, parts: readonly RayPart[], matrix: Matrix4, origin: Vector3, direction: Vector3, far: number, any: boolean): Intersection | null {
  const m = inverse.copy(matrix).invert();
  const o = from.copy(origin).applyMatrix4(m);
  // Not made unit length again: distances along it stay world metres.
  const e = m.elements;
  const { x, y, z } = direction;
  const d = way.set(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z);
  const long = d.lengthSq();
  const pos = geometry.getAttribute('position').array;
  const index = geometry.index!.array;
  let best = far;
  let found = false;
  for (const { sphere, start, count } of parts) {
    const c = sphere.center;
    const [cx, cy, cz] = [c.x - o.x, c.y - o.y, c.z - o.z];
    const t = Math.max(0, Math.min(best, (cx * d.x + cy * d.y + cz * d.z) / long));
    const r = sphere.radius + 1e-4;
    if ((cx - d.x * t) ** 2 + (cy - d.y * t) ** 2 + (cz - d.z * t) ** 2 > r * r) continue;
    for (let i = start; i < start + count; i += 3) {
      const a = index[i] * 3;
      const b = index[i + 1] * 3;
      const k = index[i + 2] * 3;
      const ax = pos[a];
      const ay = pos[a + 1];
      const az = pos[a + 2];
      const ux = pos[b] - ax;
      const uy = pos[b + 1] - ay;
      const uz = pos[b + 2] - az;
      const vx = pos[k] - ax;
      const vy = pos[k + 1] - ay;
      const vz = pos[k + 2] - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const facing = -(d.x * nx + d.y * ny + d.z * nz);
      if (facing <= 0) continue;
      const px = o.x - ax;
      const py = o.y - ay;
      const pz = o.z - az;
      const at = px * nx + py * ny + pz * nz;
      if (at < 0 || at > best * facing) continue;
      // Edge tests on the cross product of the ray and the way in from the corner.
      const qx = py * d.z - pz * d.y;
      const qy = pz * d.x - px * d.z;
      const qz = px * d.y - py * d.x;
      const p = vx * qx + vy * qy + vz * qz;
      const q = -(ux * qx + uy * qy + uz * qz);
      if (p < 0 || q < 0 || p + q > facing) continue;
      best = at / facing;
      found = true;
      normal.set(nx, ny, nz);
      if (any) return { distance: best, point: origin.clone(), object: undefined as never };
    }
  }
  if (!found) return null;
  return { distance: best, point: direction.clone().multiplyScalar(best).add(origin), object: undefined as never, face: { a: 0, b: 0, c: 0, normal: normal.clone().normalize(), materialIndex: 0 } };
}

const near = new BufferGeometry();
const all: RayPart[] = [{ start: 0, count: 0, sphere: new Sphere() }];
const centre = new Vector3();
const inverse = new Matrix4();

/**
 * Only the triangles of `geometry` (standing at `matrix`) that come near a ball in world space, sharing its
 * attributes: a splat is cut from these instead of from the whole model. Reused by the next call.
 */
export function nearTriangles(geometry: BufferGeometry, matrix: Matrix4, point: Vector3, radius: number): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const index = geometry.index;
  if (!index) return geometry;
  const m = inverse.copy(matrix).invert();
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
