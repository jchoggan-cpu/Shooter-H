import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';
import { SURFACE_KINDS, type SurfaceKind } from './surfaceKinds';

/**
 * Feet: one footstep (a heel, then the ball of the foot) per kind of ground, soft (sneaking, walking) and hard
 * (running), and a two-footed landing. What gives each ground away is its grit: how many little crunches, how bright,
 * how much the ground itself rings.
 */
interface Ground {
  /** The foot's thud: frequency (Hz) and level. */
  thud: readonly [number, number];
  /** The contact noise: frequency, sharpness, fall time (s), level. */
  scuff: readonly [number, number, number, number];
  /** Grains crunching underfoot: how many, their frequency, level, and how long (s) they keep coming. */
  grit?: readonly [number, number, number, number];
  /** The ground's own ring: [Hz, fall time, level]. */
  ring?: readonly (readonly [number, number, number])[];
  /** Everything above this is lost (Hz). */
  dull?: number;
}

const GROUNDS: Record<SurfaceKind, Ground> = {
  grass: { thud: [98, 0.8], scuff: [1500, 0.5, 0.075, 0.5], grit: [9, 2700, 0.2, 0.09], dull: 5200 },
  dirt: { thud: [112, 0.9], scuff: [1050, 0.6, 0.06, 0.6], grit: [15, 2100, 0.4, 0.1] },
  sand: { thud: [84, 0.7], scuff: [1900, 0.5, 0.11, 0.6], grit: [22, 3300, 0.16, 0.13] },
  snow: { thud: [92, 0.7], scuff: [820, 0.9, 0.1, 0.7], grit: [30, 1500, 0.34, 0.13], dull: 4600 },
  rubber: { thud: [132, 0.85], scuff: [820, 0.8, 0.05, 1.1], dull: 2600 },
  carpet: { thud: [108, 0.7], scuff: [900, 0.6, 0.07, 0.7], dull: 2100 },
  wood: { thud: [118, 0.9], scuff: [1700, 0.6, 0.028, 0.9], ring: [[186, 0.12, 0.7], [372, 0.09, 0.9], [735, 0.06, 0.7], [1240, 0.035, 0.35]] },
  metal: { thud: [120, 0.7], scuff: [2300, 0.6, 0.02, 0.5], ring: [[228, 0.3, 0.7], [517, 0.26, 0.6], [943, 0.2, 0.42], [1710, 0.13, 0.25]] },
  concrete: { thud: [132, 1], scuff: [1700, 0.6, 0.035, 0.7], grit: [5, 3200, 0.2, 0.05] },
  tile: { thud: [140, 0.9], scuff: [2400, 0.8, 0.02, 0.8], ring: [[640, 0.045, 0.5], [1480, 0.035, 0.45]] },
  water: { thud: [92, 0.6], scuff: [900, 0.5, 0.16, 1.1], dull: 5000 },
  balls: { thud: [104, 0.5], scuff: [900, 0.6, 0.06, 0.3], ring: [[410, 0.04, 0.4]] },
};

function step(m: Mix, t: number, g: Ground, force: number): void {
  const r = m.rand;
  const v = 0.92 + r() * 0.16;
  m.tone(t, 0.12, { gain: g.thud[1] * 0.42 * (0.7 + force), freq: g.thud[0] * 1.5 * v, to: g.thud[0] * 0.75 * v, glide: 0.03, decay: 0.09 + force * 0.04, attack: 0.002 });
  const [f, q, d, l] = g.scuff;
  const bright = 0.8 + force * 0.35;
  m.noise(t, d * 1.4, { gain: l * 2.4 * (0.7 + force * 0.6), freq: f * v * bright, q, decay: d, attack: 0.0015 });
  // The ball of the foot, a moment later (sooner when running).
  m.noise(t + 0.062 - force * 0.022, d * 1.2, { gain: l * 1.3, freq: f * 1.25 * v * bright, q, decay: d * 0.9, attack: 0.004 });
  if (g.ring) m.hit(t, 0.55 + force * 0.3, g.ring, v);
  if (g.grit) {
    const [n, gf, gl, gt] = g.grit;
    for (let k = 0; k < n * (0.8 + force * 0.5); k++) m.noise(t + r() * gt, 0.012, { gain: gl * 2.4 * (0.4 + r()) * (0.7 + force * 0.5), freq: gf * (0.7 + r() * 0.8), q: 1, decay: 0.009 });
  }
}

const footstep = (kind: SurfaceKind, force: number) => (r: Rand) => {
  const m = new Mix(kind === 'metal' ? 0.32 : kind === 'water' ? 0.36 : 0.23, r);
  step(m, 0, GROUNDS[kind], force);
  if (kind === 'water') m.drops(0.03, 0.26, 7 + force * 7, 0.3, 320, 1100);
  // A ball pit: hollow plastic balls knocking together and rolling back.
  if (kind === 'balls') for (let k = 0; k < 9 + force * 7; k++) m.hit(r() * 0.15, 0.3 + r() * 0.3, [[430 + r() * 320, 0.035, 1], [1100 + r() * 500, 0.022, 0.5]]);
  const g = GROUNDS[kind];
  if (g.dull) m.dull(g.dull);
  return m.drive(1.2 + force * 0.5).room(0.2, 0.8).finish(0.85, 0.03);
};

const landing = (kind: SurfaceKind) => (r: Rand) => {
  const m = new Mix(kind === 'metal' ? 0.5 : 0.4, r);
  const g = GROUNDS[kind];
  m.tone(0, 0.22, { gain: 1.25, freq: g.thud[0] * 1.35, to: g.thud[0] * 0.55, glide: 0.05, decay: 0.2 });
  step(m, 0, g, 1.3);
  step(m, 0.026 + r() * 0.012, g, 1);
  if (kind === 'water') m.drops(0.04, 0.32, 18, 0.35, 300, 1200);
  if (kind === 'balls') for (let k = 0; k < 26; k++) m.hit(r() * 0.28, 0.3 + r() * 0.3, [[430 + r() * 320, 0.035, 1], [1100 + r() * 500, 0.022, 0.5]]);
  if (g.dull) m.dull(g.dull);
  return m.drive(1.9).room(0.3, 1).finish(0.92, 0.05);
};

/** Robots' knees (played with their footsteps). */
const servo = (r: Rand) => {
  const m = new Mix(0.15, r);
  m.tone(0, 0.13, { gain: 1, freq: 205 + r() * 50, wave: 'saw', pitch: [[0, 0.8], [0.5, 1.3], [1, 1]], fm: [1.5, 0.8], shape: [[0, 0], [0.3, 1], [1, 0]] });
  m.clack(0.1, 0.3, 1.1, 0.8);
  return m.dull(2300).finish(0.7, 0.02);
};
/** Pushing off for a jump. */
const jump = (r: Rand) => {
  const m = new Mix(0.2, r);
  m.noise(0, 0.17, { gain: 0.8, freq: 620, to: 1500, q: 0.7, shape: [[0, 0.3], [0.35, 1], [1, 0]] });
  m.tone(0, 0.09, { gain: 0.8, freq: 112, to: 84, decay: 0.08 });
  return m.finish(0.7, 0.03);
};

export type StepSound = `step.${SurfaceKind}.${'soft' | 'hard'}` | `land.${SurfaceKind}`;

const foot = (gain: number, takes: number, far: number, make: SoundDef['make']): SoundDef => ({ takes, gain, priority: PRIORITY.step, near: 1.5, far, vary: 0.07, make });
export const STEP_SOUNDS = {
  ...(Object.fromEntries(
    SURFACE_KINDS.flatMap((k): [StepSound, SoundDef][] => [
      [`step.${k}.soft`, foot(0.19, 3, 14, footstep(k, 0))],
      [`step.${k}.hard`, foot(0.27, 4, 22, footstep(k, 1))],
      [`land.${k}`, { ...foot(0.42, 2, 24, landing(k)), priority: PRIORITY.detail }],
    ]),
  ) as Record<StepSound, SoundDef>),
  'step.servo': foot(0.12, 3, 12, servo),
  'step.jump': foot(0.2, 2, 12, jump),
};
