import { describe, expect, it } from 'vitest';
import { PAINT } from '../../config/constants';
import { fullTank, refillProgress, sputterDue, stepTank, type TankInput, type TankState } from './tank';

const cfg = { tankSize: 30, fireRate: 6, reloadTime: 1.2 };
const dt = 1 / 60;
const held: TankInput = { triggerHeld: true, reloadPressed: false, pulses: 0 };
const idle: TankInput = { triggerHeld: false, reloadPressed: false, pulses: 0 };

/** Runs `seconds` of steps with the same input; returns the end state and shots fired. */
function run(state: TankState, input: TankInput, seconds: number) {
  let fired = 0;
  let s = state;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const r = stepTank(s, input, dt, cfg);
    s = r.state;
    fired += r.fired;
  }
  return { s, fired };
}

describe('paint tank', () => {
  it('uses the tuned numbers from constants', () => {
    expect(PAINT.tankSize).toBe(30);
    expect(PAINT.fireRate).toBe(6);
    expect(PAINT.reloadTime).toBe(1.2);
  });

  it('fires the first shot at once, then 6 shots a second while held', () => {
    const first = stepTank(fullTank(cfg), held, dt, cfg);
    expect(first.fired).toBe(1);
    const { fired } = run(fullTank(cfg), held, 2);
    expect(fired).toBe(12);
  });

  it('cannot fire faster than the fire rate by tapping', () => {
    let s = fullTank(cfg);
    let fired = 0;
    for (let i = 0; i < 60; i++) {
      const r = stepTank(s, i % 2 ? idle : held, dt, cfg);
      s = r.state;
      fired += r.fired;
    }
    expect(fired).toBeLessThanOrEqual(6);
  });

  it('runs dry after 30 shots, refills by itself in 1.2 s, then fires again', () => {
    let { s, fired } = run(fullTank(cfg), held, 4.85); // 30 shots take 29/6 ≈ 4.83 s
    expect(fired).toBe(30);
    expect(s.shots).toBe(0);
    expect(s.reloading).toBeGreaterThan(0);
    ({ s, fired } = run(s, held, 1.1));
    expect(fired).toBe(0); // still refilling
    ({ s, fired } = run(s, idle, 0.2));
    expect(s.shots).toBe(30);
    expect(s.reloading).toBe(0);
    expect(stepTank(s, held, dt, cfg).fired).toBe(1);
  });

  it('refills on R, blocks firing meanwhile, and ignores R on a full tank', () => {
    expect(stepTank(fullTank(cfg), { ...idle, reloadPressed: true }, dt, cfg).state.reloading).toBe(0);
    let { s } = run(fullTank(cfg), held, 1); // 6 shots
    expect(s.shots).toBe(24);
    const r = stepTank(s, { ...held, reloadPressed: true }, dt, cfg);
    expect(r.fired).toBe(0);
    expect(r.state.reloading).toBeCloseTo(1.2);
    s = r.state;
    expect(refillProgress(s, cfg)).toBeCloseTo(0);
    let refilledSeen = false;
    for (let i = 0; i < 80; i++) {
      const step = stepTank(s, idle, dt, cfg);
      s = step.state;
      refilledSeen ||= step.refilled;
    }
    expect(refilledSeen).toBe(true);
    expect(s.shots).toBe(30);
    expect(refillProgress(s, cfg)).toBe(1);
  });

  it('fires queued pulses one at a time at the fire rate and consumes them', () => {
    let s = fullTank(cfg);
    let pulses = 3;
    let fired = 0;
    let steps = 0;
    while (pulses > 0 && steps < 600) {
      const r = stepTank(s, { triggerHeld: false, reloadPressed: false, pulses }, dt, cfg);
      s = r.state;
      pulses -= r.pulsesUsed;
      fired += r.fired;
      steps++;
    }
    expect(fired).toBe(3);
    expect(steps).toBe(21); // shots at steps 1, 11 and 21
  });
});

describe('empty-tank sputter', () => {
  it('coughs at once when the trigger is held while refilling, then every `every` s, and stops when let go', () => {
    const timer = { t: 0 };
    const dt = 1 / 60;
    let n = 0;
    for (let k = 0; k < 60; k++) if (sputterDue(timer, true, dt, 0.25)) n++;
    expect(n).toBe(4); // at 0, 0.25, 0.5, 0.75 s
    expect(sputterDue(timer, false, dt, 0.25)).toBe(false);
    expect(sputterDue(timer, true, dt, 0.25)).toBe(true); // a new press coughs at once
  });
});
