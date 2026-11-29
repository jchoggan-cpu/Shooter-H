import { describe, expect, it } from 'vitest';
import { NEAR_FADE } from '../../config/constants';
import { dropletStep, nearCameraScale } from './nearFade';

describe('nearCameraScale', () => {
  it('hides paint right in front of the eye and draws it fully further out', () => {
    expect(nearCameraScale(0)).toBe(0);
    expect(nearCameraScale(0.1)).toBe(0); // the camera's near plane
    expect(nearCameraScale(NEAR_FADE.hide)).toBe(0);
    expect(nearCameraScale(NEAR_FADE.full)).toBe(1);
    expect(nearCameraScale(5)).toBe(1);
    expect(nearCameraScale(Number.NaN)).toBe(0);
  });

  it('grows smoothly in between', () => {
    let last = 0;
    for (let d = NEAR_FADE.hide; d <= NEAR_FADE.full; d += 0.01) {
      const s = nearCameraScale(d);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(s).toBeLessThanOrEqual(1);
      last = s;
    }
    expect(nearCameraScale((NEAR_FADE.hide + NEAR_FADE.full) / 2)).toBeCloseTo(0.5);
  });

  it('never lets a drawn droplet or ball reach the near plane', () => {
    // A big droplet (radius 0.045 m) or a lucky glob (about 0.06 m) still ends in front of the 0.1 m near plane.
    for (const r of [0.045, 0.06]) expect(NEAR_FADE.hide - r).toBeGreaterThan(0.1);
  });
});

describe('dropletStep', () => {
  it('ages droplets by the frame time, clamped like the physics', () => {
    expect(dropletStep(1 / 60)).toBeCloseTo(1 / 60);
    expect(dropletStep(2.2)).toBe(0.5);
    expect(dropletStep(-1)).toBe(0);
  });
});
