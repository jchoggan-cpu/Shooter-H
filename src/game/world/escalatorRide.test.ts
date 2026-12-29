import { describe, expect, it } from 'vitest';
import { ESCALATOR, MOVE } from '../../config/constants';
import { freshFeet, stepFeet } from '../audio/feet';
import { BELT_SPEED } from './detail/detailMaterial';
import { stepTravel, type EscalatorDef } from './detail/escalator';
import { beltSpeed, beltSpeedAt, carriedBy, beltUnder, endRide, freshRide, overBelt, stepRide } from './escalatorRide';
import { mallMap } from './maps/mall';
import { NOT_IN_LIFT, NOT_ON_STEPS, noGearAt } from './noGear';

const all = mallMap.detail!.escalators!;
/** World x and the ramp's height `s` m along the run. */
const at = (d: EscalatorDef, s: number) => [d.position[0] + d.dir * s, d.position[1] + (s * d.rise) / d.run] as const;
/** Someone `s` m along who does nothing but walk at `walk` m/s up the run, for `seconds`; feet follow the ground. */
function go(d: EscalatorDef, s: number, seconds: number, dt: number, walk = 0) {
  const r = freshRide();
  let [x] = at(d, s);
  const ground = (q: number) => d.position[1] + (Math.min(d.run, Math.max(0, q)) * d.rise) / d.run;
  let far = 0;
  for (let t = 0; t < seconds; t += dt) {
    const q = (x - d.position[0]) * d.dir;
    const y = ground(q) + 0.08;
    stepRide(r, all, x, y, d.position[2] + 0.3, 0, true, dt);
    expect(y + r.dy).toBeCloseTo(ground(q + r.dx * d.dir) + 0.08, 5); // along the slope, and level past the ends
    x += r.dx + walk * d.dir * dt;
    far = Math.max(far, Math.abs(r.dx) / dt);
  }
  return { s: (x - d.position[0]) * d.dir, far, r };
}

describe('escalators carry people', () => {
  it('has one speed for drawing and carrying, slower than crouch-walking', () => {
    expect(BELT_SPEED).toBe(ESCALATOR.speed);
    expect(ESCALATOR.speed).toBeLessThan(MOVE.crouchSpeed * 0.6);
    for (const d of all) expect(beltSpeed(d) * d.dir).toBeCloseTo(stepTravel(d, 1), 6);
    expect(all.map((d) => `${d.id} ${d.travel} ${Math.sign(beltSpeed(d))}`)).toEqual(['p-esc-a up 1', 't-esc-a up -1', 'p-esc-b down 1', 't-esc-b down -1']);
  });

  it.each([1 / 60, 1 / 30, 1 / 15])('takes a stander from one end to just past the other, on all four (steps of %f s)', (dt) => {
    for (const d of all) {
      const up = d.travel === 'up';
      const end = go(d, up ? 0.1 : d.run - 0.1, d.run / ESCALATOR.speed + 3, dt);
      const past = up ? end.s - d.run : -end.s;
      expect(past, d.id).toBeGreaterThan(0.3);
      expect(past, d.id).toBeLessThan(0.55);
      expect(end.r.vx).toBe(0); // and stands still there
      expect(end.far).toBeLessThanOrEqual(ESCALATOR.speed + 1e-9);
    }
  });

  it('moves exactly with the step underfoot once up to speed', () => {
    for (const d of all) {
      const r = freshRide();
      const [x, y] = at(d, d.run / 2);
      for (let k = 0; k < 20; k++) stepRide(r, all, x, y + 0.08, d.position[2], 0, true, 1 / 60);
      expect(r.dx * d.dir).toBeCloseTo(stepTravel(d, 1 / 60), 9);
      expect(r.dy).toBeCloseTo((stepTravel(d, 1 / 60) * d.rise) / d.run, 9);
    }
  });

  it('can be walked against, crouched too, and lets go at once at the end', () => {
    for (const d of all) {
      const up = d.travel === 'up';
      for (const v of [MOVE.walkSpeed, MOVE.crouchSpeed]) {
        const end = go(d, up ? d.run + 0.5 : -0.5, (d.run + 1) / (v - ESCALATOR.speed) + 0.2, 1 / 60, up ? -v : v);
        expect(up ? -end.s : end.s - d.run, `${d.id} at ${v}`).toBeGreaterThan(0);
        expect(end.r.vx).toBe(0);
      }
    }
  });

  it('stands still while the clock does, and a corrected clock never throws anyone', () => {
    const d = all[0];
    const [x, y] = at(d, 3);
    const r = freshRide();
    for (let k = 0; k < 20; k++) stepRide(r, all, x, y, d.position[2], 0, true, 1 / 60);
    for (const dt of [0, -2]) {
      expect(stepRide(r, all, x, y, d.position[2], 0, true, dt)).toBe(false);
      expect([r.dx, r.dy]).toEqual([0, 0]);
    }
    stepRide(r, all, x, y, d.position[2], 0, true, 30);
    expect(Math.abs(r.dx)).toBeLessThan(0.07);
  });

  it('keeps the speed through a jump, level, and rolls out on the floor', () => {
    const d = all[0];
    const [x, y] = at(d, 3);
    const r = freshRide();
    for (let k = 0; k < 20; k++) stepRide(r, all, x, y, d.position[2], 0, true, 1 / 60);
    stepRide(r, all, x, y + 0.1, d.position[2], 6, true, 1 / 60); // the take-off step still touches
    expect(r.on).toBe(false);
    for (let k = 0; k < 30; k++) stepRide(r, all, x, y + 1, d.position[2], 2, false, 1 / 60);
    expect(r.dx).toBeCloseTo(beltSpeed(d) / 60, 9);
    expect(r.dy).toBe(0);
    for (let k = 0; k < 60; k++) stepRide(r, all, 0, 0, 9, 0, true, 1 / 60);
    expect(r.vx).toBe(0);
    endRide(r);
    expect(r).toEqual(freshRide());
  });

  it('only carries on the steps: not beside, below, above or past them', () => {
    all.forEach((d, i) => {
      const [x, y] = at(d, d.run / 2);
      const z = d.position[2];
      expect(beltUnder(all, x, y + 0.12, z)).toBe(i);
      expect(beltUnder(all, x, y, z + 0.99)).toBe(i);
      for (const [px, py, pz] of [[x, y, z + 1.1], [x, y - 1, z], [x, y + 1, z], [x, y + 5, z], [at(d, -0.05)[0], d.position[1], z], [at(d, d.run + 0.05)[0], d.position[1] + d.rise, z]])
        expect(beltUnder(all, px, py, pz)).toBe(-1);
      expect(beltSpeedAt(mallMap, x, y, z)).toBe(beltSpeed(d));
    });
    expect(beltUnder(undefined, 0, 0, 0)).toBe(-1);
  });
});

describe('footsteps', () => {
  /** Footsteps in 10 s of somebody moving `moved` m/s with own speed `own` on steps running at `belt`. */
  const steps = (moved: number, own: number, belt: number) => {
    const f = freshFeet();
    let [x, carried, n] = [0, 0, 0];
    stepFeet(f, 0, 0, 0, true, false, false, 1, 1 / 60);
    for (let k = 0; k < 600; k++) {
      x += moved / 60;
      carried += carriedBy(belt / 60, moved / 60 - own / 60);
      if (stepFeet(f, x - carried, 0, 0, true, false, false, 1, 1 / 60).event === 'step') n++;
    }
    return n;
  };
  it('come from walking only: none riding, held up at the end, or away; the usual ones walking either way', () => {
    for (const b of [1, -1]) {
      expect(steps(b, 0, b)).toBe(0);
      expect(steps(0, 0, b)).toBe(0);
      const walking = steps(5.5, 5.5, 0);
      expect(steps(5.5 + b, 5.5, b)).toBe(walking);
      expect(walking).toBeGreaterThan(20);
    }
  });
});

describe('gear on the steps', () => {
  it('is refused on them and at their ends, but not beside them or on another floor', () => {
    for (const d of all) {
      const z = d.position[2];
      for (const s of [-0.2, 0, d.run / 2, d.run + 0.2]) {
        const [x, y] = at(d, Math.min(d.run, Math.max(0, s)));
        expect(noGearAt(mallMap, x + (s < 0 ? -0.2 * d.dir : s > d.run ? 0.2 * d.dir : 0), y, z, 0.35)).toBe(NOT_ON_STEPS);
      }
      const [x, y] = at(d, d.run / 2);
      expect(overBelt(mallMap, x, y, z + 1.3)).toBe(false);
      expect(overBelt(mallMap, x, d.position[1] + d.rise + 5, z)).toBe(false);
      expect(overBelt(mallMap, at(d, d.run + 1)[0], d.position[1] + d.rise, z)).toBe(false);
    }
    const m = mallMap.movers![0];
    expect(noGearAt(mallMap, m.x, 0, m.z, 0.3)).toBe(NOT_IN_LIFT);
    expect(noGearAt(mallMap, 0, 5, 3, 0.3)).toBeNull();
  });
});
