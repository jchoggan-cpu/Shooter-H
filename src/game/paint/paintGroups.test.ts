import { describe, expect, it } from 'vitest';
import { keepsPaint, PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS, PAINT_RAY_GROUPS } from './paintGroups';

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
