import { describe, expect, it } from 'vitest';
import { buildNavGrid, nearestNode } from '../../bots/navGrid';
import { NavSearch } from '../../bots/navPath';
import { worldAabb } from '../mapGeometry';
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
        mallMap.flags!.pink,
        mallMap.flags!.teal,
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

  it('never routes bots into an elevator shaft', () => {
    expect(mallMap.movers).toHaveLength(2);
    for (const m of mallMap.movers!) {
      const shaft = moverShaft(m);
      for (let i = 0; i < g.count; i++) {
        const inside = g.x[i] > shaft.min[0] - 0.3 && g.x[i] < shaft.max[0] + 0.3 && g.z[i] > shaft.min[2] - 0.3 && g.z[i] < shaft.max[2] + 0.3;
        expect(inside, `node ${i} at (${g.x[i]}, ${g.y[i]}, ${g.z[i]})`).toBe(false);
      }
    }
  });

  it('keeps the elevators off the bridges: each shaft stands in the open atrium between floor 2 and floor 3 bridges', () => {
    for (const m of mallMap.movers!) {
      const s = moverShaft(m);
      // Floor 2's bridge spans x -4..4, floor 3's bridges |x| 6.5..9.5.
      expect(Math.min(Math.abs(s.min[0]), Math.abs(s.max[0]))).toBeGreaterThan(4);
      expect(Math.max(Math.abs(s.min[0]), Math.abs(s.max[0]))).toBeLessThan(6.5);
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

/** The furniture is placed, never thinned out to make room: nothing sits on a pickup spot and nothing floats. */
describe('Starlight Mall furniture', () => {
  const boxes = mallMap.solids.filter((s) => s.role !== 'boundary').map((s) => ({ s, b: worldAabb(s) }));

  it('stays within its own solid budget (1400 of the 1500 every map may use)', () => {
    expect(mallMap.solids.length).toBeLessThanOrEqual(1400);
  });

  it('leaves room round every pickup spot (1 m each way, up to 2 m over its floor)', () => {
    for (const p of mallMap.pickups ?? []) {
      const [x, y, z] = p.position;
      const hits = boxes.filter(({ b }) => b.min[0] < x + 1 && b.max[0] > x - 1 && b.min[2] < z + 1 && b.max[2] > z - 1 && b.min[1] < y + 2 && b.max[1] > y + 0.05);
      expect(hits.map((h) => h.s.id), `pickup at (${p.position})`).toEqual([]);
    }
  });

  it('has nothing floating: every piece stands on a floor or touches another piece', () => {
    const t = 0.031;
    const touch = (a: (typeof boxes)[0]['b'], c: (typeof boxes)[0]['b']) => [0, 1, 2].every((k) => a.min[k] <= c.max[k] + t && a.max[k] >= c.min[k] - t);
    const floating = boxes
      .filter(({ b }) => ![0, 5, 10].some((f) => b.min[1] <= f + t && b.min[1] >= f - 1))
      .filter((x) => !boxes.some((o) => o !== x && touch(x.b, o.b)))
      .map((x) => x.s.id);
    expect(floating).toEqual([]);
  });

  it('names each shop from the SHOPS table: a rename changes its ids and its sign', () => {
    expect(mallMap.solids.some((s) => s.id === 'f2North-toy-store-sign')).toBe(true);
    // "Toy Store" has 8 letters: 8 glowing letter blocks on its sign.
    expect(mallMap.solids.filter((s) => s.id.startsWith('f2North-toy-store-sign-l')).length).toBe(8);
  });
});
