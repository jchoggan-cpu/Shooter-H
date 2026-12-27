import { describe, expect, it } from 'vitest';
import { flagGoal, type FlagGoalKind } from './flagPointer';
import type { FlagState } from './flagState';

const flag = (status: FlagState['status'], x: number, z: number, homeX: number, homeZ: number) => ({ status, x, z, homeX, homeZ });

describe('the Capture the Flag pointer', () => {
  const out = { x: 0, z: 0, kind: 'enemy' as FlagGoalKind };

  it('points at the other team\'s flag, at home or wherever it is', () => {
    flagGoal({ pink: flag('home', 0, 40, 0, 40), teal: flag('home', 0, -40, 0, -40) }, 'pink', false, out);
    expect(out).toEqual({ x: 0, z: -40, kind: 'enemy' });
    flagGoal({ pink: flag('home', 0, 40, 0, 40), teal: flag('dropped', 5, -3, 0, -40) }, 'pink', false, out);
    expect(out).toEqual({ x: 5, z: -3, kind: 'enemy' });
  });

  it('points home while carrying, even while their own flag is carried by the other team (never at that carrier)', () => {
    flagGoal({ pink: flag('home', 0, 40, 0, 40), teal: flag('carried', 3, 0, 0, -40) }, 'pink', true, out);
    expect(out).toEqual({ x: 0, z: 40, kind: 'home' });
    flagGoal({ pink: flag('carried', -7, 2, 0, 40), teal: flag('carried', 3, 0, 0, -40) }, 'pink', true, out);
    expect(out).toEqual({ x: 0, z: 40, kind: 'home' });
  });

  it('with their own flag carried away and not carrying, still points at the other team\'s flag', () => {
    flagGoal({ pink: flag('carried', -7, 2, 0, 40), teal: flag('home', 0, -40, 0, -40) }, 'pink', false, out);
    expect(out).toEqual({ x: 0, z: -40, kind: 'enemy' });
  });

  it('points at their own flag while it lies dropped (touch it to send it home), carrying or not', () => {
    const flags = { pink: flag('home', 0, 40, 0, 40), teal: flag('dropped', 8, -12, 0, -40) };
    flagGoal(flags, 'teal', false, out);
    expect(out).toEqual({ x: 8, z: -12, kind: 'own' });
    flagGoal(flags, 'teal', true, out);
    expect(out).toEqual({ x: 8, z: -12, kind: 'own' });
  });
});
