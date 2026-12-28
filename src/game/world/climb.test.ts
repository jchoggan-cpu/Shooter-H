import { describe, expect, it } from 'vitest';
import { CLIMB, PHYSICS } from '../../config/constants';
import { freshClimb, stepClimb, type ClimbInput } from './climb';
import type { ClimbDef } from './mapTypes';

const net: ClimbDef = { id: 'n', position: [0, 0, 0], into: [0, -1], width: 1.4, height: 5 };
const input = (o: Partial<ClimbInput> = {}): ClimbInput => ({ x: 0, y: 0, z: 0.5, radius: 0.4, wishX: 0, wishZ: 0, faceX: 0, faceZ: -1, vy: 0, grounded: true, jump: false, blocked: false, scale: 1, dt: PHYSICS.timeStep, ...o });

describe('climbing nets', () => {
  it('grabs only when pushing at it from close by', () => {
    expect(stepClimb(freshClimb(), [net], input({ wishZ: -1 })).on).toBe(0);
    expect(stepClimb(freshClimb(), [net], input()).on).toBe(-1);
    expect(stepClimb(freshClimb(), [net], input({ wishX: 1 })).on).toBe(-1);
    expect(stepClimb(freshClimb(), [net], input({ wishZ: -1, z: 1.5 })).on).toBe(-1);
    expect(stepClimb(freshClimb(), [net], input({ wishZ: -1, x: 1.4 })).on).toBe(-1);
    expect(stepClimb(freshClimb(), [net], input({ wishZ: -1, blocked: true })).on).toBe(-1);
  });

  it.each([0.3, 0.4, 0.52])('a body of radius %s climbs to the top and steps on to the platform', (radius) => {
    const s = freshClimb();
    let [y, z] = [0, radius + 0.2];
    let steps = 0;
    do {
      stepClimb(s, [net], input({ y, z, radius, wishZ: -1, grounded: y === 0 }));
      if (s.moved) {
        y += s.vy * PHYSICS.timeStep;
        z += s.vz * PHYSICS.timeStep;
      }
      // Never through the net while hanging on it.
      if (s.on >= 0) expect(z).toBeGreaterThan(radius - 0.02);
    } while (s.on >= 0 && ++steps < 600);
    expect(y).toBeGreaterThanOrEqual(net.height);
    expect(s.vz).toBe(-CLIMB.topIn);
    expect(steps / 60).toBeLessThan(2.5);
  });

  it('holds still with no push, goes down when pulled back, and lets go at the foot', () => {
    const s = { ...freshClimb(), on: 0 };
    expect(stepClimb(s, [net], input({ y: 2, z: 0.45, grounded: false })).vy).toBe(0);
    expect(stepClimb(s, [net], input({ y: 2, z: 0.45, grounded: false, wishZ: 1 })).vy).toBe(-CLIMB.speed);
    expect(stepClimb(s, [net], input({ y: 0, wishZ: 1 })).on).toBe(-1);
  });

  it('jump lets go, away from the net, and it is not grabbed again at once', () => {
    const s = { ...freshClimb(), on: 0 };
    stepClimb(s, [net], input({ y: 3, z: 0.45, grounded: false, wishZ: -1, jump: true }));
    expect(s.on).toBe(-1);
    expect(s.vz).toBeGreaterThan(0);
    expect(stepClimb(s, [net], input({ y: 3, z: 0.5, grounded: false, wishZ: -1 })).on).toBe(-1);
    for (let i = 0; i < 40; i++) stepClimb(s, [net], input({ z: 9 }));
    expect(stepClimb(s, [net], input({ y: 3, z: 0.5, grounded: false, wishZ: -1 })).on).toBe(0);
  });

  it('catches someone backing off the platform while facing the net', () => {
    expect(stepClimb(freshClimb(), [net], input({ y: 4.5, z: 0.5, grounded: false, vy: -1, wishZ: 1 })).on).toBe(0);
    expect(stepClimb(freshClimb(), [net], input({ y: 4.5, z: 0.5, grounded: false, vy: -1, wishZ: 1, faceZ: 1 })).on).toBe(-1);
  });

  it('a flag carrier climbs slower', () => {
    expect(stepClimb(freshClimb(), [net], input({ wishZ: -1, scale: 0.9 })).vy).toBeCloseTo(CLIMB.speed * 0.9);
  });
});
