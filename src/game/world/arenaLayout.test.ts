import { describe, expect, it } from 'vitest';
import { ARENA_SIZE, buildPerimeter, createDefaultArena, type Block, type Vec3 } from './arenaLayout';
import { PLAYER } from '../../config/constants';

const min = (b: Block, axis: number) => b.position[axis] - b.size[axis] / 2;
const max = (b: Block, axis: number) => b.position[axis] + b.size[axis] / 2;

/**
 * Does a player-sized box standing at `feet` overlap block `b`? Dynamic blocks fall, so for
 * them only the floor footprint (x/z) matters, not their starting height.
 */
function playerOverlaps(feet: Vec3, b: Block) {
  const r = PLAYER.radius;
  const pMin: Vec3 = [feet[0] - r, feet[1], feet[2] - r];
  const pMax: Vec3 = [feet[0] + r, feet[1] + PLAYER.height, feet[2] + r];
  const axes = b.dynamic ? [0, 2] : [0, 1, 2];
  return axes.every((a) => pMin[a] < max(b, a) && pMax[a] > min(b, a));
}

describe('buildPerimeter', () => {
  const blocks = buildPerimeter(20, 3, 1);
  const floor = blocks.find((b) => b.kind === 'floor')!;
  const walls = blocks.filter((b) => b.kind === 'wall');

  it('puts the floor top surface at y = 0', () => {
    expect(max(floor, 1)).toBe(0);
  });

  it('builds four walls standing on the floor', () => {
    expect(walls).toHaveLength(4);
    for (const w of walls) {
      expect(min(w, 1)).toBe(0);
      expect(w.size[1]).toBe(3);
    }
  });

  it('leaves no gap at any corner (each wall spans past the walls it meets)', () => {
    const byId = (id: string) => walls.find((w) => w.id === id)!;
    const [north, south, east, west] = ['wall-north', 'wall-south', 'wall-east', 'wall-west'].map(byId);
    for (const ns of [north, south]) {
      expect(max(ns, 0)).toBeGreaterThanOrEqual(max(east, 0));
      expect(min(ns, 0)).toBeLessThanOrEqual(min(west, 0));
    }
    for (const ew of [east, west]) {
      expect(max(ew, 2)).toBeGreaterThanOrEqual(max(south, 2));
      expect(min(ew, 2)).toBeLessThanOrEqual(min(north, 2));
    }
  });

  it('keeps the inner faces of opposite walls exactly `size` apart', () => {
    const byId = (id: string) => walls.find((w) => w.id === id)!;
    expect(min(byId('wall-south'), 2) - max(byId('wall-north'), 2)).toBe(20);
    expect(min(byId('wall-east'), 0) - max(byId('wall-west'), 0)).toBe(20);
  });
});

describe('createDefaultArena', () => {
  const arena = createDefaultArena();

  it('gives every block a unique id and positive size', () => {
    const ids = arena.blocks.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of arena.blocks) for (const s of b.size) expect(s).toBeGreaterThan(0);
  });

  it('has at least one spawn point', () => {
    expect(arena.spawnPoints.length).toBeGreaterThan(0);
  });

  it('places every spawn point inside the walls, on the floor', () => {
    const half = ARENA_SIZE / 2;
    for (const s of arena.spawnPoints) {
      expect(Math.abs(s.position[0])).toBeLessThan(half);
      expect(Math.abs(s.position[2])).toBeLessThan(half);
      expect(s.position[1]).toBe(0);
    }
  });

  it('never spawns the player inside a solid object', () => {
    for (const s of arena.spawnPoints) {
      for (const b of arena.blocks.filter((b) => b.kind !== 'floor')) {
        expect(playerOverlaps(s.position, b), `${s.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('keeps cover and crates on or above the floor, inside the walls', () => {
    const half = ARENA_SIZE / 2;
    for (const b of arena.blocks.filter((b) => b.kind === 'cover' || b.kind === 'crate')) {
      expect(min(b, 1), b.id).toBeGreaterThanOrEqual(0);
      expect(Math.abs(b.position[0]) + b.size[0] / 2, b.id).toBeLessThanOrEqual(half);
      expect(Math.abs(b.position[2]) + b.size[2] / 2, b.id).toBeLessThanOrEqual(half);
    }
  });
});
