import type { SwingerKind } from '../world/mapTypes';
import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';

/** The playground's own noises: bells, creaking chains and ropes, springs, things that spin, and the secret trapdoor. */

/** A brass hand bell: a clapper's tick, then a few clashing partials that ring on. */
const bell = (r: Rand, take: number) => {
  const m = new Mix(1.5, r);
  const f = 640 * (1 + take * 0.02);
  m.clack(0, 0.35, 1.6, 0.4);
  m.hit(0, 0.5, [[f * 0.5, 1.5, 0.45], [f, 1.4, 1], [f * 1.19, 1, 0.55], [f * 1.51, 0.8, 0.4], [f * 2.02, 0.7, 0.5], [f * 2.76, 0.4, 0.3], [f * 4.1, 0.2, 0.2]]);
  // The clapper falls back against the other side.
  m.hit(0.24 + take * 0.05, 0.2, [[f, 1, 1], [f * 1.51, 0.6, 0.5], [f * 2.02, 0.5, 0.5]]);
  return m.room(0.3, 1.4).finish(0.85, 0.25);
};
/** A dry hinge: `n` little slips, their pitch rising or falling, through the wood or chain they shake. */
const creaks = (m: Mix, t: number, length: number, from: number, to: number, gain = 1) =>
  m.voice(t, length, { gain, pitch: [[0, from], [0.5, (from + to) / 1.8], [1, to]], level: [[0, 0], [0.15, 1], [0.7, 0.7], [1, 0]], f1: [[0, 760], [1, 960]], f2: [[0, 1750], [1, 2150]], f3: [[0, 3300]], rough: [21, 0.5], jitter: 0.09, focus: 9, breath: 0.12, chest: 0 });
const creak = (r: Rand, take: number) => {
  const m = new Mix(0.72, r);
  creaks(m, 0, 0.3, 170 + take * 30, 300 + take * 25);
  creaks(m, 0.37, 0.28, 290, 165 + take * 15, 0.7);
  for (const t of [0.02, 0.16, 0.41]) m.hit(t, 0.12, [[2350 + take * 210, 0.06, 1], [3720, 0.05, 0.7]]);
  return m.room(0.25, 1).finish(0.8, 0.05);
};
/** Rope and tyre: fibres groaning on a branch. */
const rope = (r: Rand, take: number) => {
  const m = new Mix(0.62, r);
  m.voice(0, 0.55, { pitch: [[0, 74], [0.4, 118 + take * 12], [1, 66]], level: [[0, 0], [0.2, 1], [0.6, 0.6], [1, 0]], f1: [[0, 420], [1, 520]], f2: [[0, 1050]], f3: [[0, 2200]], rough: [17, 0.6], jitter: 0.12, breath: 0.3, chest: 0.1 });
  m.noise(0, 0.55, { gain: 0.35, freq: 1300, q: 0.7, flutter: [23, 0.9], shape: [[0, 0], [0.3, 1], [1, 0]] });
  return m.room(0.2, 1).finish(0.8, 0.05);
};
/** A rider on its spring, a seesaw's end: a wobbling twang and a knock. */
const spring = (r: Rand, take: number) => {
  const m = new Mix(0.75, r);
  m.tone(0, 0.65, { gain: 0.9, freq: 235 + take * 25, to: 205, glide: 0.4, wave: 'tri', vibrato: [11, 0.12], fm: [2.76, 1.1], decay: 0.8, attack: 0.002 });
  m.hit(0, 0.35, [[910, 0.35, 1], [1660, 0.25, 0.7], [2480, 0.15, 0.5]]);
  m.clack(0, 0.4, 0.7, 1.4);
  return m.room(0.25, 1).finish(0.82, 0.08);
};
/** Merry-go-rounds, wheels and pinwheels: a ratchet running down. */
const spin = (r: Rand, take: number) => {
  const m = new Mix(0.95, r);
  let t = 0;
  for (let k = 0; k < 11; k++) {
    m.clack(t, 0.75 * 0.9 ** k, 1.1 + 0.06 * ((k + take) % 3), 0.8);
    t += 0.036 * 1.11 ** k;
  }
  m.noise(0, 0.8, { gain: 0.16, freq: 1100, to: 520, q: 1, shape: [[0, 0], [0.08, 1], [1, 0]] });
  return m.drive(3).room(0.2, 1).finish(0.8, 0.05);
};
/** The secret trapdoor: a latch, a groaning lid, a breath of cold air from below, and balls pattering after. */
const trapdoor = (r: Rand) => {
  const m = new Mix(1.1, r);
  m.clack(0, 1.1, 1, 1);
  creaks(m, 0.05, 0.3, 105, 215, 0.9);
  m.tone(0.33, 0.25, { gain: 0.6, freq: 130, to: 62, glide: 0.06, decay: 0.24 });
  m.clack(0.33, 1.1, 0.8, 1);
  m.noise(0.1, 0.85, { gain: 0.45, freq: 420, to: 900, q: 0.8, shape: [[0, 0], [0.4, 1], [1, 0]] });
  for (let k = 0; k < 7; k++) m.hit(0.4 + k * 0.075 + r() * 0.03, 0.3 * 0.86 ** k, [[620 + r() * 420, 0.05, 1], [1500 + r() * 500, 0.03, 0.5]]);
  return m.drive(1.8).room(0.5, 1.7).finish(0.88, 0.08);
};

const thing = (takes: number, gain: number, far: number, make: SoundDef['make']): SoundDef => ({ takes, gain, priority: PRIORITY.shot, near: 3, far, vary: 0.05, make });
export const PLAYGROUND_SOUNDS = {
  'play.bell': thing(2, 0.4, 70, bell),
  'play.creak': thing(3, 0.3, 32, creak),
  'play.rope': thing(2, 0.32, 30, rope),
  'play.spring': thing(2, 0.32, 34, spring),
  'play.spin': thing(2, 0.28, 32, spin),
  'play.trapdoor': { ...thing(1, 0.5, 34, trapdoor), priority: PRIORITY.big },
} satisfies Record<string, SoundDef>;

export const SWINGER_SOUNDS: Record<SwingerKind, keyof typeof PLAYGROUND_SOUNDS> = {
  swing: 'play.creak',
  tyre: 'play.rope',
  rope: 'play.rope',
  bell: 'play.bell',
  seesaw: 'play.spring',
  rider: 'play.spring',
  merry: 'play.spin',
  wheel: 'play.spin',
  pinwheel: 'play.spin',
  spinner: 'play.spin',
};
