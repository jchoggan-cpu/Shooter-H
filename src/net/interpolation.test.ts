import { describe, expect, it } from 'vitest';
import { angleDelta, freshSample, HostClock, InterpBuffer, lerpAngle, type MotionSample } from './interpolation';

const at = (t: number, x: number, over: Partial<MotionSample> = {}): MotionSample => ({ ...freshSample(), t, x, ...over });
const opts = { maxExtrapolate: 0.15, maxGap: 0.6 };

describe('InterpBuffer', () => {
  it('blends between the two samples around the time asked for', () => {
    const b = new InterpBuffer(8, opts);
    b.push(at(0, 0));
    b.push(at(0.1, 1));
    b.push(at(0.2, 3));
    const out = freshSample();
    expect(b.sample(0.05, out)).toBe('interp');
    expect(out.x).toBeCloseTo(0.5, 9);
    expect(b.sample(0.15, out)).toBe('interp');
    expect(out.x).toBeCloseTo(2, 9);
  });
  it('samples arriving out of order are sorted in; a repeat time replaces', () => {
    const b = new InterpBuffer(8, opts);
    b.push(at(0.2, 2));
    b.push(at(0, 0));
    b.push(at(0.1, 1));
    b.push(at(0.1, 1.5));
    expect(b.size).toBe(3);
    expect([b.oldest!.t, b.newest!.t]).toEqual([0, 0.2]);
    const out = freshSample();
    b.sample(0.1, out);
    expect(out.x).toBeCloseTo(1.5, 9);
  });
  it('before the oldest sample it holds there; empty says so', () => {
    const b = new InterpBuffer(4, opts);
    const out = freshSample();
    expect(b.sample(1, out)).toBe('empty');
    b.push(at(1, 5));
    expect(b.sample(0.5, out)).toBe('hold');
    expect(out.x).toBe(5);
  });
  it('past the newest it extrapolates along the velocity, but only so far', () => {
    const b = new InterpBuffer(4, opts);
    b.push(at(0, 0, { vx: 10 }));
    b.push(at(0.1, 1, { vx: 10 }));
    const out = freshSample();
    expect(b.sample(0.15, out)).toBe('extrap');
    expect(out.x).toBeCloseTo(1.5, 9);
    b.sample(5, out);
    expect(out.x).toBeCloseTo(1 + 10 * opts.maxExtrapolate, 9);
  });
  it('across a gap longer than maxGap it holds the older sample instead of sliding', () => {
    const b = new InterpBuffer(4, opts);
    b.push(at(0, 0));
    b.push(at(2, 20));
    const out = freshSample();
    expect(b.sample(1, out)).toBe('hold');
    expect(out.x).toBe(0);
    expect(b.sample(2, out)).toBe('hold');
    expect(out.x).toBe(20);
  });
  it('turns the short way round when blending yaw', () => {
    const b = new InterpBuffer(4, opts);
    b.push(at(0, 0, { yaw: 3.0 }));
    b.push(at(0.4, 0, { yaw: -3.0 }));
    const out = freshSample();
    b.sample(0.2, out);
    expect(Math.abs(Math.abs(out.yaw) - Math.PI)).toBeLessThan(0.01);
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6, 9);
    expect(lerpAngle(0, 1, 0.25)).toBeCloseTo(0.25, 9);
  });
  it('full: forgets the oldest, refuses one older than all it keeps; trim keeps one to blend from', () => {
    const b = new InterpBuffer(3, opts);
    for (let i = 0; i < 5; i++) b.push(at(i, i));
    expect(b.size).toBe(3);
    expect(b.oldest!.t).toBe(2);
    expect(b.push(at(0.5, 0))).toBe(false);
    expect(b.push(at(2.5, 2.5))).toBe(true);
    expect([b.oldest!.t, b.newest!.t]).toEqual([2.5, 4]);
    b.trimBefore(3.5);
    expect([b.oldest!.t, b.size]).toEqual([3, 2]);
    b.clear();
    expect(b.size).toBe(0);
  });
});

describe('HostClock', () => {
  it('follows the host time, smoothing jitter and snapping a big jump', () => {
    const c = new HostClock(0.1, 0.25);
    expect(c.ready).toBe(false);
    expect(c.now(0)).toBe(0);
    c.observe(10, 100, true);
    expect(c.now(100.5)).toBeCloseTo(10.5, 9);
    c.observe(11.05, 101, true); // 50 ms late: pulled a little
    const t = c.now(101);
    expect(t).toBeGreaterThan(11);
    expect(t).toBeLessThan(11.05);
    c.observe(20, 102, true); // a jump: snap
    expect(c.now(102)).toBeCloseTo(20, 9);
  });
  it('never runs backwards, and stands still while the host is paused', () => {
    const c = new HostClock();
    c.observe(10, 100, true);
    const a = c.now(101);
    c.observe(10.9, 101.1, true); // the host is a bit behind what we showed
    expect(c.now(101.1)).toBeGreaterThanOrEqual(a);
    c.observe(12, 103, false);
    expect(c.now(110)).toBe(12);
    c.observe(12, 120, true); // resumed
    expect(c.now(120)).toBeCloseTo(12, 9);
    expect(c.now(121)).toBeCloseTo(13, 9);
  });
});
