import { EVENT_SOUNDS } from './eventSounds';
import type { SoundDef } from './soundDef';
import { WEAPON_SOUNDS } from './weaponSounds';

/**
 * Hide-and-Seek's own sounds. PLACEHOLDER recipes borrowed from other sounds; the reach (`near` / `far`) is meant: a
 * hider's noise fades gently, so it is still clear (and tells left from right) half a map away.
 */
export const HIDE_SOUNDS = {
  'hide.noise': { ...WEAPON_SOUNDS['shot.lucky'], gain: 0.55, priority: 3, near: 14, far: 160, vary: 0.06 },
  'hide.found': { ...EVENT_SOUNDS['flag.drop'], gain: 0.4 },
  'hide.seek': { ...EVENT_SOUNDS['flag.grab'], gain: 0.5 },
} satisfies Record<string, SoundDef>;
