import { describe, expect, it } from 'vitest';
import { MATCH } from '../../config/constants';
import { MAPS } from '../world/maps';
import type { SpawnPoint } from '../world/mapTypes';
import { BOT_NAMES, buildRoster, paintCounts, pickBotNames, pickSpawn, teamColor, teamSpawns } from './teams';

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('teams and names', () => {
  it('picks different names every time, however the dice fall', () => {
    for (const rand of [() => 0, () => 0.999, seq(0.3, 0.7, 0.1), Math.random]) {
      const names = pickBotNames(7, rand);
      expect(new Set(names).size).toBe(7);
      for (const n of names) expect(BOT_NAMES).toContain(n);
    }
    expect(() => pickBotNames(BOT_NAMES.length + 1)).toThrow();
  });

  it('builds N vs N with the player first on Pink and no repeated names', () => {
    for (const size of MATCH.teamSizes) {
      const r = buildRoster(size, { level: 'rookie', playerHits: 2, botHits: MATCH.hitsToOut });
      expect(r).toHaveLength(size * 2);
      expect(r[0]).toMatchObject({ index: 0, isPlayer: true, team: 'pink', hitsToOut: 2 });
      expect(r.filter((e) => e.team === 'pink')).toHaveLength(size);
      expect(r.filter((e) => e.team === 'teal')).toHaveLength(size);
      expect(r.filter((e) => e.isPlayer)).toHaveLength(1);
      expect(new Set(r.map((e) => e.name)).size).toBe(r.length);
      for (const e of r.slice(1)) expect(e.hitsToOut).toBe(MATCH.hitsToOut);
      r.forEach((e, i) => expect(e.index).toBe(i));
    }
  });

  it('gives the handicap to the player only (Dad mode 2, Kid mode 4)', () => {
    expect(buildRoster(4, { level: 'buddy', playerHits: 4, botHits: 3 }).map((e) => e.hitsToOut)).toEqual([4, 3, 3, 3, 3, 3, 3, 3]);
    expect(buildRoster(2, { level: 'buddy', playerHits: 2, botHits: 3 }).map((e) => e.hitsToOut)).toEqual([2, 3, 3, 3]);
  });

  it('has no friendly fire: only the other team’s paint counts', () => {
    expect(paintCounts('pink', 'teal')).toBe(true);
    expect(paintCounts('teal', 'pink')).toBe(true);
    expect(paintCounts('pink', 'pink')).toBe(false);
    expect(paintCounts('teal', 'teal')).toBe(false);
    expect(teamColor('pink')).toBe('#ff2d95');
    expect(teamColor('teal')).not.toBe(teamColor('pink'));
  });
});

describe('spawns', () => {
  it('puts Pink in the south meadow and Teal in the north on Mountain Pass', () => {
    const village = MAPS.find((m) => m.id === 'village')!;
    expect(teamSpawns(village, 'pink').every((s) => s.position[2] > 40)).toBe(true);
    expect(teamSpawns(village, 'teal').every((s) => s.position[2] < -40)).toBe(true);
  });

  it('falls back to the south half for Pink on a map without team spawns', () => {
    const map = { ...MAPS[0], spawnPoints: MAPS[0].spawnPoints.map(({ team: _t, ...s }) => s) };
    expect(teamSpawns(map, 'pink').every((s) => s.position[2] >= 0)).toBe(true);
    expect(teamSpawns(map, 'teal').every((s) => s.position[2] < 0)).toBe(true);
  });

  it('respawns at the spawn point farthest from everyone around it', () => {
    const spawns: SpawnPoint[] = [0, 4, 8].map((x, i) => ({ id: `s${i}`, position: [x, 0, 0], yaw: 0 }));
    expect(pickSpawn(spawns, []).id).toBe('s0');
    expect(pickSpawn(spawns, [{ x: 0, z: 0 }]).id).toBe('s2');
    expect(pickSpawn(spawns, [{ x: 0, z: 0 }, { x: 8, z: 0 }]).id).toBe('s1');
    // Far-away players do not matter: the first spawn stays the choice.
    expect(pickSpawn(spawns, [{ x: 100, z: 100 }]).id).toBe('s0');
  });
});
