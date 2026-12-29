import type { SkillId } from '../characters/characters';
import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';

/** Each character's special move: what it sounds like going off, and coming to an end where it has one. */

/** Pounce: a chattering trill, then a big soft body cutting through the air. */
const pounce = (r: Rand) => {
  const m = new Mix(0.62, r);
  m.voice(0, 0.24, { gain: 0.9, pitch: [[0, 310], [1, 620]], level: [[0, 0], [0.12, 1], [0.8, 0.9], [1, 0]], f1: [[0, 450], [1, 900]], f2: [[0, 1400], [1, 2000]], rough: [27, 0.7], breath: 0.16 });
  m.tone(0.02, 0.16, { gain: 0.8, freq: 105, to: 60, decay: 0.15 });
  m.noise(0.06, 0.52, { gain: 0.95, freq: 340, to: 1250, sweep: 0.24, q: 0.8, shape: [[0, 0], [0.35, 1], [1, 0]] });
  return m.room(0.35, 1.2).finish(0.88, 0.08);
};
/** Four soft paws, one after another. */
const pounceEnd = (r: Rand) => {
  const m = new Mix(0.3, r);
  [0, 0.035, 0.085, 0.115].forEach((t, k) => {
    m.tone(t, 0.09, { gain: 0.6 - k * 0.08, freq: 138, to: 70, decay: 0.08 });
    m.noise(t, 0.06, { gain: 1.7, freq: 780, q: 0.6, decay: 0.05 });
  });
  return m.finish(0.75, 0.04);
};

/** Ground Stomp: a heave of breath, the hit, the ground rolling away, snow coming down. */
const stomp = (r: Rand) => {
  const m = new Mix(1.3, r);
  m.noise(0, 0.016, { gain: 1.8, freq: 1500, q: 0.5, decay: 0.014 });
  m.tone(0, 0.8, { gain: 2.6, freq: 104, to: 31, glide: 0.14, decay: 0.72 });
  m.tone(0, 0.3, { gain: 1.4, freq: 188, to: 66, glide: 0.07, decay: 0.25 });
  m.noise(0.004, 0.55, { gain: 3, type: 'low', freq: 2400, to: 220, sweep: 0.32, decay: 0.55 });
  m.drive(3);
  m.voice(0, 0.3, { gain: 0.45, pitch: [[0, 142], [1, 78]], level: [[0, 1], [0.7, 0.8], [1, 0]], f1: [[0, 640], [1, 420]], f2: [[0, 1050], [1, 800]], rough: [25, 0.6], chest: 0.6 });
  m.noise(0.1, 1.05, { gain: 0.7, type: 'low', freq: 420, q: 0.8, flutter: [13, 0.7], decay: 1.1 });
  for (let k = 0; k < 26; k++) m.noise(0.14 + r() ** 1.4 * 0.95, 0.03 + r() * 0.04, { gain: 0.3 + r() * 0.3, freq: 900 + r() * 1700, q: 0.7, decay: 0.05, attack: 0.004 });
  return m.room(0.6, 2).finish(0.97, 0.12);
};

/** Super Jump: a spring let go, then the propeller chopping hard and slowing as Pip floats down. */
const superJump = (r: Rand) => {
  const m = new Mix(1.85, r);
  m.tone(0, 0.26, { gain: 1.5, freq: 92, to: 240, glide: 0.2, decay: 0.28, wave: 'tri', attack: 0.003 });
  m.clack(0, 0.7, 0.75, 1.4);
  // The blades: each pass is a puff of air, slowing from 26 to 11 a second.
  let t = 0.05;
  while (t < 1.72) {
    const u = t / 1.72;
    const level = Math.min(1, t * 6) * (1 - 0.65 * u) * (u > 0.85 ? (1 - u) / 0.15 : 1);
    m.noise(t, 0.05, { gain: 2 * level, freq: 760 - 260 * u, q: 0.7, attack: 0.008, decay: 0.05 });
    m.tone(t, 0.045, { gain: 0.7 * level, freq: 140 - 40 * u, decay: 0.05, attack: 0.004 });
    t += 1 / (26 - 15 * u);
  }
  m.tone(0.05, 1.7, { gain: 0.14, freq: 210, to: 105, glide: 1.6, wave: 'saw', shape: [[0, 0], [0.08, 1], [0.8, 0.5], [1, 0]] });
  return m.drive(1.4).room(0.3, 1.2).finish(0.88, 0.1);
};

/** Bubble Shield: one enormous bubble blown from the deep, closing with a glassy ring. */
const bubbleShield = (r: Rand) => {
  const m = new Mix(1.05, r);
  m.tone(0, 0.5, { gain: 1.5, freq: 72, to: 232, glide: 0.42, attack: 0.02, shape: [[0, 0.6], [0.8, 1], [1, 0]], vibrato: [11, 0.08] });
  m.noise(0, 0.5, { gain: 0.6, freq: 280, to: 900, q: 1.8, shape: [[0, 0], [0.8, 1], [1, 0]] });
  m.bubbles(0.02, 0.45, 9, 0.5, 170, 520);
  m.tone(0.46, 0.34, { gain: 1.1, freq: 158, to: 92, decay: 0.3 });
  m.hit(0.46, 0.5, [[587, 0.5, 1], [881, 0.42, 0.6], [1397, 0.3, 0.35], [2215, 0.2, 0.18]]);
  return m.room(0.6, 1.8).finish(0.9, 0.12);
};
const bubbleShieldEnd = (r: Rand) => {
  const m = new Mix(0.42, r);
  m.noise(0, 0.03, { gain: 1.2, freq: 2100, q: 0.6, decay: 0.025, attack: 0.0004 });
  m.tone(0, 0.13, { gain: 1.2, freq: 250, to: 640, glide: 0.1, decay: 0.13 });
  m.drops(0.02, 0.32, 12, 0.32, 400, 1300);
  return m.room(0.4, 1.2).finish(0.8, 0.06);
};

/** Overclock: a relay thrown, a turbine spooling up through its gears, and a surge. */
const overclock = (r: Rand) => {
  const m = new Mix(1.05, r);
  m.clack(0, 1, 0.7, 1.8);
  m.tone(0.04, 0.8, { gain: 1, freq: 62, to: 330, glide: 0.75, wave: 'saw', fm: [2, 0.8], shape: [[0, 0.3], [0.8, 1], [1, 0]] });
  m.noise(0.04, 0.82, { gain: 0.6, freq: 320, to: 2700, q: 1.5, shape: [[0, 0], [0.85, 1], [1, 0]] });
  for (let k = 0; k < 4; k++) m.tone(0.12 + k * 0.15, 0.09, { gain: 0.4, freq: 220 * 1.335 ** k, wave: 'square', shape: [[0, 1], [1, 0]] });
  m.tone(0.76, 0.27, { gain: 1.6, freq: 170, to: 66, glide: 0.08, decay: 0.26 });
  m.noise(0.76, 0.2, { gain: 0.9, freq: 1900, to: 700, q: 0.6, decay: 0.19, flutter: [70, 0.7] });
  return m.dull(5200).drive(1.7).room(0.4, 1.2).finish(0.9, 0.08);
};
const overclockEnd = (r: Rand) => {
  const m = new Mix(0.62, r);
  m.tone(0, 0.55, { gain: 1, freq: 290, to: 55, glide: 0.5, wave: 'saw', fm: [2, 0.7], shape: [[0, 1], [1, 0]] });
  m.noise(0, 0.5, { gain: 0.45, freq: 1900, to: 300, q: 1.2, decay: 0.5 });
  m.clack(0.5, 0.7, 0.8, 1.4);
  return m.dull(3600).finish(0.75, 0.06);
};

/**
 * A big steel spring under rubber: a thud, then coils ringing down and wobbling as they settle. `tune` 1 is the park's
 * trampoline.
 */
function spring(m: Mix, t: number, tune: number, length: number): void {
  m.tone(t, 0.16, { gain: 1.7, freq: 118 * tune, to: 58 * tune, glide: 0.05, decay: 0.15 });
  m.noise(t, 0.05, { gain: 0.6, type: 'low', freq: 1100, decay: 0.045 });
  const wobble: [number, number][] = [[0, 0.72], [0.09, 1.55], [0.2, 1.02], [0.32, 1.28], [0.44, 1.04], [0.57, 1.16], [0.7, 1.04], [0.84, 1.09], [1, 1.04]];
  m.tone(t + 0.012, length, { gain: 1.25, freq: 112 * tune, pitch: wobble, fm: [2.01, 2.3], decay: length * 1.25, attack: 0.006 });
  m.tone(t + 0.012, length * 0.75, { gain: 0.4, freq: 225 * tune, pitch: wobble, fm: [3.02, 1.1], decay: length * 0.7, attack: 0.006 });
}
const boing = (r: Rand, k: number) => {
  const m = new Mix(0.85, r);
  spring(m, 0, [1, 1.09, 0.93][k % 3] * (0.98 + r() * 0.04), 0.8);
  return m.drive(1.5).room(0.35, 1.3).finish(0.92, 0.1);
};
/** Bloop's own pad: slapped down wet, then the spring. */
const bouncePad = (r: Rand) => {
  const m = new Mix(1, r);
  m.noise(0, 0.12, { gain: 1.2, freq: 900, to: 260, q: 0.9, decay: 0.11 });
  m.tone(0, 0.14, { gain: 1, freq: 250, to: 105, glide: 0.07, decay: 0.13, fm: [0.5, 1.3] });
  spring(m, 0.09, 1.3, 0.75);
  m.drops(0.05, 0.3, 7, 0.2, 260, 800);
  return m.drive(1.5).room(0.35, 1.2).finish(0.92, 0.1);
};
const padBounce = (r: Rand) => {
  const m = new Mix(0.72, r);
  spring(m, 0, 1.3 * (0.97 + r() * 0.06), 0.66);
  return m.drive(1.5).room(0.3, 1.2).finish(0.9, 0.08);
};

/** Belly Slide: a run-up honk, a belly flop, and a long hiss over the ground. */
const bellySlide = (r: Rand) => {
  const m = new Mix(1.2, r);
  m.voice(0, 0.3, { gain: 0.75, pitch: [[0, 260], [0.4, 420], [1, 380]], level: [[0, 0], [0.12, 1], [0.75, 0.9], [1, 0]], f1: [[0, 620], [1, 950]], f2: [[0, 1400], [1, 1750]], rough: [52, 0.45], focus: 8, breath: 0.15 });
  m.tone(0.06, 0.2, { gain: 1.5, freq: 142, to: 62, decay: 0.18 });
  m.noise(0.06, 0.08, { gain: 1, type: 'low', freq: 1300, decay: 0.07 });
  m.noise(0.09, 1.08, { gain: 0.8, freq: 1500, to: 560, q: 0.55, shape: [[0, 0], [0.1, 1], [0.6, 0.6], [1, 0]], flutter: [23, 0.3] });
  m.noise(0.09, 1.08, { gain: 0.8, type: 'low', freq: 210, q: 0.8, shape: [[0, 0], [0.1, 1], [1, 0]] });
  return m.room(0.3, 1).finish(0.88, 0.1);
};

const skill = (make: SoundDef['make'], gain = 0.72, far = 48): SoundDef => ({ takes: 2, gain, priority: PRIORITY.big, near: 4, far, vary: 0.03, make });
const ending = (make: SoundDef['make'], gain = 0.42): SoundDef => ({ takes: 1, gain, priority: PRIORITY.shot, near: 3, far: 26, vary: 0.04, make });

export const SKILL_SOUNDS = {
  'skill.pounce': skill(pounce, 0.66),
  'skill.stomp': skill(stomp, 0.98, 70),
  'skill.superJump': skill(superJump, 0.62),
  'skill.bubbleShield': skill(bubbleShield, 0.7),
  'skill.overclock': skill(overclock, 0.66),
  'skill.bouncePad': skill(bouncePad, 0.76),
  'skill.bellySlide': skill(bellySlide, 0.64),
  'skillEnd.pounce': ending(pounceEnd),
  'skillEnd.bubbleShield': ending(bubbleShieldEnd, 0.46),
  'skillEnd.overclock': ending(overclockEnd, 0.4),
  'pad.boing': { ...skill(boing, 0.8, 42), takes: 3 },
  'pad.small': skill(padBounce, 0.7, 36),
} satisfies Record<string, SoundDef> & Record<`skill.${SkillId}`, SoundDef>;
