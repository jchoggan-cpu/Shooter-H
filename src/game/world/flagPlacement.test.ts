import { describe, expect, it } from 'vitest';
import { CTF } from '../../config/constants';
import { buildNavGrid } from '../bots/navGrid';
import { boundary, boxAt, groundSlab } from './mapBuilders';
import { derivedFlagSpot, flagDropSpot, flagProblems, flagSpots, reachableFrom } from './flagPlacement';
import type { GameMap, Solid, Vec3 } from './mapTypes';
import { validateMap } from './mapValidation';

/** A 60 m yard with four pink spawns in the south and four teal ones in the north. */
const yard = (extra: Partial<GameMap> = {}, solids: Solid[] = []): GameMap => ({
  id: 'yard',
  name: 'Yard',
  description: '',
  size: 60,
  materials: { m: { color: '#fff' }, boundary: { color: '#000' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', 60, 'm'), ...boundary(60), ...solids],
  spawnPoints: [
    ...[-9, -3, 3, 9].map((x, i) => ({ id: `p${i}`, position: [x, 0, 24] as Vec3, yaw: 0, team: 'pink' as const })),
    ...[-9, -3, 3, 9].map((x, i) => ({ id: `t${i}`, position: [x, 0, -24] as Vec3, yaw: Math.PI, team: 'teal' as const })),
  ],
  ...extra,
});

describe('flag spots', () => {
  it('derives each team\'s spot from the centre of its spawns, a few metres towards the middle, clear of the spawns', () => {
    const map = yard();
    const nav = buildNavGrid(map);
    const pink = derivedFlagSpot(map, 'pink', nav);
    const teal = derivedFlagSpot(map, 'teal', nav);
    expect(Math.abs(pink[0])).toBeLessThanOrEqual(0.5);
    // 24 - deriveInward (18), then just far enough from the spawns at (±3, 24).
    expect(pink[2]).toBeLessThanOrEqual(24 - CTF.deriveInward + 0.01);
    expect(pink[2]).toBeGreaterThan(24 - CTF.deriveInward - 1.5);
    expect(Math.abs(teal[2] + pink[2])).toBeLessThanOrEqual(1);
    expect(pink[1]).toBeCloseTo(0, 3);
    for (const sp of map.spawnPoints) for (const f of [pink, teal]) expect(Math.hypot(sp.position[0] - f[0], sp.position[2] - f[2])).toBeGreaterThanOrEqual(CTF.fromSpawn);
    expect(flagProblems(map, { pink, teal }, nav)).toEqual([]);
  });

  it('on a small map moves in only as far as keeps the flags apart, going sideways instead', () => {
    // Spawns 30 m apart: at most (30 - 24) / 2 - 1 = 2 m in.
    const map = yard({
      spawnPoints: [
        ...[-6, 0, 6].map((x, i) => ({ id: `p${i}`, position: [x, 0, 15] as Vec3, yaw: 0, team: 'pink' as const })),
        ...[-6, 0, 6].map((x, i) => ({ id: `t${i}`, position: [x, 0, -15] as Vec3, yaw: Math.PI, team: 'teal' as const })),
      ],
    });
    const nav = buildNavGrid(map);
    const spots = { pink: derivedFlagSpot(map, 'pink', nav), teal: derivedFlagSpot(map, 'teal', nav) };
    expect(spots.pink[2]).toBeGreaterThanOrEqual(15 - 3 - 0.01);
    expect(flagProblems(map, spots, nav)).toEqual([]);
  });

  it('moves a derived spot off a crate standing on its target', () => {
    const map = yard({}, [boxAt('crate', 'structure', 'm', 0, 18, [2, 2, 2])]);
    const nav = buildNavGrid(map);
    const pink = derivedFlagSpot(map, 'pink', nav);
    expect(Math.max(Math.abs(pink[0]), Math.abs(pink[2] - 18))).toBeGreaterThan(1);
    expect(flagProblems(map, { pink, teal: derivedFlagSpot(map, 'teal', nav) }, nav)).toEqual([]);
  });

  it('uses the map\'s own spots when it gives them', () => {
    const map = yard({ flags: { pink: [5, 0, 18], teal: [-5, 0, -18] } });
    expect(flagSpots(map, buildNavGrid(map))).toEqual({ pink: [5, 0, 18], teal: [-5, 0, -18] });
    expect(validateMap(map)).toEqual([]);
  });

  it('validateMap catches given spots that are outside, in a wall, floating, too close or near a spawn', () => {
    const wall = boxAt('wall', 'structure', 'm', 10, 10, [2, 3, 2]);
    const check = (pink: Vec3, teal: Vec3 = [0, 0, -18]) => validateMap(yard({ flags: { pink, teal } }, [wall])).join('\n');
    expect(check([0, 0, 29.5])).toMatch(/pink flag is outside the playable area/);
    expect(check([10, 0, 10])).toMatch(/pink flag sits inside "wall"/);
    expect(check([0, 1, 18])).toMatch(/pink flag is not standing on a walkable surface/);
    expect(check([0, 0, 2])).toMatch(/the flags are 20.0 m apart, need at least 24/);
    expect(check([-3, 0, 20])).toMatch(new RegExp(`pink flag is within ${CTF.fromSpawn} m of spawn "p1"`));
    expect(check([0, 0, 18])).toBe('');
  });

  it('a spawn on another floor (CTF.otherFloor up or down) is not near the flag', () => {
    const base = yard();
    const upstairs = { id: 'up', position: [-3, CTF.otherFloor + 0.5, 20] as Vec3, yaw: 0, team: 'pink' as const };
    const map = { ...base, spawnPoints: [...base.spawnPoints, upstairs] };
    expect(flagProblems(map, { pink: [0, 0, 18], teal: [0, 0, -18] })).toEqual([]);
    const sameFloor = { ...base, spawnPoints: [...base.spawnPoints, { ...upstairs, position: [-3, CTF.otherFloor - 0.5, 20] as Vec3 }] };
    expect(flagProblems(sameFloor, { pink: [0, 0, 18], teal: [0, 0, -18] }).join('\n')).toMatch(/pink flag is within .* of spawn "up"/);
  });

  it('catches a spot one team cannot walk to', () => {
    // A wall right across the yard: teal cannot reach pink's half.
    const map = yard({ flags: { pink: [0, 0, 18], teal: [0, 0, -18] } }, [boxAt('split', 'structure', 'm', 0, 0, [60, 4, 1])]);
    const problems = validateMap(map).join('\n');
    expect(problems).toMatch(/pink flag cannot be walked to from teal's spawns/);
    expect(problems).toMatch(/teal flag cannot be walked to from pink's spawns/);
  });

  it('reachableFrom floods the grid from the seeds only', () => {
    const map = yard({}, [boxAt('split', 'structure', 'm', 0, 0, [60, 4, 1])]);
    const nav = buildNavGrid(map);
    const south = reachableFrom(nav, [[0, 0, 24]]);
    const count = south.reduce((a, b) => a + b, 0);
    expect(count).toBeGreaterThan(100);
    expect(count).toBeLessThan(nav.reachableCount);
  });
});

describe('where a dropped flag lands', () => {
  const map = yard({}, [boxAt('box', 'structure', 'm', 0, 0, [6, 2, 6])]);
  const nav = buildNavGrid(map);

  it('stays at the carrier\'s feet on open ground, at the floor\'s height', () => {
    const at = flagDropSpot(nav, 10.3, 0.4, 5.2)!;
    expect(at[0]).toBeCloseTo(10.3);
    expect(at[2]).toBeCloseTo(5.2);
    expect(at[1]).toBeCloseTo(0, 3);
  });

  it('moves onto the nearest walkable node from on top of a box', () => {
    const at = flagDropSpot(nav, 0, 2, 0)!;
    expect(Math.max(Math.abs(at[0]), Math.abs(at[2]))).toBeGreaterThan(3);
    expect(at[1]).toBeCloseTo(0, 3);
  });

  it('from a carrier on the edge of a box top, lands on the floor beside it, never inside the box', () => {
    // The box spans -3..3: a carrier at its very edge (2.9) is within dropKeep of a floor node outside it.
    for (const [x, z] of [
      [2.9, 0],
      [0, -2.9],
      [2.85, 2.85],
    ]) {
      const at = flagDropSpot(nav, x, 2, z, map)!;
      expect(at[1]).toBeCloseTo(0, 3);
      expect(Math.max(Math.abs(at[0]), Math.abs(at[2]))).toBeGreaterThan(3);
    }
  });

  it('beside a box on the floor it keeps the carrier\'s spot (the map agrees the floor is there)', () => {
    const at = flagDropSpot(nav, 3.9, 0, 0.4, map)!;
    expect(at).toEqual([3.9, expect.closeTo(0, 3), 0.4]);
  });

  it('comes back inside from outside the map', () => {
    const at = flagDropSpot(nav, 50, -20, 0)!;
    expect(Math.abs(at[0])).toBeLessThan(30);
    expect(at[1]).toBeCloseTo(0, 3);
  });

  it('gives up (null: the flag goes home) on nonsense or with no walkable node near', () => {
    expect(flagDropSpot(nav, NaN, 0, 0)).toBeNull();
    expect(flagDropSpot(nav, 500, 0, 500)).toBeNull();
    expect(CTF.dropRing).toBeGreaterThan(10);
  });
});
