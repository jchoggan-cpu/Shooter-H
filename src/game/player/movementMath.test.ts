import { describe, expect, it } from 'vitest';
import { BOB, CAMERA, CHARACTER, MOVE, PHYSICS, PLAYER } from '../../config/constants';
import {
  addStepRise,
  steepRise,
  bobOffset,
  capsuleHalfHeight,
  clampDt,
  clipToMovement,
  damp,
  eyeHeightFor,
  isSprinting,
  jumpSpeed,
  landingDip,
  moveToward,
  NO_KEYS,
  REST_BOB,
  REST_VERTICAL,
  stepBob,
  stepHorizontal,
  stepVertical,
  targetSpeed,
  wishDirection,
  type BobState,
  type MoveKeys,
  type Vec2,
  type VerticalState,
} from './movementMath';

const DT = PHYSICS.timeStep;
const keys = (held: Partial<MoveKeys>): MoveKeys => ({ ...NO_KEYS, ...held });
const len = (v: Vec2) => Math.hypot(v.x, v.z);

describe('clampDt', () => {
  it('passes normal frame times through', () => {
    expect(clampDt(1 / 144)).toBeCloseTo(1 / 144);
  });

  it('caps long frames and rejects negative or broken ones', () => {
    expect(clampDt(2)).toBe(CAMERA.maxFrameDt);
    expect(clampDt(-0.1)).toBe(0);
    expect(clampDt(Number.NaN)).toBe(0);
    expect(clampDt(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('wishDirection', () => {
  it('is zero with no keys or with opposite keys cancelling', () => {
    expect(wishDirection(NO_KEYS, 1)).toEqual({ x: 0, z: 0 });
    expect(wishDirection(keys({ forward: true, back: true }), 0)).toEqual({ x: 0, z: 0 });
    expect(wishDirection(keys({ left: true, right: true }), 0)).toEqual({ x: 0, z: 0 });
  });

  it('points where the camera looks: -z at yaw 0, -x after turning left 90°', () => {
    const f0 = wishDirection(keys({ forward: true }), 0);
    expect(f0.x).toBeCloseTo(0);
    expect(f0.z).toBeCloseTo(-1);
    const f90 = wishDirection(keys({ forward: true }), Math.PI / 2);
    expect(f90.x).toBeCloseTo(-1);
    expect(f90.z).toBeCloseTo(0);
  });

  it('strafes right along +x and backs up along +z at yaw 0', () => {
    expect(wishDirection(keys({ right: true }), 0).x).toBeCloseTo(1);
    expect(wishDirection(keys({ back: true }), 0).z).toBeCloseTo(1);
  });

  it('normalises diagonals so they are not faster', () => {
    for (const yaw of [0, 0.7, 2, -3]) {
      const d = wishDirection(keys({ forward: true, right: true }), yaw);
      expect(len(d)).toBeCloseTo(1);
    }
    const d = wishDirection(keys({ forward: true, left: true }), 0);
    expect(d.x).toBeCloseTo(-Math.SQRT1_2);
    expect(d.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('takes an analog stick axis (Step 3a) instead of the keys, keeping its length as the speed share', () => {
    const half = wishDirection(keys({ back: true }), 0, { x: 0, y: 0.5 });
    expect(half.x).toBeCloseTo(0);
    expect(half.z).toBeCloseTo(-0.5);
    const turned = wishDirection(NO_KEYS, Math.PI / 2, { x: 0, y: 1 });
    expect(turned.x).toBeCloseTo(-1);
    const right = wishDirection(NO_KEYS, 0, { x: 0.3, y: 0 });
    expect(right.x).toBeCloseTo(0.3);
  });

  it('caps an analog push at full speed and falls back to the keys when the stick rests', () => {
    expect(len(wishDirection(NO_KEYS, 1, { x: 1, y: 1 }))).toBeCloseTo(1);
    expect(wishDirection(keys({ right: true }), 0, { x: 0, y: 0 }).x).toBeCloseTo(1);
    expect(wishDirection(keys({ right: true }), 0, null).x).toBeCloseTo(1);
  });
});

describe('sprint and target speed', () => {
  it('sprints only with Shift + forward, not backwards or crouched', () => {
    expect(isSprinting(keys({ sprint: true, forward: true }), false)).toBe(true);
    expect(isSprinting(keys({ sprint: true, forward: true, left: true }), false)).toBe(true);
    expect(isSprinting(keys({ sprint: true, left: true }), false)).toBe(false);
    expect(isSprinting(keys({ sprint: true, back: true }), false)).toBe(false);
    expect(isSprinting(keys({ sprint: true, forward: true, back: true }), false)).toBe(false);
    expect(isSprinting(keys({ sprint: true, forward: true }), true)).toBe(false);
  });

  it('crouch is slowest and wins over sprint; sprint is fastest', () => {
    expect(targetSpeed(true, true)).toBe(MOVE.crouchSpeed);
    expect(targetSpeed(false, false)).toBe(MOVE.walkSpeed);
    expect(targetSpeed(false, true)).toBe(MOVE.sprintSpeed);
    expect(MOVE.crouchSpeed).toBeLessThan(MOVE.walkSpeed);
    expect(MOVE.walkSpeed).toBeLessThan(MOVE.sprintSpeed);
  });
});

describe('moveToward', () => {
  it('moves by at most maxDelta and lands exactly on the target', () => {
    const v = moveToward({ x: 0, z: 0 }, { x: 10, z: 0 }, 3);
    expect(v).toEqual({ x: 3, z: 0 });
    expect(moveToward({ x: 9, z: 0 }, { x: 10, z: 0 }, 3)).toEqual({ x: 10, z: 0 });
    expect(moveToward({ x: 1, z: 1 }, { x: 1, z: 1 }, 0)).toEqual({ x: 1, z: 1 });
  });
});

describe('stepHorizontal', () => {
  const north = { x: 0, z: -1 };

  it('accelerates toward the target speed without overshooting', () => {
    let v = { x: 0, z: 0 };
    let prev = 0;
    for (let i = 0; i < 120; i++) {
      v = stepHorizontal(v, north, MOVE.walkSpeed, true, DT);
      expect(len(v)).toBeGreaterThanOrEqual(prev);
      expect(len(v)).toBeLessThanOrEqual(MOVE.walkSpeed + 1e-9);
      prev = len(v);
    }
    expect(v.z).toBeCloseTo(-MOVE.walkSpeed);
  });

  it('reaches walk speed within a fraction of a second on the ground', () => {
    let v = { x: 0, z: 0 };
    for (let i = 0; i < 9; i++) v = stepHorizontal(v, north, MOVE.walkSpeed, true, DT); // 0.15 s
    expect(len(v)).toBeCloseTo(MOVE.walkSpeed);
  });

  it('accelerates more slowly in the air than on the ground', () => {
    const ground = stepHorizontal({ x: 0, z: 0 }, north, MOVE.walkSpeed, true, DT);
    const air = stepHorizontal({ x: 0, z: 0 }, north, MOVE.walkSpeed, false, DT);
    expect(len(air)).toBeGreaterThan(0);
    expect(len(air)).toBeLessThan(len(ground));
    expect(MOVE.airAccel).toBeLessThan(MOVE.groundAccel);
  });

  it('stops by friction on the ground but keeps momentum in the air with no input', () => {
    let v = { x: 0, z: -MOVE.walkSpeed };
    for (let i = 0; i < 30; i++) v = stepHorizontal(v, { x: 0, z: 0 }, MOVE.walkSpeed, true, DT);
    expect(v).toEqual({ x: 0, z: 0 });
    const air = stepHorizontal({ x: 0, z: -MOVE.walkSpeed }, { x: 0, z: 0 }, MOVE.walkSpeed, false, DT, { ...MOVE, airDecel: 0 });
    expect(air.z).toBe(-MOVE.walkSpeed);
  });

  it('lets air input steer but not brake a sprint jump down to walk speed', () => {
    const v = stepHorizontal({ x: 0, z: -MOVE.sprintSpeed }, north, MOVE.walkSpeed, false, DT);
    expect(len(v)).toBeCloseTo(MOVE.sprintSpeed);
  });

  it('never gains speed from air-strafing (no bunny-hop speed build-up)', () => {
    let v = { x: 0, z: -MOVE.sprintSpeed };
    for (let i = 0; i < 600; i++) {
      const yaw = i * 0.05; // keep turning while strafing
      v = stepHorizontal(v, wishDirection(keys({ forward: true, right: true }), yaw), MOVE.sprintSpeed, false, DT);
      expect(len(v)).toBeLessThanOrEqual(MOVE.sprintSpeed + 1e-9);
    }
  });

  it('turns in the air only gradually', () => {
    const v = stepHorizontal({ x: 0, z: -MOVE.walkSpeed }, { x: 1, z: 0 }, MOVE.walkSpeed, false, DT);
    expect(v.x).toBeGreaterThan(0);
    expect(v.x).toBeLessThan(MOVE.airAccel * DT + 1e-9);
  });
});

describe('clipToMovement', () => {
  const at = (x: number, y: number, z: number) => ({ x, y, z });

  it('keeps velocity when the move was not blocked', () => {
    const v = { x: 3, z: -4 };
    expect(clipToMovement(v, at(0.05, -0.005, -0.07), at(0.05, -0.005, -0.07), DT)).toBe(v);
  });

  it('drops the into-wall part when a wall cut the move short', () => {
    // Running diagonally into a wall facing +x: only the z part of the move happened.
    const v = clipToMovement({ x: -3, z: -3 }, at(-0.05, -0.005, -0.05), at(0, -0.005, -0.05), DT);
    expect(v.x).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(-0.05 / DT);
  });

  // Real grounded values: the desired drop is one step of gravity, the controller moves 0 vertically.
  const groundDrop = PHYSICS.gravity[1] * DT * DT;

  it('clips against a wall while grounded (desired.y is the gravity drop, actual.y is 0)', () => {
    // Pinned head-on against a wall: nothing happened, so the velocity goes to zero (no bob, no stored push).
    const pinned = clipToMovement({ x: 0, z: -5.5 }, at(0, groundDrop, -5.5 * DT), at(0, 0, 0), DT);
    expect(len(pinned)).toBeCloseTo(0);
    // Diagonal into a wall facing +x: only the along-wall part survives.
    const v = clipToMovement({ x: -3.9, z: -3.9 }, at(-3.9 * DT, groundDrop, -3.9 * DT), at(0, 0, -3.9 * DT), DT);
    expect(v.x).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(-3.9);
  });

  it('keeps momentum through a stair step-up, which shortens the horizontal move', () => {
    const v = { x: 0, z: -5 };
    expect(clipToMovement(v, at(0, groundDrop, -5 * DT), at(0, 0.3, -0.02), DT)).toBe(v);
  });

  it('keeps momentum walking up a ramp', () => {
    const v = { x: 0, z: -5.5 };
    expect(clipToMovement(v, at(0, groundDrop, -5.5 * DT), at(0, 0.05, -0.08), DT)).toBe(v);
  });

  it('ignores a zero step or a zero desired move', () => {
    const v = { x: 1, z: 0 };
    expect(clipToMovement(v, at(1, 0, 0), at(0, 0, 0), 0)).toBe(v);
    expect(clipToMovement(v, at(0, 0, 0), at(0, 0, 0), DT)).toBe(v);
  });
});

describe('jump and gravity', () => {
  const g = PHYSICS.gravity[1];
  const grounded = { grounded: true, jumpPressed: false, hitCeiling: false };
  const airborne = { grounded: false, jumpPressed: false, hitCeiling: false };
  /** A take-off step leaves exactly the jump speed minus half a step of gravity. */
  const jumped = (s: VerticalState) => Math.abs(s.vy - (jumpSpeed() + (g * DT) / 2)) < 1e-9;

  /** Simulates a jump from flat ground and returns the peak height reached. */
  function peakHeight(): number {
    let s: VerticalState = stepVertical(REST_VERTICAL, { ...grounded, jumpPressed: true }, DT);
    let y = s.vy * DT;
    let peak = y;
    for (let i = 0; i < 300 && y > 0; i++) {
      s = stepVertical(s, airborne, DT);
      y += s.vy * DT;
      peak = Math.max(peak, y);
    }
    return peak;
  }

  it('take-off speed reaches the configured height', () => {
    expect(jumpSpeed(1.2, -20)).toBeCloseTo(Math.sqrt(48));
    // Midpoint take-off: the fixed-step arc peaks within a few millimetres of the configured height
    // (a plain take-off step, full gravity or none, misses by about half a step's travel, ~6 cm).
    expect(Math.abs(peakHeight() - MOVE.jumpHeight)).toBeLessThan(0.005);
  });

  it('jumps from the ground when pressed', () => {
    const s = stepVertical(REST_VERTICAL, { ...grounded, jumpPressed: true }, DT);
    expect(jumped(s)).toBe(true);
    expect(s.vy).toBeCloseTo(jumpSpeed() + (g * DT) / 2);
  });

  it('applies gravity in the air and resets falling speed on the ground', () => {
    const falling = stepVertical({ vy: -5, coyote: 0, buffer: 0 }, airborne, DT);
    expect(falling.vy).toBeCloseTo(-5 + g * DT);
    const landed = stepVertical({ vy: -5, coyote: 0, buffer: 0 }, grounded, DT);
    expect(landed.vy).toBeCloseTo(g * DT); // only this step's gravity, which keeps the capsule pressed down
  });

  it('caps falling speed', () => {
    const s = stepVertical({ vy: -MOVE.maxFallSpeed, coyote: 0, buffer: 0 }, airborne, DT);
    expect(s.vy).toBe(-MOVE.maxFallSpeed);
  });

  it('stops rising when the head hits a ceiling', () => {
    const s = stepVertical({ vy: 5, coyote: 0, buffer: 0 }, { ...airborne, hitCeiling: true }, DT);
    expect(s.vy).toBeCloseTo(g * DT);
  });

  it('does not treat the step right after take-off as standing (no double jump)', () => {
    const up = stepVertical(REST_VERTICAL, { ...grounded, jumpPressed: true }, DT);
    const next = stepVertical(up, { ...grounded, jumpPressed: true }, DT);
    expect(jumped(next)).toBe(false);
    expect(next.vy).toBeLessThan(up.vy);
  });

  it('cannot jump in the air once coyote time has run out', () => {
    let s: VerticalState = stepVertical(REST_VERTICAL, grounded, DT); // standing: coyote is full
    const steps = Math.ceil(MOVE.coyoteTime / DT) + 1;
    for (let i = 0; i < steps; i++) s = stepVertical(s, airborne, DT);
    expect(s.coyote).toBe(0);
    expect(jumped(stepVertical(s, { ...airborne, jumpPressed: true }, DT))).toBe(false);
  });

  it('still jumps just after walking off a ledge (coyote time)', () => {
    let s: VerticalState = stepVertical(REST_VERTICAL, grounded, DT);
    s = stepVertical(s, airborne, DT);
    s = stepVertical(s, airborne, DT);
    expect(jumped(stepVertical(s, { ...airborne, jumpPressed: true }, DT))).toBe(true);
  });

  it('fires a jump pressed shortly before landing (jump buffer)', () => {
    let s = stepVertical({ vy: -3, coyote: 0, buffer: 0 }, { ...airborne, jumpPressed: true }, DT);
    expect(jumped(s)).toBe(false);
    s = stepVertical(s, airborne, DT);
    s = stepVertical(s, airborne, DT);
    expect(jumped(stepVertical(s, grounded, DT))).toBe(true);
  });

  it('forgets a jump pressed too long before landing', () => {
    let s = stepVertical({ vy: -3, coyote: 0, buffer: 0 }, { ...airborne, jumpPressed: true }, DT);
    for (let i = 0; i < Math.ceil(MOVE.jumpBuffer / DT) + 1; i++) s = stepVertical(s, airborne, DT);
    expect(jumped(stepVertical(s, grounded, DT))).toBe(false);
  });

  it('holding jump does not bunny-hop: only a new press jumps again', () => {
    const up = stepVertical(REST_VERTICAL, { ...grounded, jumpPressed: true }, DT);
    expect(jumped(stepVertical({ ...up, vy: -1 }, grounded, DT))).toBe(false);
  });
});

describe('damp and crouch eye height', () => {
  it('eases toward the target without overshooting and is frame-rate independent', () => {
    let a: number = PLAYER.eyeHeight;
    for (let i = 0; i < 60; i++) {
      a = damp(a, PLAYER.crouchEyeHeight, PLAYER.eyeHeightDamping, 1 / 60);
      expect(a).toBeGreaterThanOrEqual(PLAYER.crouchEyeHeight);
    }
    expect(a).toBeCloseTo(PLAYER.crouchEyeHeight, 3);
    const once = damp(1, 0, 10, 0.1);
    let twice = damp(1, 0, 10, 0.05);
    twice = damp(twice, 0, 10, 0.05);
    expect(twice).toBeCloseTo(once);
  });

  it('does nothing over zero or negative time', () => {
    expect(damp(1, 0, 10, 0)).toBe(1);
    expect(damp(1, 0, 10, -1)).toBe(1);
  });

  it('crouching lowers the eye and the crouched capsule still fits it', () => {
    expect(eyeHeightFor(true)).toBeLessThan(eyeHeightFor(false));
    expect(eyeHeightFor(false)).toBe(PLAYER.eyeHeight);
    expect(PLAYER.crouchEyeHeight).toBeLessThan(PLAYER.crouchHeight);
    expect(PLAYER.eyeHeight).toBeLessThan(PLAYER.height);
  });

  it('capsule half-height leaves room for the end caps', () => {
    expect(capsuleHalfHeight(1.8, 0.4)).toBeCloseTo(0.5);
    expect(capsuleHalfHeight(PLAYER.crouchHeight, PLAYER.radius)).toBeGreaterThan(0);
    expect(capsuleHalfHeight(0.5, 0.4)).toBe(0);
  });
});

describe('camera bob', () => {
  const run = (b: BobState, speed: number, grounded: boolean, crouched: boolean, seconds: number) => {
    for (let t = 0; t < seconds; t += DT) b = stepBob(b, speed, grounded, crouched, DT);
    return b;
  };
  const maxDrop = (b: BobState) => {
    // Largest downward offset over a full cycle at this strength.
    let m = 0;
    for (let p = 0; p < 2 * Math.PI; p += 0.01) m = Math.min(m, bobOffset({ ...b, phase: p }).y);
    return -m;
  };

  it('is zero at rest', () => {
    const o = bobOffset(REST_BOB);
    expect(Math.abs(o.x) + Math.abs(o.y)).toBe(0);
    expect(run(REST_BOB, 0, true, false, 1).strength).toBe(0);
  });

  it('grows with speed and reaches full strength at walk speed', () => {
    const walk = run(REST_BOB, MOVE.walkSpeed, true, false, 2);
    expect(walk.strength).toBeCloseTo(1, 3);
    expect(maxDrop(walk)).toBeCloseTo(BOB.vertical, 3);
    const slow = run(REST_BOB, MOVE.walkSpeed / 2, true, false, 2);
    expect(slow.strength).toBeCloseTo(0.5, 3);
    const sprint = run(REST_BOB, 50, true, false, 2);
    expect(sprint.strength).toBeCloseTo(BOB.maxStrength, 3);
  });

  it('is damped when crouched', () => {
    const crouched = run(REST_BOB, MOVE.walkSpeed, true, true, 2);
    expect(crouched.strength).toBeCloseTo(BOB.crouchFactor, 3);
  });

  it('fades to zero in the air and when stopping, without snapping', () => {
    const walking = run(REST_BOB, MOVE.walkSpeed, true, false, 2);
    const firstAirStep = stepBob(walking, MOVE.walkSpeed, false, false, DT);
    expect(firstAirStep.strength).toBeGreaterThan(0);
    expect(firstAirStep.strength).toBeLessThan(walking.strength);
    expect(run(walking, MOVE.walkSpeed, false, false, 2).strength).toBeCloseTo(0, 3);
    expect(run(walking, 0, true, false, 2).strength).toBeCloseTo(0, 3);
  });

  it('never lifts the camera above eye height and sways both ways', () => {
    const b = { phase: 0, strength: 1 };
    let minX = 0;
    let maxX = 0;
    for (let p = 0; p < 2 * Math.PI; p += 0.01) {
      const o = bobOffset({ ...b, phase: p });
      expect(o.y).toBeLessThanOrEqual(0);
      minX = Math.min(minX, o.x);
      maxX = Math.max(maxX, o.x);
    }
    expect(maxX).toBeCloseTo(BOB.sideways, 3);
    expect(minX).toBeCloseTo(-BOB.sideways, 3);
  });

  it('keeps the phase bounded', () => {
    const b = run(REST_BOB, MOVE.sprintSpeed, true, false, 60);
    expect(b.phase).toBeGreaterThanOrEqual(0);
    expect(b.phase).toBeLessThan(2 * Math.PI);
  });
});

describe('addStepRise (stair camera smoothing)', () => {
  it('lags the camera by a stair riser and caps the lag', () => {
    expect(addStepRise(0, 0.35)).toBeCloseTo(-0.35);
    expect(addStepRise(-0.3, 0.35)).toBe(-CHARACTER.stepHeight);
  });

  it('ignores drops and no rise', () => {
    expect(addStepRise(-0.1, -0.3)).toBe(-0.1);
    expect(addStepRise(-0.1, 0)).toBe(-0.1);
  });

  it('eases back to zero with damp and never overshoots above eye height', () => {
    let o = addStepRise(0, 0.3);
    for (let i = 0; i < 30; i++) {
      o = damp(o, 0, CAMERA.stepRecovery, DT);
      expect(o).toBeLessThanOrEqual(0);
    }
    expect(o).toBeCloseTo(0, 3);
  });
});

describe('steepRise', () => {
  it('is zero on flat ground and on ramps up to the smoothing slope, at any speed', () => {
    expect(steepRise(0, 5.5 * DT)).toBe(0);
    for (const speed of [2.6, 5.5, 8]) {
      const run = speed * DT;
      expect(steepRise(run * Math.tan((35 * Math.PI) / 180), run)).toBe(0); // steepest map ramp
    }
  });

  it('is most of a riser climbed in one step, and the steep part of a step-edge roll', () => {
    expect(steepRise(0.35, 0.02)).toBeGreaterThan(0.33);
    const run = 5.5 * DT;
    const roll = run * Math.tan((60 * Math.PI) / 180);
    expect(steepRise(roll, run)).toBeCloseTo(roll - run * Math.tan(CAMERA.stepSmoothSlope));
  });

  it('is zero for drops', () => {
    expect(steepRise(-0.3, 0.1)).toBe(0);
  });
});

describe('landingDip', () => {
  it('ignores soft landings and caps hard ones', () => {
    expect(landingDip(0)).toBe(0);
    expect(landingDip(BOB.dipMinSpeed)).toBe(0);
    expect(landingDip(jumpSpeed())).toBeGreaterThan(0);
    expect(landingDip(1000)).toBe(BOB.maxDip);
  });
});
