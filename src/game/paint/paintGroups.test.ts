import { describe, expect, it } from 'vitest';
import {
  MOVER_FLOOR_GROUPS,
  PLAYER_MOVE_GROUPS,
  CAPSULE_GROUPS,
  GEAR_SENSOR_GROUPS,
  interacts,
  keepsPaint,
  MOVE_QUERY_GROUPS,
  PAINT_BLOCK_GROUPS,
  PAINT_PASS_GROUPS,
  PAINT_RAY_GROUPS,
  RAGDOLL_GROUPS,
} from './paintGroups';

/** Rapier's rule (for contacts and for query filters alike): each one's membership meets the other's filter. */
const interact = (a: number, b: number) => ((a >>> 16) & (b & 0xffff)) !== 0 && ((b >>> 16) & (a & 0xffff)) !== 0;
const DEFAULT = 0xffffffff;

describe('paint collision groups', () => {
  it('keeps splats only on default (visible primitive) colliders', () => {
    expect(keepsPaint(DEFAULT)).toBe(true);
    expect(keepsPaint(PAINT_BLOCK_GROUPS)).toBe(false);
    expect(keepsPaint(PAINT_PASS_GROUPS)).toBe(false);
  });

  it('paint rays see default colliders and boundary walls, but pass model boxes and stand-ins', () => {
    expect(interact(PAINT_RAY_GROUPS, DEFAULT)).toBe(true);
    expect(interact(PAINT_RAY_GROUPS, PAINT_BLOCK_GROUPS)).toBe(true);
    expect(interact(PAINT_RAY_GROUPS, PAINT_PASS_GROUPS)).toBe(false);
  });

  it('leaves physics unchanged: every kind still collides with everything', () => {
    for (const g of [PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS]) {
      expect(interact(g, DEFAULT)).toBe(true);
      expect(interact(g, PAINT_BLOCK_GROUPS)).toBe(true);
      expect(interact(g, PAINT_PASS_GROUPS)).toBe(true);
    }
  });
});

describe('ragdoll and capsule groups', () => {
  it('ragdoll limbs land on the world, loose props, model boxes and walls, but never on each other', () => {
    for (const g of [DEFAULT, PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS]) expect(interact(RAGDOLL_GROUPS, g)).toBe(true);
    expect(interact(RAGDOLL_GROUPS, RAGDOLL_GROUPS)).toBe(false);
  });

  it('ragdolls never touch character capsules', () => {
    expect(interact(RAGDOLL_GROUPS, CAPSULE_GROUPS)).toBe(false);
  });

  it('capsules still stop paint and still collide with the world and each other', () => {
    expect(interact(PAINT_RAY_GROUPS, CAPSULE_GROUPS)).toBe(true);
    for (const g of [DEFAULT, PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS, CAPSULE_GROUPS]) expect(interact(CAPSULE_GROUPS, g)).toBe(true);
  });

  it('paint rays and character moves pass straight through ragdolls, but not through the world or capsules', () => {
    expect(interact(PAINT_RAY_GROUPS, RAGDOLL_GROUPS)).toBe(false);
    expect(interact(MOVE_QUERY_GROUPS, RAGDOLL_GROUPS)).toBe(false);
    for (const g of [DEFAULT, PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS, CAPSULE_GROUPS]) expect(interact(MOVE_QUERY_GROUPS, g)).toBe(true);
  });

  it('exports the same rule as the tests use', () => {
    for (const a of [DEFAULT, RAGDOLL_GROUPS, CAPSULE_GROUPS, PAINT_RAY_GROUPS])
      for (const b of [DEFAULT, RAGDOLL_GROUPS, CAPSULE_GROUPS, PAINT_PASS_GROUPS]) expect(interacts(a, b)).toBe(interact(a, b));
  });

  it('gear sensors (mines, shields) stop paint but keep no splats and are not solid for ragdolls', () => {
    expect(interact(PAINT_RAY_GROUPS, GEAR_SENSOR_GROUPS)).toBe(true);
    expect(keepsPaint(GEAR_SENSOR_GROUPS)).toBe(false);
    expect(interact(RAGDOLL_GROUPS, GEAR_SENSOR_GROUPS)).toBe(false);
  });

  it("mover floors: the player's controller skips them, everything else treats them as solid paint-stopping world", () => {
    expect(interact(PLAYER_MOVE_GROUPS, MOVER_FLOOR_GROUPS)).toBe(false);
    expect(interact(MOVE_QUERY_GROUPS, MOVER_FLOOR_GROUPS)).toBe(true);
    expect(interact(PAINT_RAY_GROUPS, MOVER_FLOOR_GROUPS)).toBe(true);
    expect(keepsPaint(MOVER_FLOOR_GROUPS)).toBe(false);
    expect(interact(RAGDOLL_GROUPS, MOVER_FLOOR_GROUPS)).toBe(true);
    expect(interact(PLAYER_MOVE_GROUPS, RAGDOLL_GROUPS)).toBe(false);
    expect(interact(PLAYER_MOVE_GROUPS, GEAR_SENSOR_GROUPS)).toBe(false);
    for (const g of [DEFAULT, PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS, CAPSULE_GROUPS]) expect(interact(PLAYER_MOVE_GROUPS, g)).toBe(true);
  });
});
