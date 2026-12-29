import { describe, expect, it } from 'vitest';
import { BALL_PIT } from '../../config/constants';
import { freshTrap, hiddenInPit, pitAt, stepTrapdoor, throughTrapdoor } from './ballPit';
import type { BallPitDef } from './mapTypes';

const pit: BallPitDef = { id: 'p', rect: [0, 0, 8, 8], floor: -1.1, surface: 0.3, trapdoor: { rect: [5, 5, 6.6, 6.6], material: 'lid' } };
const dt = 1 / 60;

describe('ball pit', () => {
  it('wades only inside it and below the surface', () => {
    expect(pitAt([pit], 4, -1.1, 4)).toBe(0);
    expect(pitAt([pit], 4, 0.3, 4)).toBe(-1);
    expect(pitAt([pit], 9, -1.1, 4)).toBe(-1);
    expect(pitAt([pit], 4, -4.2, 4)).toBe(-1); // the tunnel under it
    expect(pitAt(undefined, 4, -1, 4)).toBe(-1);
  });

  it('hides someone crouched deep in it from afar, never someone standing, on the ramp or close by', () => {
    expect(hiddenInPit([pit], 4, -1.1, 4, true, 20, 1.7, 4)).toBe(true);
    expect(hiddenInPit([pit], 4, -1.1, 4, false, 20, 1.7, 4)).toBe(false);
    expect(hiddenInPit([pit], 4, -0.4, 4, true, 20, 1.7, 4)).toBe(false);
    expect(hiddenInPit([pit], 4, -1.1, 4, true, 5, 0.5, 4)).toBe(false);
  });

  it('a shot gives you away for a moment', () => {
    expect(hiddenInPit([pit], 4, -1.1, 4, true, 20, 1.7, 4, 0.5)).toBe(false);
    expect(hiddenInPit([pit], 4, -1.1, 4, true, 20, 1.7, 4, BALL_PIT.seenAfterShot + 0.1)).toBe(true);
  });

  const run = (crouched: boolean, speed: number, seconds: number) => {
    const s = freshTrap();
    for (let t = 0; t < seconds; t += dt) if (stepTrapdoor(s, pit, 5.8, -1.1, 5.8, 0.4, true, crouched, speed, dt)) return t;
    return -1;
  };
  it('opens after crouching on it a moment, or standing still a little longer, never for someone walking', () => {
    expect(run(true, 0, 3)).toBeCloseTo(BALL_PIT.crouchTime, 1);
    expect(run(false, 0, 3)).toBeCloseTo(BALL_PIT.standTime, 1);
    expect(run(false, 2, 3)).toBe(-1);
  });
  it('does nothing beside the lid, and lets people through from below at any time', () => {
    const s = freshTrap();
    for (let i = 0; i < 200; i++) expect(stepTrapdoor(s, pit, 2, -1.1, 2, 0.4, true, true, 0, dt)).toBe(false);
    expect(stepTrapdoor(s, pit, 5.8, -2, 5.8, 0.4, false, false, 0, dt)).toBe(true);
    expect(stepTrapdoor(s, pit, 5.8, -1.05, 5.8, 0.4, true, false, 3, dt)).toBe(false);
  });
  it('the lid is drawn open only for a body in the hole', () => {
    expect(throughTrapdoor(pit, 5.8, -2, 5.8)).toBe(true);
    expect(throughTrapdoor(pit, 5.8, -4.2, 5.8)).toBe(false);
    expect(throughTrapdoor(pit, 5.8, -1.1, 5.8)).toBe(false);
  });
});
