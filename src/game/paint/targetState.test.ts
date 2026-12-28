import { describe, expect, it } from 'vitest';
import { TARGETS } from '../../config/constants';
import { freshTarget, hitTarget, outProgress, tickTarget, type TargetRules, type TargetState } from './targetState';

const BUDDY: TargetRules = { hitsToOut: TARGETS.buddyHits, respawnTime: TARGETS.buddyRespawn };
const BALLOON: TargetRules = { hitsToOut: TARGETS.balloonHits, respawnTime: TARGETS.balloonRespawn };

/** Ticks a copy (tickTarget updates in place), so one state can be ticked for different times. */
const tickFor = (start: TargetState, seconds: number, dt = 1 / 60) => {
  const s = { ...start };
  let respawned = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) if (tickTarget(s, dt)) respawned++;
  return { s, respawned };
};

describe('target state machine (practice buddy: 3 splats, back after 3 s)', () => {
  it('counts splats, paints out on the third, ignores hits while out', () => {
    let s = freshTarget();
    let r = hitTarget(s, BUDDY);
    expect(r.result).toBe('splat');
    r = hitTarget(r.state, BUDDY);
    expect(r.result).toBe('splat');
    expect(r.state.hits).toBe(2);
    r = hitTarget(r.state, BUDDY);
    expect(r.result).toBe('out');
    expect(r.state.status).toBe('out');
    s = r.state;
    expect(hitTarget(s, BUDDY)).toEqual({ state: s, result: 'ignored' });
  });

  it('comes back clean after 3 s, exactly once', () => {
    let s = freshTarget();
    for (let i = 0; i < 3; i++) s = hitTarget(s, BUDDY).state;
    let t = tickFor(s, 2.9);
    expect(t.s.status).toBe('out');
    expect(outProgress(t.s, BUDDY)).toBeGreaterThan(0.9);
    t = tickFor(t.s, 0.2);
    expect(t.respawned).toBe(1);
    expect(t.s).toEqual(freshTarget());
    expect(outProgress(t.s, BUDDY)).toBe(1);
  });

  it('ticking a target in play changes nothing', () => {
    const s = hitTarget(freshTarget(), BUDDY).state;
    const before = { ...s };
    expect(tickTarget(s, 10)).toBe(false);
    expect(s).toEqual(before);
  });
});

describe('balloon timing (1 splat pops it, back after ~4 s)', () => {
  it('pops on the first hit and floats back after 4 s', () => {
    const popped = hitTarget(freshTarget(), BALLOON);
    expect(popped.result).toBe('out');
    expect(tickFor(popped.state, 3.95).s.status).toBe('out');
    const back = tickFor(popped.state, 4.02);
    expect(back.s.status).toBe('ready');
    expect(back.respawned).toBe(1);
  });

  it('respawns with a big frame step too', () => {
    const popped = hitTarget(freshTarget(), BALLOON).state;
    expect(tickTarget(popped, 5)).toBe(true);
    expect(popped).toEqual(freshTarget());
  });
});
