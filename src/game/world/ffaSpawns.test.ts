import { describe, expect, it } from 'vitest';
import { FFA } from '../../config/constants';
import { buildNavGrid } from '../bots/navGrid';
import { boundary, boxAt, groundSlab } from './mapBuilders';
import { derivedFfaSpawns, ffaSpawnProblems, ffaSpots, ffaStartSeed, ffaStartSpots } from './ffaSpawns';
import type { GameMap, Solid, SpawnPoint, Vec3 } from './mapTypes';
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

/** Nine spots on a 3 x 3 grid, 12 m apart, round the middle of the yard (away from both bases). */
const grid = (): SpawnPoint[] =>
  [-12, 0, 12].flatMap((x) => [-12, 0, 12].map((z) => ({ id: `f${x}_${z}`, position: [x, 0, z] as Vec3, yaw: 0 })));

const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

describe('Free-for-All spawn spots', () => {
  it('derives spots spread over the map that pass every rule', () => {
    const map = yard();
    const nav = buildNavGrid(map);
    const spots = derivedFfaSpawns(map, nav);
    expect(spots.length).toBeGreaterThanOrEqual(FFA.minSpawns);
    expect(spots.length).toBeLessThanOrEqual(FFA.deriveCount);
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) expect(flat(spots[i].position, spots[j].position)).toBeGreaterThanOrEqual(FFA.spawnApart);
    expect(ffaSpawnProblems(map, spots, nav)).toEqual([]);
    // Spread out: some in every quarter of the yard.
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) expect(spots.some((s) => s.position[0] * sx > 2 && s.position[2] * sz > 2)).toBe(true);
    // Each faces the middle of the map.
    for (const s of spots) {
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      expect(fx * -s.position[0] + fz * -s.position[2]).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps derived spots off solids, pickups, flag pads and bounce pads', () => {
    const map = yard(
      { pickups: [{ position: [0, 0, 0], }], flags: { pink: [0, 0, 18], teal: [0, 0, -18] }, bouncePads: [{ position: [15, 0, 0], radius: 1.2, launch: 4 }] },
      [boxAt('crate', 'structure', 'm', -15, 0, [6, 3, 6])],
    );
    const nav = buildNavGrid(map);
    const spots = derivedFfaSpawns(map, nav);
    expect(ffaSpawnProblems(map, spots, nav)).toEqual([]);
    for (const s of spots) {
      expect(flat(s.position, [0, 0, 0])).toBeGreaterThanOrEqual(FFA.fromPickup);
      expect(flat(s.position, [0, 0, 18])).toBeGreaterThanOrEqual(FFA.fromFlag);
      expect(flat(s.position, [15, 0, 0])).toBeGreaterThan(1.2);
      expect(Math.abs(s.position[0] + 15) < 3.6 && Math.abs(s.position[2]) < 3.6).toBe(false);
    }
  });

  it('uses the map\'s own spots when it has them, else the derived ones', () => {
    const own = grid();
    expect(ffaSpots(yard({ ffaSpawns: own }))).toBe(own);
    expect(ffaSpots(yard()).map((s) => s.id)[0]).toBe('ffa-1');
  });

  it('validateMap passes good given spots and catches every broken rule', () => {
    const wall = boxAt('wall', 'structure', 'm', 20, 20, [2, 3, 2]);
    const check = (spots: SpawnPoint[], extra: Partial<GameMap> = {}) => validateMap(yard({ ffaSpawns: spots, ...extra }, [wall])).join('\n');
    expect(check(grid())).toBe('');
    expect(check(grid().slice(0, 7))).toMatch(/at least 8 spawn spots, has 7/);
    const moved = (id: string, position: Vec3, more: Partial<SpawnPoint> = {}) => grid().map((s) => (s.id === id ? { ...s, position, ...more } : s));
    expect(check(moved('f0_0', [0, 0, 0], { team: 'pink' }))).toMatch(/"f0_0" must not have a team/);
    expect(check(moved('f0_0', [3, 0, 6]))).toMatch(/"f0_0" and "f0_12" are 6.7 m apart, need 8/);
    expect(check(moved('f12_12', [20, 0, 20]))).toMatch(/"f12_12" sits inside "wall"|"f12_12" is not on a spot the bots can reach/);
    expect(check(moved('f0_0', [0, 1, 0]))).toMatch(/"f0_0" is not standing on a walkable surface/);
    expect(check(moved('f0_0', [0, 0, 29.5]))).toMatch(/"f0_0" is outside the playable area/);
    expect(check(grid(), { pickups: [{ position: [1, 0, 1], }] })).toMatch(/"f0_0" is within 3 m of pickup\[0\]/);
    expect(check(grid(), { flags: { pink: [0, 0, 2], teal: [0, 0, -24 + 6.5] } })).toMatch(/"f0_0" is within 4 m of a flag pad/);
    expect(check(grid(), { bouncePads: [{ position: [12, 0, 1.5], radius: 1, launch: 4 }] })).toMatch(/"f12_0" is on or beside bounce pad 0/);
    const lift = { id: 'lift', kind: 'elevator' as const, x: 0, z: 0, size: [2, 2] as [number, number], stops: [0, 4], wait: 2, speed: 1, closed: [], materials: { floor: 'm', glass: 'm', frame: 'm' } };
    expect(ffaSpawnProblems(yard({ movers: [lift] }), grid()).join('\n')).toMatch(/"f0_0" is on or under an elevator/);
  });

  it('needs at least half the spots away from the team bases', () => {
    const map = yard();
    // Eight spots at the two bases, one in the middle: too few away from them.
    const atBases: SpawnPoint[] = [
      ...[-9, -3, 3, 9].map((x, i) => ({ id: `n${i}`, position: [x, 0, 24] as Vec3, yaw: 0 })),
      ...[-9, -3, 3, 9].map((x, i) => ({ id: `s${i}`, position: [x, 0, -24] as Vec3, yaw: 0 })),
      { id: 'mid', position: [0, 0, 0] as Vec3, yaw: 0 },
    ];
    expect(ffaSpawnProblems(map, atBases).join('\n')).toMatch(/only 1 of 9 free-for-all spawns are 10 m from the team bases/);
  });

  it('hands out start spots as far apart as it can, wrapping round with more places than spots', () => {
    const spots = grid();
    const four = ffaStartSpots(spots, 4);
    expect(new Set(four.map((s) => s.id)).size).toBe(4);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(flat(four[i].position, four[j].position)).toBeGreaterThanOrEqual(24);
    const many = ffaStartSpots(spots, 11);
    expect(many.length).toBe(11);
    expect(new Set(many.slice(0, 9).map((s) => s.id)).size).toBe(9);
    expect(ffaStartSpots([], 3)).toEqual([]);
  });

  it('starts place 0 on a spot picked by a seed that every device works out the same from the roster and round', () => {
    const spots = grid();
    const names = ['Jason', 'Camryn', 'Piper', 'Noodle'];
    // The same roster and round: the same seed and start spots (a guest works out its own start).
    expect(ffaStartSeed(names, 3)).toBe(ffaStartSeed([...names], 3));
    expect(ffaStartSpots(spots, 4, ffaStartSeed(names, 3)).map((s) => s.id)).toEqual(ffaStartSpots(spots, 4, ffaStartSeed(names, 3)).map((s) => s.id));
    // Another round or line-up moves it; over many rounds place 0 starts on every spot, not always the same one.
    expect(ffaStartSeed(names, 4)).not.toBe(ffaStartSeed(names, 3));
    expect(ffaStartSeed(['Camryn', 'Jason', 'Piper', 'Noodle'], 3)).not.toBe(ffaStartSeed(names, 3));
    const firsts = new Set<string>();
    for (let round = 0; round < 200; round++) firsts.add(ffaStartSpots(spots, 4, ffaStartSeed(names, round))[0].id);
    expect(firsts.size).toBe(spots.length);
    // Whatever the seed, nobody shares a start while there are spots enough.
    for (let seed = 0; seed < spots.length; seed++) expect(new Set(ffaStartSpots(spots, 6, seed).map((s) => s.id)).size).toBe(6);
  });
});
