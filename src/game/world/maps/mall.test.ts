import { describe, expect, it } from 'vitest';
import { buildNavGrid, nearestNode } from '../../bots/navGrid';
import { NavSearch } from '../../bots/navPath';
import { moverShaft } from '../movers';
import { mallMap } from './mall';

/** Starlight Mall's three floors must all be reachable by the bots, from both bases, by escalator and by store ramp. */
describe('Starlight Mall nav grid', () => {
  const g = buildNavGrid(mallMap);
  const search = new NavSearch(g);
  const out = new Int32Array(g.count);
  const node = (x: number, y: number, z: number) => {
    const n = nearestNode(g, x, y, z, 2);
    expect(n, `a reachable node near (${x}, ${y}, ${z})`).toBeGreaterThanOrEqual(0);
    expect(Math.abs(g.y[n] - y), `the node near (${x}, ${y}, ${z}) is on that floor`).toBeLessThan(0.3);
    return n;
  };
  const steps = (a: number, b: number) => search.find(a, b, out, 200000);

  it('has plenty of walkable floor on every level', () => {
    const perFloor = [0, 5, 10].map((y) => {
      let n = 0;
      for (let i = 0; i < g.count; i++) if (g.reachable[i] && Math.abs(g.y[i] - y) < 0.05) n++;
      return n;
    });
    // Each floor has well over a thousand square metres the bots can walk.
    for (const n of perFloor) expect(n).toBeGreaterThan(1200);
  });

  it('reaches every floor, both stores and both flags from each base', () => {
    for (const team of ['pink', 'teal'] as const) {
      const sp = mallMap.spawnPoints.find((s) => s.team === team)!;
      const start = node(...sp.position);
      const goals: [number, number, number][] = [
        [-15, 5, -9.5],
        [15, 5, -9.5],
        [0, 5, 3], // floor 2's bridge
        [-8, 10, 0], // a floor 3 bridge
        [8, 10, 0],
        [-24, 10, -17], // the arcade
        [24, 10, -17],
        [-35, 10, 5], // both stores' top floors
        [35, 10, 5],
        mallMap.flagSpots!.pink,
        mallMap.flagSpots!.teal,
        [0, 0, 20.6], // the staff hallway
      ];
      for (const goal of goals) expect(steps(start, node(...goal)), `${team} base to (${goal})`).toBeGreaterThan(0);
    }
  });

  it('links the floors by the escalators and by each store\'s own ramps (short paths, not detours)', () => {
    for (const s of [-1, 1]) {
      // Escalator 1 -> 2: from its foot by the store to the landing by the atrium.
      expect(steps(node(s * 29.3, 0, -3.5), node(s * 19.5, 5, -3.5))).toBeLessThan(16);
      // Escalator 2 -> 3: from its foot by the atrium to the top by the store.
      expect(steps(node(s * 19.5, 5, 3.5), node(s * 29.3, 10, 3.5))).toBeLessThan(16);
      // Store ramps: floor 1 -> 2 along the outer wall, then 2 -> 3.
      expect(steps(node(s * 38.5, 0, -11.5), node(s * 38.5, 5, -20.5))).toBeLessThan(16);
      expect(steps(node(s * 36.5, 5, -20.5), node(s * 36.5, 10, -11.5))).toBeLessThan(16);
    }
  });

  it('never routes bots into the elevator shaft', () => {
    const shaft = moverShaft(mallMap.movers![0]);
    for (let i = 0; i < g.count; i++) {
      const inside = g.x[i] > shaft.min[0] - 0.3 && g.x[i] < shaft.max[0] + 0.3 && g.z[i] > shaft.min[2] - 0.3 && g.z[i] < shaft.max[2] + 0.3;
      expect(inside, `node ${i} at (${g.x[i]}, ${g.y[i]}, ${g.z[i]})`).toBe(false);
    }
  });

  it('is mirrored: every reachable node has a reachable twin on the other side', () => {
    let missing = 0;
    for (let i = 0; i < g.count; i++) {
      if (!g.reachable[i]) continue;
      const twin = nearestNode(g, -g.x[i], g.y[i], g.z[i], 0);
      if (twin < 0 || Math.abs(g.x[twin] + g.x[i]) > 0.01 || Math.abs(g.y[twin] - g.y[i]) > 0.05) missing++;
    }
    // A handful may differ where different shop interiors face each other across the mall.
    expect(missing / g.reachableCount).toBeLessThan(0.08);
  });
});
