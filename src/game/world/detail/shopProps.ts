import { CatmullRomCurve3, Vector3 } from 'three';
import { part, tile } from './atlas';
import { blobPool, eyes, limb, lump, nose, onSkin, type Blob } from './blobs';
import { arc, FX, roundRect, type Kit, type P2, type P3, type UvRect } from './geoKit';
import { plush } from './arcadeProps';
import { BRASS, CREAM, GOODS, INK, oneOf, pick, STEEL, WOOD, WOOD_DARK, type PropBuilder } from './propTypes';

const PI = Math.PI;
const side = (k: Kit, f: () => void) => k.at(0, 0, 0, f, 0, PI / 2, 0);

// ---------------------------------------------------------------------------------------------
// Goods
// ---------------------------------------------------------------------------------------------

const bottle = (k: Kit, x: number, y: number, z: number, h: number, c: string) =>
  k.look({ c, r: 0.25 }).lathe([[h * 0.17, 0], [h * 0.18, h * 0.05], [h * 0.18, h * 0.55], [h * 0.07, h * 0.75], [h * 0.07, h * 0.92], [h * 0.09, h * 0.92], [h * 0.09, h], [0, h]], 8, x, y, z);
const jar = (k: Kit, x: number, y: number, z: number, r: number, h: number, c: string) => {
  k.look({ c, r: 0.55 }).cyl(r * 0.9, r * 0.9, h * 0.72, x, y, z, 8);
  k.look({ c: '#d8e4e8', r: 0.08, a: 0.25 }).cyl(r, r, h * 0.86, x, y, z, 8, false);
  k.look({ c: BRASS, r: 0.4, m: 0.6 }).cyl(r * 0.95, r * 0.85, h * 0.14, x, y + h * 0.86, z, 8);
};
function shoe(k: Kit, x: number, y: number, z: number, c: string, yaw = 0) {
  k.at(x, y, z, () => {
    k.look({ c: '#ded8cc', r: 0.7 }).box(0.08, 0.024, 0.24, 0, 0.012, 0, 0);
    k.look({ c, r: 0.6 }).ball(0.04, 0.036, 0.075, 0, 0.042, -0.042, 7, 4);
    if (k.level === 2) k.ball(0.042, 0.062, 0.06, 0, 0.062, 0.052, 7, 4);
    else k.box(0.07, 0.09, 0.09, 0, 0.066, 0.06, 0);
  }, 0, yaw);
}
/** A standing book as the shopper sees it: its rounded spine and top edge. */
function spine(k: Kit, w: number, h: number) {
  const z = -0.085;
  const row = (y: number) => [k.v(w / 2, y, z + 0.008, 0.6, 0, -0.8), k.v(0, y, z, 0, 0, -1), k.v(-w / 2, y, z + 0.008, -0.6, 0, -0.8)];
  const [lo, hi] = [row(-h / 2), row(h / 2)];
  k.quad(lo[0], lo[1], hi[1], hi[0]);
  k.quad(lo[1], lo[2], hi[2], hi[1]);
  k.flat(w, 0.16, 0, h / 2, 0);
}
function books(k: Kit, x0: number, x1: number, y: number, z: number, seed: number) {
  let x = x0;
  for (let i = 0; x < x1 - 0.03; i++) {
    const w = 0.028 + 0.034 * pick(i, seed);
    if (pick(i, seed + 9) < 0.08) {
      x += 0.09; // a gap where one was taken
      continue;
    }
    const h = 0.2 + 0.1 * pick(i, seed + 2);
    k.look({ c: oneOf([...GOODS, '#3a3f4a', '#6a3a2a'], i, seed), r: 0.75 }).at(x + w / 2, y + h / 2, z, () => spine(k, w - 0.004, h), 0, 0, pick(i, seed + 4) < 0.1 ? 0.12 : 0);
    x += w;
  }
}
const hat = (k: Kit, x: number, y: number, z: number, c: string, s = 1) =>
  k.look({ c, r: 0.85 }).at(x, y, z, () => k.lathe([[0.17, 0], [0.18, 0.012], [0.1, 0.02], [0.095, 0.02], [0.088, 0.1], [0.05, 0.125], [0, 0.12]], 22), 0, 0, 0, s);
const bag = (k: Kit, x: number, y: number, z: number, c: string) => {
  k.look({ c, r: 0.55 }).at(x, y, z, () => k.extrude([[-0.13, 0], [0.13, 0], [0.15, 0.1], [0.11, 0.2], [-0.11, 0.2], [-0.15, 0.1]], -0.05, 0.05, true));
  k.tube(arc(x, y + 0.19, 0.075, 0, PI, 7).map(([a, b]): P3 => [a, b, z]), 0.009, 4);
};

/** A picture the other way round. */
const flipped = (id: string): UvRect => {
  const [a, b, c, d] = tile(id);
  return [c, b, a, d];
};

/** Fills one shelf board (length w, clear height h) with a theme's goods. */
function goods(k: Kit, theme: string, w: number, y: number, z: number, h: number, seed: number) {
  const row = (step: number, f: (x: number, i: number) => void) => {
    const n = Math.max(1, Math.floor((w - 0.06) / step));
    for (let i = 0; i < n; i++) if (pick(i, seed + 5) > 0.1) f(-w / 2 + (w / n) * (i + 0.5), i);
  };
  switch (theme) {
    case 'shoes':
      return row(k.level === 2 ? 0.28 : 0.4, (x, i) => {
        const c = oneOf(GOODS, i, seed);
        shoe(k, x - 0.055, y, z, c, 0.25);
        shoe(k, x + 0.055, y, z, c, 0.25);
      });
    case 'books':
      return books(k, -w / 2 + 0.03, w / 2 - 0.03, y, z, seed);
    case 'records':
      return row(0.36, (x, i) => k.look({ c: '#ffffff', r: 0.5, uv: tile(`cover${(i + seed * 3) % 8}`) }).at(x, y + 0.155, z - 0.05, () => k.panel(0.3, 0.3), 0.16));
    case 'toys':
      return row(0.34, (x, i) => {
        const q = Math.floor(pick(i, seed) * 4);
        if (q < 2) plush(k, i + seed * 4, x, y, z, 0.72, (pick(i, seed + 1) - 0.5) * 0.8, true);
        else if (q === 2) k.look({ c: '#ffffff', r: 0.5, uv: tile(`cover${(i + seed) % 8}`) }).block(0.24, Math.min(0.28, h - 0.04), 0.14, x, y, z, 0.004);
        else k.look({ c: oneOf(GOODS, i, seed), r: 0.35 }).ball(0.105, 0.105, 0.105, x, y + 0.105, z, 10);
      });
    case 'balls':
      return row(0.29, (x, i) => {
        const c = ['#c8662a', '#e8e4da', '#c83a34', '#d8c83a', '#3a6ab0'][(i + seed) % 5];
        k.look({ c, r: 0.65 }).ball(0.12, 0.12, 0.12, x, y + 0.12, z, 11);
        k.look({ c: '#2a2422', r: 0.8 }).at(x, y + 0.12, z, () => k.ring(0.1205, 0.004, 0, 0, 0, 12, 3), 1.2, i);
      });
    case 'jars':
      return row(0.21, (x, i) => jar(k, x, y, z, 0.075, Math.min(0.26, h - 0.05), oneOf(GOODS, i, seed)));
    case 'gadgets':
      return row(0.3, (x, i) => {
        if (i % 3 === 0) k.look({ c: '#25282e', r: 0.4 }).block(0.2, 0.16, 0.12, x, y, z, 0.02).look({ c: '#59c8e0', e: 0.8 }).panel(0.14, 0.1, x, y + 0.085, z - 0.062);
        else if (i % 3 === 1) k.look({ c: '#d8d8d4', r: 0.4 }).cyl(0.06, 0.05, 0.18, x, y, z, 10).look({ c: '#59f0a0', e: 1.2 }).ring(0.056, 0.005, x, y + 0.15, z, 12, 3);
        else k.look({ c: '#ffffff', r: 0.6, uv: tile('icon-gadget') }).block(0.18, 0.22, 0.12, x, y, z, 0.004);
      });
    case 'hats':
      return row(0.42, (x, i) => (i % 2 ? hat(k, x, y, z, oneOf(GOODS, i, seed)) : bag(k, x, y, z, oneOf(GOODS, i, seed + 3))));
    case 'bread':
      return row(0.24, (x, i) => {
        const c = ['#c08a4a', '#a86a34', '#d8a868'][i % 3];
        if (i % 2) k.look({ c, r: 0.85 }).ball(0.1, 0.065, 0.075, x, y + 0.06, z, 9);
        else k.look({ c, r: 0.85 }).at(x, y + 0.05, z, () => k.ball(0.045, 0.045, 0.14, 0, 0, 0, 8), 0, 0.5);
      });
    case 'folded':
      return row(0.36, (x, i) => {
        for (let j = 0; j < 3; j++) k.look({ c: oneOf(GOODS, i + j, seed), r: 0.95 }).box(0.29, 0.05, 0.27, x, y + 0.027 + j * 0.053, z, 0.02);
      });
    default:
      return row(0.23, (x, i) => {
        const c = oneOf(GOODS, i, seed);
        const q = Math.floor(pick(i, seed + 1) * 3);
        if (q === 0) bottle(k, x, y, z, Math.min(0.3, h - 0.04), c);
        else if (q === 1) k.look({ c, r: 0.7 }).block(0.15, 0.2, 0.12, x, y, z, 0.006);
        else jar(k, x, y, z, 0.065, 0.2, c);
      });
  }
}

// ---------------------------------------------------------------------------------------------
// Shop furniture
// ---------------------------------------------------------------------------------------------

/**
 * Shelving, `size` w x h x d. Single-sided against a wall (style "wall") or open on both sides round a middle back
 * board; `color2` names the goods theme.
 */
const shelf: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  const frame = p.color ?? WOOD;
  const both = p.style !== 'wall';
  const theme = p.color2 ?? 'mixed';
  const seed = p.variant ?? 0;
  const bays = Math.max(1, Math.round(w / 1.8));
  for (let i = 0; i <= bays; i++) k.look({ c: frame, r: 0.7 }).block(0.05, h, d, -w / 2 + 0.025 + (i * (w - 0.05)) / bays, 0, 0, 0.012);
  k.look({ c: WOOD_DARK, r: 0.85 }).block(w - 0.06, h - 0.1, 0.03, 0, 0.08, both ? 0 : d / 2 - 0.02, 0);
  k.look({ c: frame, r: 0.65 }).block(w + 0.04, 0.05, d + 0.04, 0, h - 0.05, 0, 0.015);
  k.look({ c: '#2a2422', r: 0.8 }).block(w - 0.04, 0.09, d - 0.06, 0, 0, 0, 0);
  const levels = Math.max(2, Math.round((h - 0.15) / 0.46));
  const gap = (h - 0.17) / levels;
  for (let j = 0; j < levels; j++) {
    const y = 0.1 + j * gap;
    k.look({ c: frame, r: 0.65 }).block(w - 0.06, 0.03, d - 0.04, 0, y, 0, 0.006);
    for (const s of both ? [0, PI] : [0]) {
      const z = both ? -d / 4 : -0.02;
      // From afar a painted row of the same goods stands on the board, one picture a bay.
      k.afar(() =>
        k.at(0, 0, 0, () => {
          // Turned about in every other bay, so the same picture hardly shows.
          for (let i = 0; i < bays; i++) k.look({ c: '#ffffff', r: 0.8, uv: (i + j + seed + (s ? 1 : 0)) % 2 ? flipped(`row-${theme}`) : tile(`row-${theme}`) }).panel((w - 0.05) / bays - 0.05, gap - 0.035, -w / 2 + 0.025 + ((i + 0.5) * (w - 0.05)) / bays, y + 0.03 + (gap - 0.035) / 2, -d / 2 + (both ? 0.09 : 0.12));
        }, 0, s),
      );
      k.fine(() => {
        k.at(0, 0, 0, () => goods(k, theme, w - 0.16, y + 0.031, z, gap - 0.04, seed + j * 3 + (s ? 7 : 0)), 0, s);
        // Price strip along the board's edge.
        k.at(0, y + 0.016, 0, () => k.look({ c: '#d8c890', r: 0.6 }).box(w - 0.1, 0.028, 0.006, 0, 0, -d / 2 + 0.018, 0), 0, s);
      });
    }
  }
};

/** Shop counter `size` w x h x d with the serving side at the back; style 'glass' has a lit display front, 'panel' wood panels. */
const counter: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  const c = p.color ?? WOOD;
  const n = Math.max(2, Math.round(w / 0.95));
  k.look({ c: '#1c1918', r: 0.8 }).block(w - 0.06, 0.1, d - 0.1, 0, 0, 0.02, 0);
  k.look({ c: p.style === 'glass' ? '#e0d8c4' : '#96908a', r: 0.25, m: p.style === 'glass' ? 0 : 0.1 }).block(w + 0.08, 0.05, d + 0.08, 0, h, 0, 0.02);
  k.look({ c: BRASS, r: 0.35, m: 0.8 }).tube([[-w / 2, 0.16, -d / 2 - 0.05], [w / 2, 0.16, -d / 2 - 0.05]], 0.018, 5);
  if (p.style === 'glass') {
    k.look({ c, r: 0.6 }).block(w, 0.42, d, 0, 0.08, 0, 0.02);
    k.look({ c: '#2a2220', r: 0.8 }).block(w - 0.04, h - 0.5, 0.05, 0, 0.5, d / 2 - 0.03, 0);
    for (let i = 0; i <= n; i++) k.look({ c: BRASS, r: 0.35, m: 0.8 }).block(0.025, h - 0.48, 0.025, -w / 2 + 0.013 + (i * (w - 0.026)) / n, 0.5, -d / 2 + 0.013, 0);
    k.look({ c: '#cfe0e4', r: 0.05, a: 0.16 }).box(w - 0.02, h - 0.52, 0.012, 0, (h + 0.5) / 2, -d / 2 + 0.012, 0);
    k.look({ c: '#ffe0a8', e: 2.47 }).box(w - 0.1, 0.02, 0.03, 0, h - 0.02, -d / 2 + 0.06, 0);
    k.look({ c: '#d8d0c0', r: 0.4 }).block(w - 0.06, 0.02, d * 0.7, 0, 0.76, 0.05, 0);
    k.afar(() => {
      const m = Math.max(1, Math.round(w / 1.9));
      k.look({ c: '#ffffff', r: 0.7, uv: tile(`row-${p.color2 ?? 'bread'}`) });
      for (let i = 0; i < m; i++) for (const y of [0.505, 0.785]) k.panel((w - 0.08) / m, 0.25, -w / 2 + 0.04 + ((i + 0.5) * (w - 0.08)) / m, y + 0.125, -0.1);
    });
    k.fine(() => {
      goods(k, p.color2 ?? 'bread', w - 0.2, 0.505, -0.06, 0.24, p.variant ?? 0);
      goods(k, p.color2 ?? 'bread', w - 0.2, 0.785, 0.0, 0.24, (p.variant ?? 0) + 4);
    });
  } else {
    k.look({ c, r: 0.6 }).block(w, h - 0.08, d, 0, 0.08, 0, 0.02);
    for (let i = 0; i < n; i++) {
      const [cw, x] = [w / n, -w / 2 + ((i + 0.5) * w) / n];
      k.look({ c: WOOD_DARK, r: 0.6 }).box(cw - 0.14, h - 0.34, 0.012, x, h / 2 + 0.04, -d / 2 - 0.003, 0);
      k.look({ c, r: 0.5 }).box(cw - 0.22, h - 0.42, 0.03, x, h / 2 + 0.04, -d / 2 - 0.006, 0.012);
    }
  }
};

/** A till with a lit display, for a counter top. */
const register: PropBuilder = (k) => {
  k.look({ c: '#33363c', r: 0.45 }).block(0.4, 0.11, 0.38, 0, 0, 0, 0.02);
  side(k, () => k.look({ c: '#4a4e55', r: 0.45 }).extrude([[-0.17, 0.11], [0.16, 0.11], [0.12, 0.17], [-0.06, 0.3], [-0.17, 0.3]], -0.17, 0.17));
  k.look({ c: '#fff', e: 0.9, uv: tile('register') }).at(0, 0.38, 0.13, () => k.panel(0.2, 0.11, 0, 0, -0.022).look({ c: '#33363c', r: 0.4 }).box(0.24, 0.14, 0.04, 0, 0, 0, 0.01));
  k.look({ c: '#33363c', r: 0.4 }).cyl(0.015, 0.015, 0.08, 0, 0.28, 0.13, 6);
  k.fine(() => {
    for (let i = 0; i < 12; i++) k.look({ c: i === 11 ? '#c8483a' : '#d8d4c8', r: 0.5 }).at(-0.09 + (i % 4) * 0.06, 0.195 + Math.floor(i / 4) * 0.035, -0.06 + Math.floor(i / 4) * 0.045, () => k.box(0.042, 0.012, 0.03, 0, 0, 0, 0), -0.6);
  });
};

/** A café table with two chairs (their seats 0.95 m either side along x). */
const cafe: PropBuilder = (k, p) => {
  const c = p.color ?? '#8a3a36';
  if (k.level < 0) {
    k.look({ c: p.color2 ?? '#a39c90', r: 0.4 }).lathe([[0.03, 0], [0.05, 0.74], [0.55, 0.76], [0.55, 0.78], [0, 0.78]], 8);
    for (const s of [-1, 1]) k.look({ c, r: 0.7 }).box(0.36, 0.05, 0.36, s * 0.95, 0.43, 0, 0).box(0.05, 0.36, 0.34, s * 1.13, 0.66, 0, 0).look({ c: '#3a3a3e', r: 0.5 }).box(0.05, 0.42, 0.05, s * 0.95, 0.21, 0, 0);
    return;
  }
  k.look({ c: '#2c2c30', r: 0.45, m: 0.5 }).lathe([[0.3, 0], [0.3, 0.02], [0.06, 0.06], [0.035, 0.12], [0.035, 0.66], [0.09, 0.74], [0.09, 0.74]], 12);
  k.look({ c: p.color2 ?? '#a39c90', r: 0.35 }).lathe([[0, 0.735], [0.52, 0.735], [0.555, 0.75], [0.555, 0.77], [0.54, 0.78], [0.54, 0.78], [0, 0.78]], 20);
  k.fine(() => k.look({ c: STEEL, m: 0.8, r: 0.35 }).ring(0.555, 0.012, 0, 0.758, 0, 20, 4));
  for (const s of [-1, 1])
    k.at(s * 0.95, 0, 0, () => {
      k.look({ c, r: 0.65 }).lathe([[0, 0.41], [0.2, 0.41], [0.22, 0.43], [0.21, 0.455], [0.12, 0.45], [0, 0.445]], 14);
      k.look({ c: '#3a3a3e', r: 0.4, m: 0.7 });
      for (let i = 0; i < 4; i++) {
        const a = PI / 4 + (i * PI) / 2;
        k.tube([[Math.cos(a) * 0.15, 0.42, Math.sin(a) * 0.15], [Math.cos(a) * 0.21, 0, Math.sin(a) * 0.21]], 0.012, 4);
      }
      // Hooped back on the far side from the table.
      k.tube([[s * 0.13, 0.44, -0.16], [s * 0.2, 0.74, -0.15], [s * 0.21, 0.83, 0], [s * 0.2, 0.74, 0.15], [s * 0.13, 0.44, 0.16]], 0.013, 5);
      k.look({ c, r: 0.65 }).tube([[s * 0.19, 0.7, -0.14], [s * 0.21, 0.71, 0], [s * 0.19, 0.7, 0.14]], 0.035, 6);
    });
  k.fine(() => {
    const v = p.variant ?? 0;
    k.look({ c: '#c83a34', r: 0.35 }).lathe([[0.025, 0], [0.028, 0.1], [0.01, 0.14], [0.008, 0.17], [0, 0.17]], 7, 0.06, 0.78, 0.05);
    k.look({ c: STEEL, m: 0.7, r: 0.3 }).box(0.1, 0.09, 0.05, -0.05, 0.825, 0.02, 0.008);
    if (v % 2) {
      k.look({ c: '#e0dccf', r: 0.4 }).lathe([[0.02, 0], [0.09, 0.012], [0.11, 0.02], [0, 0.01]], 12, 0.2, 0.78, -0.22);
      k.look({ c: '#c4502e', r: 0.6 }).cyl(0.035, 0.045, 0.12, -0.24, 0.78, -0.16, 8);
    } else {
      k.look({ c: '#8a3a2a', r: 0.7 }).box(0.32, 0.015, 0.22, 0.2, 0.788, -0.2, 0.006);
      k.look({ c: '#e8e2d0', r: 0.5 }).cyl(0.035, 0.045, 0.12, 0.12, 0.79, -0.18, 8);
    }
  });
};

/** A park bench of slats on curved iron ends, 2.2 (or `size`) wide. */
const bench: PropBuilder = (k, p) => {
  const [w, h, d] = p.size ?? [2.2, 0.45, 0.6];
  const c = p.color ?? '#8a5a38';
  if (k.level < 0) k.look({ c, r: 0.6 }).box(w, 0.035, d, 0, h - 0.018, 0, 0);
  else for (let i = 0; i < 5; i++) k.look({ c, r: 0.6 }).box(w, 0.035, d / 5 - 0.022, 0, h - 0.018, -d / 2 + (d / 5) * (i + 0.5), 0.01);
  k.look({ c: '#26282a', r: 0.45, m: 0.6 });
  for (const s of p.size && w > 3 ? [-1, 0, 1] : [-1, 1]) {
    const x = s * (w / 2 - 0.18);
    k.box(0.05, 0.03, d - 0.02, x, h - 0.05, 0, 0.01);
    for (const e of [-1, 1]) k.tube([[x, h - 0.05, e * (d / 2 - 0.08)], [x, h * 0.5, e * (d / 2 - 0.14)], [x, 0.08, e * (d / 2 - 0.06)], [x, 0.015, e * (d / 2)]], 0.02, 5);
    k.tube([[x, h * 0.5, -d / 2 + 0.14], [x, h * 0.62, 0], [x, h * 0.5, d / 2 - 0.14]], 0.014, 4);
  }
};

/** A leafy plant in a turned pot; `size` [radius, pot height]. Fern-like fronds that arch out and droop. */
const planter: PropBuilder = (k, p) => {
  const [r, h] = p.size ?? [0.6, 0.9];
  k.look({ c: p.color ?? '#7a7066', r: 0.8 }).lathe([[r * 0.68, 0], [r * 0.72, 0.05], [r * 0.7, 0.08], [r * 0.95, h * 0.82], [r * 0.95, h * 0.86], [r, h * 0.87], [r, h], [r * 0.88, h], [r * 0.86, h - 0.08], [r * 0.86, h - 0.08], [0, h - 0.06]], 18);
  k.look({ c: '#2a2018', r: 1 }).cyl(r * 0.85, r * 0.85, 0.02, 0, h - 0.08, 0, 12);
  const leaves = k.by(6, 11, 18, 26);
  for (let i = 0; i < leaves; i++) {
    const a = i * 2.39996;
    const reach = (0.5 + 0.55 * pick(i, 1)) * r * 1.5;
    const up = (1.15 - reach / (r * 1.7)) * 1.05;
    const wide = 0.055 + 0.04 * pick(i, 2);
    const rows: P3[][] = [];
    const m = k.by(2, 3, 4, 4);
    for (let j = 0; j <= m; j++) {
      const t = j / m;
      const d = reach * t;
      const y = h - 0.06 + up * Math.sin(t * PI * 0.62) - 0.12 * t * t;
      const w = wide * Math.sin(PI * Math.min(0.97, 0.12 + t * 0.88)) * 1.6;
      rows.push((k.level > 0 ? [-1, 0, 1] : [-1, 1]).map((s): P3 => [Math.cos(a) * d - Math.sin(a) * w * s, y - (s ? 0 : 0.02), Math.sin(a) * d + Math.cos(a) * w * s]));
    }
    k.look({ c: ['#4a6a34', '#5f7a3a', '#3c5a30', '#77803e'][i % 4], r: 0.65 }).sheet(rows);
  }
};

const figure = (pose: number) => [
    lump([0, 1.72, 0], 0.095, 0, { k: 0.03 }),
    lump([0, 1.65, -0.025], 0.07, 0, { k: 0.03 }),
    limb([0, 1.5, 0], [0, 1.62, 0], 0.045, 0.042),
    limb([0.13, 1.42, 0], [-0.13, 1.42, 0], 0.075, 0.075, 1),
    limb([0, 1.36, -0.01], [0, 1.12, 0], 0.13, 0.105, 1, { k: 0.08 }),
    limb([0, 1.12, 0], [0, 0.95, 0], 0.11, 0.14, 1, { k: 0.06 }),
    limb([0.085, 0.93, 0], [0.095, 0.5, -0.015], 0.095, 0.062, 2, { pair: true }),
    limb([0.095, 0.5, -0.015], [0.1, 0.12, 0.02], 0.062, 0.042, 2, { pair: true }),
    limb([0.1, 0.07, 0.02], [0.105, 0.045, -0.09], 0.045, 0.035, 3, { pair: true, k: 0.02 }),
    ...(pose === 0
      ? [limb([0.19, 1.41, 0], [0.27, 1.16, 0.03], 0.058, 0.042, 1, { pair: true, k: 0.03 }), limb([0.27, 1.16, 0.03], [0.24, 0.92, -0.08], 0.038, 0.03, 0, { pair: true, k: 0.015 })]
      : [
          limb([0.19, 1.41, 0], [0.3, 1.18, 0.05], 0.058, 0.042, 1, { k: 0.03 }),
          limb([0.3, 1.18, 0.05], [0.27, 1.12, -0.2], 0.038, 0.03, 0, { k: 0.015 }),
          limb([-0.19, 1.41, 0], [-0.36, 1.26, -0.04], 0.058, 0.042, 1, { k: 0.03 }),
          limb([-0.36, 1.26, -0.04], [-0.42, 1.5, -0.12], 0.038, 0.03, 0, { k: 0.015 }),
        ]),
];
const POSES = [figure(0), figure(1)];
const mannequinBlob = (pose: number, skin: string, top: string, legs: string): Blob => ({
  limbs: POSES[pose],
  palette: [{ c: skin, r: 0.4 }, { c: top, r: 0.9 }, { c: legs, r: 0.9 }, { c: '#3a2c28', r: 0.5 }],
});
const figures = new Map<string, ReturnType<typeof blobPool>>();

/** A shop dummy on a round base: `color` its top, `variant` pose and extras (skirt, hat, bag). */
const mannequin: PropBuilder = (k, p) => {
  const v = p.variant ?? 0;
  if (k.level < 0) {
    k.look({ c: ['#2f3648', '#6a5a48', '#3a3a3e'][v % 3], r: 0.9 }).lathe([[0.1, 0], [0.15, 0.9]], 5).look({ c: p.color ?? '#8a8478', r: 0.9 }).lathe([[0.17, 0.88], [0.12, 1.12], [0.22, 1.42], [0.05, 1.5]], 6);
    k.look({ c: CREAM, r: 0.5 }).ball(0.1, 0.13, 0.1, 0, 1.69, 0, 6, 4);
    return;
  }
  const top = p.color ?? '#a8406a';
  const legs = ['#2f3648', '#6a5a48', '#3a3a3e'][v % 3];
  const cell = k.by(0.14, 0.1, 0.066, 0.05);
  const key = `${v % 2}|${top}|${legs}|${cell}`;
  if (!figures.has(key)) figures.set(key, blobPool(mannequinBlob(v % 2, CREAM, top, legs), cell));
  k.look({ c: '#5a5c60', m: 0.7, r: 0.35 }).lathe([[0.24, 0], [0.24, 0.015], [0.2, 0.025], [0, 0.03]], 16);
  k.at(0, 0.025, 0, () => k.stamp(figures.get(key)!));
  if (v % 3 !== 1) k.look({ c: top, r: 0.9 }).lathe([[0, 0.8], [0.19, 0.79], [0.215, 0.77], [0.215, 0.77], [0.212, 0.86], [0.192, 0.97], [0.13, 1.16]], 20);
  if (v % 3 === 1) k.look({ c: top, r: 0.9 }).lathe([[0, 0.62], [0.26, 0.58], [0.31, 0.55], [0.31, 0.55], [0.3, 0.6], [0.235, 0.85], [0.13, 1.14]], 20);
  if (v % 3 === 2) hat(k, 0, 1.77, 0, '#4a3428', 0.95);
  k.fine(() => {
    k.look({ c: '#c8a24a', m: 0.6, r: 0.4 }).ring(0.115, 0.012, 0, 1.03, 0, 14, 4);
    if (v % 2 === 0) bag(k, 0.27, 0.72, -0.08, '#7a4a2a');
  });
};

/** A garment hanging from a rail: shoulders, sides and a wavy hem, thin along x. */
function garment(k: Kit, x: number, y: number, c: string, len: number, seed: number) {
  k.at(x, y, 0, () => {
    k.look({ c: '#b8b4a8', r: 0.4, m: 0.5 }).tube([[0, 0.0, 0], [0, -0.06, 0]], 0.005, 3);
    const o: P2[] = [[-0.05, -0.06], [-0.2, -0.12], [-0.23, -0.3], [-0.18, -0.32], [-0.19, -len], [-0.07, -len - 0.02], [0.06, -len + 0.01], [0.19, -len], [0.18, -0.32], [0.23, -0.3], [0.2, -0.12], [0.05, -0.06]];
    k.look({ c, r: 0.95 }).at(0, 0, 0, () => k.extrude(o, -0.022, 0.022, true, [0, -0.3]), 0, PI / 2 + (pick(seed) - 0.5) * 0.35);
  });
}
/** A clothes rail on wheels, `size` [length, height]; garments hang along x. */
const rail: PropBuilder = (k, p) => {
  const [w, h] = p.size ?? [4, 1.55];
  if (k.level < 0) {
    for (const s of [0, PI]) k.at(0, 0, 0, () => k.look({ c: '#ffffff', r: 0.95, uv: tile('row-clothes') }).panel(w - 0.2, h - 0.35, 0, h / 2 + 0.17, -0.16), 0, s);
    k.look({ c: STEEL, m: 0.8, r: 0.35 }).box(w, 0.04, 0.04, 0, h, 0, 0).box(0.04, h, 0.04, -w / 2, h / 2, 0, 0).box(0.04, h, 0.04, w / 2, h / 2, 0, 0);
    return;
  }
  k.look({ c: STEEL, m: 0.85, r: 0.3 });
  const xs = w > 2.6 ? [-w / 2 + 0.05, 0, w / 2 - 0.05] : [-w / 2 + 0.05, w / 2 - 0.05];
  k.tube([[-w / 2 + 0.03, h, 0], [w / 2 - 0.03, h, 0]], 0.02, 6);
  for (const x of xs) k.tube([[x, h, 0], [x, 0.12, 0]], 0.018, 6).tube([[x, 0.09, -0.24], [x, 0.12, 0], [x, 0.09, 0.24]], 0.018, 5);
  k.look({ c: INK, r: 0.6 });
  for (const x of xs) for (const s of [-1, 1]) k.ball(0.035, 0.035, 0.035, x, 0.036, s * 0.24, 6);
  const step = k.by(0.8, 0.4, 0.2, 0.125);
  const n = Math.floor((w - 0.3) / step);
  const v = p.variant ?? 0;
  for (let i = 0; i < n; i++) if (pick(i, v + 3) > 0.12) garment(k, -w / 2 + 0.15 + i * step, h - 0.01, oneOf([...GOODS, '#3a4250', '#d8cfb8', '#5a4a6a'], Math.floor(i / 3), v), 0.85 + 0.42 * pick(Math.floor(i / 4), v), i + v);
};

/** A changing booth, 2.2 wide x 2.3 x 2.2 deep: panelled sides and a curtain on rings across the front. */
const booth: PropBuilder = (k, p) => {
  const c = p.color ?? '#a83e62';
  k.look({ c: '#5a4636', r: 0.7 }).block(0.1, 2.3, 2.2, -1.1, 0, 0, 0.02);
  if (p.variant) k.block(0.1, 2.3, 2.2, 1.1, 0, 0, 0.02);
  k.look({ c: BRASS, m: 0.8, r: 0.35 }).tube([[-1.1, 2.2, -1.03], [1.1, 2.2, -1.03]], 0.02, 6);
  // The curtain: soft folds, drawn a little open.
  const cols = k.level === 2 ? 34 : k.level === 1 ? 24 : 14;
  const rows: P3[][] = [];
  for (let j = 0; j <= 4; j++) {
    const y = 0.12 + (2.05 * j) / 4;
    rows.push(Array.from({ length: cols + 1 }, (_, i): P3 => [-1.02 + (1.86 * i) / cols, y, -1.03 + Math.sin(i * 1.15) * (0.055 - j * 0.006)]));
  }
  k.look({ c, r: 0.9 }).sheet(rows);
  k.fine(() => {
    for (let i = 0; i < 9; i++) k.look({ c: BRASS, m: 0.8, r: 0.35 }).at(-1.0 + i * 0.22, 2.19, -1.03, () => k.ring(0.032, 0.006, 0, 0, 0, 8, 3), 0, 0, PI / 2);
  });
  k.look({ c: '#ffe0b0', e: 1.2 }).ball(0.07, 0.07, 0.07, 0, 2.42, -1.0, 8);
  k.look({ c: BRASS, m: 0.8, r: 0.35 }).tube([[0, 2.2, -1.03], [0, 2.36, -1.0]], 0.012, 4);
};

// ---------------------------------------------------------------------------------------------
// Shop by shop
// ---------------------------------------------------------------------------------------------

/** A fish tank `size` w x (stand, water) x d: gravel, weed, fish, a hood lamp. */
const tank: PropBuilder = (k, p) => {
  const [w, stand, d] = p.size!;
  const water = p.variant === 1 ? 1.2 : 0.75;
  k.look({ c: p.color ?? '#2f3f52', r: 0.55 }).block(w, stand, d, 0, 0, 0, 0.02);
  const n = Math.round(w / 0.95);
  for (let i = 0; i < n; i++) {
    k.look({ c: '#3c4f64', r: 0.5 }).box(w / n - 0.06, stand - 0.16, 0.02, -w / 2 + ((i + 0.5) * w) / n, stand / 2, -d / 2 - 0.006, 0.01);
    k.look({ c: STEEL, m: 0.8, r: 0.3 }).ball(0.018, 0.018, 0.018, -w / 2 + ((i + 0.85) * w) / n - 0.02, stand / 2 + 0.05, -d / 2 - 0.02, 6);
  }
  k.look({ c: '#1c1e22', r: 0.4 }).block(w + 0.02, 0.05, d + 0.02, 0, stand, 0, 0.01).block(w + 0.02, 0.09, d + 0.02, 0, stand + water, 0, 0.02);
  k.look({ c: '#bff0ff', e: 3.04 }).box(w - 0.2, 0.012, d * 0.5, 0, stand + water - 0.008, 0, 0);
  k.look({ c: '#1f6a86', r: 0.8, e: 0.55 }).block(w - 0.04, water - 0.06, 0.02, 0, stand + 0.05, d / 2 - 0.03, 0);
  k.look({ c: '#58c0d8', r: 0.04, a: 0.2, e: 0.12 }).block(w - 0.02, water - 0.04, d - 0.03, 0, stand + 0.04, 0, 0);
  k.look({ c: '#c0a878', r: 0.95, e: 0.18 }).block(w - 0.06, 0.07, d - 0.08, 0, stand + 0.05, 0, 0.02);
  const m = Math.round(w * k.by(0, 2.4, 2.4, 2.4));
  for (let i = 0; i < m; i++) {
    const x = -w / 2 + 0.15 + pick(i, 4) * (w - 0.3);
    if (i % 3 === 0) k.look({ c: ['#c85a4a', '#7a6a8a', '#d8a04a'][i % 9 / 3 | 0], r: 0.9, e: 0.15 }).ball(0.1, 0.07, 0.09, x, stand + 0.13, 0.1, 7);
    else {
      const top = water * (0.35 + 0.4 * pick(i, 5));
      k.look({ c: i % 2 ? '#3f9a4a' : '#7ab04a', r: 0.7, e: 0.2 }).tube([0, 0.33, 0.66, 1].map((t): P3 => [x + Math.sin(t * 5 + i) * 0.035, stand + 0.1 + top * t, 0.14 * (i % 2 ? 1 : -0.4)]), (t) => 0.018 * (1.05 - t), 4);
    }
  }
  for (let i = 0; i < Math.round(w * k.by(0.8, 1.7, 1.7, 1.7)); i++) {
    const c = ['#ff8a2a', '#ffd23a', '#ff5a6a', '#8af0e0'][i % 4];
    k.at(-w / 2 + 0.25 + pick(i, 8) * (w - 0.5), stand + 0.22 + pick(i, 9) * (water - 0.42), (pick(i, 10) - 0.5) * d * 0.5, () => {
      if (k.level < 0) {
        k.look({ c, r: 0.4, e: 0.7 }).panel(0.2, 0.08).at(0, 0, 0, () => k.panel(0.2, 0.08), 0, PI);
        return;
      }
      k.look({ c, r: 0.4, e: 0.7 }).ball(0.075, 0.042, 0.02, 0, 0, 0, 8, 5);
      k.extrude([[-0.06, 0], [-0.13, 0.045], [-0.11, 0], [-0.13, -0.045]], -0.004, 0.004);
      k.look({ c: '#111', r: 0.3 }).ball(0.008, 0.008, 0.024, 0.045, 0.01, 0, 5);
    }, 0, i % 2 ? PI : 0, 0, 1 + pick(i, 11) * 0.5);
  }
};

/** A tall bird cage on a stand with two budgies, radius 0.6 x 2.2. */
const cage: PropBuilder = (k) => {
  k.look({ c: BRASS, m: 0.75, r: 0.4 });
  k.lathe([[0.56, 0], [0.56, 0.06], [0.3, 0.1], [0.06, 0.16], [0.05, 0.7], [0.5, 0.78], [0.55, 0.84], [0.55, 0.9]], 18);
  const n = k.level === 2 ? 22 : 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2;
    k.tube([[0.52, 0.88], [0.52, 1.6], [0.44, 1.86], [0.24, 2.04], [0.03, 2.1]].map(([r, y]): P3 => [Math.cos(a) * r, y, Math.sin(a) * r]), 0.008, 3);
  }
  k.ring(0.52, 0.014, 0, 1.25, 0, 20, 4).ring(0.52, 0.014, 0, 1.6, 0, 20, 4).ball(0.05, 0.05, 0.05, 0, 2.13, 0, 8).at(0, 2.24, 0, () => k.ring(0.06, 0.01, 0, 0, 0, 10, 4), PI / 2);
  k.look({ c: WOOD, r: 0.8 }).tube([[-0.5, 1.3, 0], [0.5, 1.3, 0]], 0.014, 5);
  for (const [x, c] of [[-0.13, '#5fb04a'], [0.12, '#4a90c8']] as const) {
    k.look({ c, r: 0.7 }).ball(0.05, 0.085, 0.055, x, 1.39, 0, 8).look({ c: '#f0e070', r: 0.7 }).ball(0.038, 0.038, 0.04, x, 1.48, -0.015, 8);
    k.look({ c: '#d8a03a', r: 0.5 }).ball(0.01, 0.013, 0.02, x, 1.47, -0.055, 5).look({ c, r: 0.7 }).tube([[x, 1.34, 0.03], [x, 1.18, 0.09]], (t) => 0.018 * (1.2 - t), 4);
  }
};

/** Tubs of ice cream behind a curved glass, w long, for a counter top. */
const tubs: PropBuilder = (k, p) => {
  const w = p.size![0];
  const n = Math.round(w / 0.62);
  k.look({ c: STEEL, m: 0.8, r: 0.35 }).block(w, 0.06, 0.62, 0, 0, 0.02, 0.01);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    const c = ['#e88aae', '#9ad8b8', '#f0e0b8', '#6b4330', '#d8a04a', '#b89ad8'][i % 6];
    k.look({ c, r: 0.6 }).ball(w / n / 2 - 0.05, 0.075, 0.24, x, 0.07, 0.02, 11, 6);
    k.fine(() => {
      for (let q = 0; q < 4; q++) k.ball(0.075, 0.055, 0.075, x + (pick(i, q) - 0.5) * 0.3, 0.125, 0.02 + (pick(q, i) - 0.5) * 0.3, 7);
      k.look({ c: STEEL, m: 0.8, r: 0.3 }).tube([[x + 0.1, 0.12, 0.1], [x + 0.14, 0.26, 0.26]], 0.01, 4);
    });
  }
  const curve: P2[] = [[-0.36, 0], [-0.38, 0.18], [-0.3, 0.34], [-0.12, 0.42]];
  k.look({ c: '#d0e4ea', r: 0.04, a: 0.17 }).sheet(curve.map(([z, y]) => [w / 2, -w / 2].map((x): P3 => [x, y, z])), false);
  k.look({ c: STEEL, m: 0.85, r: 0.3 }).tube([[-w / 2, 0.42, -0.12], [w / 2, 0.42, -0.12]], 0.014, 5);
  for (const s of [-1, 1]) k.tube(curve.map(([z, y]): P3 => [(s * w) / 2, y, z]), 0.012, 4);
};

/** The giant ice cream: a waffle cone in a stand with stacked scoops, 3.6 m tall. */
const giantCone: PropBuilder = (k) => {
  k.look({ c: '#5a5c60', m: 0.7, r: 0.4 }).lathe([[0.62, 0], [0.62, 0.05], [0.2, 0.1], [0.14, 0.2]], 16);
  k.look({ c: '#c08a48', r: 0.8 }).lathe([[0.12, 0.08], [0.72, 2.05], [0.76, 2.05], [0.78, 2.2], [0.7, 2.24]], 20);
  // Waffle ridges winding both ways.
  k.look({ c: '#a06c34', r: 0.8 });
  for (let i = 0; i < 8; i++)
    for (const d of [1, -1])
      k.tube(Array.from({ length: 7 }, (_, j): P3 => {
        const t = j / 6;
        const a = (i / 8) * PI * 2 + d * t * 1.5;
        const r = 0.14 + 0.585 * t;
        return [Math.cos(a) * r, 0.1 + 1.93 * t, Math.sin(a) * r];
      }), 0.018, 3);
  const scoop = (r: number, y: number, c: string) => {
    k.look({ c, r: 0.55 }).ball(r, r * 0.92, r, 0, y, 0, 18);
    for (let i = 0; i < 9; i++) k.ball(r * 0.24, r * 0.17, r * 0.24, Math.cos(i * 0.7) * r * 0.86, y - r * 0.42 - pick(i, 2) * 0.05, Math.sin(i * 0.7) * r * 0.86, 7);
  };
  scoop(0.8, 2.55, '#d87a9e');
  scoop(0.6, 3.25, '#8fcdb0');
  k.look({ c: '#b82a34', r: 0.2 }).ball(0.17, 0.17, 0.17, 0.05, 3.92, 0, 12).look({ c: '#4a6a2a', r: 0.6 }).tube([[0.05, 4.05, 0], [0.12, 4.2, 0.03], [0.24, 4.28, 0.05]], 0.015, 4);
  k.fine(() => {
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4;
      const t = 0.25 + 0.9 * pick(i, 6);
      k.look({ c: oneOf(['#ffd23a', '#e8483c', '#4aa0e0', '#fff'], i), r: 0.4 }).at(Math.cos(a) * Math.sin(t) * 0.605, 3.25 + Math.cos(t) * 0.56, Math.sin(a) * Math.sin(t) * 0.605, () => k.box(0.075, 0.02, 0.02, 0, 0, 0, 0), a, i, t);
    }
  });
};

/** A lollipop on a stick, 2.4 m tall, with a swirl both sides. */
const lolly: PropBuilder = (k, p) => {
  const c = p.color ?? '#d8568a';
  k.look({ c: '#e0d8c8', r: 0.5 }).cyl(0.045, 0.045, 1.85, 0, 0, 0, 8);
  k.look({ c: '#4a3a40', r: 0.6 }).lathe([[0.3, 0], [0.3, 0.05], [0.07, 0.1], [0.05, 0.12]], 14);
  k.at(0, 2.35, 0, () => {
    k.look({ c, r: 0.2 }).at(0, 0, -0.09, () => k.lathe([[0, 0], [0.42, 0], [0.52, 0.03], [0.55, 0.09], [0.52, 0.15], [0.42, 0.18], [0, 0.18]], 26), PI / 2);
    k.look({ c: '#f0e4e0', r: 0.2 });
    for (const s of [-1, 1]) k.tube(Array.from({ length: 34 }, (_, i) => i).filter((i) => i % k.by(5, 2, 1, 1) === 0).map((i): P3 => [Math.cos(i * 0.42) * (0.03 + i * 0.0142), Math.sin(i * 0.42) * (0.03 + i * 0.0142), s * (0.088 - (i > 28 ? (i - 28) * 0.004 : 0))]), 0.028, 5);
  });
  k.look({ c: '#4f9a98', r: 0.6 });
  for (const s of [-1, 1]) k.at(0, 1.72, -0.06, () => k.ball(0.13, 0.06, 0.03, s * 0.13, 0.02, 0, 8), 0, 0, s * 0.35);
};

/** Pick-and-mix: a wooden bin with a sloping clear lid, heaped with sweets; 1.4 x 1.1 x 1.0. */
const sweets: PropBuilder = (k, p) => {
  const c = p.color ?? '#b84a78';
  const v = p.variant ?? 0;
  side(k, () => k.look({ c, r: 0.5 }).extrude([[-0.5, 0], [0.5, 0], [0.5, 0.72], [-0.5, 1.02]], -0.7, 0.7));
  k.look({ c: '#1c1816', r: 0.7 }).block(1.36, 0.08, 1.03, 0, 0, 0, 0);
  k.look({ c: '#e8dcc0', r: 0.6 });
  for (let i = 0; i < 5; i++) k.box(0.12, 0.6, 0.012, -0.56 + i * 0.28, 0.38, -0.504, 0.003);
  k.at(0, 0.87, 0, () => {
    k.look({ c: '#2a2020', r: 0.8 }).box(1.3, 0.02, 0.96, 0, 0.006, 0, 0);
    for (let q = 0; q < 2; q++) {
      const x = q ? 0.33 : -0.33;
      const col = GOODS[(v * 2 + q * 3) % GOODS.length];
      k.look({ c: col, r: 0.35 }).ball(0.3, 0.1, 0.4, x, 0.0, 0, 11, 6);
      k.fine(() => {
        for (let i = 0; i < 16; i++) k.look({ c: i % 3 ? col : oneOf(GOODS, i, v), r: 0.3 }).ball(0.045, 0.04, 0.045, x + (pick(i, v) - 0.5) * 0.44, 0.09 + 0.03 * pick(i, 3) - Math.abs(pick(i, v) - 0.5) * 0.08, (pick(i, v + 5) - 0.5) * 0.66, 6, 4);
      });
    }
    k.look({ c: BRASS, m: 0.7, r: 0.4 }).box(0.02, 0.17, 0.96, 0, 0.09, 0, 0).tube([[-0.66, 0.17, -0.47], [0.66, 0.17, -0.47], [0.66, 0.17, 0.47], [-0.66, 0.17, 0.47]], 0.013, 4, true);
    k.look({ c: '#d8e8ee', r: 0.04, a: 0.14 }).box(1.3, 0.16, 0.94, 0, 0.09, 0, 0);
  }, -0.29);
};

/** A ball-gum machine on a pedestal: glass globe r 0.6 at 1.5 m. */
const gumball: PropBuilder = (k) => {
  k.look({ c: '#b02a30', r: 0.3 }).lathe([[0.4, 0], [0.4, 0.08], [0.16, 0.16], [0.13, 0.55], [0.32, 0.72], [0.4, 0.78], [0.4, 0.96], [0.4, 0.96], [0.34, 1.0]], 18);
  k.look({ c: STEEL, m: 0.85, r: 0.25 }).box(0.24, 0.26, 0.04, 0, 0.82, -0.39, 0.02).at(0, 0.86, -0.43, () => k.cyl(0.05, 0.05, 0.03, 0, 0, 0, 10), PI / 2).box(0.14, 0.03, 0.03, 0, 0.86, -0.46, 0.008);
  k.look({ c: '#b02a30', r: 0.3 }).lathe([[0.3, 2.0], [0.32, 2.04], [0.2, 2.14], [0.05, 2.18], [0.05, 2.2], [0, 2.26]], 16);
  const n = k.level === 2 ? 74 : k.level === 1 ? 44 : 22;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const t = i / n;
    const y = 1.03 + 0.62 * t;
    const r = Math.sqrt(Math.max(0, 0.51 ** 2 - (y - 1.5) ** 2)) * (t > 0.85 ? Math.sqrt(pick(i, 1)) : 1);
    k.look({ c: ['#e8483c', '#ffd23a', '#4aa0e0', '#6ab85a', '#f0f0e8', '#d86aa8'][i % 6], r: 0.25 }).ball(0.07, 0.07, 0.07, Math.cos(a) * r, y, Math.sin(a) * r, 7, 5);
  }
  k.look({ c: '#d8ecf4', r: 0.03, a: 0.16 }).ball(0.6, 0.55, 0.6, 0, 1.5, 0, 20);
};

/** A deep beanbag seat. */
const beanbag: PropBuilder = (k, p) => {
  const c = p.color ?? '#3a6a9a';
  const key = `bean|${c}|${k.level}`;
  if (!figures.has(key))
    figures.set(key, blobPool({ limbs: [lump([0, 0.2, -0.05], 0.3, 0, { k: 0.2 }), limb([-0.18, 0.18, -0.12], [0.18, 0.18, -0.12], 0.24, 0.24, 0, { k: 0.2 }), limb([-0.14, 0.4, 0.2], [0.14, 0.4, 0.2], 0.22, 0.22, 0, { k: 0.2 })], palette: [{ c, r: 0.95 }] }, k.by(0.17, 0.11, 0.07, 0.07)));
  k.at(0, 0.035, 0, () => k.stamp(figures.get(key)!));
};

/** The reading table: turned legs, a lamp and open books; `size` w x h x d. */
const readingTable: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  k.look({ c: WOOD, r: 0.5 }).block(w, 0.06, d, 0, h - 0.06, 0, 0.025).block(w - 0.2, 0.12, d - 0.2, 0, h - 0.18, 0, 0.01);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.lathe([[0.035, 0], [0.05, 0.05], [0.03, 0.12], [0.045, 0.3], [0.03, 0.46], [0.055, 0.52], [0.055, h - 0.1]], 10, sx * (w / 2 - 0.13), 0, sz * (d / 2 - 0.13));
  k.look({ c: BRASS, m: 0.8, r: 0.35 }).lathe([[0.1, 0], [0.1, 0.02], [0.015, 0.05], [0.015, 0.3]], 10, 0, h, 0.1);
  k.look({ c: '#3f8a5a', r: 0.3, e: 0.55 }).at(0, h + 0.36, 0.1, () => k.lathe([[0.16, -0.05], [0.1, 0.05], [0.02, 0.07]], 14));
  k.look({ c: '#fff0c8', e: 3.04 }).ball(0.035, 0.035, 0.035, 0, h + 0.32, 0.1, 7);
  k.fine(() => {
    for (const [x, z, r] of [[-0.7, -0.15, 0.3], [0.65, -0.2, -0.25], [0.5, 0.35, 2.8]] as const)
      k.at(x, h + 0.006, z, () => {
        k.look({ c: '#e8dfc8', r: 0.9 }).sheet([-0.13, 0.13].map((zz) => [0.19, 0.11, 0, -0.11, -0.19].map((xx, i): P3 => [xx, [0.012, 0.03, 0.008, 0.03, 0.012][i], zz])), false);
        k.look({ c: oneOf(GOODS, x * 9), r: 0.7 }).box(0.4, 0.008, 0.28, 0, 0.004, 0, 0);
      }, 0, r);
    for (let i = 0; i < 4; i++) k.look({ c: GOODS[i * 2], r: 0.75 }).at(-0.25, h + 0.02 + i * 0.038, 0.34, () => k.box(0.25, 0.034, 0.18, 0, 0, 0, 0.004), 0, i * 0.3);
  });
};

/** Big twisted pretzel sign piece, standing up, about 1 m tall (`size[0]` scales). */
const pretzel: PropBuilder = (k, p) => {
  const s = p.size?.[0] ?? 1;
  // One rope: from one end over the crossing, round a lobe, along the bottom, round the other lobe and back over.
  const half: P3[] = [[0, 0.02, 0], [0.24, 0.06, 0], [0.44, 0.26, 0], [0.5, 0.52, 0], [0.4, 0.78, 0], [0.22, 0.82, 0], [0.09, 0.66, 0.02], [0, 0.48, 0.05], [-0.1, 0.32, 0.03], [-0.24, 0.1, -0.05]];
  const knots = [...half.slice(1).reverse(), ...half.map(([x, y, z]): P3 => [-x, y, -z])].map(([x, y, z]) => new Vector3(x * s, y * s, z * s));
  const path = new CatmullRomCurve3(knots).getPoints(k.level === 2 ? 56 : 34).map((v): P3 => [v.x, v.y, v.z]);
  k.look({ c: '#9a5a26', r: 0.4 }).tube(path, (t) => (0.062 + 0.02 * Math.sin(t * PI)) * s, 9);
  k.fine(() => {
    for (let i = 0; i < 24; i++) {
      const q = path[3 + ((i * 7) % (path.length - 6))];
      k.look({ c: '#f0ece0', r: 0.5 }).box(0.03 * s, 0.03 * s, 0.03 * s, q[0] + (pick(i) - 0.5) * 0.08 * s, q[1] + (pick(i, 1) - 0.5) * 0.08 * s, q[2] - 0.072 * s, 0.006);
    }
  });
};

const TEDDY: Blob = {
  limbs: [
    lump([0, 1.2, 0], 1.08, 0, { k: 0.3 }),
    lump([0, 1.12, -0.42], 0.76, 1, { k: 0.08 }),
    lump([0, 2.95, -0.02], 0.8, 0, { k: 0.15 }),
    lump([0, 2.76, -0.62], 0.34, 1, { k: 0.1 }),
    lump([0.6, 3.58, 0], 0.29, 0, { pair: true, k: 0.08 }),
    lump([0.6, 3.58, -0.14], 0.19, 1, { pair: true, k: 0.03 }),
    limb([0.85, 2.0, -0.1], [1.2, 1.25, -0.6], 0.36, 0.33, 0, { pair: true, k: 0.12 }),
    limb([0.62, 0.5, -0.35], [0.85, 0.46, -1.15], 0.46, 0.44, 0, { pair: true, k: 0.12 }),
    lump([0.87, 0.48, -1.42], 0.25, 1, { pair: true, k: 0.03 }),
  ],
  palette: [{ c: '#8f5c38', r: 0.98 }, { c: '#c49a70', r: 0.98 }],
};
/** The toy shop's giant sitting teddy, 3.9 m tall, with a ribbon. */
const teddy: PropBuilder = (k) => {
  const cell = k.by(0.34, 0.2, 0.15, 0.115);
  const key = `teddy|${cell}`;
  if (!figures.has(key)) figures.set(key, blobPool(TEDDY, cell));
  k.stamp(figures.get(key)!);
  // A friendly face: button eyes, a leather nose and a stitched smile.
  eyes(k, TEDDY.limbs, [0.31, 3.2, -3], [0.27, 3.13, 0], 0.1);
  nose(k, TEDDY.limbs, [0, 2.95, -3], [0, 2.9, 0], 0.12);
  const stitch = (p: P3[]) => k.look({ c: '#2a1a14', r: 0.6 }).tube(p.map(([x, y]) => onSkin(TEDDY.limbs, [x, y, -3], [x * 0.8, y, 0]).at), 0.017, 5);
  k.part(() => {
    stitch([[0, 2.84, 0], [0, 2.78, 0], [0, 2.72, 0]]);
    stitch(arc(0, 2.79, 0.19, PI * 1.12, PI * 1.88, 8, 0.1).map(([x, y]): P3 => [x, y, 0]));
  });
  k.look({ c: '#a8303a', r: 0.6 }).at(0, 2.2, -0.02, () => k.ring(0.66, 0.1, 0, 0, 0, 22, 7), -0.12);
  for (const s of [-1, 1]) {
    k.at(s * 0.26, 2.12, -0.8, () => k.ball(0.27, 0.19, 0.08, 0, 0, 0, 10, 6), 0, 0, s * 0.25);
    k.at(s * 0.14, 1.88, -0.82, () => k.box(0.15, 0.42, 0.04, 0, 0, 0, 0.02), 0, 0, s * 0.25);
  }
  k.ball(0.1, 0.12, 0.1, 0, 2.12, -0.84, 8);
};

/** A tin rocket, 3.1 m tall, r 0.45. */
const rocket: PropBuilder = (k) => {
  k.look({ c: '#d8d0c0', r: 0.35 }).lathe([[0.2, 0.18], [0.34, 0.3], [0.44, 0.9], [0.45, 1.5], [0.42, 2.1], [0.36, 2.35]], 20);
  k.look({ c: '#b8342e', r: 0.3 }).lathe([[0.36, 2.35], [0.26, 2.72], [0.1, 3.0], [0.02, 3.1], [0, 3.1]], 20).lathe([[0.442, 1.0], [0.462, 1.02], [0.462, 1.14], [0.442, 1.16]], 20);
  k.look({ c: '#4a4c52', r: 0.4, m: 0.6 }).lathe([[0.28, 0], [0.18, 0.2]], 14);
  for (let i = 0; i < 4; i++) k.look({ c: '#2f6a9a', r: 0.35 }).at(0, 0, 0, () => k.extrude([[0.36, 0.42], [0.62, 0.02], [0.76, 0.0], [0.72, 0.42], [0.42, 1.0]], -0.03, 0.03, true), 0, PI / 4 + (i * PI) / 2);
  k.at(0, 1.75, -0.43, () => {
    k.look({ c: BRASS, m: 0.8, r: 0.3 }).ring(0.16, 0.03, 0, 0, 0, 16, 6);
    k.look({ c: '#8ad8f0', r: 0.1, e: 0.6 }).lathe([[0, 0.03], [0.1, 0.02], [0.15, 0]], 14);
  }, -PI / 2);
};

/** A wooden train with its truck, along x: engine at x 0 (1.6 long), truck at 1.9. */
const train: PropBuilder = (k) => {
  const wheel = (x: number, z: number, r: number) => {
    k.look({ c: '#b8342e', r: 0.4 }).at(x, r, z, () => k.lathe([[0, -0.03], [r, -0.03], [r, 0.03], [r * 0.7, 0.045], [0, 0.03]], 16), PI / 2);
    k.look({ c: BRASS, m: 0.6, r: 0.4 }).ball(0.04, 0.04, 0.06, x, r, z + Math.sign(z) * 0.03, 7);
  };
  k.look({ c: '#2f7a52', r: 0.4 }).block(1.6, 0.16, 0.66, 0, 0.2, 0, 0.03);
  k.at(-0.3, 0.63, 0, () => k.lathe([[0, -0.5], [0.24, -0.5], [0.29, -0.44], [0.29, 0.4], [0.29, 0.4]], 18), 0, 0, PI / 2);
  k.look({ c: BRASS, m: 0.7, r: 0.35 });
  for (const x of [-0.62, -0.3, 0.0]) k.at(x, 0.63, 0, () => k.ring(0.293, 0.013, 0, 0, 0, 18, 4), 0, 0, PI / 2);
  k.look({ c: '#2f7a52', r: 0.4 }).block(0.52, 1.0, 0.72, 0.54, 0.36, 0, 0.03);
  k.look({ c: '#17201c', r: 0.3 });
  for (const s of [-1, 1]) k.box(0.3, 0.32, 0.01, 0.54, 1.08, s * 0.362, 0.004);
  k.look({ c: '#b8342e', r: 0.4 }).box(0.66, 0.07, 0.84, 0.54, 1.4, 0, 0.03);
  k.look({ c: '#22242a', r: 0.4 }).lathe([[0.07, 0], [0.06, 0.2], [0.12, 0.34], [0.12, 0.38], [0.08, 0.38]], 12, -0.55, 0.9, 0);
  k.look({ c: BRASS, m: 0.75, r: 0.3 }).lathe([[0.1, 0], [0.1, 0.06], [0.05, 0.13], [0, 0.14]], 12, -0.12, 0.9, 0);
  for (const s of [-1, 1]) for (const [x, r] of [[-0.55, 0.17], [-0.12, 0.17], [0.5, 0.23]] as const) wheel(x, s * 0.36, r);
  // The truck, loaded with blocks.
  k.at(1.9, 0, 0, () => {
    k.look({ c: '#c8982e', r: 0.45 }).block(1.36, 0.1, 0.7, 0, 0.2, 0, 0.02);
    for (const s of [-1, 1]) k.block(1.36, 0.36, 0.05, 0, 0.3, s * 0.33, 0.012).block(0.05, 0.36, 0.62, s * 0.655, 0.3, 0, 0.012);
    for (let i = 0; i < 4; i++) k.look({ c: GOODS[(i * 3) % 8], r: 0.5 }).at(-0.44 + i * 0.3, 0.54, (i % 2) * 0.12 - 0.06, () => k.box(0.26, 0.26, 0.26, 0, 0, 0, 0.02), 0, i * 0.5);
    for (const s of [-1, 1]) for (const x of [-0.42, 0.42]) wheel(x, s * 0.36, 0.17);
  });
};

/** A 1 m alphabet block with raised frames (letters come from the shop's emblem tile). */
const toyBlock: PropBuilder = (k, p) => {
  const c = p.color ?? '#b8453c';
  k.look({ c: '#c8a878', r: 0.7 }).block(0.96, 0.96, 0.96, 0, 0.02, 0, 0.06);
  k.look({ c, r: 0.5 });
  for (let i = 0; i < 4; i++) k.at(0, 0.5, 0, () => k.tube([[-0.38, -0.38, -0.48], [0.38, -0.38, -0.48], [0.38, 0.38, -0.48], [-0.38, 0.38, -0.48]], 0.045, 5, true), 0, (i * PI) / 2);
  const v = p.variant ?? 0;
  for (let i = 0; i < 4; i++)
    k.at(0, 0.5, 0, () => k.at(0, 0, -0.49, () => {
      if ((i + v) % 3 === 0) k.ball(0.22, 0.22, 0.03, 0, 0, 0, 14, 6);
      else if ((i + v) % 3 === 1) k.extrude([[0, 0.27], [-0.25, -0.2], [0.25, -0.2]], -0.02, 0.02);
      else k.box(0.36, 0.36, 0.04, 0, 0, 0, 0.012);
    }), 0, (i * PI) / 2);
};

/** A big ball with seams (`style` 'hoop' a basketball, else a striped beach ball); `size[0]` its radius. */
const bigBall: PropBuilder = (k, p) => {
  const r = p.size![0];
  if (p.style === 'hoop') {
    k.look({ c: '#b8622a', r: 0.8 }).ball(r, r, r, 0, r, 0, 28);
    k.look({ c: '#241a16', r: 0.8 });
    for (const [rx, rz] of [[0, 0], [PI / 2, 0], [0, PI / 2]] as const) k.at(0, r, 0, () => k.ring(r * 0.998, 0.014, 0, 0, 0, 40, 4), rx, 0.4, rz);
    for (const s of [-1, 1]) k.at(0, r, 0, () => k.ring(r * 0.75, 0.014, 0, s * r * 0.655, 0, 32, 4), 0, 0.4, PI / 2);
  } else {
    const n = 6;
    for (let i = 0; i < n; i++) k.look({ c: ['#b8453c', '#e0d8c4', '#3c6a9c'][i % 3], r: 0.35 }).lathe(arc(0, 0, r, -PI / 2, PI / 2, 9).map(([a, b]): P2 => [Math.max(0, a), b]), 6, 0, r, 0, (PI * 2) / n, (i * PI * 2) / n);
  }
};

/** A running machine, 1.0 x 1.4 x 2.0. */
const treadmill: PropBuilder = (k) => {
  k.look({ c: '#2c2e34', r: 0.5 }).block(0.84, 0.2, 1.9, 0, 0.03, 0, 0.04);
  k.look({ c: '#15161a', r: 0.9 }).box(0.56, 0.02, 1.78, 0, 0.235, 0, 0);
  k.look({ c: '#8a8f96', m: 0.6, r: 0.4 });
  for (const s of [-1, 1]) {
    k.box(0.09, 0.03, 1.8, s * 0.36, 0.24, 0, 0.01);
    k.tube([[s * 0.4, 0.2, 0.72], [s * 0.4, 1.15, 0.86], [s * 0.38, 1.2, 0.7], [s * 0.38, 1.02, 0.2]], 0.032, 7);
  }
  k.look({ c: '#2c2e34', r: 0.4 }).at(0, 1.22, 0.8, () => k.box(0.8, 0.34, 0.07, 0, 0, 0, 0.03).look({ c: '#59f0a0', e: 0.8 }).box(0.34, 0.12, 0.01, 0, 0.04, -0.04, 0).look({ c: '#d8483c', e: 0.6 }).box(0.07, 0.05, 0.01, 0.26, 0.04, -0.04, 0), 0.5);
};

/** A hoop and backboard for a wall (centre of the board at the origin, facing -z). */
const wallHoop: PropBuilder = (k) => {
  k.look({ c: '#d8d4c8', r: 0.45 }).box(1.8, 1.1, 0.05, 0, 0, 0, 0.02);
  k.look({ c: '#b8342e', r: 0.5 }).tube(roundRect(0.6, 0.45, 0.01, 1, 0, -0.15).map(([x, y]): P3 => [x, y, -0.03]), 0.018, 4, true).tube(roundRect(1.74, 1.04, 0.03, 1).map(([x, y]): P3 => [x, y, -0.028]), 0.02, 4, true);
  k.look({ c: '#c85a22', r: 0.4, m: 0.4 }).ring(0.23, 0.017, 0, -0.34, -0.3, 18, 5).box(0.16, 0.12, 0.08, 0, -0.34, -0.05, 0.01);
  k.fine(() => {
    k.look({ c: '#dcd8cc', r: 0.8 });
    for (let i = 0; i < 12; i++) for (const d of [0.52, -0.52]) k.tube([[0.23, 0], [0.17, -0.2], [0.13, -0.42]].map(([r, y], j): P3 => [Math.cos((i / 12) * PI * 2 + j * d) * r, -0.34 + y, -0.3 + Math.sin((i / 12) * PI * 2 + j * d) * r]), 0.005, 3);
  });
};

/** A drum kit about 2 m wide on its own rug. */
const drums: PropBuilder = (k) => {
  const drum = (x: number, y: number, z: number, r: number, h: number, c: string, rx = 0) =>
    k.at(x, y, z, () => {
      k.look({ c, r: 0.3 }).cyl(r, r, h, 0, 0, 0, 20, false);
      k.look({ c: '#e4dece', r: 0.6 }).lathe([[r, h], [r * 0.95, h + 0.004], [0, h + 0.006]], 20).lathe([[0, 0], [r, 0]], 20);
      k.look({ c: STEEL, m: 0.9, r: 0.25 }).ring(r, 0.012, 0, 0.01, 0, 20, 4).ring(r, 0.012, 0, h - 0.01, 0, 20, 4);
    }, rx);
  const cymbal = (x: number, y: number, z: number, r: number, t = 0.15) => {
    k.look({ c: STEEL, m: 0.8, r: 0.35 }).tube([[x, 0, z], [x, y, z]], 0.012, 4);
    k.look({ c: '#c8a040', m: 0.85, r: 0.28 }).at(x, y, z, () => k.lathe([[r, -0.02], [r * 0.25, 0.015], [r * 0.15, 0.045], [0, 0.05]], 20).lathe([[0, 0.045], [r, -0.024]], 20), t);
  };
  k.look({ c: '#5a2a34', r: 0.95 }).lathe([[1.15, 0], [1.15, 0.012], [1.15, 0.012], [0, 0.012]], 24);
  drum(0, 0.32, -0.42, 0.31, 0.4, '#a8322e', PI / 2);
  k.look({ c: '#fff', r: 0.6, uv: tile('icon-record') }).at(0, 0.32, -0.432, () => k.panel(0.34, 0.34));
  drum(-0.24, 0.68, -0.18, 0.16, 0.2, '#a8322e', -0.3);
  drum(0.24, 0.68, -0.18, 0.18, 0.22, '#a8322e', -0.3);
  drum(0.62, 0.12, 0.2, 0.23, 0.42, '#a8322e');
  drum(-0.56, 0.46, 0.18, 0.18, 0.14, STEEL);
  k.look({ c: STEEL, m: 0.8, r: 0.35 });
  for (let i = 0; i < 3; i++) k.tube([[-0.56, 0.46, 0.18], [-0.56 + Math.cos(i * 2.1) * 0.2, 0.01, 0.18 + Math.sin(i * 2.1) * 0.2]], 0.011, 4);
  cymbal(-0.85, 0.86, 0.0, 0.2, 0.05);
  cymbal(-0.62, 1.24, -0.32, 0.27);
  cymbal(0.72, 1.16, -0.28, 0.3);
  k.look({ c: '#1f1f24', r: 0.6 }).lathe([[0, 0.5], [0.17, 0.5], [0.19, 0.54], [0.17, 0.58], [0, 0.59]], 14, 0, 0, 0.62);
  k.look({ c: STEEL, m: 0.8, r: 0.35 }).cyl(0.02, 0.02, 0.5, 0, 0, 0.62, 6);
};

/** An upright piano with a stool, 2.2 x 1.1 x 1.0 (keys toward -z). */
const piano: PropBuilder = (k) => {
  k.look({ c: '#1a1516', r: 0.16 }).block(1.6, 1.08, 0.42, 0, 0, 0.28, 0.025).block(1.6, 0.16, 0.36, 0, 0.58, -0.06, 0.02).box(1.68, 0.04, 0.5, 0, 1.09, 0.27, 0.015);
  for (const s of [-1, 1]) {
    k.block(0.07, 0.86, 0.4, s * 0.8, 0, -0.06, 0.02);
    k.lathe([[0.03, 0.04], [0.045, 0.12], [0.028, 0.3], [0.05, 0.5], [0.05, 0.58]], 10, s * 0.74, 0, -0.18);
  }
  k.look({ c: '#fff', r: 0.3, uv: tile('keys') }).at(0, 0.752, -0.13, () => k.flat(1.5, 0.17), 0, PI);
  k.look({ c: '#1a1516', r: 0.2 }).at(0, 0.92, 0.06, () => k.box(0.8, 0.26, 0.02, 0, 0, 0, 0.005), 0.25);
  k.fine(() => {
    k.look({ c: '#e8e0cc', r: 0.8 }).at(0.02, 0.94, 0.04, () => k.box(0.44, 0.26, 0.008, 0, 0, 0, 0), 0.25);
    k.look({ c: BRASS, m: 0.85, r: 0.25 });
    for (const x of [-0.08, 0, 0.08]) k.box(0.04, 0.015, 0.1, x, 0.06, 0.02, 0.004);
    k.look({ c: '#1a1516', r: 0.2 });
    for (const s of [-1, 1]) k.look({ c: BRASS, m: 0.8, r: 0.3 }).tube([[s * 0.6, 0.86, 0.07], [s * 0.6, 0.9, -0.04]], 0.012, 4).look({ c: '#ffe2a8', e: 1.2 }).cyl(0.02, 0.02, 0.09, s * 0.6, 0.91, -0.04, 7);
  });
  k.look({ c: '#7a2a34', r: 0.8 }).lathe([[0, 0.48], [0.2, 0.48], [0.22, 0.52], [0.18, 0.56], [0, 0.57]], 14, 0, 0, -0.62);
  k.look({ c: '#1a1516', r: 0.2 }).cyl(0.035, 0.03, 0.46, 0, 0.03, -0.62, 8).lathe([[0.2, 0], [0.18, 0.03], [0.04, 0.07]], 12, 0, 0, -0.62);
};

/** A tall loudspeaker, 1.0 x 1.6 x 0.9. */
const speaker: PropBuilder = (k) => {
  k.look({ c: '#24221f', r: 0.75 }).block(0.98, 1.58, 0.86, 0, 0.01, 0.01, 0.03);
  k.look({ c: STEEL, m: 0.7, r: 0.4 });
  for (const sx of [-1, 1]) for (const y of [0.04, 1.56]) k.box(0.1, 0.09, 0.1, sx * 0.45, y, -0.39, 0.02);
  for (const [y, r] of [[0.5, 0.33], [1.12, 0.22], [1.44, 0.075]] as const)
    k.at(0, y, -0.42, () => {
      k.look({ c: '#3a3836', r: 0.5, m: 0.3 }).lathe([[r, 0], [r, 0.03], [r * 0.9, 0.035]], 22);
      k.look({ c: '#121212', r: 0.7 }).lathe([[r * 0.9, 0.035], [r * 0.82, 0.045], [r * 0.74, 0.03], [r * 0.28, -0.03], [r * 0.27, 0.01], [0, 0.03]], 22);
    }, -PI / 2);
};

/** Guitars on the wall: `size[0]` long, hung from a slatted board. */
const guitars: PropBuilder = (k, p) => {
  const w = p.size![0];
  for (let i = 0; i < 5; i++) k.look({ c: WOOD_DARK, r: 0.7 }).box(w, 0.13, 0.03, 0, 0.2 + i * 0.32, 0.03, 0.006);
  const n = Math.floor(w / 0.62);
  for (let i = 0; i < n; i++)
    k.at(-w / 2 + ((i + 0.5) * w) / n, 0.35, -0.02, () => {
      const c = ['#a8322e', '#c08a3a', '#2f5a8a', '#1c1a1e', '#3f7a5a'][i % 5];
      const body: P2[] = i % 2 ? [...arc(0, 0, 0.2, PI * 1.0, PI * 2.0, 8, 0.19), [0.13, 0.2], [0.17, 0.36], [0.1, 0.4], [0.04, 0.32], [-0.05, 0.32], [-0.13, 0.4], [-0.17, 0.32], [-0.13, 0.18]] : [...arc(0, 0, 0.2, PI * 0.92, PI * 2.08, 10, 0.19), [0.125, 0.17], ...arc(0, 0.29, 0.15, 0, PI, 7, 0.12), [-0.125, 0.17]];
      k.look({ c, r: 0.22 }).extrude(body, -0.045, 0.02, true, [0, 0.1]);
      k.look({ c: '#3a261a', r: 0.5 }).box(0.055, 0.62, 0.025, 0, 0.68, -0.05, 0.008).box(0.085, 0.16, 0.022, 0, 1.06, -0.045, 0.01);
      if (i % 2 === 0) k.look({ c: '#0f0c0c', r: 0.8 }).at(0, 0.16, -0.048, () => k.lathe([[0.06, 0], [0, 0.002]], 14), -PI / 2);
      else k.look({ c: '#e8e4d8', r: 0.4 }).box(0.12, 0.035, 0.014, 0, 0.06, -0.05, 0.004).box(0.12, 0.035, 0.014, 0, 0.18, -0.05, 0.004);
      k.look({ c: '#1f1c1a', r: 0.4 }).box(0.1, 0.03, 0.02, 0, -0.06, -0.05, 0.004);
      k.extra(() => {
        k.look({ c: '#c8c4b8', m: 0.6, r: 0.3 });
        for (let s = -1; s <= 1; s++) k.tube([[s * 0.013, -0.06, -0.066], [s * 0.013, 1.0, -0.066]], 0.002, 3);
      });
    }, 0, 0, 0);
};

/** Open crates of records, `size` w x h x d, on trestles. */
const crates: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  const n = Math.round(w / 0.4);
  k.look({ c: WOOD, r: 0.75 }).block(w, 0.05, d, 0, h - 0.4, 0, 0.01);
  for (const s of [-1, 1]) for (const z of [-1, 1]) k.block(0.06, h - 0.4, 0.06, s * (w / 2 - 0.08), 0, z * (d / 2 - 0.08), 0.01);
  k.block(w - 0.1, 0.05, 0.05, 0, 0.2, 0, 0.01);
  for (let i = 0; i <= n; i++) k.block(0.025, 0.24, d, -w / 2 + 0.0125 + (i * (w - 0.025)) / n, h - 0.35, 0, 0);
  for (const s of [-1, 1]) k.block(w, 0.24, 0.025, 0, h - 0.35, s * (d / 2 - 0.0125), 0);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    const m = k.level === 2 ? 9 : 5;
    for (let j = 0; j < m; j++) k.look({ c: '#fff', r: 0.55, uv: tile(`cover${(i * 3 + j) % 8}`) }).at(x, h - 0.17, -d / 2 + 0.1 + (j * (d - 0.2)) / m, () => k.box(0.31, 0.31, 0.012, 0, 0, 0, 0), 0.24);
  }
};

/** A gadget table `size` w x h x d with things to try. */
const gadgetTable: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  const v = p.variant ?? 0;
  k.look({ c: '#c8c6be', r: 0.3 }).block(w, 0.06, d, 0, h - 0.06, 0, 0.025);
  k.look({ c: '#6a6c70', r: 0.5 }).block(w - 0.5, h - 0.06, d - 0.5, 0, 0, 0, 0.03);
  k.look({ c: '#59c8f0', e: 1.1 }).tube(roundRect(w - 0.1, d - 0.1, 0.05, 1).map(([x, z]): P3 => [x, h - 0.075, z]), 0.012, 4, true);
  k.look({ c: '#3a3c40', r: 0.7 }).block(w - 0.6, 0.06, d - 0.6, 0, 0, 0, 0);
  for (const s of [-1, 1])
    k.at(0, h, s * d * 0.23, () => {
      for (let i = 0; i < 4; i++) {
        const x = -w / 2 + 0.38 + (i * (w - 0.76)) / 3;
        const q = (i + v + (s > 0 ? 2 : 0)) % 4;
        if (q === 0) {
          // An open laptop.
          k.look({ c: '#9aa0a6', m: 0.5, r: 0.4 }).box(0.38, 0.018, 0.26, x, 0.01, 0, 0.005);
          k.at(x, 0.14, 0.15, () => k.look({ c: '#2a2c30', r: 0.4 }).box(0.38, 0.26, 0.014, 0, 0, 0.008, 0.004).look({ c: '#fff', e: 0.95, uv: tile(`tv${(i + v) % 3}`) }).panel(0.35, 0.22, 0, 0, -0.001), 0.22);
        } else if (q === 1) {
          // A tablet on a stand.
          k.look({ c: STEEL, m: 0.8, r: 0.3 }).cyl(0.07, 0.06, 0.015, x, 0, 0.03, 10).tube([[x, 0.01, 0.03], [x, 0.17, 0.05]], 0.012, 4);
          k.at(x, 0.2, 0.02, () => k.look({ c: '#1f2024', r: 0.3 }).box(0.3, 0.21, 0.016, 0, 0, 0.009, 0.006).look({ c: '#fff', e: 0.95, uv: part(`game-${v % 2 ? 'fish' : 'lander'}`, 0, 0, 1, 1), fx: FX.strip }).panel(0.27, 0.18), 0.4);
        } else if (q === 2) {
          // Headphones on a peg.
          k.look({ c: '#4a4c52', r: 0.4 }).cyl(0.08, 0.07, 0.02, x, 0, 0, 10).cyl(0.014, 0.014, 0.27, x, 0, 0, 5);
          k.look({ c: oneOf(GOODS, i, v), r: 0.4 }).tube(arc(x, 0.18, 0.09, 0, PI, 8).map(([a, b]): P3 => [a, b, 0]), 0.014, 5);
          for (const e of [-1, 1]) k.ball(0.028, 0.05, 0.045, x + e * 0.088, 0.16, 0, 8);
        } else {
          // A little robot toy.
          k.look({ c: oneOf(GOODS, i + 3, v), r: 0.35 }).block(0.15, 0.13, 0.1, x, 0.05, 0, 0.02).block(0.11, 0.09, 0.09, x, 0.19, 0, 0.025);
          k.look({ c: '#a8fff0', e: 2.66 });
          for (const e of [-1, 1]) k.ball(0.014, 0.014, 0.008, x + e * 0.026, 0.24, -0.046, 6);
          k.look({ c: '#3a3c40', r: 0.5 });
          for (const e of [-1, 1]) k.block(0.045, 0.055, 0.08, x + e * 0.045, 0, 0, 0.01).tube([[x + e * 0.08, 0.16, 0], [x + e * 0.12, 0.09, -0.03]], 0.014, 4);
          k.tube([[x, 0.28, 0], [x, 0.33, 0]], 0.004, 3);
        }
      }
    }, 0, s > 0 ? PI : 0);
};

/** A wall television `size` w x h (centre at the origin), `variant` its channel. */
const tv: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  k.look({ c: '#141518', r: 0.3 }).box(w, h, 0.07, 0, 0, 0, 0.015);
  k.look({ c: '#fff', r: 0.2, e: 0.95, uv: tile(`tv${(p.variant ?? 0) % 3}`) }).panel(w - 0.08, h - 0.1, 0, 0.01, -0.037);
  k.look({ c: '#ff4a3a', e: 2.85 }).box(0.02, 0.012, 0.004, w / 2 - 0.08, -h / 2 + 0.022, -0.037, 0);
};

/** A three-tier celebration cake, r 1.0, 1.9 m tall. */
const bigCake: PropBuilder = (k) => {
  const tier = (r: number, y: number, h: number, c: string, trim: string) => {
    k.look({ c, r: 0.6 }).lathe([[r, 0], [r, h - 0.08], [r - 0.03, h - 0.02], [r - 0.09, h], [0, h]], 26, 0, y, 0);
    k.look({ c: trim, r: 0.55 });
    const n = Math.round(r * 18);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      k.ball(0.055, 0.045, 0.055, Math.cos(a) * r, y + 0.04, Math.sin(a) * r, 6, 4);
      if (k.level > 0) k.ball(0.042, 0.04, 0.042, Math.cos(a) * (r - 0.07), y + h + 0.012, Math.sin(a) * (r - 0.07), 6, 4);
    }
    // Swags of icing round the side.
    const m = Math.round(r * 9);
    k.tube(Array.from({ length: m * 4 }, (_, i): P3 => {
      const a = (i / (m * 4)) * PI * 2;
      return [Math.cos(a) * (r + 0.012), y + h - 0.16 - 0.09 * Math.abs(Math.sin((i / 4) * PI)), Math.sin(a) * (r + 0.012)];
    }), 0.018, 4, true);
  };
  k.look({ c: STEEL, m: 0.7, r: 0.35 }).lathe([[1.02, 0], [1.02, 0.03], [0.98, 0.04]], 26);
  tier(0.96, 0.03, 0.8, '#e4d8bc', '#c8607e');
  tier(0.7, 0.83, 0.62, '#d08aa0', '#f0e8d8');
  tier(0.4, 1.45, 0.3, '#e4d8bc', '#c8607e');
  k.look({ c: '#a8242c', r: 0.2 }).ball(0.14, 0.13, 0.14, 0, 1.86, 0, 12);
};

/** Cakes on glass-domed stands along a counter top, `size[0]` long. */
const cakes: PropBuilder = (k, p) => {
  const w = p.size![0];
  const n = Math.round(w / 1.5);
  for (let i = 0; i < n; i++)
    k.at(-w / 2 + ((i + 0.5) * w) / n, 0, 0, () => {
      const [a, b] = [['#d08aa0', '#f0e8d8'], ['#5a3626', '#d8b48a'], ['#e4d8bc', '#c8607e'], ['#d8b04a', '#fff4d8']][i % 4];
      k.look({ c: '#d8d4ca', r: 0.25 }).lathe([[0.1, 0], [0.1, 0.015], [0.03, 0.03], [0.03, 0.12], [0.26, 0.15], [0.27, 0.17], [0, 0.17]], 18);
      k.look({ c: a, r: 0.65 }).lathe([[0.2, 0], [0.2, 0.13], [0.17, 0.15], [0, 0.15]], 18, 0, 0.17, 0);
      k.look({ c: b, r: 0.6 }).ring(0.2, 0.013, 0, 0.245, 0, 18, 4);
      for (let q = 0; q < 6; q++) k.ball(0.03, 0.03, 0.03, Math.cos(q * 1.047) * 0.14, 0.33, Math.sin(q * 1.047) * 0.14, 6, 4);
      if (i % 2) k.look({ c: '#d8e8ee', r: 0.03, a: 0.15 }).lathe([[0.25, 0.17], [0.25, 0.36], [0.2, 0.45], [0.08, 0.5], [0, 0.51]], 18).look({ c: STEEL, m: 0.8, r: 0.3 }).ball(0.022, 0.022, 0.022, 0, 0.53, 0, 7);
    });
};

/** The popcorn cart, 1.6 x 2.7 x 1.2: spoked wheels, glass case, kettle, striped roof. */
const popcornCart: PropBuilder = (k) => {
  k.look({ c: '#a82a30', r: 0.4 }).block(1.56, 0.72, 1.16, 0, 0.26, 0, 0.04);
  k.look({ c: '#d8b04a', r: 0.45 }).tube(roundRect(1.2, 0.46, 0.08, 2, 0, 0.62).map(([x, y]): P3 => [x, y, -0.585]), 0.014, 4, true);
  for (const s of [-1, 1]) {
    k.at(s * 0.82, 0.36, 0.1, () => {
      k.look({ c: BRASS, m: 0.6, r: 0.4 }).ring(0.35, 0.025, 0, 0, 0, 24, 5);
      for (let i = 0; i < 5; i++) k.tube([[Math.cos((i / 5) * PI) * 0.35, 0, Math.sin((i / 5) * PI) * 0.35], [-Math.cos((i / 5) * PI) * 0.35, 0, -Math.sin((i / 5) * PI) * 0.35]], 0.011, 4);
      k.ball(0.055, 0.04, 0.055, 0, 0, 0, 8);
    }, 0, 0, PI / 2);
    k.look({ c: INK, r: 0.6 }).cyl(0.04, 0.05, 0.26, s * 0.6, 0, -0.45, 8);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.look({ c: BRASS, m: 0.8, r: 0.3 }).cyl(0.025, 0.025, 1.4, sx * 0.74, 0.98, sz * 0.54, 8);
  k.look({ c: '#ffffff', r: 0.9, e: 0.28, uv: tile('popcorn') }).lathe([[0.72, 0], [0.7, 0.2], [0.45, 0.5], [0.12, 0.62], [0, 0.63]], 14, 0, 0.98, 0);
  k.look({ c: '#d8e8ee', r: 0.03, a: 0.13 }).block(1.5, 1.38, 1.1, 0, 0.99, 0, 0);
  k.look({ c: '#b8683a', m: 0.7, r: 0.3 }).lathe([[0, 0], [0.17, 0.02], [0.21, 0.12], [0.18, 0.22], [0.2, 0.24]], 14, 0, 1.84, 0).look({ c: STEEL, m: 0.7, r: 0.3 }).tube([[0, 2.1, 0], [0, 2.4, 0]], 0.014, 4);
  k.look({ c: '#fff0c0', e: 3.04 }).box(1.2, 0.02, 0.06, 0, 2.35, -0.3, 0);
  // Striped hipped roof with a scalloped edge.
  const n = 12;
  for (let i = 0; i < n; i++) {
    const x0 = -0.86 + (i * 1.72) / n;
    const x1 = x0 + 1.72 / n;
    k.look({ c: i % 2 ? '#a82a30' : '#e0d4b8', r: 0.7 });
    k.sheet([[[x1, 2.38, -0.68], [x0, 2.38, -0.68]], [[x1 * 0.75, 2.72, 0], [x0 * 0.75, 2.72, 0]], [[x1, 2.38, 0.68], [x0, 2.38, 0.68]]], false);
    for (const z of [-0.68, 0.68]) k.at((x0 + x1) / 2, 2.38, z, () => k.ball(0.072, 0.09, 0.014, 0, 0, 0, 8, 4));
  }
  k.look({ c: '#a82a30', r: 0.6 }).block(1.74, 0.06, 1.38, 0, 2.35, 0, 0.02);
  k.look({ c: BRASS, m: 0.8, r: 0.3 }).ball(0.06, 0.06, 0.06, 0, 2.76, 0, 8);
};

/** Rope barrier: posts at each end and every 1.7 m, `size[0]` long along x, plush ropes hanging between. */
const ropes: PropBuilder = (k, p) => {
  const w = p.size![0];
  const n = Math.max(1, Math.round(w / 1.7));
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 + (i * w) / n;
    k.look({ c: BRASS, m: 0.85, r: 0.28 }).lathe([[0.15, 0], [0.15, 0.02], [0.05, 0.05], [0.022, 0.08], [0.022, 0.84], [0.035, 0.85], [0.035, 0.89], [0.02, 0.9], [0.036, 0.94], [0, 0.98]], 12, x, 0, 0);
    if (i < n) k.look({ c: p.color ?? '#7a1f2e', r: 0.95 }).tube([0, 0.17, 0.34, 0.5, 0.66, 0.83, 1].map((t): P3 => [x + 0.03 + (t * (w / n - 0.06)), 0.85 - 0.24 * Math.sin(t * PI), 0]), 0.022, 6);
  }
};

/** A framed film poster in a lit case, 1.6 x 2.4 (centre at the origin); `style` 'ad' takes shop posters. */
const poster: PropBuilder = (k, p) => {
  const [w, h] = p.size ?? [1.6, 2.4];
  k.look({ c: p.style === 'ad' ? '#3a3c40' : BRASS, m: 0.7, r: 0.4 }).tube(roundRect(w - 0.04, h - 0.04, 0.03, 1).map(([x, y]): P3 => [x, y, -0.02]), 0.03, 5, true);
  k.look({ c: '#141214', r: 0.6 }).box(w - 0.04, h - 0.04, 0.03, 0, 0, 0.005, 0);
  k.look({ c: '#fff', r: 0.25, e: p.style === 'ad' ? 0.3 : 0.5, uv: tile(`${p.style === 'ad' ? 'ad' : 'film'}${(p.variant ?? 0) % 4}`) }).panel(w - 0.16, h - 0.16, 0, 0, -0.013);
  if (p.style !== 'ad') for (let i = 0; i < 7; i++) k.look({ c: '#ffdf90', e: 3.23, fx: FX.chase + (i % 4) }).gem(0.03, -w / 2 + 0.12 + (i * (w - 0.24)) / 6, h / 2 - 0.02, -0.055);
};

/** A ball's visible part in a heap. */
const TOP_HALF = arc(0, 0, 1, -0.45, PI / 2, 4);
/** Loose balls heaped to `size` w x depth x d (a pit's filling); a flat layer below keeps gaps from showing. */
const pitBalls: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  k.look({ c: '#2f4a6a', r: 0.8 }).block(w, h * 0.55, d, 0, 0, 0, 0);
  if (k.level < 0) {
    const n = Math.round(w / 2.4);
    k.look({ c: '#ffffff', r: 0.5, uv: tile('pit') });
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) k.flat(w / n, d / 2, -w / 2 + ((i + 0.5) * w) / n, h, (s * d) / 4);
    return;
  }
  const step = k.by(1, 0.62, 0.55, 0.54);
  const r = step * 0.56;
  const cs = ['#b8453c', '#3c78ac', '#d0a434', '#4f9a5a', '#c4668a'];
  let i = 0;
  for (let x = -w / 2 + r; x <= w / 2 - r + 0.01; x += step)
    for (let z = -d / 2 + r; z <= d / 2 - r + 0.01; z += step) {
      i++;
      k.look({ c: cs[Math.floor(pick(i, 2) * 5)], r: 0.35 }).lathe(TOP_HALF.map(([a, b]): P2 => [a * r, b * r]), 9, x + (pick(i, 3) - 0.5) * 0.05, h - r + 0.1 * pick(i, 4), z + (pick(i, 5) - 0.5) * 0.05);
    }
};

/** A padded wall `size` w x h x d with rolled top and stitched panels. */
const pad: PropBuilder = (k, p) => {
  const [w, h, d] = p.size!;
  const n = Math.max(1, Math.round(w / 1.1));
  for (let i = 0; i < n; i++) k.look({ c: (i % 2 ? p.color2 : p.color) ?? '#3c78ac', r: 0.55 }).block(w / n - 0.012, h - 0.09, d, -w / 2 + ((i + 0.5) * w) / n, 0, 0, 0.05);
  k.look({ c: '#d0a434', r: 0.5 }).tube([[-w / 2 + 0.02, h - 0.1, 0], [w / 2 - 0.02, h - 0.1, 0]], 0.1, 8);
};

/** A playground slide into the ball pit: 1.2 x 2.2 x 1.6, coming down toward -x. */
const slide: PropBuilder = (k) => {
  k.look({ c: '#3a5a7a', r: 0.5 });
  for (const z of [-0.6, 0.6]) for (const x of [-0.45, 0.45]) k.tube([[x, 0, z], [x, 2.15, z]], 0.05, 7);
  k.look({ c: '#b8453c', r: 0.45 }).box(1.1, 0.1, 1.4, 0, 1.3, 0, 0.03);
  for (const x of [-0.45, 0.45]) for (const y of [1.7, 2.1]) k.look({ c: '#d0a434', r: 0.4 }).tube([[x, y, -0.6], [x, y, 0.6]], 0.035, 6);
  for (let i = 0; i < 4; i++) k.look({ c: STEEL, m: 0.6, r: 0.4 }).tube([[0.52, 0.25 + i * 0.28, -0.45], [0.52, 0.25 + i * 0.28, 0.45]], 0.028, 5);
  // The chute: a curved trough.
  const run: P2[] = [[-0.35, 1.36], [-0.8, 1.25], [-1.35, 0.9], [-1.9, 0.62], [-2.3, 0.56]];
  k.look({ c: '#d0a434', r: 0.3 }).sheet(run.map(([x, y]) => [-0.42, -0.4, -0.3, 0, 0.3, 0.4, 0.42].map((z): P3 => [x, y + [0.26, 0.1, 0.02, 0, 0.02, 0.1, 0.26][[-0.42, -0.4, -0.3, 0, 0.3, 0.4, 0.42].indexOf(z)], z])));
};

/** A sofa facing +x, `size` [1.3 deep, h, long] laid along z; its back toward -x. */
const sofa: PropBuilder = (k, p) => {
  const c = p.color ?? '#8a4a66';
  const L = 2.6;
  k.look({ c: WOOD_DARK, r: 0.6 });
  for (const x of [-0.6, 0.42]) for (const z of [-1.15, 1.15]) k.cyl(0.03, 0.045, 0.12, x, 0, z, 8);
  k.look({ c, r: 0.95 }).block(1.25, 0.34, L, -0.1, 0.12, 0, 0.06);
  for (const s of [-1, 1]) {
    k.block(0.9, 0.36, L / 2 - 0.2, 0.05, 0.42, s * (L / 4 - 0.08), 0.1);
    k.at(-0.52, 0.86, s * (L / 4 - 0.08), () => k.box(0.28, 0.72, L / 2 - 0.2, 0, 0, 0, 0.11), 0, 0, 0.12);
    // Rolled arms.
    k.block(1.1, 0.5, 0.2, -0.05, 0.14, s * (L / 2 - 0.1), 0.05).at(-0.05, 0.68, s * (L / 2 - 0.1), () => k.lathe([[0, -0.55], [0.12, -0.55], [0.14, -0.52], [0.14, 0.52], [0.12, 0.55], [0, 0.55]], 12), 0, 0, PI / 2);
  }
  k.block(0.24, 1.18, L - 0.1, -0.66, 0.12, 0, 0.08);
  for (const [z, q] of [[-0.8, '#c9a24a'], [0.86, '#4f9a98']] as const) k.look({ c: q, r: 0.95 }).at(-0.18, 0.95, z, () => k.box(0.14, 0.36, 0.38, 0, 0, 0, 0.065), 0, 0.2, 0.35);
};

/** A double bed, 2.2 x 0.7 x 3.0, head at +z. */
const bed: PropBuilder = (k, p) => {
  k.look({ c: WOOD, r: 0.55 }).block(2.1, 0.26, 2.9, 0, 0.08, 0, 0.03);
  for (const x of [-0.95, 0.95]) for (const z of [-1.35, 1.35]) k.cyl(0.05, 0.05, 0.1, x, 0, z, 8);
  k.extrude(roundRect(2.2, 1.1, 0.25, 4, 0, 0.62), 1.42, 1.5, true);
  k.look({ c: '#d8d0c0', r: 0.95 }).block(2.0, 0.24, 2.8, 0, 0.34, -0.02, 0.08);
  k.look({ c: p.color ?? '#8a4a66', r: 0.95 }).block(2.14, 0.2, 1.9, 0, 0.45, -0.5, 0.08).look({ c: '#c9b68a', r: 0.95 }).block(2.16, 0.08, 0.36, 0, 0.6, 0.35, 0.035);
  for (const s of [-1, 1]) k.look({ c: '#e4ddce', r: 0.95 }).at(s * 0.5, 0.7, 1.05, () => k.ball(0.44, 0.12, 0.26, 0, 0, 0, 12, 7), -0.25);
};

/** A standing lamp, 1.7 m. */
const lamp: PropBuilder = (k) => {
  k.look({ c: BRASS, m: 0.8, r: 0.35 }).lathe([[0.18, 0], [0.18, 0.02], [0.04, 0.05], [0.018, 0.1], [0.018, 1.35]], 12);
  k.look({ c: '#e8c890', r: 0.9, e: 0.9 }).lathe([[0.3, 1.25], [0.19, 1.65]], 18);
  k.look({ c: '#fff0c8', e: 3.04 }).ball(0.07, 0.08, 0.07, 0, 1.42, 0, 8);
};

/** A market barrow, 2.4 x 1.15 (roof 2.5) x 1.2: wheels, heaped goods, striped scalloped awning on turned posts. */
const kiosk: PropBuilder = (k, p) => {
  const [a, b] = [p.color ?? '#8a3034', '#d8ccb0'];
  const v = p.variant ?? 0;
  k.look({ c: ['#3f5a4a', '#5a3a2a', '#34495e', '#6a4a58'][v % 4], r: 0.55 }).block(2.36, 0.78, 1.14, 0, 0.3, 0, 0.03);
  k.fine(() => {
    for (const s of [1, -1])
      for (let i = 0; i < 3; i++) k.look({ c: b, r: 0.6 }).at(-0.76 + i * 0.76, 0.7, s * -0.576, () => k.tube(roundRect(0.62, 0.52, 0.06, 2).map(([x, y]): P3 => [x, y, 0]), 0.012, 4, true));
  });
  k.look({ c: WOOD, r: 0.6 }).block(2.5, 0.06, 1.3, 0, 1.08, 0, 0.02);
  for (const s of [-1, 1])
    k.at(-0.7, 0.32, s * 0.6, () => {
      k.look({ c: WOOD, r: 0.6 }).ring(0.3, 0.03, 0, 0, 0, 22, 5);
      for (let i = 0; i < 4; i++) k.tube([[Math.cos((i / 4) * PI) * 0.3, 0, Math.sin((i / 4) * PI) * 0.3], [-Math.cos((i / 4) * PI) * 0.3, 0, -Math.sin((i / 4) * PI) * 0.3]], 0.014, 4);
      k.look({ c: BRASS, m: 0.7, r: 0.4 }).ball(0.05, 0.04, 0.05, 0, 0, 0, 8);
    }, PI / 2);
  k.look({ c: INK, r: 0.6 });
  for (const z of [-0.4, 0.4]) k.cyl(0.04, 0.04, 0.32, 0.85, 0, z, 8);
  k.look({ c: BRASS, m: 0.7, r: 0.4 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.lathe([[0.03, 0], [0.03, 0.05], [0.02, 0.09], [0.02, 1.1], [0.03, 1.14], [0.03, 1.2]], 8, sx * 1.12, 1.13, sz * 0.52);
  // The awning: stripes over a gentle arch, a scalloped skirt, a carved ridge.
  const n = k.by(5, 9, 14, 14);
  for (let i = 0; i < n; i++) {
    const x0 = -1.35 + (i * 2.7) / n;
    const x1 = x0 + 2.7 / n;
    k.look({ c: i % 2 ? a : b, r: 0.85 });
    k.sheet((k.level < 0 ? [[-0.78, 2.28], [0, 2.54], [0.78, 2.28]] : [[-0.78, 2.28], [-0.45, 2.46], [0, 2.54], [0.45, 2.46], [0.78, 2.28]]).map(([z, y]) => [[x1, y, z], [x0, y, z]] as P3[]));
    for (const z of [-0.78, 0.78]) {
      const y0 = 2.28;
      const w = x1 - x0;
      const lobe: P2[] = [[x0, y0], [x0, y0 - 0.1], ...arc((x0 + x1) / 2, y0 - 0.1, w / 2, PI, PI * 2, k.level === 2 ? 5 : 3, 0.07).slice(1, -1), [x1, y0 - 0.1], [x1, y0]];
      if (k.level > 0) k.extrude(lobe, z - 0.006, z + 0.006);
      else for (const side of [0, PI]) k.at((x0 + x1) / 2, y0 - 0.08, z, () => k.panel(w, 0.16), 0, side);
    }
  }
  k.look({ c: '#ffdf98', e: 3.04 });
  for (let i = 0; i < 9; i++) k.look({ c: '#ffdf98', e: 3.04, fx: i % 5 === 3 ? FX.flicker : 0 }).gem(0.03, -1.2 + i * 0.3, 2.24, -0.72);
  // Goods on the top.
  k.at(0, 1.14, 0, () => {
    const themes = ['hats', 'jars', 'gadgets', 'toys', 'bread', 'mixed', 'folded', 'shoes'];
    for (const s of [0, PI]) k.afar(() => k.at(0, 0, 0, () => k.look({ c: '#ffffff', r: 0.8, uv: tile(`row-${themes[(v * 2 + (s ? 1 : 0)) % 8]}`) }).panel(2.1, 0.36, 0, 0.18, -0.34), 0, s));
    for (const s of [0, PI]) k.at(0, 0, 0, () => k.fine(() => goods(k, themes[(v * 2 + (s ? 1 : 0)) % 8], 2.1, 0, -0.34, 0.4, v + (s ? 5 : 0))), 0, s);
    k.look({ c: WOOD_DARK, r: 0.7 }).block(2.1, 0.12, 0.3, 0, 0, 0, 0.01);
    k.fine(() => k.at(0, 0.12, 0, () => goods(k, themes[(v * 2 + 5) % 8], 2.0, 0, 0, 0.4, v + 11)));
  });
};

/** A drinks machine, 1.0 x 1.9 x 0.8, with a lit front. */
const vending: PropBuilder = (k, p) => {
  const c = p.color ?? '#2f5a7a';
  k.look({ c, r: 0.4 }).block(1.0, 1.9, 0.78, 0, 0, 0, 0.04);
  k.look({ c: '#fff', r: 0.15, e: 0.85, uv: tile('vending') }).panel(0.62, 1.3, 0.12, 1.1, -0.394);
  k.look({ c: '#b8bcc0', m: 0.7, r: 0.35 }).tube(roundRect(0.66, 1.34, 0.03, 1, 0.12, 1.1).map(([x, y]): P3 => [x, y, -0.395]), 0.014, 4, true);
  k.look({ c: '#1a1c20', r: 0.5 }).box(0.2, 0.6, 0.02, -0.36, 1.15, -0.395, 0.006).box(0.6, 0.2, 0.03, 0.1, 0.26, -0.39, 0.01);
  k.fine(() => {
    k.look({ c: '#fff', e: 0.9, uv: tile('register') }).panel(0.14, 0.08, -0.36, 1.36, -0.407);
    for (let i = 0; i < 9; i++) k.look({ c: '#c8ccd0', r: 0.4 }).box(0.034, 0.03, 0.012, -0.41 + (i % 3) * 0.05, 1.22 - Math.floor(i / 3) * 0.045, -0.41, 0);
    k.look({ c: '#0a0a0c', r: 0.8 }).box(0.07, 0.01, 0.01, -0.36, 1.02, -0.408, 0);
  });
};

/** A litter bin, 0.9 m. */
const bin: PropBuilder = (k) => {
  k.look({ c: '#3a4a44', r: 0.5, m: 0.4 }).lathe([[0.22, 0], [0.24, 0.05], [0.25, 0.68], [0.27, 0.7], [0.27, 0.74], [0.24, 0.8], [0.12, 0.88], [0, 0.9]], 16);
  k.look({ c: '#0c0e0d', r: 0.9 }).box(0.26, 0.1, 0.04, 0, 0.77, -0.235, 0.01);
};

/** The map board, 1.0 x 2.1, on two legs. */
const directory: PropBuilder = (k) => {
  k.look({ c: '#3a4048', r: 0.4, m: 0.5 }).block(1.0, 1.6, 0.14, 0, 0.5, 0, 0.03);
  for (const s of [-1, 1]) k.cyl(0.04, 0.04, 0.55, s * 0.36, 0, 0, 8);
  k.block(0.95, 0.04, 0.4, 0, 0, 0, 0.015);
  for (const y of [0, PI]) k.at(0, 1.3, 0, () => k.look({ c: '#fff', r: 0.3, e: 0.7, uv: tile('directory') }).panel(0.88, 1.4, 0, 0, -0.073), 0, y);
};

/** A round clothes stand of hats and bags, r 0.5, 1.7 m. */
const hatTree: PropBuilder = (k, p) => {
  k.look({ c: WOOD, r: 0.5 }).lathe([[0.3, 0], [0.3, 0.04], [0.05, 0.1], [0.03, 0.2], [0.03, 1.62], [0.05, 1.66], [0, 1.72]], 12);
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + j * 0.8;
      const y = 0.62 + j * 0.42;
      const [x, z] = [Math.cos(a) * 0.27, Math.sin(a) * 0.27];
      k.look({ c: WOOD, r: 0.5 }).tube([[0, y - 0.05, 0], [x * 0.7, y - 0.02, z * 0.7], [x, y + 0.05, z]], 0.012, 4);
      if ((i + j) % 3) hat(k, x, y + 0.02, z, oneOf(GOODS, i + j * 4, p.variant ?? 0), 0.9);
      else bag(k, x, y - 0.22, z, oneOf(GOODS, i + j * 4, 5));
    }
};

/** A tiered fountain: basin r 2.2, bowl, rippled water and thin arcs falling. */
const fountain: PropBuilder = (k) => {
  const stone = '#8f877c';
  k.look({ c: stone, r: 0.85 }).lathe([[2.18, 0], [2.18, 0.1], [2.06, 0.14], [2.04, 0.42], [2.12, 0.48], [2.2, 0.52], [2.2, 0.58], [2.14, 0.62], [1.9, 0.62], [1.86, 0.58], [1.86, 0.3]], 36);
  for (let i = 0; i < 12; i++) k.at(0, 0, 0, () => k.box(0.14, 0.32, 0.06, 0, 0.28, -2.06, 0.02), 0, (i / 12) * PI * 2);
  k.lathe([[0.55, 0.3], [0.5, 0.5], [0.24, 0.6], [0.2, 0.9], [0.27, 1.02], [0.2, 1.1], [0.3, 1.2], [0.85, 1.36], [0.92, 1.44], [0.86, 1.46], [0.5, 1.34], [0.12, 1.32], [0.1, 1.6], [0.2, 1.7], [0.42, 1.78], [0.44, 1.83], [0.2, 1.78], [0.06, 1.86], [0, 2.0]], 24);
  const rings: P2[] = Array.from({ length: 10 }, (_, i) => [1.88 - i * 0.16, 0.5 + (i % 2) * 0.018]);
  k.look({ c: '#2f5560', r: 0.06, e: 0.12, a: 0.86 }).lathe(rings, 32).lathe([[0.86, 1.41], [0.1, 1.4]], 20);
  k.look({ c: '#b8d8e0', r: 0.1, e: 0.35, a: 0.4 });
  const n = k.level === 2 ? 20 : 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2;
    k.tube([[0.9, 1.44], [1.02, 1.36], [1.1, 1.1], [1.14, 0.5]].map(([r, y]): P3 => [Math.cos(a) * r, y, Math.sin(a) * r]), 0.013, 3);
    if (i % 2) k.tube([[0.43, 1.82], [0.5, 1.78], [0.56, 1.42]].map(([r, y]): P3 => [Math.cos(a) * r, y, Math.sin(a) * r]), 0.01, 3);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + 0.3;
    k.tube([[1.7, 0.5], [1.6, 1.0], [1.35, 1.25], [1.1, 1.0], [1.0, 0.5]].map(([r, y]): P3 => [Math.cos(a) * r, y, Math.sin(a) * r]), 0.013, 4);
  }
  k.fine(() => {
    for (let i = 0; i < 22; i++) k.look({ c: i % 3 ? '#b87a3a' : '#c8ccd0', m: 0.8, r: 0.35 }).cyl(0.025, 0.025, 0.006, Math.cos(i * 2.4) * (1.2 + 0.55 * pick(i, 1)), 0.53, Math.sin(i * 2.4) * (1.2 + 0.55 * pick(i, 1)), 6);
  });
};

/** Chequered or plank floor over `size` w x d: thin tiles of two colours. */
const floor: PropBuilder = (k, p) => {
  const [w, , d] = p.size!;
  const t = p.style === 'planks' ? 0.62 : 1.05;
  if (p.style === 'planks') {
    const n = Math.round(d / t);
    k.look({ c: p.color ?? '#5a4030', r: 0.45 }).at(0, 0.006, 0, () => k.flat(w, d));
    for (let i = 0; i < n; i++) k.look({ c: ['#66482f', '#5a3e2a', '#714f34'][i % 3], r: 0.42 }).at(0, 0.008, -d / 2 + ((i + 0.5) * d) / n, () => k.flat(w, d / n - 0.014));
    return;
  }
  const nx = Math.round(w / t);
  const nz = Math.round(d / t);
  k.look({ c: p.color ?? '#3a2c30', r: 0.28 }).at(0, 0.006, 0, () => k.flat(w, d));
  k.look({ c: p.color2 ?? '#a89c88', r: 0.24 });
  for (let i = 0; i < nx; i++) for (let j = i % 2; j < nz; j += 2) k.at(-w / 2 + ((i + 0.5) * w) / nx, 0.008, -d / 2 + ((j + 0.5) * d) / nz, () => k.flat(w / nx - 0.012, d / nz - 0.012));
};

export const SHOP_PROPS = {
  shelf, counter, register, cafe, bench, planter, mannequin, rail, booth, tank, cage, tubs, giantCone, lolly, sweets, gumball, beanbag, readingTable, pretzel, teddy, rocket, train, toyBlock, bigBall,
  treadmill, wallHoop, drums, piano, speaker, guitars, crates, gadgetTable, tv, bigCake, cakes, popcornCart, ropes, poster, pitBalls, pad, slide, sofa, bed, lamp, kiosk, vending, bin, directory, hatTree, fountain, floor,
} satisfies Record<string, PropBuilder>;
