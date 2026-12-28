import { SOUND } from '../../config/constants';

/**
 * When somebody's feet make a sound (pure): fed each frame with where they are, it says when a foot comes down, when
 * they push off and when they land, for the player, other people and paint-bots alike.
 */
export interface Feet {
  x: number;
  z: number;
  /** Metres walked since the last footstep. */
  walked: number;
  grounded: boolean;
  /** Fastest fall since leaving the ground (m/s, downwards positive). */
  fall: number;
  known: boolean;
  /** Smoothed walking speed (m/s): others' positions arrive in small jumps. */
  speed: number;
}

export const freshFeet = (): Feet => ({ x: 0, z: 0, walked: 0, grounded: true, fall: 0, known: false, speed: 0 });

export type FeetEvent = 'none' | 'step' | 'jump' | 'land';
/** The latest event's details: how hard 0..1, and whether it is a running step. */
export interface FeetResult {
  event: FeetEvent;
  force: number;
  hard: boolean;
}
const result: FeetResult = { event: 'none', force: 0, hard: false };

/** A jump further than this in one frame is a respawn, not a stride (m). */
const TELEPORT = 3;

/** One frame. `sliding`: on the ground but not on their feet. `size`: how big they are (1 is a grown-up), for the stride. */
export function stepFeet(f: Feet, x: number, z: number, vy: number, grounded: boolean, crouched: boolean, sliding: boolean, size: number, dt: number): FeetResult {
  result.event = 'none';
  result.hard = false;
  const moved = Math.hypot(x - f.x, z - f.z);
  f.x = x;
  f.z = z;
  if (!f.known || moved > TELEPORT || dt <= 0) {
    // Just arrived (or paused): nothing to hear, and no landing left over.
    if (!f.known || moved > TELEPORT) {
      f.known = true;
      f.grounded = grounded;
      f.walked = f.fall = f.speed = 0;
    }
    return result;
  }
  f.speed += (moved / dt - f.speed) * Math.min(1, dt * 14);
  if (!grounded) {
    const left = f.grounded;
    f.grounded = false;
    f.fall = left ? Math.max(0, -vy) : Math.max(f.fall, -vy);
    if (left && vy > 2) {
      result.event = 'jump';
      result.force = 0.6;
    }
    return result;
  }
  if (!f.grounded) {
    f.grounded = true;
    const fall = f.fall;
    f.fall = 0;
    if (fall > SOUND.landSpeed) {
      f.walked = 0;
      result.event = 'land';
      result.force = Math.min(1, (fall - SOUND.landSpeed) / (SOUND.hardLanding - SOUND.landSpeed));
      return result;
    }
  }
  if (sliding) return result;
  if (f.speed < SOUND.minSpeed) {
    // Standing still: the next walk starts with a foot nearly down.
    f.walked = Math.max(f.walked, SOUND.stride * 0.6);
    return result;
  }
  f.walked += moved;
  // Small and crouched people take short steps.
  const stride = (SOUND.stride + SOUND.stridePerSpeed * f.speed) * (crouched ? 0.75 : 1) * (0.7 + 0.3 * size);
  if (f.walked < stride) return result;
  f.walked = Math.min(f.walked - stride, stride * 0.5);
  result.event = 'step';
  result.hard = !crouched && f.speed >= SOUND.runSpeed;
  // Sneaking is close to silent; a sprint is louder than a jog.
  result.force = crouched ? 0.25 : Math.min(1, 0.45 + (f.speed / 8) * 0.55);
  return result;
}
