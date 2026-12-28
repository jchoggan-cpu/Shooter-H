import { describe, expect, it } from 'vitest';
import { FFA, MATCH, TEAM_COLORS } from '../../config/constants';
import { MAPS } from '../world/maps';
import type { SpawnPoint } from '../world/mapTypes';
import { BOT_NAMES, buildFfaRoster, buildRoster, ffaColor, ffaColorName, paintColorOf, paintCounts, rivals, sideOf, pickBotNames, pickSpawn, teamColor, teamSpawns } from './teams';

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

describe('sides: who is against whom, and paint colours', () => {
  const team = buildRoster(2, { level: 'rookie', playerHits: 3, botHits: 3 }, () => 0.5);
  const ffa = buildFfaRoster(8, { level: 'rookie', playerHits: 3, botHits: 3 }, () => 0.5);

  it('builds a Free-for-All line-up of the player and bots, all different names', () => {
    expect(ffa).toHaveLength(8);
    expect(ffa[0]).toMatchObject({ index: 0, isPlayer: true });
    expect(ffa.slice(1).every((e) => !e.isPlayer)).toBe(true);
    expect(new Set(ffa.map((e) => e.name)).size).toBe(8);
  });

  it('in team modes, rivals are the other team; in Free-for-All, everyone else', () => {
    for (const mode of ['splat', 'flag'] as const) {
      expect(rivals(mode, team[0], team[1])).toBe(false);
      expect(rivals(mode, team[0], team[2])).toBe(true);
      expect(sideOf(mode, team[3])).toBe('teal');
    }
    for (const a of ffa) for (const b of ffa) expect(rivals('ffa', a, b)).toBe(a.index !== b.index);
    expect(new Set(ffa.map((e) => sideOf('ffa', e))).size).toBe(8);
    // Paint from your own side never counts.
    expect(paintCounts(sideOf('ffa', ffa[2]), sideOf('ffa', ffa[4]))).toBe(true);
    expect(paintCounts(sideOf('ffa', ffa[2]), sideOf('ffa', ffa[2]))).toBe(false);
    // The string-free rivals gives the same answer as comparing sides, in every mode.
    for (const mode of ['splat', 'flag', 'ffa'] as const)
      for (const list of [team, ffa]) for (const a of list) for (const b of list) expect(rivals(mode, a, b)).toBe(a.index !== b.index && paintCounts(sideOf(mode, a), sideOf(mode, b)));
  });

  it('gives every Free-for-All place its own colour (Pink and Teal first), the team colour otherwise', () => {
    expect(FFA.colors).toHaveLength(8);
    expect(new Set(FFA.colors.map((c) => c.toLowerCase())).size).toBe(8);
    expect(FFA.colors[0]).toBe(TEAM_COLORS.pink);
    expect(FFA.colors[1]).toBe(TEAM_COLORS.teal);
    expect(FFA.colorNames).toHaveLength(8);
    expect(ffa.map((e) => paintColorOf('ffa', e))).toEqual([...FFA.colors]);
    expect(paintColorOf('splat', team[2])).toBe(TEAM_COLORS.teal);
    expect(ffaColor(9)).toBe(FFA.colors[1]);
    expect(ffaColorName(2)).toBe('Yellow');
  });

  it('keeps the eight colours clearly apart, in hue or in lightness', () => {
    const hsl = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const l = (max + min) / 2;
      const d = max - min;
      let h = 0;
      if (d > 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      // Relative luminance, for the lightness difference.
      const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return { h: (h * 60 + 360) % 360, s: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), lum: 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) };
    };
    const cs = FFA.colors.map(hsl);
    for (let i = 0; i < cs.length; i++)
      for (let j = i + 1; j < cs.length; j++) {
        const dh = Math.min(Math.abs(cs[i].h - cs[j].h), 360 - Math.abs(cs[i].h - cs[j].h));
        const grey = cs[i].s < 0.3 || cs[j].s < 0.3;
        const dl = Math.abs(cs[i].lum - cs[j].lum);
        expect(grey || dh >= 25 || dl >= 0.15, `${FFA.colorNames[i]} / ${FFA.colorNames[j]}`).toBe(true);
      }
    // None pale or greyish: the bots' off-white shells (lookSpecs.ts) and light floors must not swallow a colour.
    for (let i = 0; i < cs.length; i++) {
      expect(cs[i].s, FFA.colorNames[i]).toBeGreaterThanOrEqual(0.5);
      expect(cs[i].lum, FFA.colorNames[i]).toBeLessThan(0.75);
      // Names in colour stay readable on the dark HUD cards and feed (#1b1030): contrast 3 or more.
      expect((cs[i].lum + 0.05) / (hsl('#1b1030').lum + 0.05), FFA.colorNames[i]).toBeGreaterThanOrEqual(3);
    }
  });

  it('respawns a Free-for-All player at the spot farthest from everyone (no 6 m cap)', () => {
    const spots: SpawnPoint[] = [0, 10, 30].map((x, i) => ({ id: `s${i}`, position: [x, 0, 0], yaw: 0 }));
    expect(pickSpawn(spots, [{ x: -20, z: 0 }]).id).toBe('s0');
    expect(pickSpawn(spots, [{ x: -20, z: 0 }], Infinity).id).toBe('s2');
  });
});
