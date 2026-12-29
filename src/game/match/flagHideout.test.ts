import { describe, expect, it } from 'vitest';
import { UNDERGROUND } from '../../config/constants';
import { parkMap } from '../world/maps/park';
import { trainingMap } from '../world/maps/training';
import { freshHideout, inHideout, stepHideout } from './flagHideout';

const dt = 1 / 60;
const run = (s: ReturnType<typeof freshHideout>, hiding: boolean, seconds: number, carrying = true) => {
  const told: string[] = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const r = stepHideout(s, carrying, hiding, dt);
    if (r !== 'none') told.push(r);
  }
  return told;
};

describe('a flag carrier hiding where bots never go', () => {
  it('is warned once, then drops the flag', () => {
    const s = freshHideout();
    expect(run(s, true, UNDERGROUND.flagHide - UNDERGROUND.flagWarn - 0.1)).toEqual([]);
    expect(run(s, true, 0.2)).toEqual(['warn']);
    expect(run(s, true, UNDERGROUND.flagWarn - 0.2)).toEqual([]);
    expect(run(s, true, 0.2)).toEqual(['drop']);
  });
  it('a straight run through a tunnel (8.4 s) is never even warned about', () => {
    expect(run(freshHideout(), true, 8.4)).toEqual([]);
  });
  it('popping out for a moment does not start the count over; a few seconds outside does', () => {
    const s = freshHideout();
    run(s, true, 9);
    run(s, false, 1);
    expect(run(s, true, 7)).toEqual(['warn', 'drop']);
    run(s, true, 9);
    run(s, false, UNDERGROUND.flagGrace + 0.1);
    expect(run(s, true, 9)).toEqual([]);
  });
  it('without a flag nothing counts', () => {
    const s = freshHideout();
    expect(run(s, true, 60, false)).toEqual([]);
    expect(run(s, true, 9)).toEqual([]);
  });
  it('knows the tunnels and nests of Rainbow Park, and that other places are fine', () => {
    expect(inHideout(parkMap, 33, -4.2, 0)).toBe(true);
    for (const c of parkMap.climbs!.filter((k) => /net/.test(k.id))) expect(inHideout(parkMap, c.position[0] + 0.9, c.position[1] + c.height, 0.9), c.id).toBe(true);
    expect(inHideout(parkMap, 2.5, 3, 2)).toBe(false); // the deck
    expect(inHideout(parkMap, 33, -1.1, 18)).toBe(false); // the pit
    expect(inHideout(parkMap, -10, 5.4, 0)).toBe(false); // the quarter-deck
    expect(inHideout(trainingMap, 0, 5, 0)).toBe(false);
  });
});
