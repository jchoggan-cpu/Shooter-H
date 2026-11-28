import { describe, expect, it } from 'vitest';
import { blasterDef } from './gearDefs';
import { pelletDirection, throwPitch } from './patterns';
import { cancelTrigger, freshTrigger, stepTrigger } from './trigger';

const DT = 1 / 60;
/** Holds (or not) the trigger for `seconds`; returns the shots fired and the last step's result values. */
function run(id: Parameters<typeof blasterDef>[0], seconds: number, held: boolean | ((t: number) => boolean), paint = 999, s = freshTrigger()) {
  const def = blasterDef(id);
  let fired = 0;
  let busy = false;
  let charge = 0;
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    const r = stepTrigger(s, def, typeof held === 'function' ? held(t) : held, 0, paint - fired, DT);
    fired += r.fired;
    busy = r.busy;
    if (r.fired) charge = r.charge;
  }
  return { fired, busy, charge, s };
}

describe('gear triggers', () => {
  it('cancel drops a charge or spin-up without firing, and never shortens the cooldown', () => {
    const d = blasterDef('longDrip');
    const charging = run('longDrip', d.chargeTime! * 0.9, true);
    expect(charging.s.charge).toBeGreaterThan(0.5);
    cancelTrigger(charging.s);
    // Let go after the cancel: no drop flies.
    expect(run('longDrip', 0.5, false, 999, charging.s).fired).toBe(0);
    const spun = run('rapidSplatter', blasterDef('rapidSplatter').spinUp! + 0.2, true);
    const cooldown = spun.s.cooldown;
    cancelTrigger(spun.s);
    expect(spun.s.spin).toBe(0);
    expect(spun.s.cooldown).toBe(cooldown);
    expect(run('rapidSplatter', DT, true, 999, spun.s).fired).toBe(0); // has to spin up again
  });

  it('a rate share slows every mode (a bot level\'s fire limit)', () => {
    const slow = (id: Parameters<typeof blasterDef>[0], seconds: number) => {
      const s = freshTrigger();
      const def = blasterDef(id);
      let fired = 0;
      for (let t = 0; t < seconds - 1e-9; t += DT) fired += stepTrigger(s, def, id === 'longDrip' ? s.charge < 0.99 : true, 0, 999, DT, 0.4).fired;
      return fired;
    };
    expect(slow('hoseSprayer', 1)).toBeLessThanOrEqual(Math.ceil(24 * 0.4));
    expect(slow('bloopPump', 5)).toBeLessThanOrEqual(Math.ceil(5 * blasterDef('bloopPump').fireRate * 0.4));
    expect(slow('rapidSplatter', 3)).toBeLessThan(run('rapidSplatter', 3, true).fired * 0.5);
    // The Long Drip charges 0.4 times as fast.
    expect(slow('longDrip', blasterDef('longDrip').chargeTime! * 1.2)).toBe(0);
  });

  it('auto and stream fire at their rate, the first shot at once', () => {
    expect(run('hoseSprayer', DT, true).fired).toBe(1);
    expect(run('hoseSprayer', 1, true).fired).toBe(24);
  });

  it('pump: one blast per pump at the slow rate', () => {
    const r = run('bloopPump', 2, true);
    expect(r.fired).toBe(Math.ceil(2 * blasterDef('bloopPump').fireRate));
  });

  it('spin: nothing until spun up, then fast; spins down when let go', () => {
    const d = blasterDef('rapidSplatter');
    expect(run('rapidSplatter', d.spinUp! - 0.05, true).fired).toBe(0);
    const r = run('rapidSplatter', d.spinUp! + 1, true);
    expect(r.fired).toBeGreaterThanOrEqual(d.fireRate - 1);
    expect(r.fired).toBeLessThanOrEqual(d.fireRate + 1);
    expect(r.busy).toBe(true);
    const after = run('rapidSplatter', 0.1, false, 999, r.s);
    expect(after.s.spin).toBeLessThan(1);
    expect(after.fired).toBe(0);
  });

  it('charge: holding charges without firing; letting go fires once with that charge; a tap fires a weak drop', () => {
    const d = blasterDef('longDrip');
    const held = run('longDrip', 0.5, true);
    expect(held.fired).toBe(0);
    expect(held.busy).toBe(true);
    expect(held.s.charge).toBeCloseTo(0.5 / d.chargeTime!, 1);
    const full = run('longDrip', 1.5, (t) => t < 1.2);
    expect(full.fired).toBe(1);
    expect(full.charge).toBe(1);
    const tap = run('longDrip', 0.2, (t) => t < DT);
    expect(tap.fired).toBe(1);
    expect(tap.charge).toBeLessThan(0.05);
  });

  it('charge: waits 1/fireRate after a shot before charging again', () => {
    const d = blasterDef('longDrip');
    // Tap, then hold again for less than the wait: no charge builds yet.
    const wait = 1 / d.fireRate;
    const r = run('longDrip', wait - 0.05, (t) => t < DT || t > 0.05);
    expect(r.fired).toBe(1);
    expect(r.s.charge).toBe(0);
    const later = run('longDrip', wait + 0.3, (t) => t < DT || t > 0.05);
    expect(later.s.charge).toBeGreaterThan(0.1);
  });

  it('never fires more than the paint left', () => {
    expect(run('rapidSplatter', 3, true, 5).fired).toBe(5);
    expect(run('hoseSprayer', 3, true, 0).fired).toBe(0);
    expect(run('longDrip', 2, (t) => t < 1.2, 0).fired).toBe(0);
  });

  it('queued pulses fire like a held trigger (the test hooks); a charge pulse is a full charge', () => {
    const s = freshTrigger();
    const d = blasterDef('longDrip');
    let pulses = 1;
    let fired = 0;
    let charge = 0;
    for (let i = 0; i < 120; i++) {
      const r = stepTrigger(s, d, false, pulses, 10, DT);
      pulses -= r.pulsesUsed;
      fired += r.fired;
      if (r.fired) charge = r.charge;
    }
    expect(fired).toBe(1);
    expect(charge).toBe(1);
    expect(pulses).toBe(0);
  });
});

describe('spread patterns', () => {
  const fwd = { x: 0, y: 0, z: -1 };
  it('puts one pellet down the middle and the rest in an even ring inside the spread', () => {
    const d = blasterDef('bloopPump');
    const out = { x: 0, y: 0, z: 0 };
    const angles: number[] = [];
    const around: number[] = [];
    for (let k = 0; k < d.pellets; k++) {
      pelletDirection(fwd, d.spread, k, d.pellets, 0.3, 0, 0, out);
      angles.push(Math.acos(-out.z));
      around.push(Math.atan2(out.y, out.x));
      expect(Math.hypot(out.x, out.y, out.z)).toBeCloseTo(1, 6);
    }
    expect(angles[0]).toBeCloseTo(0, 6);
    for (let k = 1; k < d.pellets; k++) {
      expect(angles[k]).toBeCloseTo(d.spread * 0.75, 3);
      expect(angles[k]).toBeLessThanOrEqual(d.spread);
    }
    // Evenly round the ring: neighbours 2π / (n - 1) apart.
    const steps = around.slice(1).map((a, i, arr) => {
      const next = arr[(i + 1) % arr.length];
      return (((next - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    });
    for (const st of steps) expect(Math.min(st, Math.PI * 2 - st)).toBeCloseTo((Math.PI * 2) / (d.pellets - 1), 3);
  });

  it('jitter stays within a quarter of the spread', () => {
    const out = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 50; i++) {
      pelletDirection(fwd, 0.1, 0, 8, 0, Math.random(), Math.random(), out);
      expect(Math.acos(-out.z)).toBeLessThanOrEqual(0.025 + 1e-6);
    }
  });

  it('works when aiming straight up', () => {
    const out = { x: 0, y: 0, z: 0 };
    pelletDirection({ x: 0, y: 1, z: 0 }, 0.1, 3, 8, 0, 0, 0, out);
    expect(Math.acos(out.y)).toBeCloseTo(0.075, 3);
  });

  it('throw pitch: lands on the spot (low and high arc), and null out of reach', () => {
    const v = 14;
    const g = 9.81;
    for (const [dist, dy] of [
      [10, 0],
      [15, -2],
      [8, 1.5],
    ]) {
      for (const high of [false, true]) {
        const a = throwPitch(dist, dy, v, g, high)!;
        expect(a).not.toBeNull();
        // Height when it has travelled `dist` horizontally.
        const t = dist / (v * Math.cos(a));
        expect(v * Math.sin(a) * t - 0.5 * g * t * t).toBeCloseTo(dy, 4);
      }
      expect(throwPitch(dist, dy, v, g, true)!).toBeGreaterThan(throwPitch(dist, dy, v, g, false)!);
    }
    expect(throwPitch(100, 0, v, g)).toBeNull();
  });
});
