import { SOUND } from '../../config/constants';

/**
 * Is sound really coming out (pure)? Phones can leave an audio context "running" with its clock standing still, or with
 * nothing at its end; the engine feeds this a few times a second while the page shows, and makes a new output when told.
 */
export interface Ears {
  /** The audio clock and when it last moved (performance time, s). */
  clock: number;
  movedAt: number;
  /** Clearly audible sounds started since something was last heard at the end (or `since`). */
  played: number;
  since: number;
  /** The loudest sample lately, and during a sound test. */
  peak: number;
  testPeak: number;
  dead: boolean;
}
export const freshEars = (): Ears => ({ clock: -1, movedAt: -1, played: 0, since: -1, peak: 0, testPeak: 0, dead: false });
/** The page was hidden: what it saw before says nothing now. */
export function ears(e: Ears): void {
  e.clock = e.movedAt = e.since = -1;
  e.played = 0;
}

/** One look: the time, whether the context says it runs, its clock, and the samples now going out. */
export function hear(e: Ears, now: number, running: boolean, clock: number, samples: Float32Array): void {
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    sum += v;
    if (v > peak) peak = v;
  }
  // One bad number stays in the filters for ever.
  if (!Number.isFinite(sum)) {
    e.dead = true;
    peak = 0;
  }
  e.peak = Math.max(peak, e.peak * 0.9);
  e.testPeak = Math.max(peak, e.testPeak);
  if (!running) return ears(e);
  if (clock !== e.clock || e.movedAt < 0) {
    e.clock = clock;
    e.movedAt = now;
  } else if (now - e.movedAt >= SOUND.stallTime) e.dead = true;
  if (peak > 1e-5 || e.since < 0) {
    e.since = now;
    e.played = 0;
  } else if (e.played >= SOUND.silentSounds && now - e.since >= SOUND.silentTime) e.dead = true;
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
