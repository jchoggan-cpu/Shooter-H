import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';

/**
 * The round's big moments (Capture the Flag), heard by everyone: short figures on low drums and a warm, brassy horn,
 * so they carry over paint flying about without being shrill.
 */
function horn(m: Mix, t: number, length: number, freq: number, gain = 1): void {
  for (const [ratio, level] of [[1, 1], [1.004, 0.8], [2, 0.22]] as const)
    m.tone(t, length, { gain: 0.5 * gain * level, freq: freq * ratio, wave: 'saw', attack: 0.018, shape: [[0, 0.7], [0.15, 1], [0.7, 0.75], [1, 0]] });
}
function drum(m: Mix, t: number, gain = 1): void {
  m.tone(t, 0.3, { gain: 1.7 * gain, freq: 128, to: 58, glide: 0.06, decay: 0.28 });
  m.noise(t, 0.05, { gain: 0.5 * gain, freq: 900, q: 0.5, decay: 0.045 });
}
const cloth = (m: Mix, t: number, length: number) => m.noise(t, length, { gain: 0.5, freq: 800, to: 1500, q: 0.7, flutter: [19, 0.8], shape: [[0, 0], [0.3, 1], [1, 0]] });

const flagGrab = (r: Rand) => {
  const m = new Mix(0.75, r);
  drum(m, 0);
  cloth(m, 0, 0.4);
  horn(m, 0.03, 0.16, 196);
  horn(m, 0.2, 0.45, 294);
  return m.dull(2600).drive(1.6).room(0.5, 1.8).finish(0.9, 0.1);
};
const flagCapture = (r: Rand) => {
  const m = new Mix(1.6, r);
  [196, 247, 294].forEach((f, k) => {
    horn(m, k * 0.14, 0.17, f);
    drum(m, k * 0.14, 0.7);
  });
  horn(m, 0.44, 0.95, 392);
  horn(m, 0.44, 0.95, 294, 0.8);
  horn(m, 0.44, 0.95, 196, 0.8);
  drum(m, 0.44, 1.2);
  cloth(m, 0.44, 0.7);
  return m.dull(3000).drive(1.7).room(0.6, 2).finish(0.95, 0.2);
};
const flagReturn = (r: Rand) => {
  const m = new Mix(0.8, r);
  cloth(m, 0, 0.35);
  horn(m, 0, 0.18, 294, 0.9);
  horn(m, 0.18, 0.5, 220);
  drum(m, 0.18, 0.8);
  return m.dull(2200).drive(1.4).room(0.5, 1.8).finish(0.82, 0.1);
};
const flagDrop = (r: Rand) => {
  const m = new Mix(0.6, r);
  cloth(m, 0, 0.22);
  m.clack(0.14, 1.6, 0.6, 1.5);
  drum(m, 0.14, 0.9);
  m.noise(0.14, 0.16, { gain: 2.2, freq: 850, to: 380, q: 0.6, decay: 0.14 });
  m.clack(0.27, 0.5, 0.8, 1);
  return m.drive(1.5).room(0.5, 1.6).finish(0.88, 0.06);
};

const moment = (gain: number, make: SoundDef['make']): SoundDef => ({ takes: 1, gain, priority: PRIORITY.big, near: 1000, far: 2000, vary: 0, make });
export const EVENT_SOUNDS = {
  'flag.grab': moment(0.46, flagGrab),
  'flag.capture': moment(0.6, flagCapture),
  'flag.return': moment(0.42, flagReturn),
  'flag.drop': moment(0.48, flagDrop),
} satisfies Record<string, SoundDef>;
