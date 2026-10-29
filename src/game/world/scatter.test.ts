import { describe, expect, it } from 'vitest';
import { boundary, boxAt, groundSlab } from './mapBuilders';
import { modelInfo } from './mapGeometry';
import type { GameMap, ScatterDef, Solid } from './mapTypes';
import { cellReach, chunkInstances, scatterBudget, scatterInstances, swayReach, wantedInstances } from './scatter';

const mapWith = (solids: Solid[], scatter: ScatterDef[] = []): GameMap => ({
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
  scatter,
});

const grass: ScatterDef = { model: 'grass_medium_02', areas: [[-10, -10, 10, 10]], count: 300, seed: 7 };

describe('scatterInstances', () => {
  it('is deterministic for a seed and changes with it', () => {
    const m = mapWith([]);
    expect(scatterInstances(m, grass)).toEqual(scatterInstances(m, grass));
    expect(scatterInstances(m, { ...grass, seed: 8 })[0]).not.toEqual(scatterInstances(m, grass)[0]);
  });

  it('places the count inside the areas, on the ground, within the scale range', () => {
    const list = scatterInstances(mapWith([]), { ...grass, scale: [0.5, 0.7] });
    expect(list).toHaveLength(300);
    for (const { position: [x, y, z], scale, variant } of list) {
      expect(Math.abs(x) <= 10 && Math.abs(z) <= 10).toBe(true);
      expect(y).toBeCloseTo(0);
      expect(scale).toBeGreaterThanOrEqual(0.5);
      expect(scale).toBeLessThanOrEqual(0.7);
      expect(variant).toBeGreaterThanOrEqual(0);
      expect(variant).toBeLessThan(5); // grass_medium_02 has five pieces
    }
  });

  it('halves with density 0.5 (?lowfx)', () => {
    expect(scatterInstances(mapWith([]), grass, 0.5)).toHaveLength(150);
  });

  it('skips solids, avoid rects and high surfaces, but grows on top of a building', () => {
    const house = boxAt('house', 'structure', 'm', 0, 0, [8, 3, 8]);
    const crate = boxAt('crate', 'prop', 'm', 7, 7, [2, 1, 2]);
    const m = mapWith([house, crate]);
    const list = scatterInstances(m, { ...grass, avoid: [[-10, 6, 10, 10]] });
    const inside = (x: number, z: number, cx: number, cz: number, h: number) => Math.abs(x - cx) < h && Math.abs(z - cz) < h;
    for (const { position: [x, y, z] } of list) {
      expect(z < 6).toBe(true);
      expect(inside(x, z, 7, 7, 1) && y < 1).toBe(false);
      if (inside(x, z, 0, 0, 4)) expect(y).toBeCloseTo(3); // on the roof, never inside the house
    }
    const low = scatterInstances(m, { ...grass, maxHeight: 1 });
    expect(low.every(({ position }) => position[1] < 1)).toBe(true);
  });

  it('can turn exclusion off, and places explicit points as given', () => {
    const m = mapWith([boxAt('crate', 'prop', 'm', 0, 0, [20, 1, 20])]);
    expect(scatterInstances(m, grass)).toHaveLength(0);
    expect(scatterInstances(m, { ...grass, exclude: false })).toHaveLength(300);
    const pts = scatterInstances(m, { model: 'Barrel_01', points: [[1, 2]], randomYaw: false });
    expect(pts).toHaveLength(1);
    expect(pts[0].position).toEqual([1, 0, 2]);
    expect(pts[0].yaw).toBe(0);
  });
});

describe('chunkInstances', () => {
  it('groups by square cells with their geometric centres', () => {
    const at = (x: number, z: number) => ({ position: [x, 0, z] as [number, number, number] });
    const cells = chunkInstances([at(1, 1), at(15, 15), at(17, 1), at(-1, 1)], 16);
    expect(cells.map((c) => c.items.length).sort()).toEqual([1, 1, 2]);
    const first = cells.find((c) => c.ix === 0 && c.iz === 0)!;
    expect(first.centre).toEqual([8, 8]); // not the average of (1, 1) and (15, 15)
    expect(cells.find((c) => c.ix === -1)!.centre).toEqual([-8, 8]);
  });
});

describe('cellReach', () => {
  it('covers the cell corner plus the widest variant at the largest scale and its sway', () => {
    const def: ScatterDef = { model: 'Barrel_01', scale: [1, 2], sway: 0 };
    const b = modelInfo('Barrel_01')!;
    const widest = Math.max(...[b.min[0], b.max[0], b.min[2], b.max[2]].map(Math.abs)) * Math.SQRT2;
    expect(cellReach(def, 16)).toBeCloseTo(8 * Math.SQRT2 + widest * 2);
    expect(swayReach({ ...def, sway: 1 })).toBeGreaterThan(0);
    expect(cellReach({ ...def, sway: 1 }, 16)).toBeCloseTo(cellReach(def, 16) + swayReach({ ...def, sway: 1 }));
  });
});

describe('scatterBudget', () => {
  it('counts instances asked for and their average triangles', () => {
    const def: ScatterDef = { model: 'Barrel_01', areas: [[0, 0, 1, 1]], count: 10, points: [[0, 0]] };
    expect(wantedInstances(def)).toBe(11);
    const b = scatterBudget(mapWith([], [def]));
    expect(b.instances).toBe(11);
    expect(b.triangles).toBe(11 * modelInfo('Barrel_01')!.triangles);
  });

  it('counts shadow-casting scatter twice (it is drawn into the shadow map too)', () => {
    const def: ScatterDef = { model: 'Barrel_01', areas: [[0, 0, 1, 1]], count: 10 };
    const plain = scatterBudget(mapWith([], [def])).triangles;
    expect(scatterBudget(mapWith([], [{ ...def, castShadow: true }])).triangles).toBe(plain * 2);
  });
});
