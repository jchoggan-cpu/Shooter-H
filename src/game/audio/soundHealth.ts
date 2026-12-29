import { SOUND } from '../../config/constants';

/**
 * Is sound really coming out (pure)? Phones can leave an audio context "running" with its clock standing still, or with
 * nothing at its end; the engine feeds this a few times a second while the page shows, and makes a new output when told.
 */
export interface Ears {
  /** The audio clock, when it last moved (performance time, s), and looks since. */
  clock: number;
  movedAt: number;
  stood: number;
  /** Looks running in the middle of a clearly audible sound that heard nothing at all. */
  silent: number;
  /** The loudest sample at the latest look, and during a sound test. */
  peak: number;
  testPeak: number;
  /** What is wrong, if anything: 'broken' (a number that isn't one, for good), the clock or the sound gone (until they are
   *  back). The next tap makes a new output. */
  wrong: '' | 'broken' | 'stalled' | 'silent';
}
export const freshEars = (): Ears => ({ clock: -1, movedAt: -1, stood: 0, silent: 0, peak: 0, testPeak: 0, wrong: '' });
/** The page was hidden or the audio paused: what was seen before says nothing now. */
export function ears(e: Ears): void {
  e.clock = e.movedAt = -1;
  e.stood = e.silent = 0;
}

/**
 * One look: the time, whether the context says it runs, its clock, the samples that went out lately, and whether a
 * clearly audible sound was playing in the middle of them (so that hearing nothing means something).
 */
export function hear(e: Ears, now: number, running: boolean, clock: number, samples: Float32Array, expected: boolean): void {
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    sum += v;
    if (v > peak) peak = v;
  }
  // One bad number stays in the filters for ever.
  if (!Number.isFinite(sum)) {
    e.wrong = 'broken';
    peak = 0;
  }
  e.peak = peak;
  e.testPeak = Math.max(peak, e.testPeak);
  if (!running) return ears(e);
  if (clock !== e.clock || e.movedAt < 0) {
    e.clock = clock;
    e.movedAt = now;
    e.stood = 0;
    if (e.wrong === 'stalled') e.wrong = '';
  } else if (++e.stood >= SOUND.stallLooks && now - e.movedAt >= SOUND.stallTime && e.wrong !== 'broken') e.wrong = 'stalled';
  // (Two looks within one tick of the clock are fine; after that the samples are old ones.)
  if (e.stood > 1) return;
  if (peak > 1e-5) {
    e.silent = 0;
    if (e.wrong === 'silent') e.wrong = '';
  } else if (expected && ++e.silent >= SOUND.silentLooks && !e.wrong) e.wrong = 'silent';
}

export interface SoundFacts {
  state: string;
  rate: number;
  ready: number;
  total: number;
  by: string;
  moving: boolean;
  peak: number;
  off: boolean;
  rebuilds: number;
  errors: number;
  lastError: string;
}
export interface SoundReport {
  /** One plain line for the player, and a short code to read out. */
  text: string;
  code: string;
  ok: boolean;
  /** The output is stuck: the next tap should make a new one. */
  dead: boolean;
}
/** What the Test sound button says. */
export function answer(f: SoundFacts): SoundReport {
  const code = [
    f.state,
    f.rate ? `${f.rate} Hz` : '',
    `${f.ready}/${f.total} ${f.by}`,
    `clock ${f.moving ? 'ok' : 'stopped'}`,
    `peak ${f.peak.toFixed(2)}`,
    f.rebuilds ? `restarts ${f.rebuilds}` : '',
    f.errors ? `errors ${f.errors} ${f.lastError}` : '',
  ].filter(Boolean).join(' · ');
  const say = (text: string, ok = false, dead = false): SoundReport => ({ text, code, ok, dead });
  if (f.off) return say('Sound is Off. Pick Low or Full.');
  if (f.state === 'none') return say("This browser couldn't open the speaker. Close other apps that play sound, then try again.");
  if (f.state !== 'running') return say("The sound hasn't started yet: tap Test sound again.");
  if (!f.moving) return say('The sound was stuck: tap Test sound again to restart it.', false, true);
  if (f.peak < 0.001) return say("The game's own sounds were stuck: tap Test sound again to restart them.", false, true);
  return say("Sound is on. If you can't hear it, turn up the media volume.", true);
}
