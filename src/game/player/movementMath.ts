import { BOB, CAMERA, CHARACTER, MOVE, PHYSICS, PLAYER } from '../../config/constants';

/**
 * Pure movement maths for the player controller (no Three.js, no Rapier), so it runs in the unit tests.
 * Horizontal vectors are { x, z } in world space; yaw 0 faces -z, matching the camera (see lookMath).
 */

/** The tuning tables with plain number fields, so tests can pass their own values. */
type Tuning<T> = { readonly [K in keyof T]: number };
export type MoveTuning = Tuning<typeof MOVE>;
export type BobTuning = Tuning<typeof BOB>;
type EyeTuning = Pick<Tuning<typeof PLAYER>, 'eyeHeight' | 'crouchEyeHeight'>;

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3Like extends Vec2 {
  y: number;
}

/** Numerical tolerance (m) for "the controller rose": far above float noise, far below any real step or ramp move. */
const CLIMB_EPSILON = 1e-3;

/** Which movement keys are held. */
export interface MoveKeys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  crouch: boolean;
}

export const NO_KEYS: MoveKeys = { forward: false, back: false, left: false, right: false, sprint: false, crouch: false };

/** Clamps a render frame's time to [0, CAMERA.maxFrameDt]; broken values count as zero. */
export function clampDt(dt: number, max: number = CAMERA.maxFrameDt): number {
  return Number.isFinite(dt) ? Math.min(max, Math.max(0, dt)) : 0;
}

/**
 * Direction the keys ask for, relative to the camera's yaw; zero when nothing (or opposites) is held. Keys give a
 * unit vector. An analog `axis` (Step 3a touch joystick: x right, y forward, length 0..1) replaces the keys when
 * given: its direction is kept and its length (capped at 1) scales the speed, so a gentle push walks slowly.
 */
export function wishDirection(keys: MoveKeys, yaw: number, axis: { x: number; y: number } | null = null): Vec2 {
  const analog = !!axis && (axis.x !== 0 || axis.y !== 0);
  const fwd = analog ? axis.y : Number(keys.forward) - Number(keys.back);
  const side = analog ? axis.x : Number(keys.right) - Number(keys.left);
  if (fwd === 0 && side === 0) return { x: 0, z: 0 };
  // Camera forward is (-sin yaw, -cos yaw) and right is (cos yaw, -sin yaw).
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const x = -sin * fwd + cos * side;
  const z = -cos * fwd - sin * side;
  const len = Math.hypot(x, z);
  // Keys: diagonals are normalised so they are not faster. Analog: only pushes beyond the rim are cut back.
  const k = analog ? 1 / Math.max(1, len) : 1 / len;
  return { x: x * k, z: z * k };
}

/** Sprinting needs Shift plus forward (alone or with a strafe key), and not crouching. */
export function isSprinting(keys: MoveKeys, crouched: boolean): boolean {
  return keys.sprint && keys.forward && !keys.back && !crouched;
}

export function targetSpeed(crouched: boolean, sprinting: boolean, cfg: MoveTuning = MOVE): number {
  if (crouched) return cfg.crouchSpeed;
  return sprinting ? cfg.sprintSpeed : cfg.walkSpeed;
}

/** Moves `v` toward `target` by at most `maxDelta` (vector length); never overshoots. */
export function moveToward(v: Vec2, target: Vec2, maxDelta: number): Vec2 {
  const dx = target.x - v.x;
  const dz = target.z - v.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxDelta || dist === 0) return { x: target.x, z: target.z };
  const k = maxDelta / dist;
  return { x: v.x + dx * k, z: v.z + dz * k };
}

/**
 * One step of horizontal momentum: velocity accelerates toward `wish * speed`, quickly on the ground and
 * slowly in the air. With no input, ground friction stops the player and the air keeps momentum. In the air
 * the target is never slower than the current speed, so steering bends the path without braking it, and
 * speed can never grow beyond max(speed, current speed) (no bunny-hop speed gain).
 */
export function stepHorizontal(v: Vec2, wish: Vec2, speed: number, grounded: boolean, dt: number, cfg: MoveTuning = MOVE): Vec2 {
  const hasInput = wish.x !== 0 || wish.z !== 0;
  if (!hasInput) return moveToward(v, { x: 0, z: 0 }, (grounded ? cfg.groundDecel : cfg.airDecel) * dt);
  const s = grounded ? speed : Math.max(speed, Math.hypot(v.x, v.z));
  return moveToward(v, { x: wish.x * s, z: wish.z * s }, (grounded ? cfg.groundAccel : cfg.airAccel) * dt);
}

/**
 * After the character controller moved the capsule, velocity keeps only what really happened along an
 * obstacle: running into a wall drops the into-wall part instead of storing it up as momentum. Moves that
 * climbed (a stair step or a ramp: the capsule rose more than asked) are left alone, because the controller
 * shortens the horizontal part of a step-up and clipping would make stairs stutter.
 */
export function clipToMovement(v: Vec2, desired: Vec3Like, actual: Vec3Like, dt: number): Vec2 {
  // Climbing means the capsule really went up. On flat ground `desired.y` is this step's small gravity drop and
  // `actual.y` about zero, which is not a climb, so walls still clip.
  const climbed = actual.y > CLIMB_EPSILON && actual.y > desired.y + CLIMB_EPSILON;
  if (dt <= 0 || climbed) return v;
  const want = Math.hypot(desired.x, desired.z);
  const got = Math.hypot(actual.x, actual.z);
  if (want === 0 || got >= want - 1e-6) return v;
  return { x: actual.x / dt, z: actual.z / dt };
}

/** Take-off speed that reaches `height` under `gravity` (negative, m/s²). */
export function jumpSpeed(height: number = MOVE.jumpHeight, gravity: number = PHYSICS.gravity[1]): number {
  return Math.sqrt(2 * Math.abs(gravity) * height);
}

export interface VerticalState {
  /** Vertical velocity (m/s, up is positive). */
  vy: number;
  /** Time left in which a jump still counts as from the ground (coyote time). */
  coyote: number;
  /** Time left in which a pressed jump is still waiting to fire (jump buffer). */
  buffer: number;
}

export const REST_VERTICAL: VerticalState = { vy: 0, coyote: 0, buffer: 0 };

export interface VerticalInput {
  /** The controller's ground contact after the previous step. */
  grounded: boolean;
  /** Jump was pressed since the previous step. */
  jumpPressed: boolean;
  /** The previous step's upward movement was cut short by a ceiling. */
  hitCeiling: boolean;
}

/** One fixed step of jump, coyote time, jump buffer and gravity. */
export function stepVertical(
  s: VerticalState,
  input: VerticalInput,
  dt: number,
  gravity: number = PHYSICS.gravity[1],
  cfg: MoveTuning = MOVE,
): VerticalState {
  let vy = s.vy;
  if (input.hitCeiling && vy > 0) vy = 0;
  // Rising off the ground right after a jump still touches it for a step; that is not standing on it.
  const onGround = input.grounded && vy <= 0;
  if (onGround) vy = 0;
  const coyote = onGround ? cfg.coyoteTime : Math.max(0, s.coyote - dt);
  const buffer = input.jumpPressed ? cfg.jumpBuffer : Math.max(0, s.buffer - dt);
  if (buffer > 0 && coyote > 0) {
    // Half a step of gravity on take-off (midpoint integration): the fixed-step arc then peaks at the configured
    // height instead of about half a step's travel short of it.
    return { vy: jumpSpeed(cfg.jumpHeight, gravity) + (gravity * dt) / 2, coyote: 0, buffer: 0 };
  }
  vy = Math.max(-cfg.maxFallSpeed, vy + gravity * dt);
  return { vy, coyote, buffer };
}

/** Frame-rate independent exponential ease of `current` toward `target`; never overshoots. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * Math.max(0, dt));
}

export function eyeHeightFor(crouched: boolean, cfg: EyeTuning = PLAYER): number {
  return crouched ? cfg.crouchEyeHeight : cfg.eyeHeight;
}

/** Capsule half-height (of the cylinder part, as Rapier wants it) for a total height and radius. */
export function capsuleHalfHeight(height: number, radius: number): number {
  return Math.max(0, height / 2 - radius);
}

export interface BobState {
  /** Position in the stride cycle (radians, kept in [0, 2π)). */
  phase: number;
  /** 0 = no bob, 1 = full walk-speed bob. */
  strength: number;
}

export const REST_BOB: BobState = { phase: 0, strength: 0 };

/** Advances the bob: phase follows distance walked; strength fades toward a target set by speed and state. */
export function stepBob(
  b: BobState,
  speed: number,
  grounded: boolean,
  crouched: boolean,
  dt: number,
  cfg: BobTuning = BOB,
  walkSpeed: number = MOVE.walkSpeed,
): BobState {
  const target = grounded ? Math.min(cfg.maxStrength, speed / walkSpeed) * (crouched ? cfg.crouchFactor : 1) : 0;
  const phase = (b.phase + speed * cfg.phasePerMetre * dt) % (2 * Math.PI);
  return { phase, strength: damp(b.strength, target, cfg.fade, dt) };
}

/**
 * Camera offset for a bob state: `x` sideways (along camera right), `y` down. The camera dips at each
 * footstep (twice per cycle) and sways once per cycle; it never rises above the eye height.
 */
export function bobOffset(b: BobState, cfg: BobTuning = BOB): { x: number; y: number } {
  return {
    x: Math.sin(b.phase) * cfg.sideways * b.strength,
    y: ((Math.cos(2 * b.phase) - 1) / 2) * cfg.vertical * b.strength,
  };
}

/**
 * The part of one step's rise (m) that is steeper than a `slope` ramp over the same horizontal travel: zero on
 * flat ground and ramps, most of a riser when the controller steps up one. This is what stair smoothing hides.
 */
export function steepRise(rise: number, horizontal: number, slope: number = CAMERA.stepSmoothSlope): number {
  return Math.max(0, rise - Math.abs(horizontal) * Math.tan(slope));
}

/**
 * Stair smoothing: a steep rise climbed on the ground (see steepRise; the Player only counts grounded steps, so
 * jumps are never smoothed) pushes the camera offset down by that much, so the view glides up stairs instead of
 * snapping a riser at a time. The caller eases the offset back to zero with `damp`. Only ever negative, never
 * below `-maxOffset`.
 */
export function addStepRise(offset: number, rise: number, maxOffset: number = CHARACTER.stepHeight): number {
  if (rise <= 0) return offset;
  return Math.max(-maxOffset, offset - rise);
}

/** How far the camera dips on landing at `impactSpeed` (m/s, positive downward). */
export function landingDip(impactSpeed: number, cfg: BobTuning = BOB): number {
  return Math.min(cfg.maxDip, Math.max(0, impactSpeed - cfg.dipMinSpeed) * cfg.dipPerSpeed);
}
