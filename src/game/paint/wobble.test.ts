import { describe, expect, it } from 'vitest';
import { freshWobble, inPlayPose, outPose, startWobble, type WobblePose } from './wobble';

const pose = (): WobblePose => ({ rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 });

describe('painted-out wobble', () => {
  it('spins fast at first, winds down, and squishes while keeping volume', () => {
    const w = freshWobble();
    startWobble(w);
    const p = pose();
    outPose(w, 0, 1 / 60, p);
    const early = w.spinSpeed;
    for (let i = 0; i < 120; i++) outPose(w, i / 180, 1 / 60, p);
    expect(w.spinSpeed).toBeLessThan(early / 3);
    expect(p.ry).toBeGreaterThan(5);
    outPose(w, 0.2, 1 / 60, p);
    expect(p.sy).toBeLessThan(1);
    expect(p.sx * p.sy * p.sz).toBeCloseTo(1, 5);
  });

  it('unwinds the spin and bounces back after coming back in', () => {
    const w = freshWobble();
    w.spin = 7;
    w.since = 0;
    const p = pose();
    for (let i = 0; i < 5; i++) inPlayPose(w, 1 / 60, p);
    expect(p.sy).not.toBe(1);
    for (let i = 0; i < 120; i++) inPlayPose(w, 1 / 60, p);
    expect(Math.abs(p.ry)).toBeLessThan(0.01);
    expect(p.sy).toBe(1);
  });
});
