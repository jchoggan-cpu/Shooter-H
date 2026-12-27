import { describe, expect, it } from 'vitest';
import { BOUNCE_PADS, MOVE, NET, PHYSICS } from '../../config/constants';
import { bouncePadProblems, bouncePadUnder, padBounce, padLaunchSpeed } from './bouncePadRules';
import { boundary, boxAt, groundSlab, ramp } from './mapBuilders';
import type { BouncePadDef, GameMap } from './mapTypes';
import { validateMap } from './mapValidation';
import { MAPS } from './maps';

const pad = (x: number, z: number, extra: Partial<BouncePadDef> = {}): BouncePadDef => ({ position: [x, 0, z], radius: 1, launch: 4, ...extra });

const baseMap = (extra: Partial<GameMap> = {}): GameMap => ({
  id: 't',
  name: 'T',
  description: '',
  size: 20,
  materials: { m: { color: '#fff' }, boundary: { color: '#000' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', 20, 'm'), ...boundary(20)],
  spawnPoints: [
    { id: 'a', position: [0, 0, 5], yaw: 0 },
    { id: 'b', position: [0, 0, -5], yaw: 0 },
  ],
  ...extra,
});

describe('bouncePadUnder', () => {
  const pads = [pad(0, 0), pad(5, 0, { radius: 2, position: [5, 1, 0] })];

  it('finds the pad under falling or standing feet', () => {
    expect(bouncePadUnder(pads, 0.5, 0.2, 0.5, -3)).toBe(0);
    expect(bouncePadUnder(pads, 0, 0, 0, 0)).toBe(0);
    expect(bouncePadUnder(pads, 6.5, 1.1, 0, -1)).toBe(1);
  });

  it('ignores feet rising, outside the radius, too high, too low or held down', () => {
    expect(bouncePadUnder(pads, 0, 0.1, 0, 2)).toBe(-1);
    expect(bouncePadUnder(pads, 1.2, 0, 0, -1)).toBe(-1);
    expect(bouncePadUnder(pads, 0, BOUNCE_PADS.above + 0.05, 0, -1)).toBe(-1);
    expect(bouncePadUnder(pads, 0, -BOUNCE_PADS.below - 0.05, 0, -1)).toBe(-1);
    expect(bouncePadUnder(pads, 0, 0, 0, -1, true)).toBe(-1);
    expect(bouncePadUnder(undefined, 0, 0, 0, -1)).toBe(-1);
    expect(bouncePadUnder([], 0, 0, 0, -1)).toBe(-1);
  });
});

describe('padLaunchSpeed', () => {
  it('peaks at the launch height in the continuous arc', () => {
    const g = PHYSICS.gravity[1];
    const v = padLaunchSpeed(5, g);
    expect((v * v) / (2 * -g)).toBeCloseTo(5, 6);
    expect(padLaunchSpeed(0, g)).toBe(0);
    expect(padLaunchSpeed(-2, g)).toBe(0);
  });

  it('peaks at the launch height when stepped like the player (fixed steps, move then fall)', () => {
    const g = PHYSICS.gravity[1];
    const dt = PHYSICS.timeStep;
    for (const launch of [2, 4.5, 8]) {
      let vy = padLaunchSpeed(launch, g, dt);
      let y = 0;
      let peak = 0;
      for (let i = 0; i < 2000 && (vy > 0 || i === 0); i++) {
        y += vy * dt;
        peak = Math.max(peak, y);
        vy += g * dt;
      }
      expect(Math.abs(peak - launch)).toBeLessThan(0.05);
    }
  });

  it('keeps the strongest map pad, with a full sprint across, under the host pose speed limit', () => {
    expect(Math.hypot(padLaunchSpeed(BOUNCE_PADS.maxLaunch), MOVE.sprintSpeed)).toBeLessThan(NET.maxSpeed);
  });
});

describe('padBounce', () => {
  const pads = [pad(0, 0, { launch: 6.5 })];
  const dt = PHYSICS.timeStep;

  it('throws to the pad height with the full gravity, whatever gravity the player feels (Super Jump hover)', () => {
    const vy = padBounce(pads, 0, 0, 0, -2, false, dt)!;
    expect(vy).toBeCloseTo(padLaunchSpeed(6.5, PHYSICS.gravity[1], dt), 9);
    // A quarter-gravity launch (the old bug) would reach only about a quarter of the height under full gravity.
    expect(vy).toBeGreaterThan(padLaunchSpeed(6.5, PHYSICS.gravity[1] * 0.25, dt) * 1.9);
    let y = 0;
    let v = vy;
    let peak = 0;
    for (let i = 0; i < 2000 && (v > 0 || i === 0); i++) {
      y += v * dt;
      peak = Math.max(peak, y);
      v += PHYSICS.gravity[1] * dt;
    }
    expect(Math.abs(peak - 6.5)).toBeLessThan(0.05);
  });

  it('returns null off the pad, rising, or held down', () => {
    expect(padBounce(pads, 3, 0, 0, -1, false, dt)).toBeNull();
    expect(padBounce(pads, 0, 0, 0, 2, false, dt)).toBeNull();
    expect(padBounce(pads, 0, 0, 0, -1, true, dt)).toBeNull();
    expect(padBounce(undefined, 0, 0, 0, -1, false, dt)).toBeNull();
  });
});

describe('bouncePadProblems', () => {
  it('accepts a sane pad on the ground and a map with none', () => {
    expect(bouncePadProblems(baseMap())).toEqual([]);
    expect(validateMap(baseMap({ bouncePads: [pad(3, 0)] }))).toEqual([]);
  });

  it('rejects bad numbers, sizes and launches', () => {
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0, { launch: NaN })] })).join()).toMatch(/non-finite/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0, { radius: 0.2 })] })).join()).toMatch(/radius must be/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0, { launch: 30 })] })).join()).toMatch(/launch must be/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0, { launch: 0.5 })] })).join()).toMatch(/launch must be/);
  });

  it('rejects a pad outside the map, floating, overhanging an edge, sloped, with a solid through it or under a roof', () => {
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(9.2, 0)] })).join()).toMatch(/outside the playable area/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0, { position: [3, 1, 0] })] })).join()).toMatch(/not set into flat walkable ground/);
    const m = baseMap({ bouncePads: [pad(3, 0)] });
    // On top of a platform is fine; hanging half off its edge is not.
    const deck = boxAt('deck', 'structure', 'm', 3, 0, [3, 1, 3]);
    expect(bouncePadProblems({ ...m, solids: [...m.solids, deck], bouncePads: [pad(3, 0, { position: [3, 1, 0] })] })).toEqual([]);
    expect(bouncePadProblems({ ...m, solids: [...m.solids, deck], bouncePads: [pad(4.2, 0, { position: [4.2, 1, 0] })] }).join()).toMatch(/not set into flat walkable ground/);
    // On a ramp.
    const slope = ramp('slope', 'm', 0, 4, 4, 6, 1.5, '-z');
    expect(bouncePadProblems({ ...m, solids: [...m.solids, slope], bouncePads: [pad(0, 1, { position: [0, 0.75, 1] })] }).join()).toMatch(/not set into flat walkable ground/);
    // A post through the rim (not the middle) and a roof high over the edge both count.
    const post = boxAt('post', 'prop', 'm', 3.8, 0, [0.2, 2, 0.2]);
    expect(bouncePadProblems({ ...m, solids: [...m.solids, post] }).join()).toMatch(/has "post" in it or over it/);
    const roof = boxAt('roof', 'structure', 'm', 4.5, 0, [1.4, 0.3, 3], 5.5);
    expect(bouncePadProblems({ ...m, solids: [...m.solids, roof] }).join()).toMatch(/has "roof" in it or over it/);
    // Above launch + the tallest body is fine.
    const sky = boxAt('sky', 'structure', 'm', 3, 0, [3, 0.3, 3], 4 + BOUNCE_PADS.bodyHeight + 0.1);
    expect(bouncePadProblems({ ...m, solids: [...m.solids, sky] })).toEqual([]);
  });

  it('rejects pads too close to each other, a spawn, a pickup, a flag, a target or an elevator', () => {
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0), pad(5.5, 0)] })).join()).toMatch(/too close to bouncePads\[1\]/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(0, 3.5)] })).join()).toMatch(/too close to spawn "a"/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0)], pickups: [{ position: [3.5, 0, 1.5] }] })).join()).toMatch(/too close to pickup\[0\]/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0)], flags: { pink: [4, 0, 1], teal: [-4, 0, -1] } })).join()).toMatch(/too close to the pink flag/);
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0)], targets: [{ kind: 'balloon', position: [3, 3, 0] }] })).join()).toMatch(/too close to target\[0\]/);
    const lift = { id: 'lift', kind: 'elevator' as const, x: 5.5, z: 0, size: [1.5, 1.5] as [number, number], stops: [0, 4], wait: 2, speed: 1, closed: [], materials: { floor: 'm', glass: 'm', frame: 'm' } };
    expect(bouncePadProblems(baseMap({ bouncePads: [pad(3, 0)], movers: [lift] })).join()).toMatch(/too close to mover "lift"/);
  });

  it('every registered map with pads passes', () => {
    for (const m of MAPS) expect(bouncePadProblems(m), m.id).toEqual([]);
  });
});
