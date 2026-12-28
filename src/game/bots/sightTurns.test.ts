import { describe, expect, it } from 'vitest';
import { BOTS } from '../../config/constants';
import { sightOrder } from './sightTurns';

describe('sightOrder', () => {
  it('puts the oldest answer first, ties by index, and skips who is not eligible', () => {
    const out = new Int32Array(6);
    const at = [0.5, -Infinity, 0.2, 0.2, 0.1, 0.9];
    const n = sightOrder(6, at, (i) => i !== 4, out);
    expect([...out.slice(0, n)]).toEqual([1, 2, 3, 0, 5]);
  });

  it('shares the rays fairly between seven rivals in view (the old index order gave them all to two)', () => {
    // The same rules as canSee in Bots.tsx: a ray only for a pair older than sightRefresh, sightRaysPerThink per think.
    const count = 8;
    const me = 3;
    const at = new Float64Array(count).fill(-Infinity);
    const rays = new Array(count).fill(0);
    const out = new Int32Array(count);
    const think = 0.1;
    for (let t = 0; t < 10; t += think) {
      let left = BOTS.sightRaysPerThink;
      const n = sightOrder(count, at, (i) => i !== me, out);
      for (let k = 0; k < n && left > 0; k++) {
        const i = out[k];
        if (t - at[i] < BOTS.sightRefresh) continue;
        at[i] = t;
        rays[i]++;
        left--;
      }
    }
    const given = rays.filter((_, i) => i !== me);
    expect(Math.min(...given)).toBeGreaterThan(0);
    expect(Math.max(...given) - Math.min(...given)).toBeLessThanOrEqual(1);
  });
});
