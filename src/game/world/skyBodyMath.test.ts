import { describe, expect, it } from 'vitest';
import type { SkyBodyDef } from './mapTypes';
import { litFraction, skyBodyLight, skyDirection } from './skyBodyMath';

const body: SkyBodyDef = { kind: 'earth', azimuth: 218, elevation: 16, angularSize: 24 };

describe('sky body lighting', () => {
  it('measures azimuth like physicalSky: 0 = +Z, 90 = +X, and elevation up from the horizon', () => {
    expect(skyDirection(0, 0).toArray().map((v) => +v.toFixed(6))).toEqual([0, 0, 1]);
    expect(skyDirection(90, 0).toArray().map((v) => +v.toFixed(6))).toEqual([1, 0, 0]);
    expect(skyDirection(123, 90).y).toBeCloseTo(1);
  });

  it('is lit from the sun unless it has its own light', () => {
    const sun = skyBodyLight(body, [-70, 26, 6]);
    expect(sun.length()).toBeCloseTo(1);
    expect(sun.x).toBeLessThan(-0.9);
    const own = skyBodyLight({ ...body, light: { azimuth: 90, elevation: 0 } }, [-70, 26, 6]);
    expect(own.x).toBeCloseTo(1);
  });

  it('gives the lit share of the disc from the phase angle', () => {
    // Light from behind the viewer: full; from behind the body: new; from the side: half.
    expect(litFraction(body, skyDirection(218 + 180, -16))).toBeCloseTo(1);
    expect(litFraction(body, skyDirection(218, 16))).toBeCloseTo(0);
    expect(litFraction({ ...body, elevation: 0 }, skyDirection(218 + 90, 0))).toBeCloseTo(0.5);
  });
});
