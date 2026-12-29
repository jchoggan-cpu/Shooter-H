import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';

/** Paint landing (by what it lands on), balloons and mines going off, shields, and gear picked up and dropped. */

/** The wet part of every paint hit: the shell breaking, then paint slapping flat. */
function wet(m: Mix, t: number, size: number, bright: number): void {
  m.noise(t, 0.012, { gain: 1.8 * bright, freq: 2800, q: 0.5, decay: 0.011, attack: 0.0002 });
  m.noise(t + 0.001, 0.13 * size, { gain: 3, freq: 1900 * bright, to: 420 / size, sweep: 0.08 * size, q: 0.75, decay: 0.13 * size });
  m.tone(t, 0.1 * size, { gain: 0.75, freq: 205 / size, to: 90 / size, glide: 0.03, decay: 0.08 * size });
}

const splat = (kind: 'hard' | 'wood' | 'metal' | 'soft' | 'glass') => (r: Rand) => {
  const m = new Mix(kind === 'metal' ? 0.36 : 0.26, r);
  const v = 0.9 + r() * 0.2;
  wet(m, 0, 1, kind === 'soft' ? 0.55 : 1);
  if (kind === 'hard') m.hit(0, 0.35, [[410 * v, 0.03, 1], [980 * v, 0.02, 0.6]]);
  if (kind === 'wood') m.hit(0, 0.95, [[196 * v, 0.1, 1], [437 * v, 0.07, 0.8], [902 * v, 0.04, 0.45]]);
  if (kind === 'metal') m.hit(0, 0.6, [[243 * v, 0.26, 0.9], [571 * v, 0.24, 0.7], [1124 * v, 0.18, 0.5], [1987 * v, 0.12, 0.3]]);
  if (kind === 'glass') m.hit(0, 0.5, [[760 * v, 0.09, 0.9], [1730 * v, 0.08, 0.7], [3120 * v, 0.05, 0.4]]);
  m.drive(1.8);
  m.drops(0.03, 0.17, kind === 'soft' ? 4 : 9, 0.26);
  if (kind === 'soft') m.dull(2600);
  return m.room(0.3, 1).finish(0.9, 0.03);
};
/** On somebody: a fat, padded smack. */
const splatPerson = (r: Rand) => {
  const m = new Mix(0.26, r);
  m.tone(0, 0.15, { gain: 1.1, freq: 180, to: 80, glide: 0.035, decay: 0.12 });
  wet(m, 0, 1.15, 0.8);
  m.drive(2.2);
  m.drops(0.03, 0.18, 8, 0.24, 300, 1100);
  return m.room(0.25, 0.9).finish(0.92, 0.03);
};
/** On you: closer, deeper, all round your head. */
const splatMe = (r: Rand) => {
  const m = new Mix(0.4, r);
  m.tone(0, 0.24, { gain: 1.7, freq: 145, to: 60, glide: 0.05, decay: 0.2 });
  wet(m, 0, 1.6, 0.85);
  m.drive(2.6);
  m.drops(0.05, 0.3, 13, 0.26, 260, 1000);
  return m.finish(0.95, 0.05);
};
/** Paint bouncing off a spawn or bubble shield. */
const deflect = (r: Rand) => {
  const m = new Mix(0.26, r);
  m.tone(0, 0.24, { gain: 1, freq: 330 + r() * 40, to: 210, glide: 0.06, decay: 0.2, vibrato: [27, 0.05], fm: [1.5, 1.1] });
  m.noise(0, 0.05, { gain: 0.6, freq: 1500, to: 700, q: 0.9, decay: 0.045 });
  return m.room(0.4, 1).finish(0.8, 0.04);
};

/**
 * The paint balloon: a boom you feel, the rubber letting go, a wall of water, then everything it threw up raining
 * down. `size` 1 is the thrown balloon; the mine is a little smaller, a practice balloon a lot.
 */
function burst(m: Mix, size: number, rain: number): void {
  m.noise(0, 0.014, { gain: 2.2, type: 'high', freq: 1700, decay: 0.011, attack: 0.0002 });
  m.tone(0, 0.65 * size, { gain: 2, freq: 118 / size, to: 38 / size, glide: 0.12 * size, decay: 0.62 * size });
  m.tone(0, 0.2 * size, { gain: 1.4, freq: 250 / size, to: 92 / size, glide: 0.05, decay: 0.17 * size });
  m.noise(0.002, 0.75 * size, { gain: 3.4, type: 'low', freq: 6500, to: 520, sweep: 0.42 * size, q: 0.7, decay: 0.76 * size });
  m.drive(2.8);
  // The crown of water opening out, a beat behind the boom.
  m.noise(0.035, 0.42 * size, { gain: 1.15, freq: 1500, to: 620, q: 0.55, attack: 0.035, decay: 0.42 * size });
  if (rain) {
    m.drops(0.1, 0.95 * size, rain, 0.62, 300, 1900);
    m.noise(0.12, 0.8 * size, { gain: 0.46, freq: 2700, q: 0.5, attack: 0.08, decay: 0.8 * size });
  }
}
const balloonBurst = (r: Rand) => {
  const m = new Mix(1.25, r);
  burst(m, 1, 62);
  return m.room(0.75, 2).finish(0.97, 0.12);
};
const minePop = (r: Rand) => {
  const m = new Mix(0.95, r);
  // Its lid blows first.
  m.clack(0, 0.5, 0.7, 1.4);
  burst(m, 0.76, 40);
  return m.room(0.65, 1.6).finish(0.95, 0.1);
};
const smallPop = (r: Rand) => {
  const m = new Mix(0.45, r);
  burst(m, 0.42, 14);
  return m.room(0.45, 1.1).finish(0.92, 0.05);
};
/** An arm swinging and a heavy, sloshing balloon let go. */
const balloonThrow = (r: Rand) => {
  const m = new Mix(0.4, r);
  m.noise(0, 0.28, { gain: 1, freq: 420, to: 1250, sweep: 0.14, q: 0.9, shape: [[0, 0], [0.45, 1], [1, 0]] });
  m.tone(0.05, 0.12, { gain: 0.35, freq: 150, to: 250, glide: 0.1, wave: 'tri', shape: [[0, 0], [0.5, 1], [1, 0]] });
  m.bubbles(0.12, 0.2, 4, 0.3, 160, 380);
  return m.finish(0.8, 0.05);
};

const minePlace = (r: Rand) => {
  const m = new Mix(0.4, r);
  m.clack(0, 1, 0.55, 2);
  m.tone(0, 0.12, { gain: 0.5, freq: 130, to: 78, decay: 0.11 });
  m.tone(0.12, 0.13, { gain: 0.16, freq: 300, to: 520, glide: 0.12, wave: 'saw', shape: [[0, 0], [0.2, 1], [1, 0.2]] });
  m.clack(0.26, 0.6, 1, 1);
  return m.drive(1.6).finish(0.88, 0.05);
};
const beep = (freq: number, count: number, gap: number) => (r: Rand) => {
  const m = new Mix(count * gap + 0.12, r);
  for (let k = 0; k < count; k++) {
    m.tone(k * gap, 0.07, { gain: 0.7, freq, wave: 'square', attack: 0.003, shape: [[0, 1], [0.8, 0.8], [1, 0]] });
    m.tone(k * gap, 0.07, { gain: 0.6, freq: freq / 2, attack: 0.003, shape: [[0, 1], [0.8, 0.8], [1, 0]] });
  }
  m.clack(0, 0.3, 1.2);
  return m.dull(2400).room(0.3, 0.8).finish(0.75, 0.03);
};
/** The air going out of it, with a last wet burble. */
const mineFizzle = (r: Rand) => {
  const m = new Mix(0.62, r);
  m.noise(0, 0.55, { gain: 0.8, freq: 2100, to: 480, q: 1, decay: 0.55, flutter: [21, 0.55] });
  m.bubbles(0.12, 0.4, 8, 0.4, 130, 330);
  m.clack(0, 0.5, 0.8);
  return m.finish(0.8, 0.08);
};

/** A golf-umbrella the size of a door: catch, whoomp of cloth, ribs locking. */
const shieldOpen = (r: Rand) => {
  const m = new Mix(0.55, r);
  m.clack(0, 0.55, 1, 1);
  m.noise(0.02, 0.2, { gain: 1.4, type: 'low', freq: 420, to: 1900, sweep: 0.07, q: 0.8, decay: 0.2, attack: 0.02 });
  m.noise(0.035, 0.2, { gain: 1.9, freq: 1100, to: 420, q: 0.6, decay: 0.17, attack: 0.012, flutter: [46, 0.35] });
  m.tone(0.045, 0.24, { gain: 1.1, freq: 138, to: 66, glide: 0.08, decay: 0.22, attack: 0.008 });
  m.drive(1.9);
  for (let k = 0; k < 5; k++) m.clack(0.09 + k * 0.013, 0.25, 1.1 + k * 0.06, 0.6);
  return m.room(0.5, 1.4).finish(0.92, 0.06);
};
/** Paint on tight cloth: a drum with a wet skin. */
const shieldHit = (r: Rand) => {
  const m = new Mix(0.24, r);
  const v = 0.92 + r() * 0.16;
  m.hit(0, 1.2, [[158 * v, 0.2, 1], [251 * v, 0.14, 0.7], [338 * v, 0.1, 0.45]]);
  wet(m, 0, 0.8, 0.7);
  return m.drive(1.6).finish(0.85, 0.03);
};
const shieldPop = (r: Rand) => {
  const m = new Mix(0.6, r);
  m.noise(0, 0.05, { gain: 1.5, freq: 2300, q: 0.5, decay: 0.045, attack: 0.0004 });
  // Cloth tearing, then folding up on itself.
  m.noise(0.01, 0.2, { gain: 1, freq: 1100, to: 3100, q: 0.9, flutter: [74, 0.8], shape: [[0, 0.5], [0.5, 1], [1, 0]] });
  m.tone(0, 0.22, { gain: 1.5, freq: 165, to: 58, glide: 0.08, decay: 0.2 });
  m.noise(0.16, 0.34, { gain: 0.5, type: 'low', freq: 900, to: 260, decay: 0.34, attack: 0.05 });
  m.clack(0.21, 0.4, 0.9);
  m.clack(0.3, 0.3, 0.75);
  return m.drive(1.6).room(0.4, 1.2).finish(0.92, 0.07);
};

/** Gear snatched off its pad: a solid grab and a short warm lift. */
const pickup = (r: Rand) => {
  const m = new Mix(0.46, r);
  m.clack(0, 0.7, 0.8, 1.6);
  m.noise(0, 0.12, { gain: 0.4, freq: 700, to: 1700, q: 0.9, decay: 0.12 });
  m.hit(0.05, 0.55, [[330, 0.24, 1], [660, 0.16, 0.5], [1320, 0.08, 0.2]]);
  m.hit(0.125, 0.6, [[494, 0.32, 1], [988, 0.2, 0.5], [1976, 0.1, 0.2]]);
  return m.drive(1.3).room(0.35, 1).finish(0.82, 0.06);
};
const appear = (r: Rand) => {
  const m = new Mix(0.55, r);
  m.noise(0, 0.4, { gain: 0.6, freq: 260, to: 1300, q: 1.6, shape: [[0, 0], [0.7, 1], [1, 0]] });
  m.tone(0, 0.4, { gain: 0.6, freq: 110, to: 220, glide: 0.35, shape: [[0, 0], [0.7, 1], [1, 0]] });
  m.hit(0.34, 0.5, [[440, 0.2, 1], [880, 0.12, 0.4]]);
  return m.finish(0.75, 0.05);
};
const drop = (r: Rand) => {
  const m = new Mix(0.42, r);
  m.clack(0, 1, 0.62, 2);
  m.tone(0, 0.12, { gain: 0.5, freq: 148, to: 82, decay: 0.11 });
  m.clack(0.13 + r() * 0.02, 0.5, 0.8, 1.2);
  m.clack(0.21 + r() * 0.03, 0.25, 0.95, 0.8);
  return m.drive(1.4).room(0.35, 1).finish(0.85, 0.04);
};

const impact = (gain: number, make: SoundDef['make'], takes = 4): SoundDef => ({ takes, gain, priority: PRIORITY.detail, near: 2.5, far: 34, vary: 0.08, make });
const gear = (gain: number, far: number, make: SoundDef['make'], takes = 1): SoundDef => ({ takes, gain, priority: PRIORITY.shot, near: 2.5, far, vary: 0.04, make });

export const SPLAT_SOUNDS = {
  'splat.hard': impact(0.4, splat('hard')),
  'splat.wood': impact(0.42, splat('wood')),
  'splat.metal': impact(0.4, splat('metal')),
  'splat.soft': impact(0.38, splat('soft')),
  'splat.glass': impact(0.36, splat('glass'), 3),
  'splat.person': { ...impact(0.56, splatPerson), priority: PRIORITY.shot },
  'splat.me': { ...impact(0.72, splatMe, 3), priority: PRIORITY.voice },
  'splat.deflect': impact(0.36, deflect, 3),
  'balloon.throw': gear(0.42, 22, balloonThrow, 2),
  'balloon.burst': { ...gear(1, 90, balloonBurst, 3), near: 6, priority: PRIORITY.big },
  'balloon.small': gear(0.62, 45, smallPop, 3),
  'mine.place': gear(0.5, 18, minePlace),
  'mine.armed': gear(0.26, 16, beep(620, 1, 0.1)),
  'mine.trigger': gear(0.42, 26, beep(830, 2, 0.075)),
  'mine.pop': { ...gear(0.92, 75, minePop, 2), near: 5, priority: PRIORITY.big },
  'mine.fizzle': gear(0.42, 24, mineFizzle),
  'shield.open': gear(0.66, 38, shieldOpen, 2),
  'shield.hit': impact(0.42, shieldHit, 3),
  'shield.pop': gear(0.7, 40, shieldPop, 2),
  'gear.pickup': gear(0.44, 16, pickup),
  'gear.appear': gear(0.3, 14, appear),
  'gear.drop': gear(0.4, 18, drop, 2),
} satisfies Record<string, SoundDef>;
