import { describe, expect, it } from 'vitest';
import { boundary, boxAt, cylinderAt, groundSlab, ramp } from './mapBuilders';
import type { GameMap, Solid } from './mapTypes';
import { surfaceHeightAt } from './surface';

const mapWith = (...solids: Solid[]): GameMap => ({
  id: 't',
  name: 'T',
  description: '',
  size: 40,
  materials: { m: { color: '#fff' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', 40, 'm'), ...boundary(40), ...solids],
  spawnPoints: [],
});

describe('surfaceHeightAt', () => {
  it('finds the ground, and nothing outside it', () => {
    const m = mapWith();
    expect(surfaceHeightAt(m, 3, -7)).toBeCloseTo(0);
    expect(surfaceHeightAt(m, 500, 0)).toBeUndefined();
  });

  it('returns the top of the highest walkable solid, or the highest one under a ceiling', () => {
    const m = mapWith(boxAt('plat', 'ground', 'm', 0, 0, [4, 1, 4]), boxAt('roof', 'structure', 'm', 0, 0, [4, 0.2, 4], 3));
    expect(surfaceHeightAt(m, 1, 1)).toBeCloseTo(3.2);
    expect(surfaceHeightAt(m, 1, 1, 2)).toBeCloseTo(1);
    expect(surfaceHeightAt(m, 3, 3)).toBeCloseTo(0);
  });

  it('ignores decor, props, dynamic solids and boundary walls', () => {
    const m = mapWith(
      boxAt('sign', 'decor', 'm', 0, 0, [2, 5, 2]),
      boxAt('crate', 'prop', 'm', 5, 0, [1, 1, 1]),
      boxAt('falling', 'ground', 'm', 8, 0, [1, 1, 1], 2, { dynamic: true }),
    );
    expect(surfaceHeightAt(m, 0, 0)).toBeCloseTo(0);
    expect(surfaceHeightAt(m, 5, 0)).toBeCloseTo(0);
    expect(surfaceHeightAt(m, 8, 0)).toBeCloseTo(0);
    expect(surfaceHeightAt(m, 21, 0)).toBeCloseTo(0); // the slab under the 30 m east boundary wall
  });

  it('follows a rotated ramp exactly', () => {
    // Rises 2 m over 4 m along +x, starting at x = 0.
    const m = mapWith(ramp('r', 'm', 0, 0, 2, 4, 2, '+x'));
    expect(surfaceHeightAt(m, 1, 0)).toBeCloseTo(0.5, 2);
    expect(surfaceHeightAt(m, 3, 0)).toBeCloseTo(1.5, 2);
  });

  it('follows the round top of an upright cylinder only inside its radius', () => {
    const m = mapWith(cylinderAt('c', 'structure', 'm', 0, 0, 1, 2));
    expect(surfaceHeightAt(m, 0.5, 0.5)).toBeCloseTo(2);
    expect(surfaceHeightAt(m, 0.9, 0.9)).toBeCloseTo(0); // inside the bounding box, outside the circle
  });
});
