import { describe, expect, it } from 'vitest';
import { TOUCH } from '../config/constants';
import { clampBase, lookFromDrag, lookShare, stickFromOffset, stickKnob, STICK_REST, takeLook } from './touchMath';

const T = { radius: 50, deadZone: 0.2, sprintAt: 0.9 };

describe('stickFromOffset (joystick maths)', () => {
  it('rests inside the dead zone', () => {
    expect(stickFromOffset(0, 0, T)).toEqual(STICK_REST);
    expect(stickFromOffset(6, -6, T)).toEqual(STICK_REST); // 8.5 px of 50 = 0.17
    expect(stickFromOffset(0, -10, T)).toEqual(STICK_REST); // exactly the dead zone
  });

  it('rescales past the dead zone so speed starts at zero and is full at the rim', () => {
    expect(stickFromOffset(0, -30, T).magnitude).toBeCloseTo(0.5); // 0.6 raw → (0.6 - 0.2) / 0.8
    expect(stickFromOffset(0, -50, T).magnitude).toBeCloseTo(1);
    expect(stickFromOffset(0, -10.5, T).magnitude).toBeGreaterThan(0);
    expect(stickFromOffset(0, -10.5, T).magnitude).toBeLessThan(0.02);
  });

  it('clamps a push beyond the rim to full and keeps the direction', () => {
    const r = stickFromOffset(300, -400, T);
    expect(r.magnitude).toBeCloseTo(1);
    expect(r.x).toBeCloseTo(0.6);
    expect(r.y).toBeCloseTo(0.8);
  });

  it('reads screen up as forward and screen right as right', () => {
    expect(stickFromOffset(0, -40, T).y).toBeGreaterThan(0);
    expect(stickFromOffset(0, 40, T).y).toBeLessThan(0);
    expect(stickFromOffset(40, 0, T).x).toBeGreaterThan(0);
  });

  it('runs (sprint) only when pushed out past sprintAt', () => {
    expect(stickFromOffset(0, -44, T).sprint).toBe(false); // 0.88
    expect(stickFromOffset(0, -45, T).sprint).toBe(true); // 0.9
    expect(stickFromOffset(0, -400, T).sprint).toBe(true);
  });

  it('never returns NaN for broken input', () => {
    expect(stickFromOffset(Number.NaN, 0, T)).toEqual(STICK_REST);
    expect(stickFromOffset(10, 10, { ...T, radius: 0 })).toEqual(STICK_REST);
  });

  it('uses the tuned defaults when none are given', () => {
    expect(stickFromOffset(0, -TOUCH.stickRadius.min).magnitude).toBeCloseTo(1);
  });
});

describe('stickKnob and clampBase (the floating stick)', () => {
  it('draws the knob at the thumb inside the travel', () => {
    expect(stickKnob(100, 100, 120, 90, 50, true)).toEqual({ bx: 100, by: 100, kx: 120, ky: 90 });
  });

  it('drags the base along when following, or pins the knob to the rim when not', () => {
    const f = stickKnob(100, 100, 200, 100, 50, true);
    expect(f).toEqual({ bx: 150, by: 100, kx: 200, ky: 100 });
    const p = stickKnob(100, 100, 200, 100, 50, false);
    expect(p).toEqual({ bx: 100, by: 100, kx: 150, ky: 100 });
  });

  it('keeps a base far enough inside the screen for its full travel', () => {
    expect(clampBase(5, 380, 50, 844, 390)).toEqual({ x: 50, y: 340 });
    expect(clampBase(200, 200, 50, 844, 390)).toEqual({ x: 200, y: 200 });
    expect(clampBase(5, 5, 50, 60, 60)).toEqual({ x: 30, y: 30 }); // a tiny screen: the middle
  });
});

describe('lookFromDrag and look smoothing (touch-to-look maths)', () => {
  it('turns left for a drag to the left and looks up for a drag up, with separate sensitivities', () => {
    const d = lookFromDrag(-10, -10, 0.01, 0.005, 100);
    expect(d.yaw).toBeCloseTo(0.1);
    expect(d.pitch).toBeCloseTo(0.05);
  });

  it('ignores a jump bigger than maxStep and broken numbers', () => {
    expect(lookFromDrag(200, 0, 0.01, 0.01, 100)).toEqual({ yaw: 0, pitch: 0 });
    expect(lookFromDrag(Number.NaN, 0, 0.01, 0.01, 100)).toEqual({ yaw: 0, pitch: 0 });
  });

  it('smoothing closes the same share per second at any frame rate', () => {
    const at60 = 1 - (1 - lookShare(1 / 60, 0.05)) ** 2;
    expect(lookShare(1 / 30, 0.05)).toBeCloseTo(at60);
    expect(lookShare(0.016, 0)).toBe(1);
    expect(lookShare(0, 0.05)).toBe(0);
  });

  it('takeLook applies part of a pending turn, keeps the rest, and settles exactly', () => {
    const pending = { yaw: 1, pitch: -0.5 };
    const first = takeLook(pending, 1 / 60, 0.05);
    expect(first.yaw).toBeGreaterThan(0.2);
    expect(first.yaw + pending.yaw).toBeCloseTo(1);
    let total = first.yaw;
    for (let i = 0; i < 200; i++) total += takeLook(pending, 1 / 60, 0.05).yaw;
    expect(total).toBeCloseTo(1, 12);
    expect(pending).toEqual({ yaw: 0, pitch: 0 });
    const raw = { yaw: 0.3, pitch: 0.1 };
    expect(takeLook(raw, 1 / 60, 0)).toEqual({ yaw: 0.3, pitch: 0.1 });
    const still = { yaw: 0.3, pitch: 0 };
    expect(takeLook(still, 0, 0.05)).toEqual({ yaw: 0, pitch: 0 });
    expect(still.yaw).toBe(0.3);
  });
});
