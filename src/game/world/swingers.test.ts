import { describe, expect, it } from 'vitest';
import { SWINGERS } from '../../config/constants';
import type { SwingerDef, SwingerKind } from './mapTypes';
import { pushSwinger, restSwinger, segmentToSphere, stepSwinger, SWINGER_KINDS, swingerHitPoint } from './swingers';

const kinds = Object.keys(SWINGER_KINDS) as SwingerKind[];
const def = (kind: SwingerKind, o: Partial<SwingerDef> = {}): SwingerDef => ({ id: kind, kind, position: [0, 3, 0], ...o });
const at = (d: SwingerDef, s = restSwinger(d)) => {
  const p = { x: 0, y: 0, z: 0 };
  swingerHitPoint(d, s, p);
  return p;
};

describe('playground physics', () => {
  it.each(kinds)('%s: moves when painted, stays within its limits, comes to rest and sleeps', (kind) => {
    const d = def(kind);
    const s = restSwinger(d);
    const p = at(d);
    // Off centre, flying along -z and a little down.
    pushSwinger(d, s, p.x + 0.3, p.y, p.z + 0.2, 0.3, -0.2, -0.93, SWINGERS.paint, false);
    expect(s.awake).toBe(true);
    let moved = 0;
    let t = 0;
    for (; s.awake && t < 60; t += 1 / 60) {
      stepSwinger(d, s, 1 / 60);
      moved = Math.max(moved, Math.abs(s.va), Math.abs(s.vb));
      expect(Math.abs(s.a)).toBeLessThanOrEqual(Math.min(7, SWINGER_KINDS[kind].max) + 1e-9);
      expect(Number.isFinite(s.a + s.b)).toBe(true);
    }
    expect(moved).toBeGreaterThan(0.2);
    expect(s.awake).toBe(false);
    expect(t).toBeGreaterThan(0.2);
  });

  describe.each(kinds)('%s clearly answers one push', (kind) => {
    /** How far it turns from where it rested (rad), at its furthest, after one push at `off` m sideways of its middle. */
    const answer = (index: number, off: number, d: [number, number, number], strength: number, runner: boolean) => {
      const item = def(kind);
      const s = restSwinger(item, index);
      const from = s.a;
      const p = at(item);
      pushSwinger(item, s, p.x + off, p.y, p.z, ...d, strength, runner);
      let far = 0;
      let turned = 0;
      for (let i = 0; i < 240 && s.awake; i++) {
        turned += s.va / 60;
        stepSwinger(item, s, 1 / 60);
        far = Math.max(far, SWINGER_KINDS[kind].motion.startsWith('spin') ? Math.abs(turned) : Math.hypot(s.a - from, s.b));
      }
      return far;
    };
    const sides = kind === 'seesaw' ? [-1.7, -0.6, 0.6, 1.7] : kind === 'merry' ? [-1.8, -0.7, 0, 0.7, 1.8] : [-0.25, 0, 0.25];
    it.each([0, 1])('from a paintball and from someone running into it (at rest the %s way)', (index) => {
      for (const off of sides)
        for (const dir of [-1, 1]) {
          expect(answer(index, off, [0, -0.1, dir], SWINGERS.paint, false), `paint at ${off}, ${dir}`).toBeGreaterThan(0.17);
          expect(answer(index, off, [0, 0, dir], 5.5 * SWINGERS.bump, true), `bump at ${off}, ${dir}`).toBeGreaterThan(0.25);
        }
    });
  });

  it('asleep, nothing changes', () => {
    const s = restSwinger(def('swing'));
    stepSwinger(def('swing'), s, 1);
    expect(s).toEqual(restSwinger(def('swing')));
  });

  it.each([0, 0.7, Math.PI / 2, Math.PI, -2])('a hanging tyre goes the way it is pushed, at any yaw (%s)', (yaw) => {
    const d = def('tyre', { yaw });
    const s = restSwinger(d);
    const p = at(d);
    pushSwinger(d, s, p.x, p.y, p.z, 0.6, 0, 0.8, 3, false);
    for (let i = 0; i < 15; i++) stepSwinger(d, s, 1 / 60);
    const q = at(d, s);
    expect(q.x).toBeGreaterThan(p.x + 0.1);
    expect(q.z).toBeGreaterThan(p.z + 0.1);
    expect(q.y).toBeGreaterThan(p.y);
  });

  it('a rider leans the way it is pushed', () => {
    const d = def('rider');
    const s = restSwinger(d);
    const p = at(d);
    pushSwinger(d, s, p.x, p.y, p.z, 1, 0, 0, 2, false);
    for (let i = 0; i < 4; i++) stepSwinger(d, s, 1 / 60);
    expect(at(d, s).x).toBeGreaterThan(p.x);
  });

  it('a runner never pushes a swing faster than they run, or brakes it', () => {
    const d = def('swing');
    const s = restSwinger(d);
    for (let i = 0; i < 50; i++) pushSwinger(d, s, 0, 1, 0, 0, 0, -1, 5, true);
    expect(s.va * SWINGER_KINDS.swing.length).toBeCloseTo(5);
    pushSwinger(d, s, 0, 1, 0, 0, 0, -1, 2, true);
    expect(s.va * SWINGER_KINDS.swing.length).toBeCloseTo(5);
  });

  it('the merry-go-round turns with whoever runs round it', () => {
    const d = def('merry');
    const s = restSwinger(d);
    // At +x running towards +z: clockwise from above, which is a negative turn about y.
    pushSwinger(d, s, 2, 3, 0, 0, 0, 1, 4, true);
    expect(s.va).toBeCloseTo(-2);
  });

  it('a seesaw tips over to the painted end and stays there', () => {
    const d = def('seesaw');
    const s = restSwinger(d); // resting with +x up
    expect(s.a).toBeGreaterThan(0);
    pushSwinger(d, s, 1.7, 3, 0, 0, -1, 0, 3, false);
    for (let i = 0; i < 600; i++) stepSwinger(d, s, 1 / 60);
    expect(s.a).toBeCloseTo(-SWINGER_KINDS.seesaw.max);
    expect(s.awake).toBe(false);
  });

  it('segment against sphere: the first point in, nothing behind or beyond, 0 from inside', () => {
    expect(segmentToSphere(0, 0, 0, 0, 0, -1, 10, 0, 0, -5, 1)).toBeCloseTo(4);
    expect(segmentToSphere(0, 0, 0, 0, 0, -1, 3, 0, 0, -5, 1)).toBe(-1);
    expect(segmentToSphere(0, 0, 0, 0, 0, 1, 10, 0, 0, -5, 1)).toBe(-1);
    expect(segmentToSphere(0, 0, -5, 0, 0, 1, 10, 0, 0, -5, 1)).toBe(0);
  });
});
