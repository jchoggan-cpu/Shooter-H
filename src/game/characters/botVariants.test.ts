import { describe, expect, it } from 'vitest';
import { BOTS, NAV } from '../../config/constants';
import { botFace, botVariant, seededRandom } from './botVariants';

describe('bot variants', () => {
  it('is deterministic by seed', () => {
    expect(botVariant(5)).toEqual(botVariant(5));
    const r1 = seededRandom(9);
    const r2 = seededRandom(9);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });

  it('varies across a match: all three sizes and several hats in 16 seeds', () => {
    const v = Array.from({ length: 16 }, (_, i) => botVariant(i + 1));
    expect(new Set(v.map((x) => x.size)).size).toBe(3);
    expect(new Set(v.map((x) => x.hat)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(v.map((x) => x.backpack)).size).toBeGreaterThanOrEqual(2);
  });

  it('keeps the capsule within the nav headroom and fair: bigger is slower', () => {
    for (let i = 0; i < 50; i++) {
      const v = botVariant(i);
      expect(v.height).toBeLessThanOrEqual(NAV.headroom);
      expect(v.radius).toBeCloseTo(BOTS.radius * v.scale);
      expect(v.eyeHeight).toBeLessThan(v.height);
      if (v.size === 'large') expect(v.speed).toBeLessThan(1);
      if (v.size === 'small') expect(v.speed).toBeGreaterThan(1);
      expect(v.hat === 'none' && v.antenna === 'none').toBe(false);
      if (v.hat === 'crown') expect(v.antenna).toBe('none');
    }
  });

  it('picks a face from what the bot is doing', () => {
    expect(botFace({ out: true, stunned: false, sinceSplat: 9, aiming: true })).toBe('dizzy');
    expect(botFace({ out: false, stunned: true, sinceSplat: 9, aiming: false })).toBe('dizzy');
    expect(botFace({ out: false, stunned: false, sinceSplat: 0.2, aiming: true })).toBe('surprised');
    expect(botFace({ out: false, stunned: false, sinceSplat: 9, aiming: true })).toBe('determined');
    expect(botFace({ out: false, stunned: false, sinceSplat: 9, aiming: false })).toBe('happy');
  });
});
