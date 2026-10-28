import { describe, expect, it } from 'vitest';
import { applyLookDelta, MAX_MOUSE_DELTA } from './lookMath';

describe('applyLookDelta', () => {
  it('turns left when the mouse moves left', () => {
    expect(applyLookDelta({ yaw: 0, pitch: 0 }, -100, 0, 0.01).yaw).toBeCloseTo(1);
  });

  it('looks up when the mouse moves up', () => {
    expect(applyLookDelta({ yaw: 0, pitch: 0 }, 0, -10, 0.01).pitch).toBeCloseTo(0.1);
  });

  it('clamps pitch so the camera cannot flip over', () => {
    expect(applyLookDelta({ yaw: 0, pitch: 0 }, 0, -200, 0.01, 1.5).pitch).toBe(1.5);
    expect(applyLookDelta({ yaw: 0, pitch: 0 }, 0, 200, 0.01, 1.5).pitch).toBe(-1.5);
  });

  it('does not clamp yaw (players can spin freely)', () => {
    expect(applyLookDelta({ yaw: 0, pitch: 0 }, -200, 0, 0.1).yaw).toBeCloseTo(20);
  });

  it('ignores spurious huge deltas', () => {
    const start = { yaw: 0.5, pitch: 0.2 };
    expect(applyLookDelta(start, MAX_MOUSE_DELTA + 1, 0)).toEqual(start);
    expect(applyLookDelta(start, 0, -(MAX_MOUSE_DELTA + 1))).toEqual(start);
  });
});
