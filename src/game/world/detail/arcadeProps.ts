import { GAMES, part, tile } from './atlas';
import { arc, FX, Kit, roundRect, type P2, type P3, type Pool } from './geoKit';
import { blobPool, eyes, lump, nose, type Blob } from './blobs';
import { INK, oneOf, pick, STEEL, type PropBuilder } from './propTypes';

/** Cabinet colours: body, moulding glow. */
const CABINETS: [string, string][] = [
  ['#2b2466', '#59d8f0'],
  ['#7a2438', '#ffb13a'],
  ['#1f5a44', '#ffe07a'],
  ['#25282e', '#ff6fb0'],
  ['#8a3a1c', '#ffd23a'],
  ['#4a2370', '#7affc8'],
  ['#1b3450', '#ffae3c'],
  ['#155064', '#9adfff'],
];
const PI = Math.PI;

/** Runs `f` with outlines drawn as a side view: outline x points to the front, extrusion depth runs across the prop. */
const side = (k: Kit, f: () => void) => k.at(0, 0, 0, f, 0, PI / 2, 0);

function buttons(k: Kit, n: number, x0: number, dx: number, y: number, z: number, seed = 0) {
  for (let i = 0; i < n; i++) k.look({ c: oneOf(['#e8483c', '#ffd23a', '#3aa0e0', '#f0f0f0', '#50c060'], i, seed), r: 0.3, e: 0.35 }).cyl(0.02, 0.017, 0.016, x0 + i * dx, y, z + (i % 2) * 0.035, 7);
}
function stick(k: Kit, x: number, y: number, z: number, c = '#d8322a') {
  k.look({ c: INK, r: 0.5 }).cyl(0.035, 0.03, 0.012, x, y, z, 8);
  k.look({ c: STEEL, r: 0.3, m: 0.8 }).cyl(0.008, 0.008, 0.08, x, y, z, 5, false);
  k.look({ c, r: 0.25 }).ball(0.026, 0.026, 0.026, x, y + 0.09, z, 8);
}
function coinDoor(k: Kit, y: number, z: number) {
  k.look({ c: '#3a3c40', r: 0.45, m: 0.7 }).box(0.26, 0.28, 0.02, 0, y, z, 0.008);
  k.fine(() => {
    for (const s of [-1, 1]) {
      k.look({ c: '#18181a', r: 0.5 }).box(0.075, 0.1, 0.012, s * 0.06, y + 0.05, z - 0.012, 0.004);
      k.look({ c: '#ff5a2a', e: 2.47 }).box(0.035, 0.045, 0.01, s * 0.06, y + 0.06, z - 0.018, 0);
    }
    k.look({ c: '#18181a', r: 0.5 }).box(0.09, 0.055, 0.012, 0, y - 0.08, z - 0.012, 0.004);
  });
}

/** An upright cabinet, 0.9 x 1.9 x 0.8: shaped sides with a glowing edge, lit marquee, playing screen, controls. */
const upright: PropBuilder = (k, p) => {
  const g = (p.variant ?? 0) % GAMES.length;
  const [body, glow] = CABINETS[g];
  const top: P2[] = [
    [[0.2, 1.58], [0.3, 1.66], [0.3, 1.86], [0.22, 1.9]] as P2[],
    [[0.16, 1.56], ...arc(0.06, 1.7, 0.2, -0.3, PI * 0.45, 5)] as P2[],
    [[0.34, 1.6], [0.26, 1.9]] as P2[],
  ][g % 3];
  const outline: P2[] = [[-0.39, 0], [0.33, 0], [0.3, 0.1], [0.3, 0.74], [0.39, 0.86], [0.38, 0.97], [0.12, 1.04], [0.02, 1.5], ...top, [-0.3, 1.9], [-0.39, 1.8]];
  side(k, () => {
    for (const s of [-1, 1]) {
      // Painted side art over the lower half, inside the moulding.
      k.at(0, 0, s * 0.447, () => k.look({ c: '#ffffff', r: 0.45, uv: part(`side${g % 4}`, 0, 0.3, 1, 1) }).panel(0.6, 0.84, s * 0.05, 0.53, 0), 0, s > 0 ? PI : 0);
      k.look({ c: body, r: 0.42 }).extrude(outline, s > 0 ? 0.405 : -0.445, s > 0 ? 0.445 : -0.405, false, [-0.12, 1.0]);
      // The moulding strip round the front edge glows.
      const edge = outline.slice(1, -1).map(([x, y]): P3 => [x + 0.004, y, s * 0.425]);
      k.look({ c: glow, r: 0.4, e: 1.0 }).tube(edge, 0.013, 4);
    }
  });
  k.look({ c: body, r: 0.5 }).block(0.82, 0.76, 0.62, 0, 0.06, 0.06, 0);
  k.look({ c: INK, r: 0.7 }).block(0.82, 1.1, 0.34, 0, 0.8, 0.22, 0);
  // Control deck, tilted toward the player.
  k.at(0, 0.965, -0.23, () => {
    k.look({ c: '#1d1d24', r: 0.35 }).box(0.82, 0.05, 0.31, 0, -0.02, 0, 0.015);
    k.fine(() => {
      stick(k, -0.22, 0.005, -0.02, oneOf(['#d8322a', '#ffd23a', '#3aa0e0'], g));
      buttons(k, 4, -0.04, 0.075, 0.005, -0.04, g);
      if (g % 2) stick(k, 0.32, 0.005, 0.02, '#3aa0e0');
    });
  }, -0.22);
  // The screen, leaning back behind a black surround.
  k.at(0, 1.29, -0.03, () => {
    k.look({ c: INK, r: 0.25 }).box(0.82, 0.54, 0.02, 0, 0, 0.02, 0);
    k.look({ c: '#ffffff', r: 0.15, e: 1.05, uv: tile(`game-${GAMES[g]}`), fx: FX.strip }).panel(0.62, 0.45, 0, 0, 0.005);
  }, 0.2);
  // Speaker shelf and marquee.
  k.look({ c: INK, r: 0.6 }).box(0.82, 0.03, 0.26, 0, 1.6, -0.07, 0);
  k.look({ c: '#ffffff', r: 0.3, e: 1.25, uv: tile(`marquee-${GAMES[g]}`) }).panel(0.8, 0.21, 0, 1.745, -0.235);
  k.look({ c: body, r: 0.5 }).box(0.82, 0.24, 0.3, 0, 1.755, -0.08, 0);
  coinDoor(k, 0.42, -0.255);
};

/** A driving game, 0.9 x 1.8 x 1.9: a seat on a sled in front of the screen, with a wheel and pedals. */
const racer: PropBuilder = (k, p) => {
  const c = p.color ?? '#a82a24';
  k.look({ c: '#22242a', r: 0.5 }).block(0.88, 0.14, 1.88, 0, 0, 0, 0.04);
  k.look({ c: '#59d8f0', e: 2.66 }).tube(roundRect(0.92, 1.92, 0.08, 2).map(([x, z]): P3 => [x, 0.035, z]), 0.013, 4, true);
  // Cabinet at the back.
  side(k, () => {
    const o: P2[] = [[-0.94, 0.1], [-0.12, 0.1], [-0.1, 0.62], [-0.02, 0.86], [-0.2, 0.98], [-0.36, 1.42], [-0.24, 1.5], [-0.26, 1.76], [-0.88, 1.8], [-0.94, 1.7]];
    for (const s of [-1, 1]) {
      k.look({ c, r: 0.35 }).extrude(o, s > 0 ? 0.4 : -0.44, s > 0 ? 0.44 : -0.4, false, [-0.5, 0.9]);
      k.look({ c: '#ffcf3a', e: 0.9 }).tube(o.slice(1, -1).map(([x, y]): P3 => [x, y, s * 0.42]), 0.012, 4);
    }
  });
  k.look({ c: INK, r: 0.6 }).block(0.8, 1.6, 0.42, 0, 0.12, 0.7, 0);
  k.look({ c, r: 0.4 }).block(0.8, 0.72, 0.36, 0, 0.12, 0.32, 0.03);
  k.at(0, 1.2, 0.3, () => {
    k.look({ c: INK, r: 0.3 }).box(0.8, 0.5, 0.06, 0, 0, 0.04, 0);
    k.look({ c: '#ffffff', r: 0.15, e: 1.05, uv: tile('game-race'), fx: FX.strip }).panel(0.68, 0.44, 0, 0, 0.005);
  }, 0.3);
  k.look({ c: '#ffffff', e: 1.25, uv: tile('marquee-race') }).panel(0.78, 0.22, 0, 1.63, 0.235);
  k.look({ c, r: 0.4 }).box(0.8, 0.26, 0.4, 0, 1.63, 0.45, 0);
  // Wheel on its column.
  k.at(0, 0.93, 0.05, () => {
    k.look({ c: '#1a1a1e', r: 0.45 }).ring(0.15, 0.018, 0, 0, 0, 18, 6);
    k.cyl(0.04, 0.03, 0.03, 0, -0.015, 0, 8);
    for (let i = 0; i < 3; i++) k.tube([[0, 0, 0], [Math.cos((i / 3) * PI * 2 + 0.5) * 0.14, 0, Math.sin((i / 3) * PI * 2 + 0.5) * 0.14]], 0.011, 4);
  }, -1.0);
  k.look({ c: '#55585e', m: 0.6, r: 0.4 }).tube([[0, 0.92, 0.07], [0, 0.78, 0.2]], 0.03, 6);
  // Bucket seat: a shaped shell with side wings.
  side(k, () => {
    const shell: P2[] = [[0.18, 0.22], [0.66, 0.2], [0.78, 0.34], [0.9, 1.06], [0.82, 1.18], [0.74, 1.12], [0.62, 0.48], [0.5, 0.4], [0.2, 0.42]];
    k.look({ c: '#1f2126', r: 0.7 }).extrude(shell, -0.22, 0.22, true, [0.62, 0.36]);
    for (const s of [-1, 1]) k.look({ c, r: 0.45 }).extrude([[0.2, 0.22], [0.68, 0.18], [0.82, 0.34], [0.93, 1.0], [0.72, 0.98], [0.56, 0.56], [0.2, 0.5]], s > 0 ? 0.22 : -0.29, s > 0 ? 0.29 : -0.22, true, [0.62, 0.38]);
  });
  k.look({ c: '#2a2c32', r: 0.6 }).block(0.3, 0.12, 0.4, 0, 0.13, -0.5, 0);
  k.fine(() => {
    k.look({ c: '#d8d8d8', r: 0.7 }).at(0, 0.98, -0.74, () => k.box(0.26, 0.1, 0.012, 0, 0, 0, 0.003), 0.15);
    for (const s of [-1, 1]) k.look({ c: STEEL, m: 0.8, r: 0.35 }).at(s * 0.1, 0.24, 0.08, () => k.box(0.08, 0.13, 0.015, 0, 0, 0, 0.004), 0.7);
  });
};

/** A two-player gliding-puck table, 1.3 x 0.85 (plus a score arch) x 2.4, long way along z. */
const puck: PropBuilder = (k) => {
  const [W, L] = [1.28, 2.38];
  const along = (f: () => void) => k.at(0, 0, 0, f, PI / 2);
  k.look({ c: '#1f3f78', r: 0.45 });
  along(() => k.extrude(roundRect(W - 0.12, L - 0.14, 0.2, 4), -0.72, -0.3, true));
  k.look({ c: '#e8483c', r: 0.4 });
  // The rail: a rounded rim standing over the playing surface.
  const rim = roundRect(W - 0.1, L - 0.1, 0.22, 4).map(([x, z]): P3 => [x, 0.8, z]);
  k.tube(rim, 0.05, 7, true);
  k.look({ c: '#59d8f0', e: 2.47 }).tube(rim.map(([x, , z]): P3 => [x * 1.01, 0.68, z * 1.005]), 0.014, 4, true);
  k.look({ c: '#dfe6ee', r: 0.12, uv: tile('puckTable') });
  k.at(0, 0.765, 0, () => k.flat(L - 0.2, W - 0.2), 0, PI / 2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.look({ c: '#2a2c32', r: 0.5, m: 0.5 }).cyl(0.05, 0.07, 0.32, sx * 0.42, 0, sz * 0.9, 8);
    k.look({ c: '#111', r: 0.7 }).cyl(0.07, 0.07, 0.03, sx * 0.42, 0, sz * 0.9, 8);
  }
  for (const s of [-1, 1]) k.look({ c: '#0c0c10', r: 0.8 }).box(0.42, 0.07, 0.02, 0, 0.735, s * (L / 2 - 0.02), 0);
  // Score arch across the middle.
  const arch: P3[] = [[-0.62, 0.7, 0], [-0.62, 1.45, 0], ...arc(-0.42, 1.45, 0.2, PI, PI / 2, 4).map(([x, y]): P3 => [x, y, 0]), ...arc(0.42, 1.45, 0.2, PI / 2, 0, 4).map(([x, y]): P3 => [x, y, 0]), [0.62, 0.7, 0]];
  k.look({ c: '#c8ccd0', m: 0.8, r: 0.35 }).tube(arch, 0.03, 7);
  k.look({ c: '#1f3f78', r: 0.4 }).box(0.8, 0.24, 0.1, 0, 1.62, 0, 0.03);
  for (const s of [0, PI]) k.at(0, 1.62, 0, () => k.look({ c: '#fff', e: 1.25, uv: tile('marquee-puck') }).panel(0.76, 0.19, 0, 0, -0.053), 0, s);
  k.fine(() => {
    for (const s of [-1, 1]) k.look({ c: '#ffcf3a', r: 0.35 }).lathe([[0.055, 0], [0.055, 0.02], [0.022, 0.03], [0.02, 0.06], [0, 0.07]], 10, s * 0.15, 0.768, s * 0.8);
    k.look({ c: '#e0342a', r: 0.3 }).cyl(0.036, 0.036, 0.012, 0.12, 0.768, 0.2, 10);
  });
};

/** A soft toy for claw machines and shelves; `variant` picks the animal, `cell` how finely. */
export const plushBlob = (v: number): Blob => {
  const body = ['#b5764a', '#d8a0b8', '#8fa8c8', '#c8b070', '#8fb08a'][v % 5];
  const ears =
    v % 3 === 0
      ? [lump([0.075, 0.33, 0], 0.035, 0, { pair: true, k: 0.02 })]
      : v % 3 === 1
        ? [{ a: [0.04, 0.33, 0] as P3, b: [0.07, 0.48, 0.01] as P3, ra: 0.026, rb: 0.022, c: 0, pair: true, k: 0.02 }]
        : [{ a: [0.06, 0.32, 0] as P3, b: [0.1, 0.4, 0] as P3, ra: 0.036, rb: 0.008, c: 0, pair: true, k: 0.02 }];
  return {
    limbs: [
      lump([0, 0.11, 0], 0.105),
      lump([0, 0.1, -0.03], 0.085, 1, { k: 0.02 }),
      lump([0, 0.27, -0.01], 0.09),
      lump([0, 0.25, -0.085], 0.034, 1, { k: 0.02 }),
      ...ears,
      { a: [0.08, 0.17, -0.02], b: [0.13, 0.08, -0.07], ra: 0.034, rb: 0.036, c: 0, pair: true, k: 0.02 },
      { a: [0.06, 0.05, -0.04], b: [0.085, 0.045, -0.14], ra: 0.042, rb: 0.044, c: 0, pair: true, k: 0.02 },
    ],
    palette: [{ c: body, r: 0.95 }, { c: '#e0cda8', r: 0.95 }],
  };
};
const plushes = new Map<string, Pool>();
export function plush(k: Kit, v: number, x: number, y: number, z: number, s = 1, yaw = 0, coarse = false) {
  const cell = coarse ? 0.046 : k.by(0.05, 0.04, 0.026, 0.02);
  const key = `${v % 15}|${k.level}|${cell}`;
  if (!plushes.has(key)) {
    // Skin and face made once, then copied.
    const blob = plushBlob(v % 15);
    const own = new Kit(k.level);
    own.stamp(blobPool(blob, cell));
    eyes(own, blob.limbs, [0.05, 0.305, -0.4], [0.034, 0.295, 0], 0.0135);
    nose(own, blob.limbs, [0, 0.262, -0.4], [0, 0.258, 0], 0.012);
    plushes.set(key, own.solid);
  }
  k.at(x, y, z, () => k.stamp(plushes.get(key)!), 0, yaw, 0, s);
}

/** A grabber machine, 1.4 x 2.1 x 1.4: a lit glass case heaped with soft toys under a claw. */
const claw: PropBuilder = (k, p) => {
  const c = p.color ?? '#8a2a78';
  if (k.level < 0) {
    k.look({ c, r: 0.4 }).block(1.38, 0.78, 1.38, 0, 0, 0, 0).block(1.4, 0.26, 1.4, 0, 1.84, 0, 0);
    for (const y of [0, PI / 2, PI, PI * 1.5]) k.at(0, 0, 0, () => k.look({ c: '#ffffff', r: 0.5, uv: tile('row-toys') }).panel(1.3, 0.5, 0, 1.04, -0.6).look({ c: '#fff', e: 1.2, uv: tile('marquee-claw') }).panel(1.2, 0.2, 0, 1.97, -0.705), 0, y);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.look({ c, r: 0.35 }).block(0.08, 1.06, 0.08, sx * 0.65, 0.78, sz * 0.65, 0);
    return;
  }
  k.look({ c, r: 0.4 }).block(1.38, 0.78, 1.38, 0, 0, 0, 0.05);
  k.look({ c: INK, r: 0.6 }).block(1.4, 0.08, 1.4, 0, 0, 0, 0.01);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.look({ c, r: 0.35 }).block(0.09, 1.06, 0.09, sx * 0.64, 0.78, sz * 0.64, 0.02);
  k.look({ c, r: 0.4 }).block(1.4, 0.26, 1.4, 0, 1.84, 0, 0.05);
  for (const y of [0, PI / 2, PI, PI * 1.5]) k.at(0, 1.97, 0, () => k.look({ c: '#fff', e: 1.2, uv: tile('marquee-claw') }).panel(1.2, 0.2, 0, 0, -0.705), 0, y);
  k.look({ c: '#fff2d0', e: 3.04 }).box(0.9, 0.02, 0.05, 0, 1.83, -0.5, 0);
  // Bulbs along the top edge, running.
  for (let i = 0; i < 9; i++) k.look({ c: '#ffe08a', e: 3.42, fx: FX.chase + (i % 4) }).gem(0.022, -0.6 + i * 0.15, 1.84, -0.71);
  k.look({ c: '#c8e0f0', r: 0.05, a: 0.13 }).box(1.26, 1.04, 1.26, 0, 1.31, 0, 0);
  // The heap of prizes and the claw.
  k.look({ c: '#3a2a50', r: 0.9 }).lathe([[0.6, 0], [0.5, 0.1], [0, 0.16]], 10, 0, 0.79, 0);
  for (let i = 0; i < k.by(0, 5, 8, 11); i++) {
    const a = i * 2.4;
    const r = 0.16 + 0.32 * pick(i, 3);
    plush(k, i, Math.cos(a) * r, 0.83 + (0.48 - r) * 0.3, Math.sin(a) * r, 0.75, a, true);
  }
  k.look({ c: STEEL, m: 0.85, r: 0.3 }).tube([[-0.6, 1.76, 0.1], [0.6, 1.76, 0.1]], 0.018, 5);
  k.tube([[0.12, 1.76, 0.1], [0.12, 1.46, 0.1]], 0.012, 5).cyl(0.06, 0.05, 0.08, 0.12, 1.4, 0.1, 8);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    k.tube([[0, 0.02], [0.1, -0.04], [0.11, -0.13], [0.04, -0.2]].map(([r, y]): P3 => [0.12 + Math.cos(a) * r, 1.4 + y, 0.1 + Math.sin(a) * r]), 0.01, 5);
  }
  // Control shelf and prize door.
  k.look({ c: '#25262c', r: 0.4 }).box(0.7, 0.06, 0.12, -0.2, 0.8, -0.7, 0.02);
  k.fine(() => {
    stick(k, -0.35, 0.83, -0.7);
    buttons(k, 1, -0.1, 0.1, 0.83, -0.7);
  });
  k.look({ c: '#0e0e12', r: 0.8 }).box(0.36, 0.3, 0.02, 0.38, 0.4, -0.69, 0);
  k.look({ c: '#59d8f0', e: 1.1 }).tube(roundRect(0.38, 0.32, 0.03, 1, 0.38, 0.4).map(([x, y]): P3 => [x, y, -0.7]), 0.01, 4, true);
};

/** A ball-toss lane, 1.0 x 2.4 x 2.2: sloping bed, side nets, hoop and backboard. */
const hoops: PropBuilder = (k, p) => {
  const c = p.color ?? '#b8501c';
  side(k, () => {
    for (const s of [-1, 1]) k.look({ c, r: 0.45 }).extrude([[-1.08, 0], [1.05, 0], [1.05, 0.7], [0.95, 0.82], [-0.7, 1.1], [-0.72, 2.3], [-1.08, 2.36]], s > 0 ? 0.44 : -0.49, s > 0 ? 0.49 : -0.44, false, [-0.85, 0.7]);
    k.look({ c: '#1c2026', r: 0.7 }).extrude([[-0.95, 0.1], [1.0, 0.1], [1.0, 0.62], [-0.7, 0.9]], -0.44, 0.44);
  });
  k.look({ c: '#ffcf3a', e: 1.1 });
  for (const s of [-1, 1]) k.tube([[s * 0.465, 0.02, -1.055], [s * 0.465, 0.7, -1.055], [s * 0.465, 0.82, -0.955], [s * 0.465, 1.1, 0.695]], 0.013, 4);
  k.look({ c: INK, r: 0.6 }).block(0.88, 1.5, 0.1, 0, 0.8, 1.0, 0);
  k.look({ c: '#e8e4d8', r: 0.4 }).box(0.8, 0.5, 0.03, 0, 1.82, 0.88, 0.01);
  k.look({ c: '#c8342a', r: 0.5 }).tube(roundRect(0.3, 0.22, 0.01, 1, 0, 1.76).map(([x, y]): P3 => [x, y, 0.86]), 0.01, 4, true);
  k.look({ c: '#e85a1c', r: 0.4, m: 0.3 }).ring(0.17, 0.014, 0, 1.64, 0.68, 16, 5);
  k.fine(() => {
    k.look({ c: '#e8e8e0', r: 0.8 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2;
      const b = a + 0.5;
      k.tube([[Math.cos(a) * 0.17, 1.64, 0.68 + Math.sin(a) * 0.17], [Math.cos(b) * 0.12, 1.5, 0.68 + Math.sin(b) * 0.12], [Math.cos(a) * 0.09, 1.38, 0.68 + Math.sin(a) * 0.09]], 0.004, 3);
    }
    // Side nets.
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.tube([[s * 0.465, 1.15 - i * 0.05, 0.6 - i * 0.28], [s * 0.465, 2.2 - i * 0.2, 0.66 - i * 0.28]], 0.005, 3);
  });
  for (const s of [-1, 1]) k.look({ c: STEEL, m: 0.7, r: 0.4 }).tube([[s * 0.465, 2.24, 0.72], [s * 0.465, 0.86, -0.95]], 0.014, 5);
  k.look({ c: '#fff', e: 1.25, uv: tile('marquee-hoops') }).panel(0.94, 0.24, 0, 2.22, 0.66);
  k.look({ c, r: 0.45 }).box(0.98, 0.28, 0.4, 0, 2.22, 0.88, 0.02);
  k.look({ c: '#ff4a2a', e: 2.66 });
  for (const s of [-1, 1]) k.box(0.2, 0.1, 0.02, s * 0.2, 1.98, 0.85, 0);
  // Balls waiting at the front.
  for (let i = 0; i < 4; i++) k.look({ c: '#c8662a', r: 0.75 }).ball(0.115, 0.115, 0.115, -0.3 + i * 0.2, 0.79, -0.82 + (i % 2) * 0.12, 11);
};

/** A dance machine, 2.2 x 2.4 x 2.6: a stage of lit arrows, a grab bar and a tall screen with speakers. */
const dance: PropBuilder = (k) => {
  k.look({ c: '#2c2f38', r: 0.45, m: 0.4 }).block(2.2, 0.25, 1.8, 0, 0, -0.4, 0.04);
  for (const s of [-1, 1]) {
    k.look({ c: '#ffffff', r: 0.2, e: 0.85, uv: tile('dancefloor') }).flat(0.92, 0.92, s * 0.52, 0.256, -0.5);
    k.look({ c: '#c8ccd0', m: 0.85, r: 0.3 }).tube([[s * 0.9, 0.25, 0.25], [s * 0.9, 1.0, 0.22], [s * 0.82, 1.12, 0.2], [s * 0.2, 1.12, 0.2], [s * 0.12, 1.0, 0.22], [s * 0.12, 0.25, 0.25]], 0.03, 7);
  }
  k.look({ c: '#ff6fd0', e: 2.66 }).tube(roundRect(2.24, 1.84, 0.08, 2, 0, -0.4).map(([x, z]): P3 => [x, 0.13, z]), 0.018, 4, true);
  k.look({ c: '#3a1f7a', r: 0.4 }).block(2.0, 2.3, 0.4, 0, 0.1, 0.72, 0.06);
  k.look({ c: INK, r: 0.25 }).box(1.4, 0.94, 0.04, 0, 1.52, 0.5, 0.01);
  k.look({ c: '#fff', e: 1.05, uv: tile('game-jelly'), fx: FX.strip }).panel(1.26, 0.82, 0, 1.52, 0.475);
  k.look({ c: '#fff', e: 1.25, uv: tile('marquee-dance') }).panel(1.7, 0.36, 0, 2.2, 0.47);
  k.look({ c: '#3a1f7a', r: 0.4 }).box(1.8, 0.42, 0.28, 0, 2.2, 0.62, 0.05);
  for (const s of [-1, 1]) {
    for (const y of [0.6, 1.0]) {
      k.look({ c: '#111216', r: 0.8 }).at(s * 0.84, y, 0.515, () => k.lathe([[0.15, 0], [0.15, 0.03], [0.13, 0.03], [0.05, 0], [0, 0.015]], 14), -PI / 2);
      k.look({ c: s > 0 ? '#59e0ff' : '#ff6fd0', e: 2.85 }).at(s * 0.84, y, 0.49, () => k.ring(0.155, 0.01, 0, 0, 0, 16, 4), PI / 2);
    }
    // Light columns with running bulbs.
    for (let i = 0; i < 7; i++) k.look({ c: i % 2 ? '#ff6fd0' : '#ffe14a', e: 3.23, fx: FX.chase + (i % 4) }).gem(0.03, s * 0.98, 1.15 + i * 0.13, 0.5);
  }
};

/** A bonk-the-flowers game, 1.1 x 1.9 x 1.0. */
const whack: PropBuilder = (k) => {
  side(k, () => k.look({ c: '#2f6a34', r: 0.5 }).extrude([[-0.48, 0], [0.42, 0], [0.48, 0.74], [-0.1, 0.92], [-0.12, 1.86], [-0.48, 1.9]], -0.54, 0.54, false, [-0.28, 0.6]));
  k.look({ c: '#c8e08a', e: 0.9 });
  for (const s of [-1, 1]) k.tube([[s * 0.545, 0.02, -0.42], [s * 0.545, 0.74, -0.48], [s * 0.545, 0.92, 0.1], [s * 0.545, 1.86, 0.12]], 0.014, 4);
  k.at(0, 0.84, -0.19, () => {
    k.look({ c: '#5a3a22', r: 0.85 }).box(1.0, 0.03, 0.56, 0, 0, 0, 0.01);
    for (let i = 0; i < 5; i++) {
      const [x, z] = [-0.34 + (i % 3) * 0.34 + (i > 2 ? 0.17 : 0), i > 2 ? 0.13 : -0.13];
      k.look({ c: '#120c08', r: 0.9 }).cyl(0.085, 0.085, 0.012, x, 0.012, z, 12);
      const up = [0.11, 0.03, 0.08, 0.1, 0.02][i];
      if (up < 0.05) continue;
      k.look({ c: '#4a9a4a', r: 0.7 }).cyl(0.022, 0.022, up, x, 0.01, z, 6);
      k.look({ c: i % 2 ? '#ff8ab8' : '#fff4e0', r: 0.6 });
      for (let q = 0; q < 7; q++) k.ball(0.032, 0.014, 0.032, x + Math.cos((q / 7) * 6.283) * 0.052, up + 0.02, z + Math.sin((q / 7) * 6.283) * 0.052, 6, 4);
      k.look({ c: '#ffc52a', r: 0.6 }).ball(0.036, 0.026, 0.036, x, up + 0.028, z, 8);
    }
  }, -0.3);
  k.look({ c: '#fff', e: 1.2, uv: tile('marquee-whack') }).panel(1.0, 0.27, 0, 1.7, 0.1);
  k.look({ c: '#24361f', r: 0.6 }).box(1.0, 0.5, 0.02, 0, 1.25, 0.11, 0);
  k.look({ c: '#ff5a3a', e: 2.66 });
  for (let i = 0; i < 3; i++) k.box(0.14, 0.2, 0.02, -0.2 + i * 0.2, 1.28, 0.095, 0);
  k.fine(() => {
    // Two padded bonkers on cords.
    for (const s of [-1, 1]) {
      k.look({ c: '#c8342a', r: 0.8 }).at(s * 0.4, 0.98, 0.0, () => k.cyl(0.055, 0.055, 0.14, 0, -0.07, 0, 9), 0, 0, PI / 2);
      k.look({ c: '#e8dcc0', r: 0.6 }).tube([[s * 0.4, 0.97, 0], [s * 0.4, 0.88, -0.24]], 0.014, 5);
    }
  });
  coinDoor(k, 0.4, -0.46);
};

/** A marble table on legs, 0.75 x 1.85 x 1.4. */
const pinball: PropBuilder = (k, p) => {
  const c = p.color ?? '#45206a';
  k.at(0, 0.92, -0.05, () => {
    k.look({ c, r: 0.4 }).box(0.7, 0.26, 1.28, 0, -0.06, 0, 0.02);
    k.look({ c: '#fff', r: 0.15, e: 0.5, uv: tile('playfield') });
    k.at(0, 0.074, 0, () => k.flat(0.62, 1.2));
    k.look({ c: '#d0e4f0', r: 0.04, a: 0.12 }).flat(0.64, 1.24, 0, 0.115, 0);
    k.look({ c: STEEL, m: 0.85, r: 0.25 });
    for (const s of [-1, 1]) k.box(0.03, 0.04, 1.28, s * 0.335, 0.1, 0, 0.01);
    k.box(0.7, 0.05, 0.05, 0, 0.09, -0.63, 0.015);
    k.fine(() => {
      for (const [x, z, col] of [[-0.12, 0.12, '#ff5a5a'], [0.13, 0.12, '#59e0ff'], [0, -0.03, '#ffcf3a']] as const) {
        k.look({ c: '#f0f0e8', r: 0.3 }).cyl(0.05, 0.05, 0.02, x, 0.076, z, 10);
        k.look({ c: col, e: 1.2 }).cyl(0.035, 0.05, 0.02, x, 0.094, z, 10);
      }
      k.look({ c: STEEL, m: 0.9, r: 0.15 }).ball(0.014, 0.014, 0.014, 0.05, 0.09, -0.3, 6);
      k.cyl(0.012, 0.012, 0.09, 0.28, -0.02, -0.7, 6);
      for (const s of [-1, 1]) k.look({ c: '#ff5a3a', e: 0.6 }).ball(0.018, 0.018, 0.018, s * 0.36, 0, -0.5, 6);
    });
  }, -0.09);
  // Back box.
  k.look({ c, r: 0.4 }).block(0.74, 0.74, 0.22, 0, 1.12, 0.56, 0.03);
  k.look({ c: '#fff', e: 1.05, uv: tile('scene1') }).panel(0.62, 0.36, 0, 1.4, 0.445);
  k.look({ c: '#fff', e: 1.2, uv: tile('marquee-pinball') }).panel(0.64, 0.17, 0, 1.7, 0.445);
  k.look({ c: STEEL, m: 0.8, r: 0.35 });
  for (const sx of [-1, 1]) for (const [z, h] of [[-0.6, 0.76], [0.52, 0.86]] as const) k.tube([[sx * 0.3, h, z], [sx * 0.33, 0.03, z * 1.06]], 0.022, 5).cyl(0.035, 0.03, 0.03, sx * 0.33, 0, z * 1.06, 8);
};

/** A change machine for tokens, 0.6 x 1.5 x 0.4. */
const changer: PropBuilder = (k) => {
  k.look({ c: '#3a5a7a', r: 0.45, m: 0.3 }).block(0.6, 1.5, 0.4, 0, 0, 0, 0.04);
  k.look({ c: '#d8b23a', e: 0.7 }).box(0.5, 0.18, 0.02, 0, 1.34, -0.2, 0.005);
  k.look({ c: STEEL, m: 0.8, r: 0.35 }).box(0.44, 0.5, 0.02, 0, 0.92, -0.2, 0.01);
  k.fine(() => {
    k.look({ c: '#fff', e: 0.9, uv: tile('register') }).panel(0.2, 0.12, -0.08, 1.06, -0.213);
    k.look({ c: '#0e0e10', r: 0.8 }).box(0.16, 0.02, 0.01, 0.08, 0.9, -0.213, 0).box(0.2, 0.12, 0.02, 0, 0.55, -0.205, 0.005);
    for (let i = 0; i < 5; i++) k.look({ c: '#d8a83a', m: 0.8, r: 0.3 }).cyl(0.018, 0.018, 0.005, -0.06 + i * 0.03, 0.5, -0.2 + (i % 2) * 0.01, 7);
  });
};

/** Patterned arcade carpet: one picture tile per 1.6 m, laid over the floor. */
const carpet: PropBuilder = (k, p) => {
  const [w, , d] = p.size!;
  const nx = Math.max(1, Math.round(w / 1.6));
  const nz = Math.max(1, Math.round(d / 1.6));
  k.look({ c: '#ffffff', r: 0.95, uv: part('carpet', 0.004, 0.004, 0.996, 0.996) });
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.at(-w / 2 + ((i + 0.5) * w) / nx, 0.007, -d / 2 + ((j + 0.5) * d) / nz, () => k.flat(w / nx, d / nz), 0, 0);
};

export const ARCADE_PROPS = { upright, racer, puck, claw, hoops, dance, whack, pinball, changer, carpet } satisfies Record<string, PropBuilder>;
