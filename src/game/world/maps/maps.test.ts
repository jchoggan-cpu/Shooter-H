import { describe, expect, it } from 'vitest';
import { validateMap } from '../mapValidation';
import { spotsNeeded } from '../pickupPlacement';
import { derivedFlagSpot, flagProblems, flagSpots } from '../flagPlacement';
import { derivedFfaSpawns, ffaSpawnProblems, ffaSpots } from '../ffaSpawns';
import { FFA } from '../../../config/constants';
import { navOf } from '../pickupPlacement';
import { DEFAULT_MAP_ID, getMap, MAPS } from './index';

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

// Free-for-All spawn spots: every map's own spots pass ffaSpawnProblems (validateMap runs it too), and every map's
// derived spots pass the same rules, so a map works in Free-for-All with or without its own spots.
describe.each(MAPS.map((m) => [m.id, m] as const))('free-for-all spots on "%s"', (_id, map) => {
  it('has spots in use (its own or derived) that pass every free-for-all rule', () => {
    expect(ffaSpots(map).length).toBeGreaterThanOrEqual(FFA.minSpawns);
    expect(ffaSpawnProblems(map, ffaSpots(map))).toEqual([]);
  });

  it('derives spots from the nav grid that pass the same rules even without spot data', () => {
    const spots = derivedFfaSpawns(map, navOf(map));
    expect(spots.length).toBeGreaterThanOrEqual(FFA.minSpawns);
    expect(ffaSpawnProblems(map, spots)).toEqual([]);
  });
});
