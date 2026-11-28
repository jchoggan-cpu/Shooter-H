import { describe, expect, it } from 'vitest';
import { validateMap } from '../mapValidation';
import { spotsNeeded } from '../pickupPlacement';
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
});
