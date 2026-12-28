import { describe, expect, it } from 'vitest';
import { validateMap } from '../mapValidation';
import { spotsNeeded } from '../pickupPlacement';
import { derivedFlagSpot, flagProblems, flagSpots } from '../flagPlacement';
import { navOf } from '../pickupPlacement';
import { DEFAULT_MAP_ID, getMap, MAPS } from './index';
import { buildNavGrid, nearestNode } from '../../bots/navGrid';
import { worldAabb } from '../mapGeometry';
import { hasCollider, type Vec3 } from '../mapTypes';
import { overMover } from '../movers';
import { surfaceHeightAt } from '../surface';

describe('map registry', () => {
  it('has unique map ids', () => {
    const ids = MAPS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('falls back to the default map for an unknown id', () => {
    expect(getMap('no-such-map').id).toBe(DEFAULT_MAP_ID);
  });
});

// The same checks run against every map, so a new map is covered the moment it is registered.
describe.each(MAPS.map((m) => [m.id, m] as const))('map "%s"', (_id, map) => {
  it('passes every structural check', () => {
    expect(validateMap(map)).toEqual([]);
  });

  it('has pickup spots for the arena\'s gear (Step 2.6), checked by validateMap', () => {
    expect(map.pickups?.length ?? 0).toBeGreaterThanOrEqual(spotsNeeded());
  });

  it('has Capture the Flag spots (its own or derived from the team spawns) that pass the flag checks', () => {
    expect(flagProblems(map, flagSpots(map))).toEqual([]);
  });

  it('derives flag spots the bots can reach inside the map even without flag data', () => {
    const nav = navOf(map);
    const derived = { pink: derivedFlagSpot(map, 'pink', nav), teal: derivedFlagSpot(map, 'teal', nav) };
    // Explicit spots exist for maps where a derived one looks poor (downtown); the derived ones pass every check too.
    expect(flagProblems(map, derived, nav)).toEqual([]);
  });
});

// Free-for-all spots: the rules the free-for-all mode's validator (ffaSpawnProblems) applies, until it lands here.
describe.each(MAPS.filter((m) => m.ffaSpawns).map((m) => [m.id, m] as const))('free-for-all spots on "%s"', (_id, map) => {
  const spots = map.ffaSpawns!;
  const nav = buildNavGrid(map);
  const solids = map.solids.filter((s) => hasCollider(s) && s.role !== 'boundary').map((s) => ({ id: s.id, b: worldAabb(s) }));
  const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

  it('has at least 8, no team, each 8 m or more from the others', () => {
    expect(spots.length).toBeGreaterThanOrEqual(8);
    for (const s of spots) expect(s.team, s.id).toBeUndefined();
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) expect(flat(spots[i].position, spots[j].position), `${spots[i].id}-${spots[j].id}`).toBeGreaterThanOrEqual(8);
  });

  it('stands each on reachable walkable ground, clear of solids, pickups, flags and elevators', () => {
    for (const { id, position: p } of spots) {
      const [x, y, z] = p;
      expect(Math.abs(surfaceHeightAt(map, x, z, y + 0.05)! - y), id).toBeLessThan(0.05);
      const n = nearestNode(nav, x, y, z, 1);
      expect(n >= 0 && nav.reachable[n] === 1 && Math.abs(nav.y[n] - y) < 0.5, id).toBe(true);
      const w = 0.6;
      const inside = solids.filter(({ b }) => x - w < b.max[0] && x + w > b.min[0] && y + 0.05 < b.max[1] && y + 2 > b.min[1] && z - w < b.max[2] && z + w > b.min[2]);
      expect(inside.map((s) => s.id), id).toEqual([]);
      for (const pk of map.pickups ?? []) if (Math.abs(pk.position[1] - y) < 2) expect(flat(pk.position, p), id).toBeGreaterThanOrEqual(3);
      for (const f of Object.values(map.flags ?? {})) if (Math.abs(f[1] - y) < 2) expect(flat(f, p), id).toBeGreaterThanOrEqual(4);
      expect(overMover(map, x, z, 0.5), id).toBe(false);
    }
  });

  it('spreads them over the map, not just the two team bases', () => {
    const away = spots.filter((s) => map.spawnPoints.every((t) => flat(t.position, s.position) > 10));
    expect(away.length).toBeGreaterThanOrEqual(spots.length / 2);
  });
});
