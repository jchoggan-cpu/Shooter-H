import { tile } from './atlas';
import { arc, FX, roundRect, type Kit, type P2, type P3 } from './geoKit';
import { BRASS, INK, STEEL, WOOD, type PropBuilder } from './propTypes';
import { letter } from './strokeFont';

const PI = Math.PI;

/** A soft patch of light facing -z, fading to nothing at its edges (drawn see-through). */
function halo(k: Kit, w: number, h: number, x: number, y: number, z: number, c: string, strength: number) {
  const [nx, ny] = k.level <= 0 ? [6, 4] : [10, 6];
  const f = (i: number, n: number) => Math.sin((PI * i) / n) ** 1.6;
  const grid = Array.from({ length: ny + 1 }, (_, j) =>
    Array.from({ length: nx + 1 }, (_, i) => k.look({ c, r: 1, e: 2.4, a: Math.min(0.99, strength * f(i, nx) * f(j, ny)) }).v(x + w / 2 - (i * w) / nx, y - h / 2 + (j * h) / ny, z, 0, 0, -1)),
  );
  for (const v of grid.flat()) k.glass.airy.add(v);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) k.quad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
}

/** Neon lettering facing -z: a glowing tube bent along each stroke, held off its board by little stands. */
function tubes(k: Kit, text: string, h: number, x: number, y: number, z: number, c: string, script: boolean, o: { r?: number; dead?: number; e?: number; max?: number } = {}): number {
  const l = letter(text, h, script);
  const s = o.max && l.width > o.max ? o.max / l.width : 1;
  l.strokes.forEach((st, i) => {
    // Facing -z, x runs the other way.
    // Phones bend the tube with every other point of each curve.
    const kept = k.level === 2 || st.length < 6 ? st : st.filter((_, j) => j % k.by(4, 3, 2, 1) === 0 || j === st.length - 1);
    const path = kept.map(([a, b]): P3 => [x + (l.width / 2 - a) * s, y + b * s, z]);
    if (path.length === 2) path.splice(1, 0, [(path[0][0] + path[1][0]) / 2, (path[0][1] + path[1][1]) / 2, z]);
    const out = o.dead === i;
    k.look(out ? { c: '#4a4442', r: 0.35 } : { c, r: 0.3, e: o.e ?? 4.2, fx: o.dead === i + 1 ? FX.flicker : 0 }).tube(path, (o.r ?? 0.026) * Math.max(0.7, s), k.level === 2 ? 4 : 3);
  });
  return l.width * s;
}

/**
 * A shop's name over its door, facing -z, `size[0]` wide; origin at the sign's bottom middle, on the wall.
 * Styles: 'script' neon handwriting with an underline swoosh on a dark shaped board; 'neon' tube capitals in a double
 * tube frame; 'channel' solid letters lit from behind; 'lightbox' a lit panel with dark letters; 'bulbs' capitals
 * inside a frame of running bulbs. `variant` >= 0 names a stroke that has gone dark (the next one flickers).
 */
const sign: PropBuilder = (k, p) => {
  const [w] = p.size!;
  // The light it throws on the wall and the air round it.
  if (p.style !== 'lightbox') halo(k, w + 1.8, 2.4, 0, 0.5, p.style === 'bulbs' ? -0.125 : p.style === 'channel' ? -0.012 : -0.105, p.color ?? '#e0508a', 0.11);
  const c = p.color ?? '#e0508a';
  const c2 = p.color2 ?? '#58c0d8';
  const text = p.text ?? '';
  const dead = p.variant;
  switch (p.style) {
    case 'script': {
      k.look({ c: '#1b1719', r: 0.6 }).extrude(roundRect(w, 0.98, 0.3, 5, 0, 0.5), -0.1, 0, true);
      k.look({ c: '#3a3032', r: 0.4, m: 0.6 }).tube(roundRect(w, 0.98, 0.3, 5, 0, 0.5).map(([x, y]): P3 => [x, y, -0.1]), 0.022, 5, true);
      const lw = tubes(k, text, 0.6, 0, 0.3, -0.16, c, true, { r: 0.028, dead, max: w - 1.0 });
      const swoosh = Array.from({ length: 13 }, (_, i): P3 => {
        const t = i / 12;
        return [(0.5 - t) * (lw + 0.5), 0.13 + 0.07 * Math.sin(t * PI * 2 + 0.6), -0.16];
      });
      k.look({ c: c2, e: 3.8 }).tube(swoosh, 0.02, 4);
      break;
    }
    case 'neon': {
      k.look({ c: '#1a1718', r: 0.7 }).box(w, 0.92, 0.09, 0, 0.48, -0.045, 0.02);
      tubes(k, text, 0.44, 0, 0.26, -0.15, c, false, { r: 0.026, dead, max: w - 0.8 });
      for (const [d, col] of [[0, c2], [0.075, c]] as const) k.look({ c: col, e: 3.42 }).tube(roundRect(w - 0.12 - d * 2, 0.82 - d * 2, 0.16, 4, 0, 0.48).map(([x, y]): P3 => [x, y, -0.12]), 0.013, 4, true);
      break;
    }
    case 'channel': {
      // Rails on the wall, fat letters standing off them with a glow behind.
      k.look({ c: '#4a4644', r: 0.5, m: 0.5 });
      for (const y of [0.25, 0.65]) k.box(w * 0.9, 0.05, 0.05, 0, y, -0.03, 0.01);
      tubes(k, text, 0.56, 0, 0.18, -0.08, c2, false, { r: 0.075, e: 0.9, max: w - 0.5 });
      tubes(k, text, 0.56, 0, 0.18, -0.15, c, false, { r: 0.056, e: 0.75, dead, max: w - 0.5 });
      break;
    }
    case 'lightbox': {
      k.look({ c: '#2b2a2c', r: 0.45, m: 0.5 }).box(w, 0.9, 0.2, 0, 0.47, -0.1, 0.03);
      k.look({ c, r: 0.5, e: 0.62 }).box(w - 0.12, 0.78, 0.02, 0, 0.47, -0.2, 0.004);
      tubes(k, text, 0.42, 0, 0.27, -0.215, p.color2 ?? '#241a18', false, { r: 0.04, e: 0.0, max: w - 0.6 });
      k.look({ c: p.color2 ?? '#241a18', r: 0.6 });
      for (const s of [-1, 1]) k.box(w - 0.5, 0.025, 0.01, 0, 0.47 + s * 0.31, -0.212, 0);
      break;
    }
    default: {
      // Running bulbs round a stepped board.
      k.look({ c: '#4a1c22', r: 0.5 }).extrude([[-w / 2, 0], [w / 2, 0], [w / 2, 0.72], [w * 0.3, 0.8], [w * 0.2, 1.02], [-w * 0.2, 1.02], [-w * 0.3, 0.8], [-w / 2, 0.72]], -0.12, 0);
      k.look({ c: BRASS, r: 0.35, m: 0.7 }).tube(([[-w / 2, 0], [w / 2, 0], [w / 2, 0.72], [w * 0.3, 0.8], [w * 0.2, 1.02], [-w * 0.2, 1.02], [-w * 0.3, 0.8], [-w / 2, 0.72]] as P2[]).map(([x, y]): P3 => [x, y, -0.12]), 0.03, 5, true);
      tubes(k, text, 0.42, 0, 0.22, -0.18, c, false, { r: 0.032, dead, max: w - 0.9 });
      const n = Math.round(w / k.by(0.7, 0.48, 0.24, 0.24));
      for (let i = 0; i <= n; i++) for (const y of [0.08, 0.7]) k.look({ c: '#ffd890', e: 3.42, fx: FX.chase + ((i + (y > 0.5 ? 2 : 0)) % 4) }).gem(0.028, -w / 2 + 0.09 + (i * (w - 0.18)) / n, y, -0.14);
    }
  }
};

/** A round emblem hanging out over the walkway on a curled bracket; it stands out along -z from the wall at the origin. */
const blade: PropBuilder = (k, p) => {
  k.look({ c: '#2a2a2c', r: 0.4, m: 0.7 }).tube([[0, 0.42, 0], [0, 0.44, -0.95]], 0.022, 5).tube([[0, 0.05, 0], [0, 0.12, -0.12], [0, 0.32, -0.2], [0, 0.42, -0.36]], 0.014, 4).ball(0.04, 0.04, 0.04, 0, 0.44, -0.97, 8);
  for (const z of [-0.36, -0.8]) k.tube([[0, 0.43, z], [0, 0.3, z]], 0.008, 3);
  k.at(0, -0.06, -0.58, () => {
    k.look({ c: '#1c1618', r: 0.5 }).lathe([[0, -0.05], [0.38, -0.05], [0.4, -0.03], [0.4, 0.03], [0.38, 0.05], [0, 0.05]], 26);
    k.look({ c: p.color ?? '#e0508a', e: 3.42 }).ring(0.405, 0.018, 0, 0, 0, 26, 5);
  }, 0, 0, PI / 2);
  for (const y of [PI / 2, -PI / 2]) k.at(0, -0.06, -0.58, () => k.look({ c: '#fff', e: 0.55, r: 0.4, uv: tile(p.text ?? 'icon-paw') }).panel(0.52, 0.52, 0, 0, -0.056), 0, y);
};

/** A cloth banner `size` w x h hanging from a pole (centre at the origin), rippled; 'ad' picture by variant, or plain. */
const banner: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  k.look({ c: BRASS, m: 0.7, r: 0.4 }).tube([[-w / 2 - 0.08, h / 2, 0], [w / 2 + 0.08, h / 2, 0]], 0.022, 6);
  for (const s of [-1, 1]) k.ball(0.045, 0.045, 0.045, s * (w / 2 + 0.1), h / 2, 0, 8).look({ c: '#2a2a2c', r: 0.6 }).tube([[s * w * 0.35, h / 2, 0], [s * w * 0.35, h / 2 + 0.5, 0]], 0.006, 3).look({ c: BRASS, m: 0.7, r: 0.4 });
  const grid = (z: number, flip: number) =>
    [0, 1, 2, 3, 4, 5].map((j) =>
      Array.from({ length: 5 }, (_, i): P3 => {
        const [u, v] = [i / 4, j / 5];
        return [flip * (0.5 - u) * w, h / 2 - (1 - v) * h, z + 0.035 * Math.sin(u * 7 + v * 3) * (1 - v)];
      }),
    );
  // One picture on each face, each the right way round.
  for (const f of [1, -1]) k.look({ c: p.color ?? '#ffffff', r: 0.95, uv: p.style === 'plain' ? undefined : tile(p.text ?? `ad${(p.variant ?? 0) % 4}`) }).sheet(grid(f * -0.004, f), false);
};

/** A menu board over a stall or counter, `size` w x h (centre at the origin), `text` the menu. */
const menuBoard: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  k.look({ c: '#2a2422', r: 0.5 }).box(w + 0.12, h + 0.12, 0.1, 0, 0, 0, 0.03);
  k.look({ c: '#fff', r: 0.4, e: 0.8, uv: tile(`menu-${p.text}`) }).panel(w, h, 0, 0, -0.053);
};

/**
 * A shop wall's dressing, `size` w x h, facing -z from the wall at the origin: skirting, the shop's own finish in `color`
 * and `color2`, and a moulded cornice. Styles: 'stripes' panelled wainscot under a striped paper; 'tiles' glazed tiles to
 * head height with a border; 'boards' tall painted planks; 'panels' big framed panels; 'diamonds' a harlequin band;
 * 'slats' upright battens; 'neon' dark with glowing lines (arcade).
 */
const wallDress: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  const c = p.color ?? '#5a4a40';
  const c2 = p.color2 ?? '#a08050';
  const style = p.style ?? 'stripes';
  const run = (o: readonly P2[], y: number, look: { c: string; r?: number; m?: number; e?: number }) => k.look(look).at(0, y, 0, () => k.extrude(o, -w / 2, w / 2, true), 0, PI / 2);
  /** `n` upright strips `sw` wide from y0 to y1. */
  const strips = (n: number, sw: number, y0: number, y1: number, z: number) => {
    for (let i = 0; i < n; i++) k.panel(sw, y1 - y0, -w / 2 + ((i + 0.5) * w) / n, (y0 + y1) / 2, z);
  };
  k.look({ c, r: 0.85 }).panel(w, h, 0, h / 2, -0.012);
  if (k.level < 0) {
    // Far off: the field and its lower half only.
    if (style === 'tiles') k.look({ c: c2, r: 0.18 }).panel(w, 1.75, 0, 1.0, -0.02);
    else if (style === 'slats') k.look({ c: c2, r: 0.6 }).panel(w, 2.1, 0, 1.2, -0.02);
    else if (style === 'neon') k.look({ c: '#58e0d0', e: 3.2 }).panel(w, 0.05, 0, 1.1, -0.03).look({ c: c2, e: 3.2 }).panel(w, 0.05, 0, 2.78, -0.03);
    else if (style === 'stripes' || style === 'diamonds') k.look({ c: WOOD, r: 0.6 }).panel(w, 0.95, 0, 0.62, -0.02).look({ c: c2, r: 0.7 }).panel(w, 0.07, 0, style === 'stripes' ? 2.65 : 1.6, -0.02);
    else for (const y of style === 'boards' ? [1.53, h - 0.72] : [0.45, 3.05]) k.look({ c: c2, r: 0.5 }).panel(w, 0.06, 0, y, -0.02);
    return;
  }
  run([[0, 0], [0.05, 0], [0.05, 0.12], [0.02, 0.17], [0, 0.17]], 0, { c: style === 'tiles' ? '#8a8478' : WOOD, r: 0.6 });
  run([[0, 0], [0.04, 0], [0.06, 0.05], [0.14, 0.12], [0.15, 0.17], [0, 0.17]], h - 0.17, { c: '#a09684', r: 0.7 });
  const rail = (y: number, look: { c: string; r?: number; m?: number; e?: number }) => run([[0, 0], [0.03, 0], [0.05, 0.03], [0.05, 0.05], [0, 0.07]], y, look);
  switch (style) {
    case 'tiles': {
      k.look({ c: c2, r: 0.18 }).panel(w, 1.75, 0, 1.0, -0.02);
      k.look({ c: '#2a2622', r: 0.9 });
      for (let y = 0.45; y < 1.8; y += 0.3) k.panel(w, k.by(0.02, 0.02, 0.016, 0.014), 0, y, -0.0215);
      if (k.level > 0) strips(Math.round(w / 0.6), 0.018, 0.17, 1.86, -0.0215);
      k.look({ c, r: 0.25 }).panel(w, 0.14, 0, 1.94, -0.021);
      rail(2.02, { c: '#8a8478', r: 0.4 });
      break;
    }
    case 'boards': {
      k.look({ c: '#1c1612', r: 0.95 });
      strips(Math.round(w / 0.42), 0.03, 0.17, h - 0.17, -0.014);
      rail(1.5, { c: c2, r: 0.5 });
      rail(h - 0.75, { c: c2, r: 0.5 });
      break;
    }
    case 'panels': {
      const n = Math.max(2, Math.round(w / 2.4));
      for (let i = 0; i < n; i++) {
        const [pw, x] = [w / n - 0.45, -w / 2 + ((i + 0.5) * w) / n];
        k.look({ c: c2, r: 0.5 });
        for (const [bw, bh, dx, dy] of [[pw, 0.05, 0, 0.45], [pw, 0.05, 0, 3.05], [0.05, 2.6, -pw / 2, 1.75], [0.05, 2.6, pw / 2, 1.75]]) k.box(bw, bh, 0.03, x + dx, dy, -0.025, 0);
      }
      break;
    }
    case 'diamonds': {
      k.look({ c: WOOD, r: 0.6 }).panel(w, 0.95, 0, 0.62, -0.02);
      rail(1.08, { c: c2, r: 0.45 });
      rail(2.05, { c: c2, r: 0.45 });
      const n = Math.round(w / 0.62);
      k.look({ c: c2, r: 0.8 });
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + ((i + 0.5) * w) / n;
        const d = ([[0, -0.42], [-w / n / 2, 0], [0, 0.42], [w / n / 2, 0]] as const).map(([a, b]) => k.v(x + a, 1.6 + b, -0.016, 0, 0, -1));
        k.quad(d[0], d[1], d[2], d[3]);
      }
      break;
    }
    case 'slats': {
      k.look({ c: c2, r: 0.55 });
      strips(Math.round(w / 0.3), 0.13, 0.17, 2.3, -0.03);
      rail(2.3, { c: WOOD, r: 0.5 });
      break;
    }
    case 'neon': {
      k.look({ c: '#120e24', r: 0.5 }).panel(w, 0.95, 0, 0.62, -0.02);
      rail(1.08, { c: '#58e0d0', e: 3.2 });
      rail(2.75, { c: c2, e: 3.2 });
      // Zigzags of tube between the lines, one colour after another.
      const n = Math.max(2, Math.round(w / 3.2));
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + ((i + 0.5) * w) / n;
        const zig = [-1.2, -0.72, -0.24, 0.24, 0.72, 1.2].map((dx, j): P3 => [x + dx, j % 2 ? 2.45 : 2.0, -0.05]);
        k.look({ c: ['#ffd23a', '#58e0d0', '#ff5a9a'][i % 3], e: 3.4 }).tube(zig, 0.02, 4);
      }
      break;
    }
    default: {
      k.look({ c: WOOD, r: 0.6 }).panel(w, 0.9, 0, 0.6, -0.024);
      rail(1.05, { c: WOOD, r: 0.5 });
      rail(2.62, { c: c2, r: 0.5 });
      const n = Math.max(2, Math.round(w / 1.25));
      for (let i = 0; i < n; i++) k.look({ c: '#4a3222', r: 0.55 }).panel(w / n - 0.26, 0.6, -w / 2 + ((i + 0.5) * w) / n, 0.61, -0.027);
      k.look({ c: c2, r: 0.85 });
      strips(Math.round(w / 0.55), 0.07, 1.14, 2.62, -0.0135);
    }
  }
};

/**
 * A shop's hung ceiling, `size` w x d, at the origin facing down: a clean painted field in `color` with battens in
 * `color2`; style 'tiles' a square grid, 'planks' long boards, 'dark' the arcade's: black with glowing lines.
 */
const ceiling: PropBuilder = (k, p) => {
  const [w, , d] = p.size!;
  const under = (cw: number, cd: number, x: number, y: number, z: number) => k.at(x, y, z, () => k.flat(cw, cd), PI);
  k.look({ c: p.color ?? '#8a8070', r: 0.9 });
  under(w, d, 0, -0.03, 0);
  k.look({ c: p.color2 ?? '#4a4238', r: 0.8 });
  const [nx, nz] = p.style === 'planks' ? [0, Math.round(d / 0.7)] : p.style === 'dark' ? [Math.round(w / 2.4), 0] : [Math.round(w / 1.2), Math.round(d / 1.2)];
  for (let i = 1; i < nx; i++) under(0.05, d, -w / 2 + (i * w) / nx, -0.034, 0);
  for (let i = 1; i < nz; i++) under(w, 0.05, 0, -0.034, -d / 2 + (i * d) / nz);
};

/**
 * The arcade's ceiling lights, `size` w x d, hanging from the origin: round air ducts, loops and bars of neon, and three
 * hanging signs. All glow, no lamps: the coloured light on walls and floor is drawn (wash, sheen).
 */
const arcadeLights: PropBuilder = (k, p) => {
  const [w, , d] = p.size!;
  // Two spiral ducts with hoops.
  for (const z of [-d * 0.3, d * 0.33]) {
    k.look({ c: '#55585e', m: 0.6, r: 0.4 }).tube([[-w / 2, -0.38, z], [0, -0.38, z], [w / 2, -0.38, z]], 0.26, 10);
    k.look({ c: '#2f3136', m: 0.5, r: 0.5 });
    for (let i = 0; i <= 6; i++) k.at(-w / 2 + (i * w) / 6, -0.38, z, () => k.ring(0.27, 0.025, 0, 0, 0, 14, 4), 0, 0, PI / 2);
  }
  // Hanging loops of tube.
  const loops: [number, number, string][] = [[-w * 0.33, 0, '#ff5ac0'], [0, d * 0.03, '#58e0f0'], [w * 0.33, 0, '#ffb03a']];
  for (const [x, z, c] of loops) {
    k.look({ c: '#1a1a1e', r: 0.6 });
    for (const s of [-1, 1]) k.tube([[x + s * 0.8, 0, z], [x + s * 0.8, -1.05, z]], 0.008, 3);
    k.look({ c, e: 4 }).at(x, -1.08, z, () => k.ring(1.0, 0.035, 0, 0, 0, 26, 5));
    k.look({ c: '#24242a', r: 0.5, m: 0.4 }).at(x, -1.03, z, () => k.ring(1.0, 0.05, 0, 0, 0, 26, 4));
  }
  // Bars of light running front to back.
  for (let i = 0; i < 5; i++) k.look({ c: ['#a060ff', '#ff5a9a', '#58e0d0', '#ffd23a', '#5a90ff'][i], e: 3.4 }).box(0.05, 0.04, d * 0.86, -w * 0.42 + i * w * 0.21, -0.07, 0, 0);
};

/** A sign hanging on two rods, facing -z and +z: `text` in neon capitals on a dark board, `size[0]` wide, `size[1]` drop. */
const hangSign: PropBuilder = (k, p) => {
  const [w, drop] = p.size!;
  k.look({ c: '#2a2a2e', r: 0.5, m: 0.5 });
  for (const s of [-1, 1]) k.tube([[s * w * 0.38, 0, 0], [s * w * 0.38, -drop, 0]], 0.012, 3);
  k.look({ c: '#17131f', r: 0.5 }).box(w, 0.56, 0.08, 0, -drop - 0.28, 0, 0.02);
  for (const y of [0, PI])
    k.at(0, -drop - 0.28, 0, () => {
      tubes(k, p.text ?? '', 0.3, 0, -0.15, -0.085, p.color ?? '#ffd23a', false, { r: 0.02, max: w - 0.3 });
      k.look({ c: p.color2 ?? '#ff5a9a', e: 3.4 }).tube(roundRect(w - 0.08, 0.48, 0.1, 2).map(([a, b]): P3 => [a, b, -0.055]), 0.012, 3, true);
    }, 0, y);
};

/** Coloured light lying on a wall, `size` w x h, facing -z with its middle at the origin (light only; never hit). */
const wash: PropBuilder = (k, p) => halo(k, p.size![0], p.size![1], 0, 0, -0.035, p.color ?? '#ff5ac0', (p.variant ?? 16) / 100);

/** The cladding under a ramp climbing toward +x from the origin, `size` run x rise x width: panelled wedge sides. */
const rampSkirt: PropBuilder = (k, p) => {
  const [run, rise, w] = p.size!;
  const m = rise / run;
  for (const s of [-1, 1]) {
    const [a, b] = [s * (w / 2 - 0.04), (s * w) / 2].sort((x, y) => x - y);
    k.look({ c: '#6f6a66', r: 0.5, m: 0.3 }).extrude([[0, 0], [0.62, 0], [run, rise - 0.42], [run, rise - 0.03]], a, b, false, [run * 0.6, rise * 0.55]);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const [x0, x1] = [0.62 + ((run - 0.62) * i) / n, 0.62 + ((run - 0.62) * (i + 1)) / n];
      const y = (x: number) => Math.max(0.02, (x - 0.62) * ((rise - 0.42) / (run - 0.62)));
      k.look({ c: i % 2 ? (p.color ?? '#5a4a46') : '#4a423e', r: 0.7 }).extrude([[x0 + 0.02, 0], [x1 - 0.02, 0], [x1 - 0.02, y(x1)], [x0 + 0.02, y(x0)]], s > 0 ? a - 0.01 : a, s > 0 ? b : b + 0.01);
    }
    k.look({ c: BRASS, m: 0.7, r: 0.35 }).tube([[0.62, 0, (s * w) / 2], [run, (run - 0.62) * m * ((rise - 0.42) / (run - 0.62) / m), (s * w) / 2]], 0.02, 5);
  }
  k.look({ c: '#4a423e', r: 0.7 }).box(0.03, rise - 0.42, w, run - 0.02, (rise - 0.42) / 2, 0, 0);
};

/** A striped shop awning `size` w x drop x reach, high edge on the wall at the origin, reaching out along -z. */
const awning: PropBuilder = (k, p) => {
  const [w, drop, reach] = p.size!;
  const n = Math.max(6, Math.round(w / 0.42));
  const [a, b] = [p.color ?? '#8a3034', p.color2 ?? '#cfc2a4'];
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + (i * w) / n;
    const x1 = x0 + w / n;
    k.look({ c: i % 2 ? a : b, r: 0.9 });
    k.sheet([0, 0.35, 0.7, 1].map((t) => [x0, x1].map((x): P3 => [x, -drop * t ** 1.3, -reach * t])));
    k.extrude([[x0, -drop], [x0, -drop - 0.12], ...arc((x0 + x1) / 2, -drop - 0.12, w / n / 2, PI, 2 * PI, 5, 0.08).slice(1, -1), [x1, -drop - 0.12], [x1, -drop]], -reach - 0.006, -reach + 0.006);
  }
  k.look({ c: '#2a2a2c', r: 0.5, m: 0.5 }).tube([[-w / 2, -drop, -reach + 0.02], [w / 2, -drop, -reach + 0.02]], 0.02, 5);
  for (const s of [-1, 1]) k.tube([[(s * w) / 2, -drop, -reach], [(s * w) / 2, -drop - 0.1, 0]], 0.014, 4);
};

/**
 * A shop front's dressing over a plain wall `size` w x h, facing -z: plinth, pilasters either side of the 7 m door with
 * caps and bases, a moulded cornice, door trim, and frames, sills and mullions for the two 3 m windows at x ±6.6.
 */
const shopfront: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  const c = p.color ?? '#5a4a40';
  const trim = p.color2 ?? BRASS;
  const z = -0.15;
  // Pilasters, fluted.
  for (const x of [-9.6, -4.05, 4.05, 9.6]) {
    if (Math.abs(x) + 0.3 > w / 2) continue;
    k.look({ c, r: 0.55 }).block(0.52, h - 0.7, 0.12, x, 0.16, z - 0.05, 0.02).block(0.68, 0.32, 0.18, x, 0, z - 0.07, 0.03).block(0.66, 0.09, 0.18, x, 3.02, z - 0.07, 0.03).block(0.6, 0.12, 0.15, x, 2.9, z - 0.06, 0.04);
    k.fine(() => {
      for (const f of [-0.14, 0, 0.14]) k.look({ c: '#2a2220', r: 0.7 }).block(0.045, 2.3, 0.012, x + f, 0.46, z - 0.112, 0.005);
    });
    k.look({ c: trim, r: 0.35, m: 0.6 }).box(0.7, 0.03, 0.2, x, 0.335, z - 0.07, 0.01);
  }
  // Cornice: a stepped moulding running along the top, and a picture rail over the door.
  const run = (o: readonly P2[], y: number, col: string, m = 0) => {
    // Profile [out, up], extruded along x.
    k.look({ c: col, r: m ? 0.35 : 0.55, m });
    k.at(0, y, z, () => k.extrude(o.map(([a, b]): P2 => [a, b]), -w / 2 + 0.02, w / 2 - 0.02, true), 0, PI / 2);
  };
  run([[0, 0], [0.06, 0], [0.08, 0.04], [0.17, 0.12], [0.2, 0.13], [0.2, 0.18], [0, 0.18]], h - 0.24, c);
  run([[0, 0], [0.07, 0], [0.08, 0.02], [0.08, 0.05], [0, 0.07]], 3.16, trim, 0.6);
  // Door trim.
  k.look({ c: trim, r: 0.35, m: 0.6 }).tube([[-3.5, 0.02, z - 0.01], [-3.5, 3.08, z - 0.01], [3.5, 3.08, z - 0.01], [3.5, 0.02, z - 0.01]], 0.035, 5);
  for (const s of [-1, 1]) {
    const x = s * 6.6;
    // Window: sill, frame, two mullions with a transom bar (paint flies between them, as before).
    k.look({ c: '#8a8278', r: 0.6 }).box(3.3, 0.07, 0.5, x, 1.0, 0, 0.025);
    k.look({ c, r: 0.5 }).tube([[x - 1.5, 1.0, z - 0.01], [x - 1.5, 2.8, z - 0.01], [x + 1.5, 2.8, z - 0.01], [x + 1.5, 1.0, z - 0.01]], 0.05, 6);
    // Panels under the window, tiled in relief.
    k.part(() => {
      for (let i = 0; i < 4; i++) k.look({ c, r: 0.5 }).box(0.62, 0.52, 0.05, x - 1.05 + i * 0.7, 0.55, z - 0.015, 0.02);
    });
    k.fine(() => {
      for (let i = 0; i < 4; i++) k.look({ c: trim, r: 0.4, m: 0.5 }).tube(roundRect(0.46, 0.36, 0.03, 1, x - 1.05 + i * 0.7, 0.55).map(([a, b]): P3 => [a, b, z - 0.042]), 0.008, 3, true);
    });
  }
};

/** Dress for a square pillar `size` w x h: chamfered casing, base, capital and glowing collar. */
const pillar: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  const oct = (r: number): P2[] => Array.from({ length: 8 }, (_, i) => [Math.cos(PI / 8 + (i * PI) / 4) * r, Math.sin(PI / 8 + (i * PI) / 4) * r]);
  const c = p.color ?? '#6a5a4e';
  const slab = (r: number, y0: number, y1: number) => k.at(0, 0, 0, () => k.extrude(oct(r), -y1, -y0), PI / 2);
  const r = w * 0.72;
  k.look({ c, r: 0.5 });
  slab(r, 0.3, h - 0.35);
  slab(r * 1.22, 0, 0.24);
  slab(r * 1.12, 0.24, 0.32);
  slab(r * 1.14, h - 0.5, h - 0.36);
  slab(r * 1.35, h - 0.36, h - 0.12);
  k.look({ c: BRASS, m: 0.7, r: 0.35 }).ring(r * 1.05, 0.02, 0, 0.36, 0, 24, 5).ring(r * 1.05, 0.02, 0, h - 0.54, 0, 24, 5);
  if (p.color2) k.look({ c: p.color2, e: 3.04 }).ring(r * 1.14, 0.022, 0, h - 0.66, 0, 24, 5);
};

/** A railing's turned post (a plain rod on the low tier). */
const post = (k: Kit, h: number, x: number, z: number) => {
  k.look({ c: '#6a6660', m: 0.65, r: 0.4 });
  if (k.level <= 0) k.box(0.045, h, 0.045, x, h / 2, z, 0);
  else k.lathe([[0.05, 0], [0.05, 0.05], [0.024, 0.09], [0.024, h - 0.1], [0.036, h - 0.06], [0.036, h]], 8, x, 0, z);
};

/**
 * Railing dress along x, `size` length x height: turned posts, a round top rail and a foot rail (the glass stays the
 * map's own). `style` 'low' leaves the top rail out (a stair's handrail runs there).
 */
const rails: PropBuilder = (k, p) => {
  const [w, h] = p.size!;
  const n = Math.max(1, Math.round(w / 1.6));
  k.look({ c: p.color ?? '#a08a5a', m: 0.7, r: 0.35 }).tube([[-w / 2, h + 0.03, 0], [w / 2, h + 0.03, 0]], 0.042, 7);
  k.look({ c: '#4a4846', m: 0.6, r: 0.45 }).box(w, 0.05, 0.14, 0, 0.025, 0, 0.015);
  for (let i = 0; i <= n; i++) post(k, h, -w / 2 + (i * w) / n, 0);
};

/** A sloping handrail beside a ramp climbing toward +x from the origin, `size` run x rise: round rail on brackets, foot rail. */
const slopeRail: PropBuilder = (k, p) => {
  const [run, rise] = p.size!;
  const at = (t: number, y: number): P3 => [run * t, rise * t + y, 0];
  k.look({ c: '#a08a5a', m: 0.7, r: 0.35 }).tube([[-0.3, 1.02, 0], at(0, 1.04), at(1, 1.04), [run + 0.3, rise + 1.02, 0]], 0.042, 7);
  k.look({ c: '#4a4846', m: 0.6, r: 0.45 }).tube([at(0, 0.04), at(1, 0.04)], 0.04, 5);
  for (let i = 0; i <= 5; i++) k.look({ c: '#6a6660', m: 0.65, r: 0.4 }).tube([at(i / 5, 0), at(i / 5, 1.02)], 0.024, 6);
};

/** The same round a half circle of radius `size[0]` (centre at the origin, bulging toward +x), height `size[1]`. */
const railsRound: PropBuilder = (k, p) => {
  const [r, h] = p.size!;
  const at = (n: number) => Array.from({ length: n + 1 }, (_, i) => -PI / 2 + (PI * i) / n);
  // The glass stands in six flat panes, so the rail follows their corners.
  const pts = at(6);
  k.look({ c: p.color ?? '#a08a5a', m: 0.7, r: 0.35 }).tube(pts.flatMap((a, i): P3[] => (i === 6 ? [[Math.cos(a) * r, h + 0.03, Math.sin(a) * r]] : [0, 0.5].map((t): P3 => [(Math.cos(a) * (1 - t) + Math.cos(pts[i + 1]) * t) * r, h + 0.03, (Math.sin(a) * (1 - t) + Math.sin(pts[i + 1]) * t) * r]))), 0.042, 7);
  k.look({ c: '#4a4846', m: 0.6, r: 0.45 }).tube(pts.map((a): P3 => [Math.cos(a) * r, 0.03, Math.sin(a) * r]), 0.045, 5);
  for (const a of pts) post(k, h, Math.cos(a) * r, Math.sin(a) * r);
};

/** Slab edge moulding along x (`size` length x drop): a stepped fascia under the walkway's lip, facing -z. */
const fascia: PropBuilder = (k, p) => {
  const [w] = p.size!;
  k.at(0, 0, 0, () => {
    k.look({ c: p.color ?? '#6a5f55', r: 0.6 }).extrude([[0, -0.44], [0.05, -0.44], [0.07, -0.38], [0.12, -0.34], [0.12, -0.14], [0.17, -0.1], [0.2, -0.04], [0.2, 0.0], [0, 0.0]], -w / 2, w / 2, true, [0.02, -0.05]);
  }, 0, PI / 2);
  k.look({ c: p.color2 ?? '#7a58b0', r: 0.4, e: 2.47 }).tube([[-w / 2, -0.24, -0.145], [w / 2, -0.24, -0.145]], 0.022, 5);
};

/** The same round a half circle (centre at the origin, bulging toward +x): `size[0]` radius, facing the middle, with a lip on top
 *  that covers the slab's stepped edge (0.5 m strips, see atriumHoles in maps/mall.ts). */
const fasciaRound: PropBuilder = (k, p) => {
  const r = p.size![0] - 0.34;
  k.look({ c: p.color ?? '#6a5f55', r: 0.6 }).lathe([[r + 0.36, 0.008], [r - 0.2, 0.008], [r - 0.2, -0.04], [r - 0.17, -0.1], [r - 0.12, -0.14], [r - 0.12, -0.34], [r - 0.07, -0.38], [r - 0.05, -0.44], [r + 0.6, -0.44]], 40, 0, 0, 0, PI, -PI / 2);
  k.look({ c: p.color2 ?? '#7a58b0', r: 0.4, e: 2.47 }).tube(Array.from({ length: 25 }, (_, i): P3 => [Math.cos(-PI / 2 + (PI * i) / 24) * (r - 0.145), -0.24, Math.sin(-PI / 2 + (PI * i) / 24) * (r - 0.145)]), 0.022, 5);
};

/** A hanging lamp over a walkway or table: enamel shade on a cord, `size[1]` cord length; `variant` 1 is out. */
const pendant: PropBuilder = (k, p) => {
  const drop = p.size?.[1] ?? 0.9;
  const lit = p.variant !== 1;
  k.look({ c: INK, r: 0.6 }).tube([[0, 0, 0], [0, -drop, 0]], 0.009, 3);
  k.look({ c: p.color ?? '#3a4a44', r: 0.4, m: 0.3 }).lathe([[0.27, -0.2], [0.24, -0.1], [0.1, -0.02], [0.05, 0.06], [0, 0.07]], 16, 0, -drop, 0);
  k.look({ c: lit ? '#fff0c8' : '#6a665c', r: 0.6, e: lit ? 1.0 : 0 }).lathe([[0, -0.1], [0.23, -0.12], [0.265, -0.2]], 16, 0, -drop, 0);
  if (lit) k.look({ c: '#fff4d8', e: 3.8 }).ball(0.055, 0.065, 0.055, 0, -drop - 0.15, 0, 7);
};

/** A round recessed ceiling lamp; `variant` 1 is out. */
const downlight: PropBuilder = (k, p) => {
  if (k.level < 0) {
    k.look(p.variant === 1 ? { c: '#3a3834', r: 0.5 } : { c: '#fff0cc', e: 3.8 }).at(0, -0.015, 0, () => k.flat(0.26, 0.26), PI);
    return;
  }
  k.look({ c: '#8a867c', r: 0.4, m: 0.4 }).lathe([[0.13, -0.02], [0.2, -0.03], [0.21, 0]], 12);
  k.look(p.variant === 1 ? { c: '#3a3834', r: 0.5 } : { c: '#fff0cc', e: 3.8 }).lathe([[0, -0.012], [0.135, -0.018]], 10);
};

/** An over-door exit light, facing -z. */
const exitSign: PropBuilder = (k) => {
  k.look({ c: '#1f3a2a', r: 0.4, e: 0.35 }).box(0.72, 0.28, 0.08, 0, 0, -0.04, 0.015);
  tubes(k, 'EXIT', 0.15, 0, -0.075, -0.09, '#8affb0', false, { r: 0.013, e: 2.85 });
};

/** A lift doorway's dress, facing -z, `size[0]` wide: brass surround and a floor dial of lamps. */
const liftDoor: PropBuilder = (k, p) => {
  const w = p.size![0];
  k.look({ c: BRASS, m: 0.75, r: 0.35 }).tube([[-w / 2, 0.02, 0], [-w / 2, 2.52, 0], [w / 2, 2.52, 0], [w / 2, 0.02, 0]], 0.03, 6);
  k.at(0, 2.86, -0.02, () => {
    k.look({ c: '#2a2624', r: 0.5 }).extrude([...arc(0, 0, 0.42, 0, PI, 14)], -0.05, 0, true, [0, 0.12]);
    k.look({ c: BRASS, m: 0.75, r: 0.35 }).tube([...arc(0, 0, 0.42, 0, PI, 14)].map(([a, b]): P3 => [a, b, -0.05]), 0.018, 5, true);
    for (let i = 0; i < 3; i++) k.look({ c: '#ffd890', e: i === (p.variant ?? 0) ? 2 : 0.25, r: 0.4 }).ball(0.04, 0.04, 0.02, Math.cos(PI - 0.5 - i * 1.07) * 0.28, Math.sin(PI - 0.5 - i * 1.07) * 0.28, -0.055, 8);
  });
};

/** Ceiling coffers over a walkway: `size` w x d, beams along both ways with a small moulding, hanging at the origin. */
const coffers: PropBuilder = (k, p) => {
  const [w, , d] = p.size!;
  const n = Math.max(1, Math.round(w / 3.2));
  k.look({ c: p.color ?? '#574e46', r: 0.7 });
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 + (i * w) / n;
    k.box(0.22, 0.16, d, x, -0.08, 0, 0.03).box(0.34, 0.05, d, x, -0.025, 0, 0.015);
  }
  for (const s of [-1, 1]) k.box(w, 0.16, 0.22, 0, -0.08, (s * d) / 2, 0.03).box(w, 0.05, 0.34, 0, -0.025, (s * d) / 2, 0.015);
};

/** A soft pool of coloured light on a polished floor under a sign, `size` w x d (drawn see-through; no paint on it). */
const sheen: PropBuilder = (k, p) => {
  const [w, , d] = p.size!;
  // Fades out by columns and rows of changing opacity.
  const nx = 8;
  const nz = 5;
  const c = p.color ?? '#e0508a';
  const s = p.variant ? p.variant / 100 : 0.16;
  const f = (i: number, n: number) => Math.sin((PI * i) / n) ** 1.2;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const v = [[i + 1, j], [i, j], [i, j + 1], [i + 1, j + 1]].map(([a, b]) => k.look({ c, r: 1, e: 1.0, a: Math.min(0.99, s * f(a, nx) * f(b, nz)) }).v(-w / 2 + (a * w) / nx, 0.014, -d / 2 + (b * d) / nz, 0, 1, 0));
      k.quad(v[0], v[1], v[2], v[3]);
    }
};

/** The food court's stall: tiled counter front, hood with lamps, awning and back shelves come from other props; this is its arch. */
const stallArch: PropBuilder = (k, p) => {
  const w = p.size![0];
  k.look({ c: WOOD, r: 0.6 });
  for (const s of [-1, 1]) k.block(0.22, 3.1, 0.22, (s * w) / 2, 0, 0, 0.03).block(0.32, 0.2, 0.32, (s * w) / 2, 0, 0, 0.03).block(0.32, 0.12, 0.32, (s * w) / 2, 3.0, 0, 0.03);
  k.block(w + 0.4, 0.24, 0.24, 0, 3.1, 0, 0.04);
  k.look({ c: p.color ?? '#d9682a', e: 3.23 }).tube([[-w / 2 - 0.15, 3.05, -0.14], [w / 2 + 0.15, 3.05, -0.14]], 0.02, 5);
  for (let i = 0; i < 5; i++)
    k.at(-w / 2 + ((i + 0.5) * w) / 5, 3.1, 0, () => {
      k.look({ c: INK, r: 0.6 }).tube([[0, 0, 0], [0, -0.38, 0]], 0.007, 3);
      k.look({ c: STEEL, m: 0.6, r: 0.4 }).lathe([[0.15, -0.52], [0.13, -0.45], [0.04, -0.38], [0, -0.37]], 12);
      k.look({ c: '#ffe2a8', e: 3.61 }).ball(0.05, 0.05, 0.05, 0, -0.5, 0, 6);
    });
};

/** A model of a noodle bowl, pizza slice or taco on top of a stall's arch, about 1 m across; `variant` picks. */
const giantFood: PropBuilder = (k, p) => {
  const v = p.variant ?? 0;
  if (v === 0) {
    k.look({ c: '#a8322e', r: 0.3 }).lathe([[0.22, 0], [0.24, 0.05], [0.52, 0.28], [0.6, 0.5], [0.57, 0.5], [0.5, 0.36]], 24);
    k.look({ c: '#e0d4b8', r: 0.4 }).ring(0.595, 0.02, 0, 0.45, 0, 24, 4);
    k.look({ c: '#d8b060', r: 0.6 });
    for (let i = 0; i < 9; i++) k.at(0, 0.42, 0, () => k.ring(0.16 + 0.03 * (i % 4), 0.03, 0.2 * Math.cos(i * 2.2), 0.02 * (i % 3), 0.2 * Math.sin(i * 2.2), 14, 5), 0.25 * Math.sin(i), i, 0);
    k.look({ c: '#f0e8d8', r: 0.5 }).ball(0.13, 0.06, 0.1, 0.16, 0.5, -0.2, 9).look({ c: '#e0a030', r: 0.5 }).ball(0.06, 0.04, 0.05, 0.16, 0.54, -0.2, 7);
    k.look({ c: WOOD, r: 0.5 }).tube([[-0.3, 0.45, 0.1], [0.35, 1.1, 0.2]], 0.018, 5).tube([[-0.22, 0.45, 0.16], [0.46, 1.06, 0.26]], 0.018, 5);
  } else if (v === 1) {
    k.look({ c: '#d8a040', r: 0.6 }).extrude([[0, 0], [0.52, 0.86], [-0.52, 0.86]], -0.06, 0.06, false);
    k.look({ c: '#b87838', r: 0.75 }).tube([[-0.55, 0.88, 0], [-0.2, 0.96, 0], [0.2, 0.96, 0], [0.55, 0.88, 0]], 0.1, 8);
    k.look({ c: '#a82a24', r: 0.5 });
    for (const [x, y] of [[0, 0.32], [-0.17, 0.62], [0.2, 0.68], [0.05, 0.8]]) for (const s of [-1, 1]) k.at(x, y, s * 0.06, () => k.ball(0.1, 0.1, 0.02, 0, 0, 0, 12, 4));
    k.look({ c: '#e0b050', r: 0.5 });
    for (const [x, y, l] of [[-0.14, 0.24, 0.16], [0.24, 0.4, 0.22], [-0.3, 0.5, 0.12]]) k.tube([[x, y, -0.03], [x, y - l, -0.05]], (t) => 0.035 - 0.01 * t, 6);
  } else {
    const shell = arc(0, 0.1, 0.6, 0, PI, 14, 0.62);
    for (const s of [-1, 1]) k.look({ c: '#d0a040', r: 0.7 }).at(0, 0, s * 0.1, () => k.extrude(shell, -0.025, 0.025, true, [0, 0.3]), s * 0.16);
    for (let i = 0; i < 18; i++) k.look({ c: ['#5f9a3a', '#b83a2a', '#e8c860', '#6a3a22'][i % 4], r: 0.7 }).ball(0.09, 0.07, 0.08, Math.cos(0.25 + (i / 17) * 2.64) * 0.57, 0.12 + Math.sin(0.25 + (i / 17) * 2.64) * 0.6, (i % 3) * 0.05 - 0.05, 7, 5);
  }
};

export const BUILD_PROPS = { sign, blade, banner, menuBoard, wallDress, ceiling, arcadeLights, hangSign, wash, rampSkirt, awning, shopfront, pillar, rails, slopeRail, railsRound, fascia, fasciaRound, pendant, downlight, exitSign, liftDoor, coffers, sheen, stallArch, giantFood } satisfies Record<string, PropBuilder>;
