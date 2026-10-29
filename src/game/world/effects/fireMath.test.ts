import { describe, expect, it } from 'vitest';
import { fireSeed, flicker } from './fireMath';

describe('fire flicker', () => {
  it('seeds are stable, in 0..1 and differ between nearby fires', () => {
    expect(fireSeed([1, 2, 3])).toBe(fireSeed([1, 2, 3]));
    const seeds = [0, 1, 2, 3].map((x) => fireSeed([x * 2, 1.5, 4]));
    for (const s of seeds) expect(s >= 0 && s < 1).toBe(true);
    expect(new Set(seeds.map((s) => s.toFixed(3))).size).toBe(4);
  });

  it('stays within ±25 % and two torches are not in sync', () => {
    const a = fireSeed([0, 1, 0]);
    const b = fireSeed([3, 1, 0]);
    let diff = 0;
    for (let t = 0; t < 10; t += 0.05) {
      expect(Math.abs(flicker(t, a) - 1)).toBeLessThanOrEqual(0.25);
      diff += Math.abs(flicker(t, a) - flicker(t, b));
    }
    expect(diff / 200).toBeGreaterThan(0.05);
  });
});
