import { describe, expect, it } from 'vitest';
import { worldAabb } from './mapGeometry';
import type { Rect } from './mapTypes';
import { insideRects, slabsAround, tunnelWalls } from './tunnels';

const area = (r: Rect) => (r[2] - r[0]) * (r[3] - r[1]);

describe('holes and tunnels', () => {
  it('cuts holes out of a slab: everything else is covered exactly once', () => {
    const holes: Rect[] = [[2, 2, 4, 5], [6, 4, 7, 9]];
    const slabs = slabsAround([0, 0, 10, 10], holes);
    expect(slabs.reduce((a, r) => a + area(r), 0)).toBeCloseTo(100 - 6 - 5);
    for (let x = 0.25; x < 10; x += 0.5) for (let z = 0.25; z < 10; z += 0.5) expect(slabs.filter((r) => insideRects([r], x, z)).length).toBe(insideRects(holes, x, z) ? 0 : 1);
    expect(slabsAround([0, 0, 10, 10], [])).toEqual([[0, 0, 10, 10]]);
  });

  it('walls in every edge of joined corridors, leaving the way between them open', () => {
    const rects: Rect[] = [[0, 0, 2, 10], [2, 8, 9, 10], [7, 10, 9, 15]];
    const walls = tunnelWalls('w', 'm', rects, -4, -1, 0.4).map(worldAabb);
    const walled = (x: number, z: number) => walls.some((b) => x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2]);
    for (let x = -0.15; x < 9.5; x += 0.1)
      for (let z = -0.15; z < 15.5; z += 0.1) {
        const inside = insideRects(rects, x, z, -1e-6);
        if (inside) expect(walled(x, z), `open at ${x}, ${z}`).toBe(false);
        // Within 0.2 m outside an edge (or diagonally past a corner) there is wall.
        else if (insideRects(rects, x, z, 0.19) && !insideRects(rects, x, z, 0.01)) expect(walled(x, z), `wall at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
      }
  });
});
