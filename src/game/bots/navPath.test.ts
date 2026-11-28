import { describe, expect, it } from 'vitest';
import { boundary, boxAt, groundSlab } from '../world/mapBuilders';
import type { GameMap, Solid } from '../world/mapTypes';
import { buildNavGrid, nearestNode } from './navGrid';
import { clearLine, NavSearch, smoothPath } from './navPath';

const yard = (extra: Solid[] = []): GameMap => ({
  id: 'yard',
  name: 'Yard',
  description: '',
  size: 30,
  materials: { m: { color: '#fff' }, boundary: { color: '#000' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', 30, 'm'), ...boundary(30), ...extra],
  spawnPoints: [
    { id: 'a', position: [0, 0, 12], yaw: 0 },
    { id: 'b', position: [0, 0, -12], yaw: Math.PI },
  ],
});

describe('A* and path smoothing', () => {
  it('finds the straight route on open ground and smooths it to a single waypoint', () => {
    const g = buildNavGrid(yard());
    const s = new NavSearch(g);
    const out = new Int32Array(1024);
    const a = nearestNode(g, -10.5, 0, 10.5);
    const b = nearestNode(g, 10.5, 0, -9.5);
    const n = s.find(a, b, out);
    // Octile: 20 diagonal-ish steps → 21 or 22 nodes.
    expect(n).toBeGreaterThanOrEqual(21);
    expect(n).toBeLessThanOrEqual(22);
    expect(out[0]).toBe(a);
    expect(out[n - 1]).toBe(b);
    const wp = new Float32Array(3 * 64);
    const k = smoothPath(g, out, n, wp, 64);
    expect(k).toBe(1);
    expect([wp[0], wp[2]]).toEqual([10.5, -9.5]);
  });

  it('goes round a wall through its gap, every step following a grid link', () => {
    // A wall across the yard (z = 0) with a 2 m gap at x = 8..10.
    const g = buildNavGrid(yard([boxAt('w1', 'structure', 'm', -3.5, 0, [23, 3, 0.4]), boxAt('w2', 'structure', 'm', 12.5, 0, [5, 3, 0.4])]));
    const s = new NavSearch(g);
    const out = new Int32Array(1024);
    const a = nearestNode(g, -8.5, 0, 6.5);
    const b = nearestNode(g, -8.5, 0, -6.5);
    const n = s.find(a, b, out);
    expect(n).toBeGreaterThan(30);
    for (let i = 1; i < n; i++) {
      const linked = Array.from({ length: 8 }, (_, d) => g.adj[out[i - 1] * 8 + d]).includes(out[i]);
      expect(linked).toBe(true);
    }
    // The path squeezes through the gap.
    const throughGap = Array.from(out.subarray(0, n)).some((v) => Math.abs(g.z[v]) < 0.6 && g.x[v] > 8 && g.x[v] < 10);
    expect(throughGap).toBe(true);
    // Smoothed: a handful of waypoints, each leg a clear straight line.
    const wp = new Float32Array(3 * 64);
    const k = smoothPath(g, out, n, wp, 64);
    expect(k).toBeGreaterThanOrEqual(2);
    expect(k).toBeLessThan(8);
    expect(clearLine(g, a, b)).toBe(false);
  });

  it('reports no path to an enclosed pocket, and stops at the expansion limit', () => {
    const box: Solid[] = [
      boxAt('n', 'structure', 'm', 8, 4, [6, 3, 0.4]),
      boxAt('s', 'structure', 'm', 8, 10, [6, 3, 0.4]),
      boxAt('e', 'structure', 'm', 11, 7, [0.4, 3, 6]),
      boxAt('w', 'structure', 'm', 5, 7, [0.4, 3, 6]),
    ];
    const g = buildNavGrid(yard(box), [[0, 0, 12], [8, 0, 7]]);
    const s = new NavSearch(g);
    const out = new Int32Array(1024);
    const inside = nearestNode(g, 8.5, 0, 7.5);
    const outside = nearestNode(g, 0.5, 0, 0.5);
    expect(inside).toBeGreaterThanOrEqual(0);
    expect(s.find(outside, inside, out)).toBe(0);
    const far = nearestNode(g, -12.5, 0, -12.5);
    expect(s.find(outside, far, out, 5)).toBe(0);
    expect(s.find(outside, far, out)).toBeGreaterThan(0);
  });
});
