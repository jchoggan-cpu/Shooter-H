import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from './mapBuilders';
import type { Vec3 } from './mapTypes';
import { cluster, lump, lumps, ShapeBuilder, shadeCluster } from './shapeBuilder';

/**
 * Procedural shapes for map.kit: `kitGeometry('crown:0')` and so on (a kind, then numbers after colons). Each is one
 * geometry in metres, standing on y = 0 unless noted, with vertex colours that multiply its map material.
 */

/** A leafy crown: overlapping lumpy balls round (0, y, 0). `variant` 0..2 change its shape; `detail` 1 for far trees. */
function crownBlobs(variant: number, detail: number, tufts = 8): BufferGeometry {
  const r = seededRandom(40 + variant * 17);
  const wide = [1, 0.82, 1.12][variant % 3];
  const tall = [1, 1.3, 0.86][variant % 3];
  const blobs: [number, number, number, number][] = [[0, 0.35 * tall, 0, 1.55]];
  const n = detail > 1 ? 5 : 4;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 + r() * 0.7;
    const d = (1.2 + r() * 0.35) * wide;
    blobs.push([Math.cos(t) * d, (-0.35 + r() * 0.9) * tall, Math.sin(t) * d, (detail > 1 ? 1.12 : 0.95) + r() * 0.35]);
  }
  if (detail > 1) {
    blobs.push([0.1, 1.45 * tall, 0, 1.15]);
    // Smaller tufts standing out of the big ones, so the outline is leafy rather than round.
    for (let i = 0; i < tufts; i++) {
      const [x, y, z, s] = blobs[1 + (i % (n + 1))];
      const t = Math.atan2(z, x) + (r() - 0.5) * 2;
      const up = r() * 1.3 - 0.3;
      blobs.push([x + Math.cos(t) * Math.cos(up) * s * 0.85, y + Math.sin(up) * s * 0.8, z + Math.sin(t) * Math.cos(up) * s * 0.85, 0.42 + r() * 0.22]);
    }
  }
  else blobs.push([0, 1.3 * tall, 0, 1.1]);
  const g = cluster(blobs, detail, 0.17, variant);
  return shadeCluster(g, [0, 0, 0], '#4c5a3c', '#ffffff', 0.45);
}

/** A trunk with a root flare, a slight bend and a few branches that reach into the crown (which sits at y = 4.2). */
function trunk(variant: number): BufferGeometry {
  const r = seededRandom(90 + variant * 13);
  const b = new ShapeBuilder();
  const bend = 0.18 * (variant % 2 ? -1 : 1);
  const at = (y: number): Vec3 => [Math.sin(y * 0.8) * bend, y, Math.sin(y * 0.6 + 1) * bend * 0.6 - 0.1 * bend];
  const radii: [number, number][] = [[-0.1, 0.5], [0.25, 0.36], [0.8, 0.29], [1.7, 0.26], [2.7, 0.23], [3.9, 0.15]];
  for (let i = 0; i + 1 < radii.length; i++) b.bar(at(radii[i][0]), at(radii[i + 1][0]), radii[i][1], '#ffffff', radii[i + 1][1], 8);
  for (let i = 0; i < 5; i++) {
    // Roots.
    const t = (i / 5) * Math.PI * 2 + r();
    b.bar([Math.cos(t) * 0.22, 0.3, Math.sin(t) * 0.22], [Math.cos(t) * 0.85, -0.06, Math.sin(t) * 0.85], 0.16, '#e4dccf', 0.05, 5);
  }
  for (let i = 0; i < 5; i++) {
    const t = (i / 5) * Math.PI * 2 + r() * 0.6;
    const y = 2.1 + i * 0.3;
    const p = at(y);
    const reach = 1.1 + r() * 0.5;
    const mid: Vec3 = [p[0] + Math.cos(t) * reach * 0.6, y + 0.55, p[2] + Math.sin(t) * reach * 0.6];
    b.bar(p, mid, 0.13, '#efe6d8', 0.09, 5);
    b.bar(mid, [p[0] + Math.cos(t) * reach * 1.15, y + 1.35, p[2] + Math.sin(t) * reach * 1.15], 0.09, '#efe6d8', 0.04, 4);
  }
  return b.build();
}

/** A whole far-off tree in one mesh: a plain trunk and a coarse crown (the backdrop's tree line). */
function farTree(variant: number): BufferGeometry {
  const b = new ShapeBuilder();
  b.cyl(0.34, 0.2, 4, '#8a6a4c', [0, 2, 0], undefined, 6);
  b.bar([0, 2.4, 0], [0.9, 3.7, 0.3], 0.12, '#8a6a4c', 0.06, 5).bar([0, 2.7, 0], [-0.8, 3.8, -0.4], 0.12, '#8a6a4c', 0.06, 5);
  const crown = crownBlobs(variant, 1).translate(0, 4.3, 0);
  return b.add(crown, null).build();
}

/** What casts a near tree's shadow: a plain trunk and a coarse crown the same size, a tenth of the triangles. */
function treeShadow(variant: number): BufferGeometry {
  return new ShapeBuilder().cyl(0.36, 0.2, 4, '#ffffff', [0, 2, 0], undefined, 5, true).add(crownBlobs(variant, 1).scale(1.12, 1.1, 1.12).translate(0, 4.2, 0), null).build();
}

/** A bush: low leafy lumps. */
function bush(): BufferGeometry {
  const spots: [number, number, number, number][] = [[0, 0.5, 0, 0.75], [0.6, 0.35, 0.2, 0.55], [-0.55, 0.38, -0.15, 0.58], [0.1, 0.35, -0.5, 0.5], [-0.1, 0.32, 0.5, 0.5]];
  return shadeCluster(cluster(spots, 1, 0.2, 0, 0.9), [0, 0.2, 0], '#4c5a3c', '#ffffff', 0.4);
}

/**
 * A hollow tree stump, a jagged ring of bark `r` m across its middle with a gap facing +x (`gap` m wide): walk in there.
 */
function stump(r: number, h: number, gap: number): BufferGeometry {
  const n = 44;
  const half = Math.asin(Math.min(0.95, gap / 2 / r));
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  const push = (x: number, y: number, z: number, k: string) => {
    pos.push(x, y, z);
    c.set(k);
    col.push(c.r, c.g, c.b);
    return pos.length / 3 - 1;
  };
  const cols: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = half + (i / n) * (Math.PI * 2 - half * 2);
    const wob = 1 + 0.05 * lumps(Math.cos(t) * 4, 1, Math.sin(t) * 4) + 0.03 * Math.sin(t * 11);
    const top = h * (0.86 + 0.2 * lumps(Math.cos(t) * 3 + 2, 5, Math.sin(t) * 3) + 0.05 * Math.sin(t * 17));
    const ring = (rad: number, y: number, k: string) => push(Math.cos(t) * rad * wob, y, Math.sin(t) * rad * wob, k);
    cols.push([ring(r + 0.62, -0.05, '#b8ab98'), ring(r + 0.34, 0.22, '#d9cdb9'), ring(r + 0.22, 0.7, '#ffffff'), ring(r + 0.2, top, '#f4ead8'), ring(r + 0.02, top - 0.03, '#ffe2b4'), ring(r - 0.02, 0, '#7a6450')]);
  }
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 5; k++) {
      const [a, b2, d, e] = [cols[i][k], cols[i + 1][k], cols[i][k + 1], cols[i + 1][k + 1]];
      idx.push(a, d, b2, b2, d, e);
    }
  // Close the two ends at the gap.
  for (const [o, flip] of [[cols[0], false], [cols[n], true]] as const)
    for (let k = 1; k < 5; k++) idx.push(...(flip ? [o[0], o[k], o[k + 1]] : [o[0], o[k + 1], o[k]]));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A rope net, `w` wide and `h` tall in the x-y plane, foot at y = 0, ropes sagging a little. */
function net(w: number, h: number): BufferGeometry {
  const b = new ShapeBuilder();
  const cols = Math.max(2, Math.round(w / 0.4));
  const rows = Math.round(h / 0.42);
  for (let i = 0; i <= cols; i++) {
    const x = -w / 2 + (i * w) / cols;
    const edge = i === 0 || i === cols;
    b.bar([x, 0, 0], [x, h, 0], edge ? 0.045 : 0.026, edge ? '#ffffff' : '#e9dcc2', undefined, 5);
  }
  for (let j = 1; j < rows; j++) b.bar([-w / 2 - 0.05, (j * h) / rows, 0], [w / 2 + 0.05, (j * h) / rows, 0], 0.03, j % 2 ? '#ffffff' : '#e2d2b4', undefined, 5);
  return b.build();
}

/** A wooden ladder, `w` wide, `h` tall, in the x-y plane. */
function ladder(w: number, h: number): BufferGeometry {
  const b = new ShapeBuilder();
  for (const s of [-1, 1]) b.box([0.09, h, 0.09], '#ffffff', [(s * w) / 2, h / 2, 0]);
  const n = Math.round(h / 0.34);
  for (let j = 1; j <= n; j++) b.bar([-w / 2, (j - 0.5) * (h / n), 0], [w / 2, (j - 0.5) * (h / n), 0], 0.035, '#f2dfc0', undefined, 6);
  return b.build();
}

export interface HullLine {
  /** Bow half-width share at each step from x0 to x1, and the sheer (deck height) there. */
  x: number;
  half: number;
  top: number;
}

/**
 * A length of wooden hull from a list of ribs: planked sides bulging out over the waterline, a curved underside and
 * closed ends. `lines`: x, half width at the deck, height of the side.
 */
export function hullGeometry(lines: readonly HullLine[]): BufferGeometry {
  // Rib profile: share of the half width at each share of the height (tumblehome above, tucked in below).
  const prof: [number, number][] = [[0, 0.9], [0.1, 0.965], [0.24, 1.01], [0.42, 1.035], [0.6, 1.035], [0.78, 1.02], [0.9, 1.01], [1, 1.0]];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    lines.forEach((l) => {
      prof.forEach(([v, k], j) => {
        pos.push(l.x, l.top * v, side * (l.half * k + 0.02));
        // Alternate planks a touch lighter and darker, darker near the grass.
        const shade = (j % 2 ? 1 : 0.88) * (0.72 + 0.28 * Math.min(1, v * 2.2));
        c.setScalar(shade);
        col.push(c.r, c.g, c.b);
      });
    });
    const n = prof.length;
    for (let i = 0; i + 1 < lines.length; i++)
      for (let j = 0; j + 1 < n; j++) {
        const a = base + i * n + j;
        const quad = [a, a + n, a + 1, a + 1, a + n, a + n + 1];
        idx.push(...(side > 0 ? quad : quad.reverse()));
      }
  }
  const n = prof.length;
  const other = lines.length * n;
  // End caps (their own vertices, so the edges stay crisp).
  for (const [i, dir] of [[0, -1], [lines.length - 1, 1]] as const) {
    if (lines[i].half < 0.05) continue;
    const start = pos.length / 3;
    for (const o of [i * n, other + i * n])
      for (let j = 0; j < n; j++) {
        pos.push(pos[(o + j) * 3], pos[(o + j) * 3 + 1], pos[(o + j) * 3 + 2]);
        col.push(0.8, 0.8, 0.8);
      }
    for (let j = 0; j + 1 < n; j++) {
      const a = start + j;
      const b = start + n + j;
      const quad = [a, a + 1, b, b, a + 1, b + 1];
      idx.push(...(dir > 0 ? quad.reverse() : quad));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const RAINBOW = ['#e04444', '#e68a2e', '#ecd04a', '#52b252', '#3a93dc', '#9150e0'];

/**
 * A striped sail in the x-y plane between four corners (tack, clew, peak, throat: [x, y] each), both faces, bellied
 * gently one way and the other so neither team sees a better side.
 */
export function sailGeometry(tack: [number, number], clew: [number, number], peak: [number, number], throat: [number, number], belly = 0.35): BufferGeometry {
  const nu = 14;
  const stripes = RAINBOW.length;
  const nv = 2;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  for (const face of [1, -1])
    for (let s = 0; s < stripes; s++) {
      const base = pos.length / 3;
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const u = i / nu;
          const v = (s + j / nv) / stripes;
          const x = (tack[0] * (1 - u) + clew[0] * u) * (1 - v) + (throat[0] * (1 - u) + peak[0] * u) * v;
          const y = (tack[1] * (1 - u) + clew[1] * u) * (1 - v) + (throat[1] * (1 - u) + peak[1] * u) * v;
          pos.push(x, y, belly * Math.sin(u * Math.PI * 2) * Math.sin(v * Math.PI) + face * 0.012);
          c.set(RAINBOW[stripes - 1 - s]);
          // Seams and a soft fold.
          const k = (0.86 + 0.14 * Math.sin(u * Math.PI * 5 + s)) * (j === 0 || j === nv ? 0.84 : 1);
          col.push(c.r * k, c.g * k, c.b * k);
        }
      const w = nu + 1;
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          const a = base + j * w + i;
          const quad = [a, a + 1, a + w, a + w, a + 1, a + w + 1];
          idx.push(...(face > 0 ? quad : quad.reverse()));
        }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A brass confetti horn on a little wheeled stand, its bell pointing +z. A party toy: streamers spill out of it. */
function horn(): BufferGeometry {
  const b = new ShapeBuilder();
  b.box([0.5, 0.14, 0.62], '#8a5a34', [0, 0.26, -0.05]);
  for (const x of [-0.31, 0.31]) for (const z of [-0.24, 0.18]) b.cyl(0.13, 0.13, 0.08, '#d9583a', [x, 0.13, z], [0, 0, Math.PI / 2], 8);
  const seg: [number, number, number][] = [[-0.5, 0.07, 0.07], [-0.2, 0.07, 0.09], [0.05, 0.09, 0.14], [0.25, 0.14, 0.24], [0.4, 0.24, 0.4]];
  for (let i = 0; i + 1 < seg.length; i++) b.cyl(seg[i][1], seg[i + 1][1] + 0.0, seg[i + 1][0] - seg[i][0], i % 2 ? '#ffd45a' : '#ffbf3a', [0, 0.52, (seg[i][0] + seg[i + 1][0]) / 2], [Math.PI / 2, 0, 0], 11);
  b.ring(0.25, 0.035, '#fff0b0', [0, 0.52, 0.41], undefined, undefined, 13, 4);
  b.ring(0.15, 0.03, '#ffbf3a', [0, 0.52, -0.42], [0, Math.PI / 2, 0], undefined, 10, 4);
  RAINBOW.forEach((c, i) => {
    const t = (i / 6) * Math.PI * 2;
    b.ring(0.12 + (i % 3) * 0.03, 0.02, c, [Math.cos(t) * 0.12, 0.5 + Math.sin(t) * 0.1, 0.5 + (i % 2) * 0.08], [t, 0.6, 0], Math.PI * 1.5, 7, 3);
  });
  return b.build();
}

/** The figurehead: a friendly round-nosed sea dragon looking out along +x, neck rising from the bow. */
function figurehead(): BufferGeometry {
  const b = new ShapeBuilder();
  const neck: Vec3[] = [[-0.9, -0.7, 0], [-0.35, -0.2, 0], [0.05, 0.4, 0], [0.2, 1.05, 0]];
  const rad = [0.42, 0.36, 0.3, 0.27];
  for (let i = 0; i + 1 < neck.length; i++) b.bar(neck[i], neck[i + 1], rad[i], '#39b58a', rad[i + 1], 12).ball(rad[i + 1], '#39b58a', neck[i + 1]);
  b.ball([0.5, 0.37, 0.38], '#43c79a', [0.42, 1.3, 0], undefined, 16);
  b.ball([0.33, 0.25, 0.32], '#6fe0b8', [0.82, 1.2, 0], undefined, 14);
  for (const s of [-1, 1]) {
    b.ball(0.13, '#ffffff', [0.55, 1.55, s * 0.2]).ball(0.07, '#20304a', [0.65, 1.57, s * 0.23], undefined, 8);
    b.ball(0.04, '#20634c', [1.1, 1.29, s * 0.1], undefined, 6);
    b.cone(0.09, 0.4, '#ffd45a', [0.15, 1.75, s * 0.17], [s * 0.25, 0, 0.5], 8);
    b.ball([0.28, 0.2, 0.05], '#ff9a4d', [0.1, 1.25, s * 0.42], [0, s * 0.5, 0.4], 8);
  }
  for (let i = 0; i < 5; i++) b.cone(0.11, 0.3, '#ff9a4d', [-0.62 + i * 0.17, 0.0 + i * 0.3, 0], [0, 0, 1.0 - i * 0.12], 6);
  b.ring(0.18, 0.025, '#20634c', [0.88, 1.18, 0], [Math.PI / 2, 0, -0.9], 1.8, 10, 4);
  return b.build();
}

function anchor(): BufferGeometry {
  const b = new ShapeBuilder();
  b.bar([0, 0.2, 0], [0, 1.35, 0], 0.07, '#ffffff').ring(0.15, 0.045, '#ffffff', [0, 1.5, 0]);
  b.bar([-0.38, 1.15, 0], [0.38, 1.15, 0], 0.055, '#ffffff').ring(0.55, 0.075, '#ffffff', [0, 0.65, 0], [0, 0, Math.PI + 0.35], Math.PI - 0.7, 16, 7);
  for (const s of [-1, 1]) b.cone(0.15, 0.32, '#ffffff', [s * 0.55, 0.52, 0], [0, 0, s * 0.35], 6);
  return b.build();
}

/** A lantern: a metal cage round a glow (`hang` m of chain above it). Position is the hook. */
function lanternFrame(hang: number): BufferGeometry {
  const b = new ShapeBuilder();
  b.bar([0, 0, 0], [0, -hang, 0], 0.014, '#ffffff', undefined, 5);
  b.cone(0.2, 0.16, '#ffffff', [0, -hang - 0.05, 0], undefined, 8).cyl(0.17, 0.17, 0.05, '#ffffff', [0, -hang - 0.47, 0], undefined, 8);
  for (let i = 0; i < 4; i++) {
    const t = (i / 4) * Math.PI * 2 + 0.4;
    b.bar([Math.cos(t) * 0.15, -hang - 0.45, Math.sin(t) * 0.15], [Math.cos(t) * 0.15, -hang - 0.1, Math.sin(t) * 0.15], 0.016, '#ffffff', undefined, 4);
  }
  return b.build();
}
function lanternGlow(hang: number): BufferGeometry {
  return new ShapeBuilder().ball([0.12, 0.16, 0.12], '#ffffff', [0, -hang - 0.28, 0], undefined, 10).build();
}

/** A clump of round-capped toadstools; the caps' and stems' colours come from the material (`part` 0 stems, 1 caps). */
function mushrooms(part: number): BufferGeometry {
  const b = new ShapeBuilder();
  const spots: [number, number, number, number][] = [[0, 0, 0.55, 0.3], [0.38, 0.12, 0.32, 0.2], [-0.33, 0.18, 0.38, 0.22], [0.1, -0.34, 0.22, 0.15], [-0.22, -0.26, 0.16, 0.1]];
  for (const [x, z, h, r] of spots)
    if (part === 0) b.cyl(r * 0.36, r * 0.26, h, '#ffffff', [x, h / 2, z], undefined, 7);
    else b.add(new ShapeBuilder().ball([r, r * 0.62, r], '#ffffff', [0, 0, 0], undefined, 12).build(), null, [x, h, z]);
  return b.build();
}

/** Pointed crystals growing from the floor. */
function crystals(): BufferGeometry {
  const b = new ShapeBuilder();
  const spots: [number, number, number, number, number, number][] = [[0, 0, 0.95, 0.17, 0.08, 0.1], [0.28, 0.1, 0.62, 0.13, 0.4, -0.2], [-0.24, 0.12, 0.7, 0.13, -0.35, 0.2], [0.02, -0.27, 0.48, 0.11, 0.1, -0.5], [-0.15, 0.32, 0.36, 0.09, -0.1, 0.55]];
  for (const [x, z, h, r, lx, lz] of spots) {
    b.cyl(r, r * 0.85, h * 0.72, '#dfe8ff', [x + lx * h * 0.36, h * 0.36, z + lz * h * 0.36], [lz, 0, -lx], 6);
    b.cone(r * 0.85, h * 0.4, '#ffffff', [x + lx * h * 0.88, h * 0.88, z + lz * h * 0.88], [lz, 0, -lx], 6);
  }
  return b.build();
}

/** A pit-prop frame across a tunnel `w` wide and `h` high (in the x-y plane): two rough posts, a beam and knees. */
function propFrame(w: number, h: number): BufferGeometry {
  const b = new ShapeBuilder();
  const x = w / 2 - 0.09;
  for (const s of [-1, 1]) {
    b.bar([s * x, 0, 0], [s * (x - 0.05), h - 0.1, 0], 0.12, '#ffffff', 0.1, 8);
    b.bar([s * (x - 0.02), h - 0.65, 0], [s * (x - 0.55), h - 0.16, 0], 0.07, '#e6d6bf', undefined, 6);
  }
  b.bar([-w / 2, h - 0.12, 0], [w / 2, h - 0.12, 0], 0.13, '#f4e8d4', 0.12, 8);
  return b.build();
}

/** Loose rounded rocks and earth along the foot of a wall, `l` m along x: hides the box corner. */
function rubble(l: number): BufferGeometry {
  const r = seededRandom(Math.round(l * 100));
  const parts: BufferGeometry[] = [];
  const n = Math.round(l / 0.95);
  for (let i = 0; i < n; i++) {
    const s = 0.2 + r() * 0.24;
    parts.push(lump(1, 0.24, r() * 20).scale(s * 1.2, s, s).rotateY(r() * 6).translate(-l / 2 + ((i + r()) * l) / n, s * 0.25, r() * 0.12));
  }
  return shadeCluster(mergeGeometries(parts)!, [0, -0.5, 0], '#8a8078', '#ffffff', 0);
}

/** Tangled roots hanging from a tunnel's roof. */
function roots(): BufferGeometry {
  const b = new ShapeBuilder();
  const r = seededRandom(77);
  for (let i = 0; i < 9; i++) {
    let p: Vec3 = [r() - 0.5, 0.05, r() - 0.5];
    let rad = 0.045;
    for (let k = 0; k < 3; k++) {
      const q: Vec3 = [p[0] + (r() - 0.5) * 0.35, p[1] - 0.12 - r() * 0.22, p[2] + (r() - 0.5) * 0.35];
      b.bar(p, q, rad, '#ffffff', rad * 0.6, 5);
      p = q;
      rad *= 0.6;
    }
  }
  return b.build();
}

/** A rolled sail lashed along its yard, `l` m along x. */
function furled(l: number): BufferGeometry {
  const b = new ShapeBuilder();
  b.bar([-l / 2, 0, 0], [l / 2, 0, 0], 0.09, '#b98a5c', undefined, 8);
  const n = Math.round(l / 0.45);
  for (let i = 0; i < n; i++) b.ball([0.27, 0.17, 0.17], '#fff6e4', [-l / 2 + ((i + 0.5) * l) / n, 0.2, 0], undefined, 9);
  return b.build();
}

/** A triangular pennant string from (0, 0, 0) to (l, 0, 0), sagging: flags of every colour, seen from both sides. */
function bunting(l: number): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new Color();
  const n = Math.round(l / 0.42);
  const y = (u: number) => -4 * u * (1 - u) * l * 0.05;
  const tri = (...v: number[]) => pos.push(...v);
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 0.8) / n;
    const um = (i + 0.4) / n;
    c.set(RAINBOW[i % 6]);
    for (const s of [0.008, -0.008]) {
      if (s > 0) tri(u0 * l, y(u0), s, um * l, y(um) - 0.34, s, u1 * l, y(u1), s);
      else tri(u0 * l, y(u0), s, u1 * l, y(u1), s, um * l, y(um) - 0.34, s);
      for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  g.setIndex([...Array(pos.length / 3).keys()]);
  const b = new ShapeBuilder();
  const m = 10;
  for (let i = 0; i < m; i++) b.bar([(i / m) * l, y(i / m), 0], [((i + 1) / m) * l, y((i + 1) / m), 0], 0.012, '#fff6e4', undefined, 4);
  return b.add(g, null).build();
}

/** A flat camouflage of big leaves over a hole, `r` m across, just above the ground. */
function leafCover(r: number): BufferGeometry {
  const b = new ShapeBuilder();
  const rnd = seededRandom(5);
  const greens = ['#5f8f3c', '#7aa848', '#4f7c36', '#94b552', '#a8863c'];
  for (let i = 0; i < 34; i++) {
    const t = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * r;
    b.ball([0.42, 0.012, 0.25], greens[i % 5], [Math.cos(t) * d, 0.03 + (i % 7) * 0.006, Math.sin(t) * d], [(rnd() - 0.5) * 0.3, rnd() * 6, (rnd() - 0.5) * 0.3], 6);
  }
  return b.build();
}

/** A round brass-framed porthole facing +z. */
function porthole(): BufferGeometry {
  const b = new ShapeBuilder();
  b.cyl(0.3, 0.3, 0.05, '#3d5a8a', [0, 0, 0], [Math.PI / 2, 0, 0], 14).ball([0.28, 0.28, 0.05], '#6fb4dc', [0, 0, 0.02], undefined, 8).ring(0.32, 0.055, '#ffc94a', [0, 0, 0.03], undefined, undefined, 16, 5);
  return b.build();
}

/** The cap and posts along the top of a ship's bulwark, `l` m along x, `h` the height of the board wall. */
function railCap(l: number, h: number): BufferGeometry {
  const b = new ShapeBuilder();
  b.box([l, 0.09, 0.3], '#ffffff', [0, h + 0.04, 0]);
  const n = Math.max(1, Math.round(l / 1.3));
  for (let i = 0; i <= n; i++) {
    const x = -l / 2 + 0.1 + (i * (l - 0.2)) / n;
    b.box([0.16, h + 0.02, 0.27], '#e2d6c4', [x, h / 2, 0]).ball([0.1, 0.11, 0.1], '#fff2d0', [x, h + 0.17, 0], undefined, 5);
  }
  return b.build();
}

/**
 * A crow's nest basket: staves leaning out round a platform `hx` by `hz` m (half sizes) and `h` high, with a gap `gap` m
 * wide on the two z sides, two hoops, and knees down to the mast. y = 0 is the platform's top.
 */
function nest(hx: number, hz: number, h: number, gap: number): BufferGeometry {
  const b = new ShapeBuilder();
  const stave = (x: number, z: number, ox: number, oz: number, along: 'x' | 'z', i: number) => {
    const size: Vec3 = along === 'x' ? [0.24, h, 0.06] : [0.06, h, 0.24];
    b.box(size, ['#ffffff', '#e8d6bb', '#f6e8d0'][i % 3], [x + ox * 0.07, h / 2, z + oz * 0.07], [oz * 0.1, 0, -ox * 0.1]);
  };
  const nz = Math.round((hz * 2) / 0.26);
  for (const s of [-1, 1]) for (let i = 0; i < nz; i++) stave(s * hx, -hz + ((i + 0.5) * hz * 2) / nz, s, 0, 'z', i);
  const w = hx - gap / 2;
  const nx = Math.max(1, Math.round(w / 0.26));
  for (const s of [-1, 1]) for (const e of [-1, 1]) for (let i = 0; i < nx; i++) stave(e * (gap / 2 + ((i + 0.5) * w) / nx), s * hz, 0, s, 'x', i);
  for (const [y, k] of [[0.22, 0.03], [h - 0.12, 0.13]]) {
    for (const s of [-1, 1]) {
      b.bar([s * (hx + k), y, -hz - k], [s * (hx + k), y, hz + k], 0.045, '#8a5a34', undefined, 6);
      for (const e of [-1, 1]) b.bar([e * (gap / 2), y, s * (hz + k)], [e * (hx + k), y, s * (hz + k)], 0.045, '#8a5a34', undefined, 6);
    }
  }
  for (const s of [-1, 1]) for (const e of [-1, 1]) b.bar([0, -1.5, 0], [s * hx * 0.85, -0.12, e * hz * 0.6], 0.09, '#c08a5a', 0.07, 7);
  return b.build();
}

/** A round bar from (x0, y0) to (x1, y1) in the x-y plane, `r` m thick: a boom, a gaff, a stay. */
const spar = (x0: number, y0: number, x1: number, y1: number, r: number) => new ShapeBuilder().bar([x0, y0, 0], [x1, y1, 0], r, '#ffffff', r * 0.8, 7).build();

/** A long forked pennant streaming along -x from a masthead, two-sided. */
function streamer(l: number): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = 16;
  for (const face of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const y = Math.sin(u * 7) * 0.12 * u - u * u * 0.25;
      const z = Math.sin(u * 5.5 + 0.6) * 0.22 * u + face * 0.006;
      const h = 0.42 * (1 - u * 0.75);
      pos.push(-u * l, y + h, z, -u * l, y - h, z);
      if (i < n) {
        const a = base + i * 2;
        const quad = [a, a + 1, a + 2, a + 2, a + 1, a + 3];
        idx.push(...(face > 0 ? quad : quad.reverse()));
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The triangle of a house wall under its roof: `w` wide at y = 0, `h` high, `t` thick, in the x-y plane. */
const gable = (w: number, h: number, t: number) => new ShapeBuilder().add(new CylinderGeometry(1, 1, t, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI).translate(0, 0.5, 0), '#ffffff', [0, 0, 0], [0, 0, 0], [w / Math.sqrt(3), h / 1.5, 1]).build();

const cache = new Map<string, BufferGeometry>();

const BUILDERS: Record<string, (n: number[]) => BufferGeometry> = {
  crown: ([v = 0]) => crownBlobs(v, 2).translate(0, 4.2, 0),
  /** The low tier's crown. */
  crownLow: ([v = 0]) => crownBlobs(v, 1).scale(1.12, 1.1, 1.12).translate(0, 4.2, 0),
  treeShadow: ([v = 0]) => treeShadow(v),
  trunkLow: () => new ShapeBuilder().cyl(0.4, 0.19, 4, '#ffffff', [0, 1.95, 0], undefined, 7, true).bar([0, 2.3, 0], [1.1, 3.6, 0.3], 0.12, '#efe6d8', 0.06, 4).bar([0, 2.6, 0], [-0.9, 3.8, -0.5], 0.12, '#efe6d8', 0.06, 4).build(),
  trunk: ([v = 0]) => trunk(v),
  farTree: ([v = 0]) => farTree(v),
  bush: () => bush(),
  stump: ([r = 1.2, h = 1.5, gap = 1.3]) => stump(r, h, gap),
  net: ([w = 1.6, h = 4]) => net(w, h),
  ladder: ([w = 0.8, h = 4]) => ladder(w, h),
  hull: (n) => {
    const lines: HullLine[] = [];
    for (let i = 0; i + 2 < n.length; i += 3) lines.push({ x: n[i], half: n[i + 1], top: n[i + 2] });
    return hullGeometry(lines);
  },
  sail: ([a, b, c, d, e, f, g, h]) => sailGeometry([a, b], [c, d], [e, f], [g, h]),
  horn: () => horn(),
  figurehead: () => figurehead(),
  anchor: () => anchor(),
  lanternFrame: ([h = 0.3]) => lanternFrame(h),
  lanternGlow: ([h = 0.3]) => lanternGlow(h),
  mushrooms: ([p = 0]) => mushrooms(p),
  crystals: () => crystals(),
  propFrame: ([w = 2, h = 2.7]) => propFrame(w, h),
  rubble: ([l = 4]) => rubble(l),
  roots: () => roots(),
  furled: ([l = 5]) => furled(l),
  bunting: ([l = 6]) => bunting(l),
  leafCover: ([r = 1]) => leafCover(r),
  porthole: () => porthole(),
  railCap: ([l = 3, h = 0.9]) => railCap(l, h),
  nest: ([hx = 1.35, hz = 1.3, h = 1, gap = 1.4]) => nest(hx, hz, h, gap),
  spar: ([a, b, c, d, r = 0.05]) => spar(a, b, c, d, r),
  gable: ([w = 2, h = 1, t = 0.1]) => gable(w, h, t),
  streamer: ([l = 2.4]) => streamer(l),
};

const parse = (kind: string) => {
  const [name, ...args] = kind.split(':');
  return { name, args: args.map(Number) };
};
export const isKitKind = (kind: string) => {
  const { name, args } = parse(kind);
  return Object.hasOwn(BUILDERS, name) && args.every(Number.isFinite);
};

/** The shape for a kind, built once and kept (small, shared by every mount of the map). */
export function kitGeometry(kind: string): BufferGeometry {
  let g = cache.get(kind);
  if (!g) {
    const { name, args } = parse(kind);
    g = BUILDERS[name](args);
    if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    g.computeBoundingSphere();
    cache.set(kind, g);
  }
  return g;
}

/** Size of a kind's bounding box (tests). */
export const kitSize = (kind: string): Vector3 => {
  const g = kitGeometry(kind);
  g.computeBoundingBox();
  return g.boundingBox!.getSize(new Vector3());
};
