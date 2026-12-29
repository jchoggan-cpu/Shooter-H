import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';
import { SPEAKERS, type Speaker } from './voiceSounds';

/**
 * Hide-and-Seek's own sounds. A hider's giveaway noise is short, in the hider's own voice and easy to place: several quick
 * starts with some air on top (what tells ears left from right) over a body around 300-1200 Hz that is still there half a
 * map away, where the highs are gone (`SOUND.airCut`). Its reach (`near` / `far`) is meant: it fades gently.
 */
type Take = (r: Rand) => Float32Array;
const small =
  (length: number, build: (m: Mix) => void): Take =>
  (r) => {
    const m = new Mix(length, r);
    build(m);
    return m.room(0.22, 1).finish(0.9, 0.04);
  };

/** One "hee" of a giggle or chuckle: a puff of breath, then a short bright vowel. */
const ha = (m: Mix, t: number, length: number, pitch: number, f1: number, f2: number, gain = 1, chest = 0.1) => {
  m.noise(t, 0.035, { gain: 0.55 * gain, freq: f2 * 1.3, q: 0.7, decay: 0.035 });
  m.voice(t + 0.012, length, { gain, pitch: [[0, pitch * 1.12], [1, pitch * 0.9]], level: [[0, 0], [0.12, 1], [0.5, 0.8], [1, 0]], f1: [[0, f1]], f2: [[0, f2]], f3: [[0, 3100]], breath: 0.25, chest });
};
const beep = (m: Mix, t: number, length: number, freq: number, to = freq, dull = 1) => {
  m.noise(t, 0.012, { gain: 0.5 * dull, freq: 2600, q: 0.6, decay: 0.01 });
  m.tone(t, length, { gain: 0.9, freq, to, glide: length, wave: 'square', attack: 0.003, fm: [2, 0.6], shape: [[0, 1], [0.75, 0.8], [1, 0]] });
};
/** A round drop of slime: down, then up. */
const blip = (m: Mix, t: number, freq: number, gain = 1) => {
  m.noise(t, 0.05, { gain: 0.6 * gain, freq: 900, to: 2200, q: 1.4, decay: 0.05 });
  m.tone(t, 0.15, { gain: 1.2 * gain, freq, pitch: [[0, 1.2], [0.3, 0.7], [1, 1.9]], fm: [0.5, 1.2], attack: 0.004, shape: [[0, 1], [0.6, 0.8], [1, 0]] });
};
const cheep = (m: Mix, t: number, length: number, from: number, to: number, gain = 1) =>
  m.voice(t, length, { gain, pitch: [[0, from], [1, to]], level: [[0, 0], [0.1, 1], [0.7, 0.8], [1, 0]], f1: [[0, 820], [1, 980]], f2: [[0, 1700]], f3: [[0, 2900]], rough: [55, 0.45], focus: 7, breath: 0.22 });

const NOISES: Record<Speaker, Take[]> = {
  // A cat: "prrrt?", and a purr that forgets itself.
  whiskers: [
    small(0.5, (m) => {
      m.voice(0, 0.2, { pitch: [[0, 290], [1, 400]], level: [[0, 0], [0.1, 1], [1, 0.7]], f1: [[0, 480]], f2: [[0, 1500]], rough: [29, 0.95], breath: 0.3 });
      m.voice(0.2, 0.26, { pitch: [[0, 420], [1, 690]], level: [[0, 0.7], [0.3, 1], [1, 0]], f1: [[0, 520], [1, 900]], f2: [[0, 1700], [1, 2000]], breath: 0.16, focus: 5 });
    }),
    small(0.66, (m) => {
      m.voice(0, 0.62, { pitch: [[0, 210], [0.5, 240], [1, 200]], level: [[0, 0], [0.08, 1], [0.45, 0.8], [0.5, 0.15], [0.58, 1], [1, 0]], f1: [[0, 560]], f2: [[0, 1350]], rough: [25, 1], breath: 0.5, chest: 0.2 });
      m.noise(0, 0.6, { gain: 0.35, freq: 1500, q: 0.8, flutter: [25, 1], shape: [[0, 0], [0.1, 1], [0.8, 0.8], [1, 0]] });
    }),
  ],
  // A snow giant trying hard not to laugh: "hm-hm-hm".
  bigBonk: [
    small(0.66, (m) => [0, 0.19, 0.38].forEach((t, k) => ha(m, t, 0.15, 150 - k * 12, 520, 1050, 1 - k * 0.12, 0.35))),
    small(0.6, (m) => {
      m.noise(0, 0.16, { gain: 0.9, freq: 900, to: 1700, q: 0.8, flutter: [36, 0.8], attack: 0.01, decay: 0.18 });
      ha(m, 0.2, 0.15, 165, 560, 1150, 1, 0.3);
      ha(m, 0.39, 0.16, 140, 520, 1000, 0.85, 0.3);
    }),
  ],
  // A small child: a giggle that slips out.
  pip: [
    small(0.56, (m) => [0, 0.12, 0.24, 0.37].forEach((t, k) => ha(m, t, 0.1, [520, 580, 530, 470][k], 480, 2300, 1 - k * 0.1))),
    small(0.5, (m) => {
      m.noise(0, 0.07, { gain: 0.8, freq: 1500, q: 0.7, attack: 0.004, decay: 0.07 });
      [0.1, 0.22, 0.34].forEach((t, k) => ha(m, t, 0.1, [610, 540, 490][k], 760, 1700, 1 - k * 0.1));
    }),
  ],
  // A goldfish in a helmet: a string of bubbles.
  glub: [
    small(0.55, (m) => {
      [0, 0.11, 0.2, 0.33].forEach((t, k) => m.tone(t, 0.09, { gain: 1, freq: [380, 520, 450, 700][k], to: [680, 900, 800, 1250][k], glide: 0.08, attack: 0.003, decay: 0.1 }));
      m.bubbles(0.02, 0.45, 6, 0.4, 500, 1300);
      m.noise(0, 0.03, { gain: 0.4, freq: 1600, q: 1, decay: 0.03 });
    }),
    small(0.52, (m) => {
      m.voice(0, 0.24, { gain: 0.8, pitch: [[0, 240], [1, 190]], level: [[0, 0], [0.1, 1], [1, 0]], f1: [[0, 420], [1, 640]], f2: [[0, 950], [1, 1200]], rough: [17, 0.9], breath: 0.08 });
      m.bubbles(0.18, 0.3, 6, 0.9, 420, 1200);
    }),
  ],
  // A robot: a small beep it can't hold in.
  zappy: [
    small(0.42, (m) => {
      beep(m, 0, 0.08, 880);
      beep(m, 0.11, 0.08, 880);
      beep(m, 0.22, 0.15, 660, 990);
      m.dull(4200);
    }),
    small(0.44, (m) => {
      beep(m, 0, 0.1, 590, 790);
      beep(m, 0.14, 0.06, 1050);
      beep(m, 0.24, 0.15, 740, 520);
      m.dull(4200);
    }),
  ],
  // A blob of slime: "bloop, bloop".
  bloop: [
    small(0.5, (m) => {
      blip(m, 0, 500);
      blip(m, 0.24, 660, 0.9);
    }),
    small(0.56, (m) => {
      blip(m, 0, 640, 0.8);
      blip(m, 0.15, 560, 0.9);
      blip(m, 0.33, 450);
    }),
  ],
  // A penguin: two quiet cheeps.
  waddles: [
    small(0.42, (m) => {
      cheep(m, 0, 0.13, 480, 620);
      cheep(m, 0.19, 0.17, 540, 700);
    }),
    small(0.48, (m) => {
      cheep(m, 0, 0.09, 600, 540);
      cheep(m, 0.12, 0.09, 600, 540, 0.9);
      cheep(m, 0.25, 0.17, 460, 640);
    }),
  ],
  // A paint-bot: a rusty squeak and a relay.
  bot: [
    small(0.45, (m) => {
      m.clack(0, 1, 0.9);
      m.tone(0.03, 0.17, { gain: 1.2, freq: 560, to: 800, glide: 0.12, wave: 'saw', vibrato: [31, 0.06], shape: [[0, 0.3], [0.2, 1], [1, 0]] });
      m.clack(0.23, 0.8, 0.75);
      beep(m, 0.25, 0.13, 390, 390, 0.4);
      m.dull(3400);
    }),
    small(0.46, (m) => {
      beep(m, 0, 0.09, 350);
      beep(m, 0.13, 0.09, 470);
      m.clack(0.26, 0.9, 0.8, 1.3);
      m.tone(0.27, 0.13, { gain: 0.7, freq: 760, to: 520, glide: 0.1, wave: 'saw', vibrato: [27, 0.07], shape: [[0, 1], [1, 0]] });
      m.dull(3400);
    }),
  ],
};

export type HideNoiseSound = `hide.noise.${Speaker}`;
const noises = Object.fromEntries(
  SPEAKERS.map((who): [HideNoiseSound, SoundDef] => [`hide.noise.${who}`, { takes: NOISES[who].length, gain: 0.55, priority: PRIORITY.big, near: 14, far: 160, vary: 0.04, make: (r, k) => NOISES[who][k % NOISES[who].length](r) }]),
) as Record<HideNoiseSound, SoundDef>;

/** A toy-horn note, warm and a little silly. */
const toot = (m: Mix, t: number, length: number, freq: number, gain = 1) => {
  for (const [ratio, level] of [[1, 1], [1.006, 0.7], [2, 0.3]] as const)
    m.tone(t, length, { gain: 0.5 * gain * level, freq: freq * ratio, wave: 'saw', attack: 0.012, shape: [[0, 0.8], [0.15, 1], [0.7, 0.8], [1, 0]] });
};
/** "Found!": a pop, and "ta-daa" with a small bell on top. */
const found: Take = (r) => {
  const m = new Mix(0.95, r);
  m.noise(0, 0.05, { gain: 1.1, freq: 1300, q: 0.7, decay: 0.045 });
  m.tone(0, 0.09, { gain: 1.2, freq: 260, to: 620, glide: 0.06, decay: 0.1 });
  toot(m, 0.08, 0.12, 392);
  toot(m, 0.22, 0.5, 523);
  toot(m, 0.22, 0.5, 659, 0.7);
  m.hit(0.22, 0.35, [[1568, 0.6, 1], [3140, 0.35, 0.4]]);
  return m.dull(4200).drive(1.4).room(0.4, 1.5).finish(0.9, 0.1);
};
/** The seeking begins: "ready or not", two knocks and a rising call. */
const seek: Take = (r) => {
  const m = new Mix(1.25, r);
  for (const t of [0, 0.17]) {
    m.tone(t, 0.2, { gain: 1.4, freq: 150, to: 80, glide: 0.05, decay: 0.18 });
    m.clack(t, 0.8, 0.8, 1.4);
  }
  toot(m, 0.36, 0.13, 330);
  toot(m, 0.5, 0.13, 392);
  toot(m, 0.64, 0.5, 494);
  toot(m, 0.64, 0.5, 330, 0.7);
  return m.dull(3400).drive(1.5).room(0.55, 1.9).finish(0.9, 0.15);
};

const moment = (gain: number, make: Take): SoundDef => ({ takes: 1, gain, priority: PRIORITY.big, near: 1000, far: 2000, vary: 0, make });
export const HIDE_SOUNDS = {
  ...noises,
  'hide.found': moment(0.45, found),
  'hide.seek': moment(0.5, seek),
};
