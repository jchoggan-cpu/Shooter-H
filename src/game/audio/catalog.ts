import { loudness, rng } from './dsp';
import { EVENT_SOUNDS } from './eventSounds';
import { HIDE_SOUNDS } from './hideSoundDefs';
import { PLAYGROUND_SOUNDS } from './playgroundSounds';
import { SKILL_SOUNDS } from './skillSounds';
import type { SoundDef } from './soundDef';
import { SPLAT_SOUNDS } from './splatSounds';
import { STEP_SOUNDS } from './stepSounds';
import { VOICE_SOUNDS } from './voiceSounds';
import { WEAPON_SOUNDS } from './weaponSounds';

/** Every sound in the game by name. */
export const SOUNDS = { ...WEAPON_SOUNDS, ...SPLAT_SOUNDS, ...VOICE_SOUNDS, ...SKILL_SOUNDS, ...EVENT_SOUNDS, ...HIDE_SOUNDS, ...PLAYGROUND_SOUNDS, ...STEP_SOUNDS };
export type SoundId = keyof typeof SOUNDS;
export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];
/** What a round's first seconds need, in the order they are rendered after the first tap; everything else follows. */
const FIRST: readonly RegExp[] = [/^switch\.splatShot/, /^shot\.starter/, /^splat\./, /^step\..*\.hard/, /^voice\..*\.hit/, /^shot\./, /^voice\./, /^balloon\./, /^step\./, /^hide\./];
const rank = (id: SoundId) => {
  const i = FIRST.findIndex((r) => r.test(id));
  return i < 0 ? FIRST.length : i;
};
export const RENDER_ORDER: readonly SoundId[] = [...SOUND_IDS].sort((a, b) => rank(a) - rank(b));
export const soundDef = (id: SoundId): SoundDef => SOUNDS[id];

/** The loudness every take is brought to. */
export const LEVEL = 0.2;

/** One take of a sound (mono samples at `SR`), the same every time. */
export function renderTake(id: SoundId, take: number): Float32Array {
  let seed = 17 + take * 7919;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0;
  const d = soundDef(id).make(rng(seed), take);
  // Levelled to seem as loud as every other sound (the peak at most 1), so `gain` in the tables is all the mixing there is.
  let peak = 1e-9;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const g = Math.min(LEVEL / Math.max(1e-6, loudness(d)), 0.98 / peak);
  for (let i = 0; i < d.length; i++) d[i] *= g;
  return d;
}
