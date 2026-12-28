import { NEAR_FADE } from '../../config/constants';

/**
 * Step 3a: the drawn-size factor for a paintball or droplet at `dist` metres from the camera: 0 inside `hide`, 1
 * beyond `full`, smooth in between (see NEAR_FADE). Only the drawing shrinks; flight and hits are unchanged.
 */
export function nearCameraScale(dist: number, hide: number = NEAR_FADE.hide, full: number = NEAR_FADE.full): number {
  if (!(dist > hide)) return 0;
  if (dist >= full || full <= hide) return 1;
  const t = (dist - hide) / (full - hide);
  return t * t * (3 - 2 * t);
}

/**
 * Seconds of droplet flight for a frame of `rawDt` seconds. Bursts arrive per physics step whatever the frame rate,
 * so droplets must age by the same clamped time the physics uses (0.5 s), not a tighter one: with a 0.1 s clamp a
 * phone drawing 2 frames a second kept droplets alive five times too long and they piled up in front of the camera.
 */
export const dropletStep = (rawDt: number, maxStep = 0.5): number => Math.min(Math.max(rawDt, 0), maxStep);
