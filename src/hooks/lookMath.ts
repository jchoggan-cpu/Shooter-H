import { LOOK } from '../config/constants';

/**
 * Chromium sometimes reports one huge movement right after the pointer locks; ignoring
 * deltas above this many pixels prevents the view from jumping.
 */
export const MAX_MOUSE_DELTA = 300;

export interface LookAngles {
  yaw: number;
  pitch: number;
}

/** Applies a mouse delta (pixels) to yaw/pitch, clamping pitch so the view cannot flip. */
export function applyLookDelta(
  angles: LookAngles,
  movementX: number,
  movementY: number,
  sensitivity: number = LOOK.sensitivity,
  maxPitch: number = LOOK.maxPitch,
): LookAngles {
  if (Math.abs(movementX) > MAX_MOUSE_DELTA || Math.abs(movementY) > MAX_MOUSE_DELTA) return angles;
  const pitch = angles.pitch - movementY * sensitivity;
  return {
    yaw: angles.yaw - movementX * sensitivity,
    pitch: Math.max(-maxPitch, Math.min(maxPitch, pitch)),
  };
}
