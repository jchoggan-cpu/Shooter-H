import { describe, expect, it } from 'vitest';
import { kickSway, leanFromAcceleration, restSpring, stepSpring, stepSway, toCharacterFrame } from './springs';

describe('spring-damper secondary motion', () => {
  it('settles on its target without blowing up, at any frame rate', () => {
    for (const dt of [1 / 144, 1 / 60, 1 / 20, 0.1]) {
      const s = restSpring();
      for (let t = 0; t < 3; t += dt) stepSpring(s, 0.4, -0.2, 120, 8, dt);
      expect(s.x).toBeCloseTo(0.4, 2);
      expect(s.z).toBeCloseTo(-0.2, 2);
    }
  });

  it('overshoots a little (it is springy) when lightly damped', () => {
    const s = restSpring();
    let peak = 0;
    for (let t = 0; t < 1; t += 1 / 60) {
      stepSpring(s, 0.5, 0, 120, 4, 1 / 60);
      peak = Math.max(peak, s.x);
    }
    expect(peak).toBeGreaterThan(0.5);
  });

  it('never leans past its limit', () => {
    const s = restSpring();
    for (let t = 0; t < 1; t += 1 / 60) stepSpring(s, 5, 5, 300, 1, 1 / 60, 0.9);
    expect(Math.abs(s.x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(s.z)).toBeLessThanOrEqual(0.9);
  });

  it('does nothing with no time', () => {
    const s = { x: 0.2, z: 0, vx: 1, vz: 0 };
    stepSpring(s, 0, 0, 100, 5, 0);
    expect(s).toEqual({ x: 0.2, z: 0, vx: 1, vz: 0 });
  });

  it('lags behind acceleration: speeding up forward tips it back, turning right tips it left', () => {
    const fwd = leanFromAcceleration(0, 0, 10);
    expect(fwd.x).toBeLessThan(0);
    const right = leanFromAcceleration(10, 0, 0);
    expect(right.z).toBeGreaterThan(0);
    const huge = leanFromAcceleration(0, 0, 1e4);
    expect(Math.abs(huge.x)).toBeLessThanOrEqual(0.9);
  });
});

describe('hit reaction sway', () => {
  it('a splat from the front tips the upper body back, then it springs upright', () => {
    const s = restSpring();
    kickSway(s, 0, -1); // paint travelling backwards = hit from the front
    let min = 0;
    for (let t = 0; t < 0.3; t += 1 / 60) {
      stepSway(s, 1 / 60);
      min = Math.min(min, s.x);
    }
    expect(min).toBeLessThan(-0.05);
    for (let t = 0; t < 2; t += 1 / 60) stepSway(s, 1 / 60);
    expect(Math.abs(s.x)).toBeLessThan(0.01);
  });

  it('kicks sideways for paint from the side and builds up over a burst', () => {
    const one = kickSway(restSpring(), 1, 0);
    const three = kickSway(kickSway(kickSway(restSpring(), 1, 0), 1, 0), 1, 0);
    expect(one.vz).toBeGreaterThan(0);
    expect(three.vz).toBeCloseTo(one.vz * 3);
    expect(kickSway(restSpring(), 0, 0)).toEqual(restSpring());
  });

  it('turns world directions into the character frame', () => {
    // Facing -z (yaw 0): world -z is forward, +x is right.
    expect(toCharacterFrame(0, -1, 0).z).toBeCloseTo(1);
    expect(toCharacterFrame(1, 0, 0).x).toBeCloseTo(1);
    // Facing -x (yaw π/2): world -x is forward.
    expect(toCharacterFrame(-1, 0, Math.PI / 2).z).toBeCloseTo(1);
  });
});
