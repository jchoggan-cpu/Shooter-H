import { describe, expect, it } from 'vitest';
import { CTF, MOVE, NET } from '../config/constants';
import { PoseGuard, sanePitch, saneVelocity, type GuardedPose } from './poseGuard';

const limits = { maxSpeed: 32, teleport: 6, teleportGrace: 0.75, halfX: 40, halfZ: 40, minY: -60 };
const dt = 1 / 60;
const out = (): GuardedPose => ({ x: 0, y: 0, z: 0, how: 'first' });

describe('PoseGuard', () => {
  it('Capture the Flag: a flag carrier walks slower and is never held back, nor is one still at full speed (it learns it carries a moment late)', () => {
    const real = { maxSpeed: NET.maxSpeed, teleport: NET.teleport, teleportGrace: NET.teleportGrace, halfX: 40, halfZ: 40, minY: -60 };
    for (const speed of [MOVE.sprintSpeed * CTF.carrierSpeedScale, MOVE.sprintSpeed]) {
      const g = new PoseGuard(real);
      const o = out();
      g.reset(0, 0, 0);
      let x = 0;
      for (let k = 0; k < 90; k++) {
        x += speed / 30;
        expect(g.apply(x, 0, 0, 1 / 30, k / 30, o).how).toBe('ok');
      }
      expect(o.x).toBeCloseTo(x, 9);
    }
  });
  it('takes the first pose, then ordinary moves as they are', () => {
    const g = new PoseGuard(limits);
    const o = out();
    expect(g.apply(1, 0, 1, dt, 0, o).how).toBe('first');
    expect(g.apply(1.1, 0, 1, dt, 0, o)).toMatchObject({ how: 'ok', x: 1.1 });
  });
  it('a move faster than maxSpeed for the time between the poses is slowed to it', () => {
    const g = new PoseGuard(limits);
    const o = out();
    g.reset(0, 0, 0);
    g.apply(3, 0, 0, dt, 0, o);
    expect(o.how).toBe('clamped');
    expect(o.x).toBeCloseTo(limits.maxSpeed * dt, 9);
  });
  it('poses far apart in time (a slow page, a bunched-up network) may move that much further: a walk is a walk', () => {
    const g = new PoseGuard(limits);
    const o = out();
    g.reset(0, 0, 0);
    // Half a second between poses at a run (7 m/s): 3.5 m, believed as it is.
    expect(g.apply(3.5, 0, 0, 0.5, 0, o)).toMatchObject({ how: 'ok', x: 3.5 });
    // A whole second at a pounce: 9 m, more than `teleport`, still no glitch.
    expect(g.apply(12.5, 0, 0, 1, 0, o)).toMatchObject({ how: 'ok', x: 12.5 });
    // The same 9 m in one frame's time is a glitch.
    expect(g.apply(21.5, 0, 0, dt, 0, o).how).toBe('held');
  });
  it('a far jump is held as a glitch, then accepted after the grace time in real time (a respawn the host missed)', () => {
    const g = new PoseGuard(limits);
    const o = out();
    g.reset(0, 0, 0);
    let now = 0;
    // Poses keep coming, a frame apart on the guest; real time on the host goes by.
    while (g.apply(20, 0, 0, dt, now, o).how === 'held') {
      expect(o.x).toBe(0);
      now += 0.1;
    }
    expect(o.how).toBe('snapped');
    expect(o.x).toBe(20);
    expect(now).toBeGreaterThanOrEqual(limits.teleportGrace - 1e-9);
    // Only real time counts: two poses (a bunch arriving at once) don't use up the grace.
    g.reset(0, 0, 0);
    g.apply(20, 0, 0, dt, 5, o);
    expect(g.apply(20, 0, 0, dt, 5, o).how).toBe('held');
    // Coming back near in the grace time starts the count over.
    g.apply(0.1, 0, 0, dt, 5.1, o);
    expect(o.how).toBe('ok');
    expect(g.apply(20, 0, 0, dt, 5.5, o).how).toBe('held');
  });
  it('keeps people inside the map and bad numbers harmless', () => {
    const g = new PoseGuard(limits);
    const o = out();
    g.apply(1e9, -1e9, Number.NaN, dt, 0, o);
    expect(o).toMatchObject({ x: 42, y: -60, z: 0 });
    const h = new PoseGuard(limits);
    h.apply(0, 1e9, -1e9, dt, 0, o);
    expect(o).toMatchObject({ y: 200, z: -42 });
    expect(Number.isFinite(o.x)).toBe(true);
    // A bad time between poses counts as the shortest one (a 2 m step is then slowed down).
    h.apply(0, 200, -40, Number.NaN, 0, o);
    expect(o.how).toBe('clamped');
    expect(Number.isFinite(o.z)).toBe(true);
  });
  it('reset with no position takes the next pose as the first', () => {
    const g = new PoseGuard(limits);
    const o = out();
    g.reset(0, 0, 0);
    g.reset();
    expect(g.position).toBeNull();
    expect(g.apply(30, 0, 30, dt, 0, o).how).toBe('first');
    expect(g.position).toEqual({ x: 30, y: 0, z: 30 });
  });
});

describe('sane look and speed', () => {
  it('pitch stays short of straight up or down', () => {
    expect(sanePitch(3)).toBe(1.55);
    expect(sanePitch(-3)).toBe(-1.55);
    expect(sanePitch(Number.NaN)).toBe(0);
    expect(sanePitch(0.3)).toBe(0.3);
  });
  it('velocity is capped and bad numbers zeroed', () => {
    const v = { x: 300, y: Number.NaN, z: 0 };
    saneVelocity(v, 32);
    expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(32 + 1e-9);
    expect(v.y).toBe(0);
  });
});
