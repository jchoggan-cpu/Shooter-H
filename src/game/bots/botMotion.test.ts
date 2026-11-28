import { describe, expect, it } from 'vitest';
import { accelerate, followPath, StuckWatch, strafeDirection, type PathCursor } from './botMotion';

describe('bot motion helpers', () => {
  it('flags a bot that tries to move but stays put for the stuck time, once', () => {
    const w = new StuckWatch(3, 1);
    let flagged = 0;
    for (let i = 0; i < 60 * 3.5; i++) if (w.update(5, 5, 1 / 60, true)) flagged++;
    expect(flagged).toBe(1);
  });

  it('does not flag a bot that is making progress or standing still on purpose', () => {
    const w = new StuckWatch(3, 1);
    for (let i = 0; i < 60 * 10; i++) expect(w.update(i * 0.05, 0, 1 / 60, true)).toBe(false);
    const idle = new StuckWatch(3, 1);
    for (let i = 0; i < 60 * 10; i++) expect(idle.update(0, 0, 1 / 60, false)).toBe(false);
  });

  it('walks waypoints in order and reports the end of the path', () => {
    const c: PathCursor = { points: new Float32Array([0, 0, -5, 5, 0, -5]), count: 2, next: 0 };
    const dir = { x: 0, z: 0 };
    expect(followPath(c, 0, 0, 0.5, dir)).toBe(true);
    expect(dir.x).toBeCloseTo(0);
    expect(dir.z).toBeCloseTo(-1);
    expect(followPath(c, 0, -4.8, 0.5, dir)).toBe(true);
    expect(c.next).toBe(1);
    expect(dir.x).toBeCloseTo(1);
    expect(followPath(c, 4.9, -5, 0.5, dir)).toBe(false);
    expect(dir).toEqual({ x: 0, z: 0 });
  });

  it('strafes sideways around the target and backs off when asked', () => {
    const out = { x: 0, z: 0 };
    // Target straight ahead (-z): right is +x.
    strafeDirection(0, 0, 0, -10, 1, false, out);
    expect(out.x).toBeCloseTo(1);
    expect(out.z).toBeCloseTo(0);
    strafeDirection(0, 0, 0, -10, -1, false, out);
    expect(out.x).toBeCloseTo(-1);
    strafeDirection(0, 0, 0, -10, 0, true, out);
    expect(out.z).toBeCloseTo(1);
    strafeDirection(0, 0, 0, -10, 0, false, out);
    expect(out).toEqual({ x: 0, z: 0 });
  });

  it('accelerates towards the wished velocity at a capped rate', () => {
    const v = { x: 0, z: 0 };
    accelerate(v, 1, 0, 4, 18, 1 / 60);
    expect(v.x).toBeCloseTo(0.3);
    for (let i = 0; i < 60; i++) accelerate(v, 1, 0, 4, 18, 1 / 60);
    expect(v.x).toBeCloseTo(4);
  });
});
