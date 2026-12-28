import { describe, expect, it } from 'vitest';
import { MATCH, NAV } from '../../config/constants';
import { balanceScore, CHARACTERS, getCharacter, hitArea, playerHitsToOut, SKILLS, tankConfig } from './characters';

describe('character roster', () => {
  it('has at least six characters with unique ids, names and skills, including a cat', () => {
    expect(CHARACTERS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(CHARACTERS.length);
    expect(new Set(CHARACTERS.map((c) => c.name)).size).toBe(CHARACTERS.length);
    expect(new Set(CHARACTERS.map((c) => c.skill)).size).toBe(CHARACTERS.length);
    expect(CHARACTERS.some((c) => /cat/i.test(c.tagline))).toBe(true);
    for (const c of CHARACTERS) expect(SKILLS[c.skill]).toBeDefined();
  });

  it('keeps every number in a sensible range', () => {
    for (const c of CHARACTERS) {
      expect(c.splats).toBeGreaterThanOrEqual(2);
      expect(c.splats).toBeLessThanOrEqual(4);
      expect(c.radius * 2).toBeLessThan(c.height);
      expect(c.eyeHeight).toBeLessThan(c.height);
      // Big-headed toys: the eyes sit in the middle of a big head, a little lower than on a person.
      expect(c.eyeHeight).toBeGreaterThan(c.height * 0.7);
      expect(c.speed).toBeGreaterThan(0.75);
      expect(c.speed).toBeLessThan(1.25);
      expect(c.tankSize).toBeGreaterThanOrEqual(20);
      expect(c.fireRate).toBeGreaterThanOrEqual(4);
      expect(c.fireRate).toBeLessThanOrEqual(8);
      // Small enough to get through the doorways the bots' nav grid walks (headroom + a little).
      expect(c.height).toBeLessThanOrEqual(NAV.headroom + 0.3);
    }
  });

  it('varies in size: at least 0.7 m between the smallest and the biggest', () => {
    const heights = CHARACTERS.map((c) => c.height);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.7);
  });

  it('keeps every character within a balance budget around the Step 2 player', () => {
    for (const c of CHARACTERS) {
      const score = balanceScore(c);
      expect(score, c.id).toBeGreaterThan(0.93);
      expect(score, c.id).toBeLessThan(1.1);
    }
  });

  it('makes big characters sturdier but slower, and small ones fragile but quicker', () => {
    const bySize = [...CHARACTERS].sort((a, b) => hitArea(a) - hitArea(b));
    for (let i = 1; i < bySize.length; i++) {
      const small = bySize[i - 1];
      const big = bySize[i];
      if (hitArea(big) - hitArea(small) < 0.15) continue; // about the same size
      expect(big.splats, `${big.id} vs ${small.id}`).toBeGreaterThanOrEqual(small.splats);
    }
    const smallest = bySize[0];
    const biggest = bySize[bySize.length - 1];
    expect(smallest.speed).toBeGreaterThan(biggest.speed);
    expect(smallest.splats).toBeLessThan(biggest.splats);
  });

  it('applies the handicap on top of the character, kept in 2..5', () => {
    const pip = getCharacter('pip');
    const bonk = getCharacter('bigBonk');
    expect(playerHitsToOut(pip, MATCH.defaultHandicap)).toBe(2);
    expect(playerHitsToOut(pip, 2)).toBe(2); // Dad mode cannot go below 2
    expect(playerHitsToOut(pip, 4)).toBe(3); // Kid mode
    expect(playerHitsToOut(bonk, 4)).toBe(5);
    expect(playerHitsToOut(bonk, 2)).toBe(3);
  });

  it('falls back to the default character for an unknown id', () => {
    expect(getCharacter('nobody').id).toBe('whiskers');
    expect(getCharacter('zappy').name).toBe('Zappy');
  });

  it('builds the paint tank from the character', () => {
    const z = getCharacter('zappy');
    expect(tankConfig(z)).toEqual({ tankSize: 30, fireRate: 6, reloadTime: 1.2 });
    expect(tankConfig(z, 1.8).fireRate).toBeCloseTo(10.8);
  });

  it('uses only friendly words', () => {
    const text = JSON.stringify([CHARACTERS, SKILLS]).toLowerCase();
    for (const bad of ['kill', 'damage', 'die', 'dead', 'gun', 'weapon', 'bullet', 'shoot', 'blood', 'punch'])
      expect(new RegExp(`\\b${bad}`).test(text), bad).toBe(false);
  });
});
