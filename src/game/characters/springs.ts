import { ANIM, SPRING } from '../../config/constants';

/**
 * Spring-damper maths (pure) for the procedural layers on top of the skeletal animation:
 * - secondary motion: ears, tails, antennas, hats and propellers lean against their parent's acceleration and swing
 *   back (`SpringBone`);
 * - hit reactions: a splat kicks the spine and head over in the paint's direction and they spring back (`Sway`).
 * Two angles per spring: `x` tips forward/back, `z` tips sideways. Integrated semi-implicitly in fixed sub-steps so
 * it stays stable at any frame rate.
 */

export interface Spring2 {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export const restSpring = (): Spring2 => ({ x: 0, z: 0, vx: 0, vz: 0 });

/** Longest sub-step (s): keeps a stiff spring stable on a slow frame. */
const MAX_SUBSTEP = 1 / 120;

/**
 * Advances a spring toward the target angles (tx, tz) with stiffness `k` (1/s²) and damping `c` (1/s), in place.
 * Angles are clamped to ±`limit` (and the velocity into the limit dropped), so nothing ever spins round.
 */
export function stepSpring(s: Spring2, tx: number, tz: number, k: number, c: number, dt: number, limit = Infinity): Spring2 {
  if (!(dt > 0)) return s;
  const n = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.vx += (k * (tx - s.x) - c * s.vx) * h;
    s.vz += (k * (tz - s.z) - c * s.vz) * h;
    s.x += s.vx * h;
    s.z += s.vz * h;
    if (s.x > limit || s.x < -limit) {
      s.x = Math.max(-limit, Math.min(limit, s.x));
      s.vx = 0;
    }
    if (s.z > limit || s.z < -limit) {
      s.z = Math.max(-limit, Math.min(limit, s.z));
      s.vz = 0;
    }
  }
  return s;
}

/**
 * A spring bone's lean target from its parent's acceleration in the parent's own frame (ax sideways, ay up, az
 * forward): it lags behind, so it tips away from the acceleration (forward acceleration tips it back) and droops
 * a little more when the parent drops quickly (positive ay presses it down, as when landing).
 */
export function leanFromAcceleration(ax: number, ay: number, az: number, gain: number = SPRING.gain, max: number = SPRING.maxAngle): { x: number; z: number } {
  const squash = 1 + Math.max(-0.5, Math.min(1, ay * 0.05));
  const x = Math.max(-max, Math.min(max, -az * gain * squash));
  const z = Math.max(-max, Math.min(max, ax * gain * squash));
  return { x, z };
}

/** Hit-reaction sway of the spine and head: the same spring, kicked by splats. */
export type Sway = Spring2;

/**
 * A splat travelling along (dirX, dirZ) in the character's frame (x right, z forward) kicks the upper body away from
 * it: hit from the front (paint travelling backwards, dirZ < 0) tips it back. `strength` scales the kick (1 = one
 * paintball); the kick adds to any sway already going, so a burst of splats builds up.
 */
export function kickSway(s: Sway, dirX: number, dirZ: number, strength = 1, kick: number = ANIM.hitKick): Sway {
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6) return s;
  s.vx += (dirZ / len) * kick * strength;
  s.vz += (dirX / len) * kick * strength;
  return s;
}

/** Steps the sway back toward upright (stiffness and damping from ANIM), limited to ±0.7 rad. */
export const stepSway = (s: Sway, dt: number, k: number = ANIM.swayStiffness, c: number = ANIM.swayDamping) => stepSpring(s, 0, 0, k, c, dt, 0.7);

/**
 * Turns a world-space direction into the character's frame for `kickSway`: x along its right, z along its forward.
 * The character faces (-sin yaw, -cos yaw), the camera's convention; right is (cos yaw, -sin yaw).
 */
export function toCharacterFrame(dx: number, dz: number, yaw: number): { x: number; z: number } {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { x: dx * c - dz * s, z: -dx * s - dz * c };
}
