import { SOUND } from '../../config/constants';

/**
 * Hears somebody else being thrown up by a bounce pad, from their vertical speed alone (pure). Others' speeds are blended
 * between network poses, so a take-off is a ramp over several frames, not a jump from one frame to the next: what counts
 * is passing `SOUND.padTakeoff` upwards within `SOUND.padMemory` s of not rising at all. Fires once per take-off.
 */
export interface BounceWatch {
  /** The lowest speed lately (m/s, up is positive), and how long ago it was (s). */
  low: number;
  age: number;
  /** Ready to fire: they have stopped rising since the last time. */
  armed: boolean;
  /** For this much longer (s) a take-off is their own doing (Super Jump), or already heard. */
  excused: number;
}
export const freshBounce = (): BounceWatch => ({ low: 0, age: 0, armed: true, excused: 0 });

/** Rising slower than this is standing, falling or the very top of an arc (m/s). */
const RISING = 2;

/** The next take-off within `seconds` makes no boing. */
export const excuseBounce = (w: BounceWatch, seconds: number): void => void (w.excused = seconds);

/** One frame; true on the one where a pad has just thrown them. */
export function stepBounce(w: BounceWatch, vy: number, dt: number): boolean {
  w.excused = Math.max(0, w.excused - dt);
  // (Old enough before this frame began: after a long, hitching frame the one before it still counts.)
  if (vy <= w.low || w.age > SOUND.padMemory) {
    w.low = vy;
    w.age = 0;
  } else w.age += dt;
  if (vy < RISING) w.armed = true;
  if (!w.armed || vy <= SOUND.padTakeoff || w.low >= RISING) return false;
  w.armed = false;
  const own = w.excused > 0;
  w.excused = 0;
  return !own;
}
