import { BufferAttribute, type BufferGeometry } from 'three';
import { REGIONS, type Region } from './characterKit';

/**
 * Where a look's body really is, so costumes can lie on it (pure): rays against the reshaped mannequin in its rest
 * pose, and the skin weights of the nearest bit of body for things worn round it.
 */
type V3 = readonly [number, number, number];

/** A spot on something's surface and the way out of it: straps run along a list of these. */
export interface Spot {
  p: V3;
  n: V3;
  /** The body region under it, when it came from the body. */
  region?: Region;
}

/** Height of the slices vertices are filed under (m). */
const BAND = 0.03;

export class BodySurface {
  private readonly span: Float32Array;
  private readonly bands = new Map<number, number[]>();

  constructor(
    private readonly pos: Float32Array,
    private readonly index: ArrayLike<number>,
    private readonly region: Uint8Array,
  ) {
    // Heights first: most rays are level, and most of the body is nowhere near the height asked about.
    this.span = new Float32Array((index.length / 3) * 2);
    for (let k = 0; k < index.length; k += 3) {
      const y = [pos[index[k] * 3 + 1], pos[index[k + 1] * 3 + 1], pos[index[k + 2] * 3 + 1]];
      this.span[(k / 3) * 2] = Math.min(...y);
      this.span[(k / 3) * 2 + 1] = Math.max(...y);
    }
    for (let i = 0; i < pos.length / 3; i++) {
      const b = Math.floor(pos[i * 3 + 1] / BAND);
      const list = this.bands.get(b);
      if (list) list.push(i);
      else this.bands.set(b, [i]);
    }
  }

  /** The outermost place a ray from `from` along the unit vector `dir` leaves the given regions, or null; `side` 1 or -1 keeps
   *  to the left or right limb (a leg's rays must not find the other leg). */
  outermost(from: V3, dir: V3, regions: readonly Region[], side = 0): Spot | null {
    const want = new Set(regions.map((r) => REGIONS.indexOf(r)));
    const { pos, index } = this;
    const [ox, oy, oz] = from;
    const [dx, dy, dz] = dir;
    let far = 0;
    let region: Region = regions[0];
    let n: V3 = [dx, dy, dz];
    for (let k = 0; k < index.length; k += 3) {
      if (dy === 0 && (oy < this.span[(k / 3) * 2] || oy > this.span[(k / 3) * 2 + 1])) continue;
      if (side && pos[index[k] * 3] * side < 0) continue;
      if (!want.has(this.region[index[k]])) continue;
      const a = index[k] * 3;
      const b = index[k + 1] * 3;
      const c = index[k + 2] * 3;
      const e1x = pos[b] - pos[a];
      const e1y = pos[b + 1] - pos[a + 1];
      const e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a];
      const e2y = pos[c + 1] - pos[a + 1];
      const e2z = pos[c + 2] - pos[a + 2];
      const px = dy * e2z - dz * e2y;
      const py = dz * e2x - dx * e2z;
      const pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const tx = ox - pos[a];
      const ty = oy - pos[a + 1];
      const tz = oz - pos[a + 2];
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y;
      const qy = tz * e1x - tx * e1z;
      const qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t <= far) continue;
      far = t;
      region = REGIONS[this.region[index[k]]];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const l = Math.hypot(nx, ny, nz) * Math.sign(nx * dx + ny * dy + nz * dz) || 1;
      n = [nx / l, ny / l, nz / l];
    }
    return far > 0 ? { p: [ox + dx * far, oy + dy * far, oz + dz * far], n, region } : null;
  }

  /** The body vertex nearest to (x, y, z) among those `may` allows. */
  nearest(x: number, y: number, z: number, may: (i: number) => boolean): number {
    let best = 0;
    let bestD = Infinity;
    const mid = Math.floor(y / BAND);
    for (let r = 0; r < 100 && bestD > (Math.max(0, r - 1) * BAND) ** 2; r++)
      for (const b of r ? [mid - r, mid + r] : [mid])
        for (const i of this.bands.get(b) ?? []) {
          const d = (this.pos[i * 3] - x) ** 2 + (this.pos[i * 3 + 1] - y) ** 2 + (this.pos[i * 3 + 2] - z) ** 2;
          if (d < bestD && may(i)) {
            bestD = d;
            best = i;
          }
        }
    return best;
  }
}

/** Evens out a path of spots (positions and directions), keeping the ends of an open one. */
export function smoothSpots(spots: readonly Spot[], closed: boolean, times = 2): Spot[] {
  let cur = [...spots];
  for (let k = 0; k < times; k++)
    cur = cur.map((s, i) => {
      if (!closed && (i === 0 || i === cur.length - 1)) return s;
      const a = cur[(i - 1 + cur.length) % cur.length];
      const b = cur[(i + 1) % cur.length];
      const mix = (j: 0 | 1 | 2, f: 'p' | 'n') => s[f][j] * 0.5 + (a[f][j] + b[f][j]) * 0.25;
      const n: V3 = [mix(0, 'n'), mix(1, 'n'), mix(2, 'n')];
      const l = Math.hypot(...n) || 1;
      return { p: [mix(0, 'p'), mix(1, 'p'), mix(2, 'p')], n: [n[0] / l, n[1] / l, n[2] / l] };
    });
  return cur;
}

/** Gives `geo` the skin weights of the body under it: per vertex, or (`rigid`) all those under its middle; `may`
 *  says which vertices count (a strap on the chest must not follow the arm beside it). */
export function skinLike(geo: BufferGeometry, body: BodySurface, skinIndex: { getComponent(i: number, k: number): number }, skinWeight: { getComponent(i: number, k: number): number }, rigid: boolean, may: (i: number) => boolean): void {
  const p = geo.getAttribute('position');
  const si = new Uint16Array(p.count * 4);
  const sw = new Float32Array(p.count * 4);
  let mid = -1;
  if (rigid) {
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox!;
    mid = body.nearest((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2, may);
  }
  for (let i = 0; i < p.count; i++) {
    const v = rigid ? mid : body.nearest(p.getX(i), p.getY(i), p.getZ(i), may);
    for (let k = 0; k < 4; k++) {
      si[i * 4 + k] = skinIndex.getComponent(v, k);
      sw[i * 4 + k] = skinWeight.getComponent(v, k);
    }
  }
  geo.setAttribute('skinIndex', new BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(sw, 4));
}
