import { describe, expect, it } from 'vitest';
import { HIDE } from '../../config/constants';
import { loneSeeker, createHide, hiddenFor, hiddenLeft, hideAwards, isHeld, markFound, maySplat, mirrorHide, giveAway, pingsFrom, seekerMask, stepCloseCalls, stepHide, stepNoises, type HideState } from './hideState';

const RULES = { hideTime: 30, seekTime: 180 };
const clock = () => ({ timeLeft: RULES.hideTime, elapsed: 0 });
const seeking = (n = 4, seekers = [0]): { s: HideState; m: { timeLeft: number; elapsed: number } } => {
  const s = createHide(n, seekers, RULES);
  const m = clock();
  stepHide(s, m, 30);
  return { s, m };
};

/** Nobody is down in a tunnel. */
const up = () => false;

describe('hide-and-seek rules', () => {
  it('holds the seekers while everyone hides, then lets them loose', () => {
    const s = createHide(4, [1], RULES);
    const m = clock();
    expect([0, 1, 2, 3].map((i) => isHeld(s, i))).toEqual([false, true, false, false]);
    expect(maySplat(s, 1)).toBe(false);
    expect(markFound(s, 0, 1)).toBe(false);
    expect(stepHide(s, m, 29)).toBeNull();
    expect(stepHide(s, m, 1)).toBe('seek');
    expect(m.timeLeft).toBe(180);
    expect(isHeld(s, 1)).toBe(false);
    expect([0, 1, 2, 3].map((i) => maySplat(s, i))).toEqual([false, true, false, false]);
  });

  it('turns whoever is found into a seeker, once', () => {
    const { s, m } = seeking();
    stepHide(s, m, 12);
    expect(markFound(s, 2, 0)).toBe(true);
    expect(s.foundAt[2]).toBeCloseTo(12);
    expect(s.finds[0]).toBe(1);
    expect(maySplat(s, 2)).toBe(true);
    // Not twice, not a seeker, not by a hider, nobody outside the list.
    expect(markFound(s, 2, 0)).toBe(false);
    expect(markFound(s, 1, 3)).toBe(false);
    expect(markFound(s, 9, 0)).toBe(false);
    // The found one seeks.
    expect(markFound(s, 1, 2)).toBe(true);
    expect(hiddenLeft(s)).toBe(1);
  });

  it('ends when the last hider is found, or with the time', () => {
    const a = seeking(3);
    markFound(a.s, 1, 0);
    expect(stepHide(a.s, a.m, 0.1)).toBeNull();
    markFound(a.s, 2, 1);
    expect(stepHide(a.s, a.m, 0.1)).toBe('found');
    const b = seeking(3);
    markFound(b.s, 1, 0);
    expect(stepHide(b.s, b.m, 179.9)).toBeNull();
    expect(stepHide(b.s, b.m, 0.2)).toBe('time');
    expect(hiddenLeft(b.s)).toBe(1);
  });

  it('a guest: a snapshot older than a find does not make them a hider again', () => {
    const { s } = seeking(4, [1]);
    expect(markFound(s, 0, 1)).toBe(true); // told by the hit event...
    expect(mirrorHide(s, 'seek', 0b0010, 100)).toBe(false); // ...before this older snapshot is read
    expect(s.seeker).toEqual([true, true, false, false]);
    expect(mirrorHide(s, 'seek', 0b0011, 99)).toBe(false);
    expect(mirrorHide(s, 'seek', 0b0111, 98)).toBe(true);
  });

  it('stands still at dt 0 (paused)', () => {
    const { s, m } = seeking();
    const before = JSON.stringify([s, m]);
    for (let i = 0; i < 50; i++) stepHide(s, m, 0);
    expect(JSON.stringify([s, m])).toBe(before);
  });

  it('makes a noise for each hider, more and more often, the same on every device, never for a found one', () => {
    for (let i = 1; i < 8; i++) {
      const { s, m } = seeking(8);
      const at: number[] = [];
      for (let t = 0; t < 179; t += 0.1) {
        stepHide(s, m, 0.1);
        stepNoises(s, up, (k, ping) => {
          if (k !== i) return;
          at.push(s.sought);
          expect(ping).toBe(s.sought >= pingsFrom(180));
        });
      }
      const gaps = at.slice(1).map((t, k) => t - at[k]);
      expect(gaps[0]).toBeGreaterThan(gaps[gaps.length - 1] + 3);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(HIDE.noiseEvery + HIDE.noiseJitter + 0.2);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(HIDE.noiseLate - HIDE.noiseJitter - 0.2);
    }
    expect(pingsFrom(180)).toBe(120);
    expect(pingsFrom(60)).toBe(30);
    const run = (dt: number) => {
      const { s, m } = seeking();
      const heard: string[] = [];
      for (let t = 0; t < 179; t += dt) {
        stepHide(s, m, dt);
        if (t > 60) markFound(s, 2, 0);
        stepNoises(s, up, (i, ping) => heard.push(`${i}${ping ? '!' : ''}`));
      }
      return heard;
    };
    const fine = run(1 / 60);
    expect(fine.filter((x) => x.startsWith('0'))).toEqual([]);
    expect(fine.filter((x) => x.startsWith('1')).length).toBeGreaterThanOrEqual(6);
    expect(fine.filter((x) => x.startsWith('2')).length).toBeLessThan(4);
    // The late ones ping, the early ones don't.
    expect(fine[0]).not.toContain('!');
    expect(fine.some((x) => x.endsWith('!'))).toBe(true);
    expect(run(0.25)).toEqual(fine);
  });

  it('hears someone down in the tunnels often, and lets the tunnels give them away in the end', () => {
    const { s, m } = seeking(3);
    let deep = true;
    let rings = 0;
    const run = (secs: number) => {
      let given = 0;
      for (let t = 0; t < secs; t += 0.05) {
        stepHide(s, m, 0.05);
        given |= stepNoises(s, (i) => deep && i === 1, (i, ping) => (rings += i === 1 && ping ? 1 : 0));
      }
      return given;
    };
    // A quick way through: nothing special.
    expect(run(HIDE.belowEvery - 1)).toBe(0);
    expect(rings).toBe(0);
    expect(run(HIDE.belowTime - HIDE.belowEvery)).toBe(0);
    expect(rings).toBeGreaterThanOrEqual(5);
    // Up for a moment does not start it over; for a while does.
    deep = false;
    run(HIDE.belowGrace + 0.2);
    deep = true;
    expect(run(HIDE.belowTime - 1)).toBe(0);
    expect(run(1.5)).toBe(1 << 1);
    expect(giveAway(s, 1)).toBe(true);
    expect(giveAway(s, 1)).toBe(false);
    expect([s.seeker[1], s.finds]).toEqual([true, [0, 0, 0]]);
    expect(s.foundAt[1]).toBeGreaterThan(80);
  });

  it('makes up for a page that stood still with one noise', () => {
    const { s, m } = seeking(2);
    stepHide(s, m, 100);
    const heard: number[] = [];
    stepNoises(s, up, (i) => heard.push(i));
    expect(heard).toEqual([1]);
  });

  it('counts a close call when a seeker comes near and leaves without finding', () => {
    const { s } = seeking(2);
    const at = (x: number) => stepCloseCalls(s, [{ x, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], () => true);
    at(20);
    at(3);
    at(6);
    expect(s.closeCalls[1]).toBe(0);
    at(9);
    at(10);
    expect(s.closeCalls[1]).toBe(1);
    // A seeker still in their "Found!" moment, or a floor up, is not near.
    stepCloseCalls(s, [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], () => false);
    stepCloseCalls(s, [{ x: 0, y: 6, z: 0 }, { x: 0, y: 0, z: 0 }], () => true);
    expect(s.near[1]).toBe(false);
  });

  it("gives a guest the host's phase, roles and clock, late joiners included", () => {
    const { s, m } = seeking(5, [0, 3]);
    stepHide(s, m, 70);
    markFound(s, 1, 3);
    const g = createHide(5, [0, 3], RULES);
    expect(mirrorHide(g, s.phase, seekerMask(s), m.timeLeft)).toBe(true);
    expect(g.seeker).toEqual(s.seeker);
    expect(g.sought).toBeCloseTo(70);
    const heard: number[] = [];
    stepNoises(g, up, (i) => heard.push(i));
    expect(heard).toEqual([]);
    expect(mirrorHide(g, 'seek', seekerMask(s), m.timeLeft - 0.05)).toBe(false);
    // The clock on the wire is rounded: time sought never goes back.
    const before = g.sought;
    mirrorHide(g, 'seek', seekerMask(s), m.timeLeft + 0.05);
    expect(g.sought).toBe(before);
  });

  it('gives awards to the longest hidden, the best finder and the sneakiest', () => {
    const { s, m } = seeking(4);
    stepHide(s, m, 40);
    markFound(s, 1, 0);
    s.closeCalls[3] = 2;
    stepHide(s, m, 60);
    expect(hiddenFor(s, 0)).toBe(0);
    expect(hiddenFor(s, 1)).toBeCloseTo(40);
    expect(hiddenFor(s, 2)).toBeCloseTo(100);
    expect(hideAwards(s).map((a) => [a.title, a.winner, a.value])).toEqual([
      ['Best Hider', 3, 100],
      ['Best Seeker', 0, 1],
      ['Sneakiest', 3, 2],
    ]);
    const none = createHide(3, [0], RULES);
    expect(hideAwards(none).map((a) => a.winner)).toEqual([-1, -1, -1]);
  });
});

describe('the only seeker', () => {
  it('is one with no other seeker around', () => {
    expect(loneSeeker(0b0010, 1, () => true)).toBe(true);
    expect(loneSeeker(0b0110, 1, () => true)).toBe(false);
    expect(loneSeeker(0b0110, 1, (i) => i !== 2)).toBe(true);
    expect(loneSeeker(0b0110, 0, () => false)).toBe(false);
  });
});
