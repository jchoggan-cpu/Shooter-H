import { describe, expect, it } from 'vitest';
import { boundary, boxAt, groundSlab } from './mapBuilders';
import type { GameMap, GrassFieldDef, Solid } from './mapTypes';
import { validateMap } from './mapValidation';
import { edgeDistance, grassBudget, grassCellReach, grassTufts, maxTufts, TRIS_PER_TUFT, tuftData, TUFT_RADIUS } from './grassMath';

const mapWith = (solids: Solid[], grass: GrassFieldDef[] = []): GameMap => ({
  id: 't',
  name: 'T',
  description: '',
  size: 40,
  materials: { m: { color: '#fff' }, boundary: { color: '#000' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', 40, 'm'), ...boundary(40), ...solids],
  spawnPoints: [
    { id: 's', position: [0, 0, 0], yaw: 0 },
    { id: 'n', position: [0, 0, 8], yaw: 0 },
  ],
  grass,
});

const lawn: GrassFieldDef = { areas: [[-10, -10, 10, 10]], density: 4, seed: 3 };

describe('grassTufts', () => {
  it('is deterministic for a seed and changes with it', () => {
    const m = mapWith([]);
    expect(grassTufts(m, lawn)).toEqual(grassTufts(m, lawn));
    expect(grassTufts(m, { ...lawn, seed: 4 })[0]).not.toEqual(grassTufts(m, lawn)[0]);
  });

  it('fills open ground at the density, on the surface, within the height range; ?lowfx halves it', () => {
    const list = grassTufts(mapWith([]), { ...lawn, height: [0.3, 0.4] });
    expect(list).toHaveLength(20 * 20 * 4);
    for (const { position: [x, y, z], height } of list) {
      expect(Math.abs(x) <= 10 && Math.abs(z) <= 10).toBe(true);
      expect(y).toBeCloseTo(0);
      expect(height >= 0.3 && height <= 0.4).toBe(true);
    }
    expect(grassTufts(mapWith([]), lawn, 0.5)).toHaveLength(800);
  });

  it('skips avoid rects, solids, high surfaces, and stands on lower ones', () => {
    const crate: Solid = { id: 'c', role: 'prop', material: 'm', shape: 'box', size: [4, 1, 4], position: [-5, 0.5, -5] };
    const deck: Solid = boxAt('deck', 'structure', 'm', 5, 5, [4, 0.4, 4]);
    const roof: Solid = boxAt('roof', 'structure', 'm', 5, -5, [4, 6, 4]);
    const list = grassTufts(mapWith([crate, deck, roof]), { ...lawn, avoid: [[-2, -2, 2, 2]], maxHeight: 1 });
    const at = (cx: number, cz: number) => list.filter(({ position: [x, , z] }) => Math.abs(x - cx) < 1.9 && Math.abs(z - cz) < 1.9);
    expect(at(0, 0)).toHaveLength(0); // avoid
    expect(at(-5, -5)).toHaveLength(0); // inside a prop
    expect(at(5, -5)).toHaveLength(0); // roof above maxHeight
    expect(at(5, 5).length).toBeGreaterThan(20); // on the low deck
    for (const t of at(5, 5)) expect(t.position[1]).toBeCloseTo(0.4);
  });

  it('thickens grass along solid edges with edgeBias and keeps the open density elsewhere', () => {
    const kerb = boxAt('kerb', 'structure', 'm', 0, 0, [20, 0.15, 0.3]);
    const def: GrassFieldDef = { ...lawn, edgeBias: { width: 0.6, strength: 4 } };
    const list = grassTufts(mapWith([kerb]), def);
    const near = edgeDistance(mapWith([kerb]), 0.6);
    const band = list.filter((t) => near(...t.position) !== Infinity).length; // within 0.6 m of the kerb's edges
    const bandArea = 20 * (0.3 + 1.2);
    const open = list.length - band;
    expect(band / bandArea).toBeGreaterThan(3 * (open / (400 - bandArea)));
    expect(open / (400 - bandArea)).toBeGreaterThan(3);
    expect(open / (400 - bandArea)).toBeLessThan(5);
    expect(list.length).toBeLessThanOrEqual(maxTufts(def));
  });
});

describe('edgeDistance', () => {
  it('measures to the nearest footprint edge from inside and outside, up to the width', () => {
    const near = edgeDistance(mapWith([boxAt('b', 'structure', 'm', 0, 0, [4, 1, 4])]), 1);
    expect(near(2.5, 0, 0)).toBeCloseTo(0.5);
    expect(near(1.7, 1, 0)).toBeCloseTo(0.3);
    expect(near(5, 0, 0)).toBe(Infinity);
    expect(near(2.5, 5, 0)).toBe(Infinity); // the box is far below
  });
});

describe('grass geometry and budget', () => {
  it('builds 12-triangle tufts that stay within TUFT_RADIUS and 1 m', () => {
    const d = tuftData();
    expect(d.indices.length / 3).toBe(TRIS_PER_TUFT);
    for (let i = 0; i < d.positions.length; i += 3) {
      expect(Math.hypot(d.positions[i], d.positions[i + 2])).toBeLessThanOrEqual(TUFT_RADIUS);
      expect(d.positions[i + 1]).toBeLessThanOrEqual(1);
      expect(d.normals[i + 1]).toBeGreaterThan(0.8); // bent up
    }
    expect(grassCellReach(lawn, 20)).toBeGreaterThan(10 * Math.SQRT2 + TUFT_RADIUS);
  });

  it('counts the most tufts a field can place, and validation adds them to the scatter triangles', () => {
    const m = mapWith([], [lawn, { ...lawn, edgeBias: { width: 0.5, strength: 1 } }]);
    expect(grassBudget(m)).toEqual({ tufts: 1600 + 3200, triangles: 4800 * TRIS_PER_TUFT });
    expect(validateMap(m)).toEqual([]);
    const field: GrassFieldDef = { areas: [[-20, -20, 20, 20]], density: 40 };
    const huge = mapWith([], [field, field, field]);
    expect(validateMap(huge).join('\n')).toMatch(/grass tufts exceeds/);
    const heavy = mapWith([], [{ areas: [[-20, -20, 20, 20]], density: 30 }, { areas: [[-20, -20, 20, 20]], density: 30 }, { areas: [[-20, -20, 20, 20]], density: 30 }]);
    expect(validateMap({ ...heavy, scatter: [{ model: 'shrub_02', areas: [[-9, -9, 9, 9]], count: 600 }] }).join('\n')).toMatch(
      /scatter \(~\d+\) and grass \(~\d+\) would draw/,
    );
  });

  it('rejects malformed fields', () => {
    const errs = validateMap(
      mapWith([], [
        { areas: [], density: 0 },
        { areas: [[1, 1, 0, 0]], density: 2, height: [0.5, 0.2], baseColor: 'green', edgeBias: { width: 0, strength: 2 }, seed: 1.5 },
      ]),
    ).join('\n');
    for (const re of [/grass\[0\] has no areas/, /grass\[0\] density/, /grass\[1\] has a rect/, /grass\[1\] height/, /grass\[1\] baseColor/, /grass\[1\] edgeBias/, /grass\[1\] seed/])
      expect(errs).toMatch(re);
  });
});
