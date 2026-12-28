import { describe, expect, it } from 'vitest';
import { boundary, boxAt, groundSlab } from './mapBuilders';
import type { GameMap, TargetDef } from './mapTypes';
import { MAPS } from './maps';
import { targetBox, targetProblems } from './targetPlacement';

const base: GameMap = {
  id: 't',
  name: 'T',
  description: '',
  size: 40,
  materials: { m: { color: '#888888' } },
  theme: { sky: '#000', fog: { color: '#000', near: 1, far: 2 }, hemisphere: { sky: '#fff', ground: '#000', intensity: 1 }, sun: { position: [1, 1, 1], color: '#fff', intensity: 1 } },
  solids: [groundSlab('floor', 40, 'm'), ...boundary(40), boxAt('wall', 'structure', 'm', 5, 0, [1, 3, 6]), boxAt('deck', 'structure', 'm', -10, -10, [4, 2, 4])],
  spawnPoints: [
    { id: 'a', position: [0, 0, 15], yaw: 0 },
    { id: 'b', position: [0, 0, -15], yaw: 0 },
  ],
};
const withTargets = (...targets: TargetDef[]) => targetProblems({ ...base, targets });

describe('target placement', () => {
  it('accepts balloons floating over open ground or a deck and buddies standing on a surface', () => {
    expect(
      withTargets(
        { kind: 'balloon', position: [0, 2, 0] },
        { kind: 'buddy', position: [-3, 0, 3] },
        { kind: 'buddy', position: [-11, 2, -11] },
        { kind: 'balloon', position: [-9, 3.5, -9] },
      ),
    ).toEqual([]);
  });

  it('rejects targets inside solids, outside the map, or on spawns', () => {
    expect(withTargets({ kind: 'balloon', position: [5, 2, 0] }).join()).toMatch(/inside "wall"/);
    expect(withTargets({ kind: 'buddy', position: [4.7, 0, 2] }).join()).toMatch(/inside "wall"/);
    expect(withTargets({ kind: 'balloon', position: [19.6, 2, 0] }).join()).toMatch(/outside the playable area/);
    expect(withTargets({ kind: 'buddy', position: [0, 0, 15] }).join()).toMatch(/blocks spawn "a"/);
  });

  it('rejects balloons too low, too high, or over nothing walkable, and floating buddies', () => {
    expect(withTargets({ kind: 'balloon', position: [0, 0.7, 0] }).join()).toMatch(/keep it/);
    expect(withTargets({ kind: 'balloon', position: [0, 9, 0] }).join()).toMatch(/keep it/);
    expect(withTargets({ kind: 'buddy', position: [0, 0.5, 0] }).join()).toMatch(/not standing/);
    expect(targetProblems({ ...base, solids: base.solids.filter((s) => s.id !== 'floor'), targets: [{ kind: 'balloon', position: [0, 2, 0] }] }).join()).toMatch(
      /no walkable surface/,
    );
  });

  it('rejects overlapping targets and bad colours', () => {
    expect(withTargets({ kind: 'balloon', position: [0, 2, 0] }, { kind: 'balloon', position: [0.3, 2.2, 0] }).join()).toMatch(/overlaps target\[1\]/);
    expect(withTargets({ kind: 'balloon', position: [0, 2, 0], color: 'pink' }).join()).toMatch(/colour/);
  });

  it('boxes a balloon over its whole bob', () => {
    const b = targetBox({ kind: 'balloon', position: [0, 2, 0] });
    expect(b.max[1] - b.min[1]).toBeGreaterThan(2 * 0.42);
  });

  it('gives Training Ground and Mountain Pass 8-12 balloons and some practice buddies, all well placed', () => {
    for (const id of ['training', 'village']) {
      const map = MAPS.find((m) => m.id === id)!;
      const balloons = map.targets!.filter((t) => t.kind === 'balloon').length;
      expect(balloons).toBeGreaterThanOrEqual(8);
      expect(balloons).toBeLessThanOrEqual(12);
      expect(map.targets!.some((t) => t.kind === 'buddy')).toBe(true);
      expect(targetProblems(map)).toEqual([]);
    }
  });
});
