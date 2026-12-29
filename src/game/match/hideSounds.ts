import type { CastMember } from '../audio/cast';
import { playHideSound, type Spot } from '../audio/gameSounds';

/**
 * Hide-and-Seek's sounds in one place. Recipes: audio/hideSoundDefs.ts.
 * `at` is where it happens; null is this device's own player.
 */

/**
 * A hider's small giveaway noise (a giggle, a purr, a beep: each character's own): `who` hides at `at`. Someone
 * down in a tunnel is heard through the ground: `at` is then up at ground level.
 */
export function playHideNoise(who: Pick<CastMember, 'speaker' | 'pitch'>, at: Spot): void {
  playHideSound(`hide.noise.${who.speaker}`, at, who.pitch);
}

/** `who` was just found at `at` (their own "painted out" reaction plays as well). */
export function playFound(_who: Pick<CastMember, 'speaker' | 'pitch'>, at: Spot): void {
  playHideSound('hide.found', at);
}

/** The seeking begins (everyone hears it). */
export function playSeekStart(): void {
  playHideSound('hide.seek', null);
}
