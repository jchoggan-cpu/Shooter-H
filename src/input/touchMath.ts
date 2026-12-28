import { TOUCH } from '../config/constants';

/** A joystick reading: x to the right, y forward (screen up), length 0..1 after the dead zone. */
export interface StickReading {
  x: number;
  y: number;
  /** Length of (x, y). */
  magnitude: number;
  /** Pushed out far enough to run. */
  sprint: boolean;
}

export const STICK_REST: StickReading = { x: 0, y: 0, magnitude: 0, sprint: false };

export interface StickTuning {
  radius: number;
  deadZone: number;
  sprintAt: number;
}

const STICK_TUNING: StickTuning = { radius: TOUCH.stickRadius.min, deadZone: TOUCH.deadZone, sprintAt: TOUCH.sprintAt };

/**
 * The stick from the thumb's offset (px, screen axes: +y is down) from the stick's base. The push is clamped to the
 * travel, then the dead zone is taken off and the rest rescaled to 0..1, so the walk speed starts at zero just past
 * the dead zone and reaches full speed at the rim. The direction is kept exactly.
 */
export function stickFromOffset(dx: number, dy: number, t: StickTuning = STICK_TUNING): StickReading {
  const dist = Math.hypot(dx, dy);
  if (!(dist > 0) || !(t.radius > 0)) return STICK_REST;
  const raw = Math.min(1, dist / t.radius);
  if (raw <= t.deadZone) return STICK_REST;
  const magnitude = t.deadZone < 1 ? (raw - t.deadZone) / (1 - t.deadZone) : 0;
  const ux = dx / dist;
  const uy = -dy / dist; // screen up is forward
  return { x: ux * magnitude, y: uy * magnitude, magnitude, sprint: raw >= t.sprintAt };
}

/**
 * Where the knob is drawn and where the base goes, for a thumb at (x, y) and a base at (bx, by): the knob stays on
 * the rim when the thumb goes further; with `follow`, the base is dragged along so it stays one travel behind.
 */
export function stickKnob(bx: number, by: number, x: number, y: number, radius: number, follow: boolean): { bx: number; by: number; kx: number; ky: number } {
  const dx = x - bx;
  const dy = y - by;
  const dist = Math.hypot(dx, dy);
  if (dist <= radius || dist === 0) return { bx, by, kx: x, ky: y };
  const k = radius / dist;
  if (follow) return { bx: x - dx * k, by: y - dy * k, kx: x, ky: y };
  return { bx, by, kx: bx + dx * k, ky: by + dy * k };
}

/**
 * Keeps a new stick base far enough inside the screen that its whole travel is reachable (a thumb landing at the
 * very edge would otherwise have no room to push that way).
 */
export function clampBase(x: number, y: number, radius: number, width: number, height: number): { x: number; y: number } {
  const cx = width > 2 * radius ? Math.min(width - radius, Math.max(radius, x)) : width / 2;
  const cy = height > 2 * radius ? Math.min(height - radius, Math.max(radius, y)) : height / 2;
  return { x: cx, y: cy };
}

/**
 * The look turn (radians) for a drag step of (dx, dy) px: dragging left turns left (yaw up), dragging up looks up.
 * A step longer than `maxStep` is a glitch and turns nothing.
 */
export function lookFromDrag(dx: number, dy: number, yawSens: number = TOUCH.yawSensitivity, pitchSens: number = TOUCH.pitchSensitivity, maxStep: number = TOUCH.maxStep): { yaw: number; pitch: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) > maxStep || Math.abs(dy) > maxStep) return { yaw: 0, pitch: 0 };
  return { yaw: -dx * yawSens, pitch: -dy * pitchSens };
}

/**
 * Smoothing: how much of a pending look turn to apply this frame (the rest waits for the next). With a time constant
 * of `tau` s the view closes 1 - e^(-dt/tau) of the gap per frame, the same at any frame rate; tau 0 applies it all.
 * A leftover too small to see is applied at once, so the view settles exactly.
 */
export function lookShare(dt: number, tau: number = TOUCH.lookSmoothing): number {
  if (!(tau > 0)) return 1;
  if (!(dt > 0)) return 0;
  return 1 - Math.exp(-dt / tau);
}

export function takeLook(pending: { yaw: number; pitch: number }, dt: number, tau: number = TOUCH.lookSmoothing): { yaw: number; pitch: number } {
  const k = lookShare(dt, tau);
  if (k === 0) return { yaw: 0, pitch: 0 };
  let yaw = pending.yaw * k;
  let pitch = pending.pitch * k;
  if (Math.abs(pending.yaw - yaw) < 1e-5) yaw = pending.yaw;
  if (Math.abs(pending.pitch - pitch) < 1e-5) pitch = pending.pitch;
  pending.yaw -= yaw;
  pending.pitch -= pitch;
  return { yaw, pitch };
}
