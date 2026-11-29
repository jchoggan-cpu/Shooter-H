import { describe, expect, it } from 'vitest';
import { BLASTER } from '../../config/constants';
import { halfWidthAt, viewModelOffset } from './viewModel';

describe('viewModelOffset', () => {
  it('leaves the blaster where it was modelled on wide screens', () => {
    for (const aspect of [16 / 9, 16 / 10, 21 / 9, 844 / 390]) expect(viewModelOffset(aspect, 75)).toEqual([...BLASTER.offset]);
  });

  it('moves it in on tall portrait screens so it stays on screen', () => {
    for (const aspect of [390 / 844, 320 / 568, 768 / 1024, 1024 / 1366]) {
      const [x, y, z] = viewModelOffset(aspect, 75);
      expect(x).toBeLessThan(BLASTER.offset[0]);
      expect(x).toBeGreaterThan(0);
      // Its centre sits within the visible share; the rest of the half-width leaves room for the toy's own width.
      expect(x).toBeLessThanOrEqual(BLASTER.maxScreenShare * halfWidthAt(z, aspect, 75) + 1e-9);
      expect([y, z]).toEqual([BLASTER.offset[1], BLASTER.offset[2]]);
    }
  });

  it('is never more than the modelled offset, and grows with the aspect', () => {
    let last = 0;
    for (let a = 0.3; a < 3; a += 0.1) {
      const [x] = viewModelOffset(a, 75);
      expect(x).toBeLessThanOrEqual(BLASTER.offset[0]);
      expect(x).toBeGreaterThanOrEqual(last);
      last = x;
    }
  });

  it('follows a narrower field of view (the Long Drip zoom) and keeps the side', () => {
    expect(viewModelOffset(390 / 844, 40)[0]).toBeLessThan(viewModelOffset(390 / 844, 75)[0]);
    expect(viewModelOffset(0.5, 75, [-0.25, -0.25, -0.52])[0]).toBeLessThan(0);
  });

  it('falls back to the modelled offset for a broken screen size', () => {
    expect(viewModelOffset(0, 75)).toEqual([...BLASTER.offset]);
    expect(viewModelOffset(Number.NaN, 75)).toEqual([...BLASTER.offset]);
  });
});
