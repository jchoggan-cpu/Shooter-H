import { Matrix4, Vector3, type BufferGeometry, type SkinnedMesh } from 'three';

/**
 * Where a ray first meets a skinned figure, without skinning its vertices: the ray is carried into each bone's rest
 * space instead, and every triangle is tested with the bone that moves it most. A couple of centimetres off at a bent
 * elbow at worst, which a paint blob covers, and many times cheaper than three's own skinned ray cast.
 */
export interface SolidHit {
  /** Distance along the (unit) world direction, the point and the outward normal there (world space). */
  t: number;
  point: Vector3;
  normal: Vector3;
}

const boneOf = new WeakMap<object, Uint16Array>();

/** The bone that moves each triangle's first corner most (once per index buffer). */
function triangleBones(g: BufferGeometry): Uint16Array {
  const key = g.index!;
  const hit = boneOf.get(key);
  if (hit) return hit;
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const out = new Uint16Array(key.count / 3);
  for (let t = 0; t < out.length; t++) {
    const i = key.getX(t * 3);
    let best = 0;
    for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
    out[t] = si.getComponent(i, best);
  }
  boneOf.set(key, out);
  return out;
}

const m = new Matrix4();
const inv = new Matrix4();
const o = new Vector3();
const d = new Vector3();
const edge1 = new Vector3();
const edge2 = new Vector3();

/** Tests `count` indices of the mesh's geometry from `start`; returns a hit nearer than `far`, or null. */
export function raySolid(mesh: SkinnedMesh, origin: Vector3, dir: Vector3, far: number, start = 0, count = Infinity): SolidHit | null {
  const g = mesh.geometry;
  const bones = triangleBones(g);
  const pos = g.getAttribute('position').array;
  const index = g.index!.array;
  const skel = mesh.skeleton;
  // Per bone: the ray in its rest space (distances along it stay the world's).
  const rays = new Float64Array(skel.bones.length * 6);
  const ready = new Uint8Array(skel.bones.length);
  let best = far;
  let hitTri = -1;
  const end = Math.min(index.length, start + count);
  for (let k = start; k < end; k += 3) {
    const b = bones[k / 3];
    const r = b * 6;
    if (!ready[b]) {
      ready[b] = 1;
      inv.multiplyMatrices(skel.bones[b].matrixWorld, skel.boneInverses[b]).multiply(mesh.bindMatrix).invert();
      o.copy(origin).applyMatrix4(inv).toArray(rays, r);
      d.copy(origin).add(dir).applyMatrix4(inv).sub(o).toArray(rays, r + 3);
    }
    const ia = index[k] * 3;
    const ib = index[k + 1] * 3;
    const ic = index[k + 2] * 3;
    const ax = pos[ia];
    const ay = pos[ia + 1];
    const az = pos[ia + 2];
    const e1x = pos[ib] - ax;
    const e1y = pos[ib + 1] - ay;
    const e1z = pos[ib + 2] - az;
    const e2x = pos[ic] - ax;
    const e2y = pos[ic + 1] - ay;
    const e2z = pos[ic + 2] - az;
    const dx = rays[r + 3];
    const dy = rays[r + 4];
    const dz = rays[r + 5];
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det < 1e-14 && det > -1e-14) continue;
    const tx = rays[r] - ax;
    const ty = rays[r + 1] - ay;
    const tz = rays[r + 2] - az;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t < 0 || t >= best) continue;
    best = t;
    hitTri = k;
  }
  if (hitTri < 0) return null;
  const at = (i: number, out: Vector3) => out.set(pos[index[hitTri + i] * 3], pos[index[hitTri + i] * 3 + 1], pos[index[hitTri + i] * 3 + 2]);
  const b = bones[hitTri / 3];
  m.multiplyMatrices(skel.bones[b].matrixWorld, skel.boneInverses[b]).multiply(mesh.bindMatrix);
  at(0, o).applyMatrix4(m);
  at(1, edge1).applyMatrix4(m).sub(o);
  at(2, edge2).applyMatrix4(m).sub(o);
  const normal = new Vector3().crossVectors(edge1, edge2).normalize();
  if (normal.dot(dir) > 0) normal.negate();
  return { t: best, point: new Vector3().copy(origin).addScaledVector(dir, best), normal };
}
