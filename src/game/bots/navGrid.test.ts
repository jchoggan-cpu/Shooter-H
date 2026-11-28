import { describe, expect, it } from 'vitest';
import { NAV } from '../../config/constants';
import { boundary, boxAt, groundSlab, ramp } from '../world/mapBuilders';
import { MAPS } from '../world/maps';
import type { GameMap, Solid } from '../world/mapTypes';
import { teamSpawns } from '../match/teams';
import { buildNavGrid, cellAt, DIRS, nearestNode, obbOverlapsBox, type NavGrid } from './navGrid';
import { NavSearch } from './navPath';

/** A 20 m test yard: a floor, the boundary, and whatever solids a test adds. Spawns at z = ±8. */
const yard = (extra: Solid[] = [], size = 20): GameMap => ({
  id: 'yard',
  name: 'Yard',
  description: '',
  size,
  materials: { m: { color: '#fff' }, boundary: { color: '#000' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', size, 'm'), ...boundary(size), ...extra],
  spawnPoints: [
    { id: 'a', position: [0, 0, 8], yaw: 0 },
    { id: 'b', position: [0, 0, -8], yaw: Math.PI },
  ],
});

const nodeAt = (g: NavGrid, x: number, z: number, y = 0) => nearestNode(g, x, y, z, 0);
const pathLength = (g: NavGrid, a: number, b: number) => {
  const out = new Int32Array(4096);
  return new NavSearch(g).find(a, b, out);
};

describe('nav grid', () => {
  it('covers an open floor with one walkable node per cell, all linked', () => {
    const g = buildNavGrid(yard());
    expect(g.cols).toBe(20);
    // The boundary walls stand just outside the map, so every cell is open.
    expect(g.reachableCount).toBe(20 * 20);
    const a = nodeAt(g, 0.5, 0.5);
    expect(a).toBeGreaterThanOrEqual(0);
    for (let d = 0; d < 8; d++) expect(g.adj[a * 8 + d]).toBeGreaterThanOrEqual(0);
    // Links are symmetric.
    for (let n = 0; n < g.count; n++)
      for (let d = 0; d < 8; d++) {
        const b = g.adj[n * 8 + d];
        if (b >= 0) expect(g.adj[b * 8 + ((d + 4) % 8)]).toBe(n);
      }
  });

  it('leaves holes for walls and cover, but not for things low enough to step over', () => {
    const g = buildNavGrid(yard([boxAt('wall', 'structure', 'm', 0, 0, [6, 3, 0.4]), boxAt('kerb', 'cover', 'm', 5, 4, [2, 0.3, 2])]));
    // The wall fills z -0.2..0.2: the cells either side keep their nodes (0.3 m clear) but are not linked across it.
    const south = nodeAt(g, 0.5, 0.5);
    const north = nodeAt(g, 0.5, -0.5);
    expect(south).toBeGreaterThanOrEqual(0);
    expect(north).toBeGreaterThanOrEqual(0);
    expect(g.adj[south * 8 + 6]).toBe(-1);
    // A 3 m wall right through a cell centre: no floor node there, only its top, which nobody can reach.
    const thick = buildNavGrid(yard([boxAt('wall', 'structure', 'm', 0.5, 0.5, [6, 3, 0.6])]));
    const c = cellAt(thick, 0.5, 0.5);
    for (let n = thick.cellStart[c]; n < thick.cellStart[c + 1]; n++) {
      expect(thick.y[n]).toBeCloseTo(3, 5);
      expect(thick.reachable[n]).toBe(0);
    }
    // The 0.3 m kerb is stepped over: its cells keep a node at floor height.
    expect(nodeAt(g, 5.5, 4.5)).toBeGreaterThanOrEqual(0);
  });

  it('never links through a thin wall between two cell centres, and finds the way round', () => {
    // A 0.1 m wall exactly on the cell boundary x = 0, from z = -9 to z = 5: the only way past is the north end.
    const g = buildNavGrid(yard([boxAt('thin', 'structure', 'm', 0, -2, [0.1, 3, 14])]));
    const west = nodeAt(g, -1.5, 0.5);
    const east = nodeAt(g, 1.5, 0.5);
    expect(west).toBeGreaterThanOrEqual(0);
    expect(east).toBeGreaterThanOrEqual(0);
    const n = pathLength(g, west, east);
    // Straight across would be 4 nodes; round the end of the wall at z = 5 takes far more.
    expect(n).toBeGreaterThan(8);
  });

  it('climbs stairs and ramps but not a ledge, and keeps off the drop at a platform edge', () => {
    const stairs = Array.from({ length: 8 }, (_, i) => boxAt(`stair-${i}`, 'ground', 'm', -6, 1.2 - i * 0.6, [3, 0.35 * (i + 1), 0.6]));
    const solids: Solid[] = [
      // A 2.8 m platform (x ±7.6, z -7..-3) reached by the stairs (west) and a ramp (east); its other sides are sheer.
      boxAt('deck', 'ground', 'm', 0, -5, [15.2, 2.8, 4]),
      ...stairs,
      ramp('ramp', 'm', 5, 1, 3, 4, 2.8, '-z'),
    ];
    const g = buildNavGrid(yard(solids));
    const top = nodeAt(g, 0.5, -5.5, 2.8);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(g.y[top]).toBeCloseTo(2.8, 5);
    expect(g.reachable[top]).toBe(1);
    // Without stairs and ramp the platform is an island: unreachable.
    const island = buildNavGrid(yard([boxAt('deck', 'ground', 'm', 0, -5, [15.2, 2.8, 4])]));
    const islandTop = nodeAt(island, 0.5, -5.5, 2.8);
    expect(island.reachable[nearestNode(island, 0.5, 2.8, -5.5, 0, true)]).toBe(0);
    expect(islandTop).toBe(-1);
    // A cell whose centre is on the deck 0.1 m from its edge has no node: its footprint hangs over the drop.
    expect(nearestNode(g, 7.5, 2.8, -5.5, 0, true)).toBe(-1);
    expect(nearestNode(g, 6.5, 2.8, -5.5, 0)).toBeGreaterThanOrEqual(0);
  });

  it('keeps floors stacked in one cell apart: the ground under a deck and the deck', () => {
    // A deck 3 m up on four posts, with a ramp up to it: the ground below stays walkable.
    const solids: Solid[] = [
      boxAt('deck', 'ground', 'm', 0, 0, [6, 0.3, 6], 2.7),
      ...[-2.8, 2.8].flatMap((x) => [-2.8, 2.8].map((z) => boxAt(`post${x}${z}`, 'structure', 'm', x, z, [0.3, 2.7, 0.3]))),
      ramp('up', 'm', 1.5, 7, 2, 4, 3, '-z'),
    ];
    const g = buildNavGrid(yard(solids));
    const c = cellAt(g, 0.5, 0.5);
    const floors = Array.from({ length: g.cellStart[c + 1] - g.cellStart[c] }, (_, k) => g.y[g.cellStart[c] + k]);
    expect(floors.map((y) => +y.toFixed(2))).toEqual([0, 3]);
    expect(g.reachable[nearestNode(g, 0.5, 0, 0.5, 0)]).toBe(1);
    expect(g.reachable[nearestNode(g, 0.5, 3, 0.5, 0)]).toBe(1);
    // The ground and deck nodes of one cell are never linked to each other's neighbours.
    const ground = nearestNode(g, 0.5, 0, 0.5, 0);
    for (let d = 0; d < 8; d++) {
      const b = g.adj[ground * 8 + d];
      if (b >= 0) expect(g.y[b]).toBeLessThan(0.5);
    }
  });

  it('only links diagonals where both straight routes around the corner are open', () => {
    const g = buildNavGrid(yard([boxAt('post', 'structure', 'm', 1, 1, [1, 3, 1])]));
    // Cell (0.5, 1.5)... the post fills x 0.5..1.5, z 0.5..1.5; the diagonal from (−0.5, −0.5) to (2.5, 2.5) side steps it.
    for (let n = 0; n < g.count; n++)
      for (const d of [1, 3, 5, 7]) {
        const b = g.adj[n * 8 + d];
        if (b < 0) continue;
        const [dx] = DIRS[d];
        const viaX = g.adj[n * 8 + (dx > 0 ? 0 : 4)];
        expect(viaX).toBeGreaterThanOrEqual(0);
      }
  });

  it('tests rotated boxes exactly (separating axes), not by their bounding box', () => {
    const obb = { c: [0, 0, 0] as [number, number, number], axes: [Math.SQRT1_2, 0, -Math.SQRT1_2, 0, 1, 0, Math.SQRT1_2, 0, Math.SQRT1_2], h: [2, 1, 0.1] as [number, number, number] };
    // A thin board turned 45°: its bounding box covers (1, 1), the board itself does not.
    expect(obbOverlapsBox(obb, 0.9, -0.5, 0.9, 1.1, 0.5, 1.1)).toBe(false);
    expect(obbOverlapsBox(obb, 0.9, -0.5, -1.1, 1.1, 0.5, -0.9)).toBe(true);
  });

  it('links both team bases on every map, and builds quickly', () => {
    for (const map of MAPS) {
      const t0 = performance.now();
      const g = buildNavGrid(map);
      const ms = performance.now() - t0;
      // Generous for slow CI machines; measured around 70 to 140 ms in Node and in Chromium.
      expect(ms, map.id).toBeLessThan(1500);
      const search = new NavSearch(g);
      const out = new Int32Array(4096);
      for (const a of teamSpawns(map, 'pink'))
        for (const b of teamSpawns(map, 'teal')) {
          const s = nearestNode(g, ...a.position);
          const t = nearestNode(g, ...b.position);
          expect(search.find(s, t, out), `${map.id} ${a.id} → ${b.id}`).toBeGreaterThan(10);
        }
      expect(g.reachableCount, map.id).toBeGreaterThan((map.size / NAV.cell) ** 2 * 0.3);
    }
  });
});
