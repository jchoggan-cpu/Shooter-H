import { playGearFx, playPaintedOut } from '../paint/paintAudio';

/**
 * Hide-and-Seek's sounds in one place. PLACEHOLDERS for the sound work: they borrow existing toy sounds.
 */

/** A hider's small giveaway noise (a giggle, a rustle). `place`: whose, so each could have their own; `distance` in m. */
export function playHideNoise(_place: number, distance: number): void {
  playGearFx('lucky', distance);
}

/** Someone was found, `distance` m away (0: this device's player). */
export function playFound(distance: number): void {
  playPaintedOut(distance);
}

/** The seeking begins. */
export function playSeekStart(): void {
  playGearFx('appear', 0);
}
