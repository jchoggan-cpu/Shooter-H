import { Matrix4 } from 'three';
import { tile } from './atlas';
import { blobPool, chain, eyes, limb, lump, nose, type Blob } from './blobs';
import { FX_BOB } from './detailMaterial';
import { arc, FX, Kit, type DetailLevel, type P2, type P3, type Pool } from './geoKit';
import { BRASS, INK, STEEL } from './propTypes';
import { letter } from './strokeFont';
import type { Vec3 } from '../mapTypes';

/**
 * A vintage carousel (map.detail.carousels): everything above the fence turns together, and each animal rides up and
 * down its twisted pole. All of it follows the map's shared clock, so every device sees the same horse in the same place.
 * Its round collider is an ordinary (invisible) map solid; the closed fence on the collider's edge tells players it is
 * not for walking on.
 */
export interface CarouselDef {
  id: string;
  /** Middle of the floor under it. */
  position: Vec3;
}

const PI = Math.PI;
export const CAROUSEL = {
  /** Outer edge of the fence (m): the map's collider has this radius. */
  radius: 4,
  /** Top of the finial over the floor. */
  height: 4.52,
  deckRadius: 3.72,
  deckTop: 0.36,
  /** Seconds for one turn and for one ride up and down. */
  turn: 26,
  bob: 3.4,
  /** How far an animal moves up and down from its middle height (m). */
  bobBy: 0.16,
  sides: 12,
} as const;

/** The turn of the platform (radians about y) at time t. */
export const carouselAngle = (t: number) => ((t / CAROUSEL.turn) % 1) * PI * 2;
/** How far rider `slot` stands above its middle height at time t (m). The shader's copy is in MapDetail.tsx. */
export const carouselBob = (t: number, slot: number) => CAROUSEL.bobBy * Math.sin((t / CAROUSEL.bob) * PI * 2 + slot * 2.4);

const spin = new Matrix4();
/** Writes where the platform (slot -1) or a rider of a carousel at `at` is at time t. */
export function carouselPlace(out: Matrix4, at: Vec3, t: number, slot: number): Matrix4 {
  return out
    .makeTranslation(...at)
    .multiply(spin.makeRotationY(carouselAngle(t)))
    .multiply(spin.makeTranslation(0, slot < 0 ? 0 : carouselBob(t, slot), 0));
}

// ---------------------------------------------------------------------------------------------
// The riders: facing -z, the pole through their middle
// ---------------------------------------------------------------------------------------------

export type Rider = 'horse' | 'rabbit' | 'fox' | 'seahorse';

const HORSE = [
    limb([0, 0.0, 0.28], [0, 0.02, -0.24], 0.195, 0.19, 0, { k: 0.1 }),
    lump([0, 0.03, -0.33], 0.185, 0, { k: 0.1 }),
    lump([0, 0.05, 0.37], 0.205, 0, { k: 0.1 }),
    limb([0, 0.12, -0.38], [0, 0.5, -0.58], 0.15, 0.088, 0, { k: 0.1 }),
    limb([0, 0.54, -0.6], [0, 0.37, -0.86], 0.09, 0.054, 0, { k: 0.05 }),
    lump([0, 0.47, -0.64], 0.078, 0, { k: 0.05 }),
    lump([0, 0.35, -0.885], 0.056, 0, { k: 0.03 }),
    limb([0.045, 0.6, -0.56], [0.06, 0.71, -0.55], 0.027, 0.01, 0, { pair: true, k: 0.02 }),
    // Front legs flung forward, one higher than the other.
    limb([0.1, -0.06, -0.36], [0.115, -0.16, -0.66], 0.088, 0.05, 0, { k: 0.06 }),
    limb([0.115, -0.16, -0.66], [0.115, -0.4, -0.6], 0.048, 0.033, 0, { k: 0.02 }),
    limb([0.115, -0.42, -0.6], [0.115, -0.49, -0.63], 0.04, 0.047, 3, { k: 0.008 }),
    limb([-0.1, -0.06, -0.36], [-0.115, -0.27, -0.55], 0.088, 0.05, 0, { k: 0.06 }),
    limb([-0.115, -0.27, -0.55], [-0.115, -0.47, -0.72], 0.048, 0.033, 0, { k: 0.02 }),
    limb([-0.115, -0.48, -0.73], [-0.115, -0.53, -0.79], 0.04, 0.046, 3, { k: 0.008 }),
    // Hind legs driving back.
    limb([0.11, -0.02, 0.4], [0.125, -0.24, 0.52], 0.125, 0.062, 0, { k: 0.07 }),
    limb([0.125, -0.24, 0.52], [0.125, -0.46, 0.72], 0.054, 0.034, 0, { k: 0.02 }),
    limb([0.125, -0.47, 0.73], [0.125, -0.52, 0.79], 0.04, 0.046, 3, { k: 0.008 }),
    limb([-0.11, -0.02, 0.4], [-0.125, -0.26, 0.4], 0.125, 0.062, 0, { k: 0.07 }),
    limb([-0.125, -0.26, 0.4], [-0.125, -0.5, 0.56], 0.054, 0.034, 0, { k: 0.02 }),
    limb([-0.125, -0.51, 0.57], [-0.125, -0.56, 0.62], 0.04, 0.046, 3, { k: 0.008 }),
    // Mane: locks blown back from the crest, and a forelock.
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
      const [y, z] = [0.62 - i * 0.085, -0.53 + i * 0.042];
      return [limb([0, y, z], [i % 2 ? 0.1 : 0.085, y - 0.13, z + 0.1], 0.05, 0.022, 1, { k: 0.015 }), limb([0, y, z], [i % 2 ? -0.085 : -0.1, y - 0.1, z + 0.12], 0.05, 0.02, 1, { k: 0.015 })];
    }),
    limb([0, 0.64, -0.6], [0.01, 0.56, -0.72], 0.035, 0.015, 1, { k: 0.01 }),
    ...chain([[0, 0.14, 0.52, 0.045], [0, 0.23, 0.66, 0.07], [0.02, 0.08, 0.82, 0.088], [-0.01, -0.18, 0.84, 0.066], [0.02, -0.38, 0.96, 0.016]], 1, { k: 0.02 }),
    limb([0.02, 0.05, 0.8], [0.09, -0.24, 0.92], 0.05, 0.014, 1, { k: 0.015 }),
];
const horse = (coat: string, mane: string): Blob => ({
  limbs: HORSE,
  palette: [{ c: coat, r: 0.32 }, { c: mane, r: 0.5 }, { c: '#120f12', r: 0.15 }, { c: '#3a2a20', r: 0.4 }],
});

const RABBIT: Blob = {
  limbs: [
    limb([0, 0.0, 0.26], [0, 0.03, -0.2], 0.235, 0.185, 0, { k: 0.1 }),
    limb([0, 0.12, -0.26], [0, 0.3, -0.42], 0.15, 0.115, 0, { k: 0.08 }),
    lump([0, 0.38, -0.5], 0.14, 0, { k: 0.06 }),
    lump([0, 0.33, -0.6], 0.085, 1, { k: 0.04 }),
    lump([0.05, 0.31, -0.6], 0.058, 1, { pair: true, k: 0.02 }),
    limb([0.05, 0.48, -0.44], [0.09, 0.88, -0.24], 0.046, 0.042, 0, { pair: true, k: 0.02 }),
    limb([0.06, 0.55, -0.445], [0.092, 0.84, -0.3], 0.02, 0.018, 3, { pair: true, k: 0.004 }),
    lump([0.14, -0.05, 0.27], 0.175, 0, { pair: true, k: 0.06 }),
    limb([0.17, -0.2, 0.24], [0.17, -0.36, 0.56], 0.075, 0.055, 0, { pair: true, k: 0.03 }),
    limb([0.17, -0.36, 0.56], [0.17, -0.43, 0.74], 0.055, 0.045, 1, { pair: true, k: 0.02 }),
    limb([0.1, -0.1, -0.22], [0.1, -0.28, -0.46], 0.075, 0.048, 0, { pair: true, k: 0.05 }),
    lump([0.1, -0.31, -0.51], 0.05, 1, { pair: true, k: 0.02 }),
    lump([0, 0.12, 0.53], 0.1, 1, { k: 0.01 }),
    lump([0, -0.08, -0.05], 0.17, 1, { k: 0.05 }),
  ],
  palette: [{ c: '#a08672', r: 0.45 }, { c: '#e6dccb', r: 0.5 }, { c: '#1a1214', r: 0.12 }, { c: '#c77f86', r: 0.5 }],
};

const FOX: Blob = {
  limbs: [
    limb([0, 0, 0.27], [0, 0.02, -0.24], 0.165, 0.165, 0, { k: 0.09 }),
    limb([0, 0.1, -0.3], [0, 0.32, -0.48], 0.13, 0.1, 0, { k: 0.08 }),
    lump([0, 0.1, -0.4], 0.12, 1, { k: 0.05 }),
    lump([0, 0.4, -0.55], 0.125, 0, { k: 0.05 }),
    limb([0, 0.37, -0.62], [0, 0.32, -0.84], 0.075, 0.03, 0, { k: 0.05 }),
    limb([0.035, 0.335, -0.6], [0.012, 0.3, -0.8], 0.06, 0.025, 1, { pair: true, k: 0.02 }),
    limb([0.075, 0.49, -0.52], [0.105, 0.66, -0.5], 0.058, 0.01, 0, { pair: true, k: 0.02 }),
    limb([0.078, 0.52, -0.55], [0.1, 0.62, -0.53], 0.026, 0.006, 2, { pair: true, k: 0.003 }),
    limb([0.09, -0.06, -0.3], [0.1, -0.2, -0.56], 0.075, 0.044, 0, { pair: true, k: 0.05 }),
    limb([0.1, -0.2, -0.56], [0.1, -0.3, -0.8], 0.042, 0.036, 2, { pair: true, k: 0.015 }),
    limb([0.1, -0.03, 0.34], [0.11, -0.22, 0.46], 0.115, 0.055, 0, { pair: true, k: 0.06 }),
    limb([0.11, -0.22, 0.46], [0.11, -0.38, 0.7], 0.046, 0.036, 2, { pair: true, k: 0.015 }),
    ...chain([[0, 0.06, 0.42, 0.06], [0, 0.18, 0.62, 0.11], [0, 0.26, 0.84, 0.135]], 0, { k: 0.05 }),
    ...chain([[0, 0.28, 0.92, 0.12], [0, 0.36, 1.08, 0.03]], 1, { k: 0.02 }),
  ],
  palette: [{ c: '#b85a24', r: 0.4 }, { c: '#eadfca', r: 0.5 }, { c: '#1d1618', r: 0.25 }],
};

/** A sea horse: a horse's front running into a long curled fish tail. */
const SEAHORSE: Blob = {
  limbs: [
    limb([0, 0.02, 0.16], [0, 0.04, -0.22], 0.19, 0.18, 0, { k: 0.1 }),
    limb([0, 0.12, -0.32], [0, 0.5, -0.5], 0.15, 0.088, 0, { k: 0.1 }),
    limb([0, 0.54, -0.52], [0, 0.4, -0.76], 0.088, 0.05, 0, { k: 0.05 }),
    lump([0, 0.385, -0.8], 0.052, 0, { k: 0.03 }),
    limb([0.05, 0.6, -0.48], [0.11, 0.72, -0.42], 0.035, 0.01, 1, { pair: true, k: 0.015 }),
    ...[0, 1, 2, 3, 4].map((i) => limb([0, 0.66 - i * 0.1, -0.46 + i * 0.05], [0, 0.68 - i * 0.12, -0.32 + i * 0.055], 0.04, 0.016, 1, { k: 0.012 })),
    limb([0.1, -0.05, -0.28], [0.12, -0.14, -0.56], 0.08, 0.05, 0, { pair: true, k: 0.06 }),
    limb([0.12, -0.14, -0.56], [0.17, -0.34, -0.6], 0.045, 0.03, 0, { pair: true, k: 0.02 }),
    limb([0.17, -0.36, -0.6], [0.24, -0.46, -0.54], 0.045, 0.012, 1, { pair: true, k: 0.01 }),
    ...chain([[0, 0.0, 0.26, 0.18], [0, -0.1, 0.48, 0.15], [0, -0.06, 0.7, 0.115], [0, 0.12, 0.82, 0.088], [0, 0.32, 0.78, 0.066], [0, 0.4, 0.64, 0.048], [0, 0.32, 0.54, 0.035]], 0, { k: 0.05 }),
    // The fan of the tail and a back fin.
    limb([0, 0.36, 0.52], [0.12, 0.44, 0.42], 0.035, 0.014, 1, { pair: true, k: 0.012 }),
    limb([0, 0.36, 0.52], [0, 0.22, 0.4], 0.035, 0.014, 1, { k: 0.012 }),
    ...[0, 1, 2].map((i) => limb([0, 0.0 - i * 0.02, 0.42 + i * 0.14], [0, 0.17 - i * 0.03, 0.5 + i * 0.12], 0.045, 0.014, 1, { k: 0.015 })),
  ],
  palette: [{ c: '#3f8f92', r: 0.3 }, { c: '#d8a24a', r: 0.35 }, { c: '#101418', r: 0.12 }],
};

const HORSES: [string, string][] = [
  ['#e6ddcc', '#8a5a34'],
  ['#3a2b28', '#c9a25a'],
  ['#b88a52', '#ece0c6'],
  ['#8c96a0', '#2f3238'],
  ['#d9b8b0', '#7a2f48'],
];
const CLOTHS: [string, string][] = [
  ['#a02c3a', '#d8a83e'],
  ['#28608a', '#e2c26a'],
  ['#3a7a4e', '#d88a3a'],
  ['#6e3a86', '#d8b24a'],
  ['#b8622a', '#4f9a98'],
];

/** Where each animal's eyes and nose go: a point to look from and one inside the head (see eyes in blobs.ts). */
const FACES: Record<Rider, { eye: P3; head: P3; r: number; nose?: [P3, P3]; noseColor?: string }> = {
  horse: { eye: [0.4, 0.56, -0.78], head: [0, 0.505, -0.66], r: 0.021 },
  seahorse: { eye: [0.4, 0.58, -0.7], head: [0, 0.52, -0.58], r: 0.023 },
  rabbit: { eye: [0.4, 0.47, -0.85], head: [0, 0.4, -0.52], r: 0.027, nose: [[0, 0.4, -1], [0, 0.35, -0.6]], noseColor: '#b8646e' },
  fox: { eye: [0.3, 0.52, -1.05], head: [0.01, 0.4, -0.58], r: 0.021, nose: [[0, 0.33, -1.2], [0, 0.32, -0.8]] },
};

/** One painted animal with its saddle and harness; the pole runs up through the origin. */
export function rider(k: Kit, kind: Rider, v: number) {
  const [coat, mane] = HORSES[v % HORSES.length];
  const cell = k.by(0.135, 0.1, 0.074, 0.045);
  const blob = kind === 'horse' ? horse(coat, mane) : kind === 'rabbit' ? RABBIT : kind === 'fox' ? FOX : SEAHORSE;
  k.stamp(blobPool(blob, cell));
  const face = FACES[kind];
  if (k.level >= 0) eyes(k, blob.limbs, face.eye, face.head, face.r);
  if (face.nose && k.level >= 0) nose(k, blob.limbs, face.nose[0], face.nose[1], 0.022, face.noseColor);
  const [cloth, trim] = CLOTHS[v % CLOTHS.length];
  const r = { horse: 0.2, rabbit: 0.215, fox: 0.172, seahorse: 0.193 }[kind];
  const cy = 0.02;
  if (k.level < 0) {
    k.look({ c: cloth, r: 0.55 }).at(0, cy, 0, () => k.lathe([[r + 0.025, -0.22], [r + 0.025, 0.2]], 20, 0, 0, 0, PI + 0.8, -0.4), PI / 2, 0, 0);
    k.look({ c: '#5a2f22', r: 0.4 }).box(0.2, 0.12, 0.3, 0, cy + r + 0.05, 0.01, 0);
    return;
  }
  // Saddle cloth hugging the back, scalloped at the sides, with a gilt hem.
  const [ni, nj] = k.by([4, 2], [6, 2], [8, 3], [10, 6]);
  const wrap = (z0: number, z1: number, rad: number, a0: number, wave: number) =>
    Array.from({ length: nj + 1 }, (_, j) =>
      Array.from({ length: ni + 1 }, (_, i): P3 => {
        const a = a0 + ((PI - 2 * a0) * i) / ni;
        const edge = i === 0 || i === ni ? wave * Math.abs(Math.sin((j / nj) * PI * 2)) : 0;
        return [Math.cos(a) * rad, cy + Math.sin(a) * rad - edge, z0 + ((z1 - z0) * j) / nj];
      }),
    );
  k.look({ c: cloth, r: 0.55 }).sheet(wrap(-0.2, 0.22, r + 0.014, -0.42, 0.05), k.level === 2);
  k.look({ c: trim, r: 0.35, m: 0.5 });
  for (const z of [-0.2, 0.22]) k.tube(arc(0, cy, r + 0.018, -0.42, PI + 0.42, k.level === 2 ? 14 : 8).map(([x, y]): P3 => [x, y, z]), 0.012, 4);
  // Seat, pommel and cantle.
  k.look({ c: '#5a2f22', r: 0.4 }).ball(0.14, 0.05, 0.17, 0, cy + r + 0.03, 0.01, 12, 6);
  k.at(0, cy + r + 0.05, 0.15, () => k.ball(0.13, 0.085, 0.035, 0, 0, 0, 11, 6), 0.25).ball(0.05, 0.075, 0.04, 0, cy + r + 0.055, -0.14, 8, 6);
  k.fine(() => {
    // Stirrups, breast strap with rosettes, bridle.
    for (const s of [-1, 1]) {
      k.look({ c: '#3a241c', r: 0.6 }).tube([[s * (r + 0.02), cy + 0.06, -0.02], [s * (r + 0.05), cy - 0.2, -0.03]], 0.012, 4);
      k.look({ c: STEEL, m: 0.85, r: 0.3 }).at(s * (r + 0.05), cy - 0.25, -0.03, () => k.ring(0.042, 0.009, 0, 0, 0, 10, 4), 0, 0, PI / 2);
    }
    if (kind === 'horse' || kind === 'seahorse') {
      const f = kind === 'horse' ? 0 : 0.08;
      k.look({ c: cloth, r: 0.45 }).tube(arc(0, 0, 0.2, -0.1, -PI + 0.1, 10).map(([x, y]): P3 => [x, 0.1 + y * 0.35, -0.44 + f + Math.abs(x) * 0.9 + 0.02]), 0.017, 5);
      for (let i = 0; i < 5; i++) {
        const a = -0.35 - i * 0.61;
        const x = Math.cos(a) * 0.205;
        k.look({ c: trim, r: 0.3, m: 0.6 }).ball(0.024, 0.024, 0.024, x, 0.1 + Math.sin(a) * 0.072, -0.455 + f + Math.abs(x) * 0.9, 7);
      }
      const h = kind === 'horse' ? 0 : 0.09;
      const y = kind === 'horse' ? 0 : 0.03;
      k.look({ c: '#4a1f1c', r: 0.5 });
      k.at(0, 0.415 + y, -0.79 + h, () => k.ring(0.075, 0.009, 0, 0, 0, 14, 4), 1.05 - PI / 2 + 0.35);
      for (const s of [-1, 1]) k.tube([[s * 0.074, 0.41 + y, -0.79 + h], [s * 0.088, 0.5 + y, -0.65 + h], [s * 0.06, 0.63 + y, -0.55 + h]], 0.008, 4).tube([[s * 0.075, 0.4 + y, -0.8 + h], [s * 0.15, 0.32, -0.55 + h], [s * 0.06, cy + r + 0.08, -0.16]], 0.007, 4);
      // A plume.
      k.look({ c: cloth, r: 0.8 });
      for (let i = 0; i < 3; i++) k.tube([[0, 0.64 + y, -0.6 + h], [(i - 1) * 0.03, 0.76 + y, -0.62 + h], [(i - 1) * 0.07, 0.83 + y, -0.55 + h]], (t) => 0.014 + 0.016 * t, 5);
    } else {
      k.look({ c: trim, r: 0.35, m: 0.4 }).at(0, 0.24, kind === 'fox' ? -0.43 : -0.38, () => k.ring(kind === 'fox' ? 0.118 : 0.142, 0.016, 0, 0, 0, 16, 5), -0.75);
      k.look({ c: BRASS, r: 0.25, m: 0.8 }).ball(0.032, 0.032, 0.032, 0, kind === 'fox' ? 0.14 : 0.12, kind === 'fox' ? -0.535 : -0.5, 9);
    }
  });
}

/** Where each rider stands: distance from the middle, angle, kind and colours. */
export const RIDERS: { r: number; a: number; kind: Rider; v: number; h: number }[] = [
  ...(['horse', 'rabbit', 'horse', 'fox', 'horse', 'seahorse', 'horse', 'rabbit'] as const).map((kind, i) => ({ r: 2.98, a: (i / 8) * PI * 2, kind, v: i % 2 ? i : i / 2, h: 1.22 })),
  ...(['horse', 'fox', 'horse', 'seahorse', 'horse'] as const).map((kind, i) => ({ r: 1.86, a: ((i + 0.35) / 5) * PI * 2, kind, v: i + 1, h: 1.26 })),
];

/** A twisted brass pole from y0 to y1 at (x, z). */
function twist(k: Kit, x: number, z: number, y0: number, y1: number) {
  k.look({ c: '#c79a48', m: 0.8, r: 0.28 }).cyl(0.026, 0.026, y1 - y0, x, y0, z, 7, false);
  const n = k.level === 2 ? 36 : k.level === 1 ? 18 : 0;
  if (!n) return;
  for (const p of [0, PI])
    k.tube(Array.from({ length: n + 1 }, (_, i): P3 => {
      const a = p + (i / n) * PI * 11;
      return [x + Math.cos(a) * 0.021, y0 + ((y1 - y0) * i) / n, z + Math.sin(a) * 0.021];
    }), 0.016, 3);
  k.ball(0.05, 0.05, 0.05, x, y0 + 0.05, z, 8).ball(0.045, 0.045, 0.045, x, y1 - 0.12, z, 8);
}

const bulb = (k: Kit, x: number, y: number, z: number, i: number, r = 0.034) => (k.level < 0 && i % 2) || k.look({ c: '#ffb866', e: 5, fx: i % 13 === 5 ? 0 : FX.chase + (((i % 4) + 4) % 4) }).gem(r * 1.15, x, y, z);

/** The turning platform without its riders. */
export function carouselTurning(level: DetailLevel): Kit {
  const k = new Kit(level);
  const { deckRadius: R, deckTop: T, sides: N } = CAROUSEL;
  const step = (PI * 2) / N;
  // Deck: boards in rings, a gilded lip.
  k.look({ c: '#7a5634', r: 0.5 }).lathe([[R, T], [2.45, T]], 48).look({ c: '#5f4028', r: 0.5 }).lathe([[2.45, T], [1.3, T]], 40).look({ c: '#7a5634', r: 0.5 }).lathe([[1.3, T], [0.9, T]], 30);
  k.look({ c: '#4a3020', r: 0.7 });
  if (level >= 0) for (let i = 0; i < 36; i++) k.at(0, T + 0.002, 0, () => k.flat(0.018, R - 1.0, 0, 0, -(R + 1.0) / 2), 0, (i / 36) * PI * 2);
  k.look({ c: BRASS, m: 0.7, r: 0.35 }).ring(R, 0.03, 0, T - 0.02, 0, 54, 5);
  k.look({ c: '#6e1f30', r: 0.45 }).lathe([[R - 0.04, 0.05], [R - 0.04, T - 0.04]], 48);
  // Skirt swags of gold.
  k.fine(() => {
    for (let i = 0; i < 24; i++) k.at(0, 0, 0, () => k.look({ c: '#c79a48', m: 0.6, r: 0.35 }).tube([-0.46, -0.24, 0, 0.24, 0.46].map((x): P3 => [x, 0.27 - 0.12 * Math.cos((x / 0.46) * PI * 0.5), -Math.sqrt((R - 0.03) ** 2 - x * x)]), 0.014, 4), 0, (i / 24) * PI * 2);
  });
  for (let i = 0; i < 36; i++) bulb(k, Math.cos((i / 36) * PI * 2) * (R + 0.005), 0.26, Math.sin((i / 36) * PI * 2) * (R + 0.005), i, 0.03);

  // Centre: mirrors and painted scenes between gilt columns, over a stepped base.
  k.look({ c: '#6e1f30', r: 0.4 }).lathe([[1.22, T], [1.22, T + 0.16], [1.12, T + 0.2], [1.05, T + 0.3], [1.05, T + 0.3]], 24);
  k.look({ c: '#d8c39a', r: 0.5, e: 0.22 }).lathe([[0.98, T + 0.3], [0.98, 3.05], [1.1, 3.12], [1.2, 3.22], [1.2, 3.3]], 24);
  for (let i = 0; i < N; i++)
    k.at(0, 0, 0, () => {
      const z = -1.0;
      if (i % 2) k.look({ c: '#f4f0e6', m: 1, r: 0.06 }).box(0.42, 1.9, 0.02, 0, 1.75, z, 0.02);
      else {
        k.look({ c: '#fff', r: 0.45, e: 0.2, uv: tile(`scene${(i / 2) % 4}`) }).panel(0.44, 0.62, 0, 2.28, z - 0.012);
        k.look({ c: ['#28506e', '#7a2a3a', '#2f6048'][(i / 2) % 3], r: 0.4 }).box(0.42, 1.06, 0.03, 0, 1.3, z, 0.01);
        k.look({ c: '#c79a48', m: 0.6, r: 0.35 }).at(0, 1.3, z - 0.02, () => k.tube([[0, 0.38, 0], [0.13, 0, 0], [0, -0.38, 0], [-0.13, 0, 0]], 0.012, 4, true).ball(0.05, 0.05, 0.02, 0, 0, 0, 10, 4));
      }
      k.look({ c: '#c79a48', m: 0.7, r: 0.35 }).tube([[-0.235, 0.78, z], [0.235, 0.78, z], [0.235, 2.72, z], ...arc(0, 2.72, 0.235, 0, PI, 6, 0.12).slice(1, -1).map(([x, y]): P3 => [x, y, z]), [-0.235, 2.72, z]], 0.018, 5, true);
    }, 0, i * step);
  for (let i = 0; i < 18; i++) bulb(k, Math.cos((i / 18) * PI * 2) * 1.215, 3.18, Math.sin((i / 18) * PI * 2) * 1.215, i);

  // Canopy ceiling: cream panels lit from the bulbs, gilt ribs lined with bulbs, as in old photographs.
  const under = 3.3;
  k.look({ c: '#e0bd86', r: 0.75, e: 0.5 }).lathe([[1.15, under], [2.6, under + 0.08], [4.12, under + 0.02]], 36);
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) * step;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    k.look({ c: '#c79a48', m: 0.6, r: 0.35 }).tube([[1.05 * c, under - 0.35, 1.05 * s], [1.3 * c, under - 0.12, 1.3 * s], [1.9 * c, under - 0.01, 1.9 * s], [4.05 * c, under - 0.02, 4.05 * s]], 0.04, 5);
    for (let j = 0; j < 9; j++) bulb(k, (1.45 + j * 0.3) * c, under - (j === 0 ? 0.12 : 0.06), (1.45 + j * 0.3) * s, j + i, 0.028);
  }
  // Rounding boards: twelve scalloped cartouches with a painting each.
  const w = 2 * 4.14 * Math.tan(PI / N);
  const lobe: P2[] = [];
  const m = k.by(4, 6, 8, 14);
  for (let i = 0; i <= m; i++) {
    const t = i / m - 0.5;
    lobe.push([t * w, 3.2 - 0.3 * Math.cos(t * PI) ** 0.7 - 0.05 * Math.cos(t * PI * 6)]);
  }
  for (let i = m; i >= 0; i--) {
    const t = i / m - 0.5;
    lobe.push([t * w, 3.52 + 0.17 * Math.cos(t * PI) + 0.03 * Math.cos(t * PI * 6)]);
  }
  for (let i = 0; i < N; i++)
    k.at(0, 0, 0, () => {
      const z = -4.14;
      k.look({ c: i % 2 ? '#b8c8c4' : '#dccfb2', r: 0.55 }).extrude(lobe, z, z + 0.05, true, [0, 3.36]);
      k.look({ c: '#c79a48', m: 0.65, r: 0.35 }).tube(lobe.map(([x, y]): P3 => [x, y, z]), 0.026, 5, true);
      k.look({ c: '#fff', r: 0.5, e: 0.22, uv: tile(`scene${i % 4}`) }).extrude(arc(0, 3.33, 0.52, 0, PI * 2, k.by(6, 8, 12, 20), 0.25).slice(0, -1), z - 0.012, z);
      k.panel(0.72, 0.36, 0, 3.33, z - 0.014);
      k.look({ c: '#c79a48', m: 0.65, r: 0.35 }).tube(arc(0, 3.33, 0.52, 0, PI * 2, k.by(6, 8, 12, 20), 0.25).slice(0, -1).map(([x, y]): P3 => [x, y, z - 0.014]), 0.02, 4, true);
      k.fine(() => {
        // Scrolls either side of the painting.
        for (const s of [-1, 1]) for (const q of [-1, 1]) k.tube(Array.from({ length: 10 }, (_, j): P3 => [s * (0.8 + Math.cos(j * 0.62) * (0.13 - j * 0.011)), 3.33 + q * (0.09 + Math.sin(j * 0.62) * (0.1 - j * 0.009)), z - 0.012]), 0.012, 4);
      });
      for (let j = 0; j < 7; j++) {
        const t = (j + 0.5) / 7 - 0.5;
        bulb(k, t * w, 3.155 - 0.3 * Math.cos(t * PI) ** 0.7, z - 0.02, j + i * 7, 0.03);
      }
    }, 0, i * step);
  // Shields over the joints.
  for (let i = 0; i < N; i++)
    k.at(0, 0, 0, () => {
      const z = -4.3;
      if (level < 0) return;
      k.look({ c: '#7a2438', r: 0.4 }).extrude([[-0.13, 3.55], [-0.13, 3.28], [0, 3.06], [0.13, 3.28], [0.13, 3.55], [0, 3.68]], z, z + 0.07, true);
      k.look({ c: '#c79a48', m: 0.7, r: 0.32 }).tube(([[-0.13, 3.55], [-0.13, 3.28], [0, 3.06], [0.13, 3.28], [0.13, 3.55], [0, 3.68]] as P2[]).map(([x, y]): P3 => [x, y, z]), 0.018, 4, true).ball(0.06, 0.075, 0.03, 0, 3.42, z - 0.01, 9, 5);
    }, 0, (i + 0.5) * step);

  // Tent roof in stripes, sweeping up to a crown and a gilt finial.
  const stripes = N * 2;
  const sweep = (t: number): P2 => [4.12 * (1 - t) + 0.42 * t, 3.5 + 0.72 * t ** 1.45];
  for (let i = 0; i < stripes; i++) k.look({ c: i % 2 ? '#86243a' : '#cbbd9e', r: 0.85 }).lathe([0, 0.25, 0.5, 0.75, 1].map(sweep), k.level === 2 ? 2 : 1, 0, 0, 0, step / 2, (i * step) / 2);
  k.look({ c: '#c79a48', m: 0.7, r: 0.3 }).ring(0.43, 0.04, 0, 4.23, 0, 20, 6).lathe([[0.42, 4.22], [0.3, 4.27], [0.12, 4.31], [0.06, 4.36], [0.1, 4.4], [0.1, 4.44], [0.03, 4.48], [0, 4.52]], 16);
  for (let i = 0; i < N; i++) {
    const a = i * step;
    k.look({ c: '#c79a48', m: 0.6, r: 0.35 }).tube([0, 0.25, 0.5, 0.75, 1].map((t): P3 => [Math.cos(a) * sweep(t)[0], sweep(t)[1] + 0.012, Math.sin(a) * sweep(t)[0]]), 0.018, 4);
  }
  for (const q of RIDERS) twist(k, Math.cos(q.a) * q.r, Math.sin(q.a) * q.r, T, under + 0.05);
  return k;
}

/** Rider `i`'s own model in its place on the platform, every vertex marked with its place in the up-and-down. */
export function carouselRider(level: DetailLevel, i: number): Kit {
  const k = new Kit(level);
  const q = RIDERS[i];
  k.at(Math.cos(q.a) * q.r, q.h, Math.sin(q.a) * q.r, () => rider(k, q.kind, q.v), 0, -q.a, 0, 1.02);
  mark(k.solid, FX_BOB + i);
  return k;
}
function mark(p: Pool, code: number) {
  for (let i = 3; i < p.surf.length; i += 4) p.surf[i] = code;
}

/** What stands still: the kerb and the closed fence round the ride with its little gate and notice. */
export function carouselFence(level: DetailLevel): Kit {
  const k = new Kit(level);
  const R = CAROUSEL.radius - 0.06;
  k.look({ c: '#3a302a', r: 0.7 }).lathe([[R + 0.06, 0], [R + 0.06, 0.06], [R - 0.08, 0.06], [R - 0.08, 0]], 60);
  k.look({ c: '#b08a44', m: 0.75, r: 0.33 }).ring(R, 0.032, 0, 0.92, 0, 54, 6).ring(R, 0.018, 0, 0.2, 0, 54, 4);
  const posts = k.by(12, 16, 16, 20);
  for (let i = 0; i < posts; i++) {
    const a = (i / posts) * PI * 2;
    if (level < 0) {
      k.look({ c: '#b08a44', m: 0.75, r: 0.33 }).at(Math.cos(a) * R, 0.55, Math.sin(a) * R, () => k.box(0.06, 1.0, 0.06, 0, 0, 0, 0));
      continue;
    }
    k.look({ c: '#b08a44', m: 0.75, r: 0.33 }).lathe([[0.055, 0.04], [0.055, 0.09], [0.028, 0.13], [0.028, 0.8], [0.042, 0.86], [0.03, 0.94], [0.055, 1.0], [0.04, 1.05], [0, 1.07]], 8, Math.cos(a) * R, 0, Math.sin(a) * R);
    // Between the posts: hoops and a ball.
    const mid = a + PI / posts;
    k.fine(() => {
      const w = 2 * R * Math.sin(PI / posts);
      k.at(Math.cos(mid) * R * 0.99, 0, Math.sin(mid) * R * 0.99, () => {
        k.look({ c: '#8a6c36', m: 0.7, r: 0.4 });
        for (const s of [-1, 1]) k.tube([[s * w * 0.44, 0.2, 0], [s * w * 0.4, 0.55, 0], [s * w * 0.2, 0.78, 0], [0, 0.55, 0], [-s * w * 0.12, 0.2, 0]], 0.011, 4);
        k.ball(0.032, 0.032, 0.032, 0, 0.56, 0, 7);
      }, 0, -mid + PI / 2);
    });
  }
  // The notice on the gate.
  k.at(0, 0, 0, () => {
    k.look({ c: '#d8ccb0', r: 0.6 }).box(0.7, 0.34, 0.03, 0, 0.62, R + 0.03, 0.015);
    k.look({ c: INK, r: 0.7 });
    k.part(() => ['PLEASE', 'WAIT HERE'].forEach((line, i) => {
      const l = letter(line, 0.085);
      for (const s of l.strokes) k.tube(s.map(([x, y]): P3 => [x - l.width / 2, 0.65 - i * 0.13 + y, R + 0.047]), 0.007, 4);
    }));
  });
  return k;
}

/** The turning platform as paint and sight meet it: the same surfaces without the trims, few enough to test every ball. */
export function carouselProxy(level: DetailLevel): Kit {
  const k = new Kit(level);
  const { deckRadius: R, deckTop: T, sides: N } = CAROUSEL;
  k.look({ c: '#ffffff' }).lathe([[R - 0.04, 0.05], [R - 0.04, T], [R - 0.04, T], [1.22, T], [1.22, T], [1.22, T + 0.16], [1.05, T + 0.3]], 32);
  for (let i = 0; i < N; i++) k.at(0, 0, 0, () => k.panel(0.54, 2.4, 0, 1.86, -1.015), 0, (i / N) * PI * 2);
  k.lathe([[1.15, 3.3], [2.6, 3.38], [4.12, 3.32]], 24);
  const w = 2 * 4.14 * Math.tan(PI / N);
  for (let i = 0; i < N; i++) k.at(0, 0, 0, () => k.extrude([[-w / 2, 3.2], [-w / 4, 2.98], [0, 2.9], [w / 4, 2.98], [w / 2, 3.2], [w / 2, 3.52], [w / 4, 3.64], [0, 3.7], [-w / 4, 3.64], [-w / 2, 3.52]], -4.155, -4.09, true, [0, 3.33]), 0, (i / N) * PI * 2);
  k.lathe([0, 0.25, 0.5, 0.75, 1].map((t): P2 => [4.12 * (1 - t) + 0.42 * t, 3.5 + 0.72 * t ** 1.45]), 32);
  for (const q of RIDERS) k.cyl(0.035, 0.035, 2.9, Math.cos(q.a) * q.r, T, Math.sin(q.a) * q.r, 5, false);
  return k;
}
