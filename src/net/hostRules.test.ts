import { describe, expect, it } from 'vitest';
import { InterpBuffer, freshSample } from './interpolation';
import { GATE_BURST, guestMoves, nearBody, pausedFire, PoseClock, PositionHistory, rewindFor, segmentHitsCapsule, ShotGate, SkillGate, type PastBody } from './hostRules';

describe('PoseClock', () => {
  it('measures the time between poses on the guest clock, whatever the network did', () => {
    const c = new PoseClock();
    expect(c.push(1000, 50)).toBe(0);
    // Two poses 33 ms apart on the guest, arriving together on the host: still 33 ms.
    expect(c.push(1033, 50.2)).toBeCloseTo(0.033, 6);
    expect(c.push(1066, 50.2)).toBeCloseTo(0.033, 6);
    // An old or repeated one is dropped.
    expect(c.push(1066, 50.3)).toBe(-1);
    expect(c.push(1040, 50.3)).toBe(-1);
  });
  it('places each pose on the host clock by the smallest delay seen (a late pose keeps its own time)', () => {
    const c = new PoseClock(0);
    c.push(0, 10);
    c.push(100, 10.1);
    expect(c.host).toBeCloseTo(10.1, 6);
    // Held up 300 ms on the network: still placed at its own time.
    c.push(200, 10.5);
    expect(c.host).toBeCloseTo(10.2, 6);
  });
  it('copes with the guest clock wrapping round at 2^32 ms', () => {
    const c = new PoseClock();
    c.push(0xffffffff - 10, 1);
    expect(c.push(20, 1.03)).toBeCloseTo(0.031, 6);
  });
});

describe('ShotGate', () => {
  const rules = { tankSize: 5, fireRate: 6, reloadTime: 1.2 };
  it('lets shots through at the fire rate, a few at once (a slow frame), not a stream faster than that', () => {
    const g = new ShotGate(rules);
    // A slow page: four shots with the same stamp.
    for (let k = 0; k < GATE_BURST; k++) expect(g.starter(10)).toBe('ok');
    expect(g.starter(10)).toBe('rate');
    const h = new ShotGate({ ...rules, tankSize: 100 });
    let ok = 0;
    for (let t = 0; t < 10; t += 0.01) if (h.starter(20 + t) === 'ok') ok++;
    // Ten seconds of 100 tries a second: about the rate (with the slack and the first burst), not 1000.
    expect(ok).toBeLessThanOrEqual(6 * 10 * 1.3 + GATE_BURST + 1);
    expect(ok).toBeGreaterThanOrEqual(6 * 10);
  });
  it('an empty tank fires nothing until it had time to refill', () => {
    const g = new ShotGate(rules);
    let t = 0;
    for (let k = 0; k < 5; k++, t += 0.2) expect(g.starter(t)).toBe('ok');
    expect(g.starter(t)).toBe('tank');
    expect(g.starter(t + 0.2)).toBe('tank');
    expect(g.starter(t + 0.2 + 1.2)).toBe('ok');
  });
  it('pickup blasters at their own rate', () => {
    const g = new ShotGate(rules);
    for (let k = 0; k < GATE_BURST; k++) expect(g.main(5, 1)).toBe('ok');
    expect(g.main(5, 1)).toBe('rate');
    expect(g.main(6, 1)).toBe('ok');
  });
  it('a shot must start near the shooter (generously), never from far away or from bad numbers', () => {
    expect(nearBody(0.3, 1.6, 0, 0, 0, 0, 1.7, 3)).toBe(true);
    expect(nearBody(2.5, 1.6, 0, 0, 0, 0, 1.7, 3)).toBe(true);
    expect(nearBody(8, 1.6, 0, 0, 0, 0, 1.7, 3)).toBe(false);
    expect(nearBody(0, 9, 0, 0, 0, 0, 1.7, 3)).toBe(false);
    expect(nearBody(Number.NaN, 0, 0, 0, 0, 0, 1.7, 3)).toBe(false);
  });
});

describe('the pause boundary', () => {
  it('fire stamped before the pause counts; later fire is dropped', () => {
    expect(pausedFire(41.9, 42, 0.05)).toBe(true);
    expect(pausedFire(42.04, 42, 0.05)).toBe(true);
    expect(pausedFire(42.5, 42, 0.05)).toBe(false);
    expect(pausedFire(Number.NaN, 42, 0.05)).toBe(false);
  });
});

describe('lag compensation', () => {
  it('looks back to what the guest saw, never forward, at most the cap', () => {
    expect(rewindFor(10, 9.95, 0.1, 0.25)).toBeCloseTo(0.15, 9);
    expect(rewindFor(10, 10.5, 0.1, 0.25)).toBe(0);
    expect(rewindFor(10, 8, 0.1, 0.25)).toBe(0.25);
    expect(rewindFor(10, Number.NaN, 0.1, 0.25)).toBe(0);
  });
  it('remembers where everyone was and blends between samples', () => {
    const h = new PositionHistory(2, 8);
    const b: PastBody = { x: 0, y: 0, z: 0, height: 0, out: false };
    expect(h.at(0, 1, b)).toBe(false);
    for (let k = 0; k <= 10; k++) h.record(0, k * 0.1, k, 0, 0, 1.7, false);
    // The ring keeps the last 8 samples (0.3 .. 1.0 s).
    expect(h.at(0, 0.55, b)).toBe(true);
    expect(b.x).toBeCloseTo(5.5, 5);
    expect(h.at(0, 5, b) && b.x).toBe(10);
    expect(h.at(0, 0, b) && b.x).toBeCloseTo(3, 5);
    // The clock standing still (paused) adds nothing.
    h.record(0, 1.0, 99, 0, 0, 1.7, false);
    expect(h.at(0, 1.0, b) && b.x).toBe(10);
    h.record(1, 1, 0, 0, 0, 1.7, true);
    expect(h.at(1, 1, b) && b.out).toBe(true);
    h.clear();
    expect(h.at(0, 1, b)).toBe(false);
  });
  it('a paint segment against an upright capsule: side, top, bottom, a miss, starting inside', () => {
    // Straight at the chest from 5 m away: hits the side at 5 - radius.
    expect(segmentHitsCapsule(-5, 1.2, 0, 1, 0, 0, 10, 0, 0, 0, 1.8, 0.4)).toBeCloseTo(4.6, 6);
    // Too short to reach.
    expect(segmentHitsCapsule(-5, 1.2, 0, 1, 0, 0, 3, 0, 0, 0, 1.8, 0.4)).toBe(-1);
    // Passing beside it.
    expect(segmentHitsCapsule(-5, 1.2, 0.5, 1, 0, 0, 10, 0, 0, 0, 1.8, 0.4)).toBe(-1);
    // Over the head.
    expect(segmentHitsCapsule(-5, 2.3, 0, 1, 0, 0, 10, 0, 0, 0, 1.8, 0.4)).toBe(-1);
    // Dropping onto the head: the top sphere, at 3 - 1.8.
    expect(segmentHitsCapsule(0, 3, 0, 0, -1, 0, 5, 0, 0, 0, 1.8, 0.4)).toBeCloseTo(1.2, 6);
    // Starting inside.
    expect(segmentHitsCapsule(0.1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1.8, 0.4)).toBe(0);
  });
});

describe('SkillGate', () => {
  it("only the skill the person's character has", () => {
    const g = new SkillGate(1);
    expect(g.take(2, 'bubbleShield', 'stomp', 10, 14)).toBe(false);
    expect(g.take(2, 'stomp', 'bouncePad', 10, 10)).toBe(false);
    expect(g.take(2, 'stomp', null, 10, 10)).toBe(false);
    expect(g.take(2, 'stomp', 'stomp', 10, 10)).toBe(true);
  });
  it('not again before the cooldown (less the slack), per person', () => {
    const g = new SkillGate(1);
    expect(g.take(1, 'bubbleShield', 'bubbleShield', 5, 14)).toBe(true);
    expect(g.take(1, 'bubbleShield', 'bubbleShield', 6, 14)).toBe(false);
    expect(g.take(3, 'bubbleShield', 'bubbleShield', 6, 14)).toBe(true);
    expect(g.take(1, 'bubbleShield', 'bubbleShield', 17.9, 14)).toBe(false);
    expect(g.take(1, 'bubbleShield', 'bubbleShield', 18, 14)).toBe(true);
  });
  it('a refused request does not restart the cooldown; a new round starts over', () => {
    const g = new SkillGate(1);
    g.take(1, 'stomp', 'stomp', 0, 10);
    g.take(1, 'stomp', 'stomp', 5, 10);
    expect(g.take(1, 'stomp', 'stomp', 9, 10)).toBe(true);
    g.clear();
    expect(g.take(1, 'stomp', 'stomp', 0.5, 10)).toBe(true);
  });
});

describe('a guest seeker with their eyes covered', () => {
  const pose = (t: number, x: number) => ({ ...freshSample(), t, x });
  it('stays put whatever their page sends, and none of it counts once they may go', () => {
    const buffer = new InterpBuffer(16, { maxExtrapolate: 0.1, maxGap: 1 });
    const out = freshSample();
    buffer.push(pose(1, 5));
    buffer.push(pose(1.1, 9));
    expect(guestMoves(true, buffer, 1.05, out)).toBe(false);
    expect([out.x, buffer.size]).toEqual([0, 0]);
    expect(guestMoves(false, buffer, 1.05, out)).toBe(false);
    buffer.push(pose(2, 3));
    expect(guestMoves(false, buffer, 2, out)).toBe(true);
    expect(out.x).toBe(3);
  });
});
