import { describe, expect, it } from 'vitest';
import { NET } from '../config/constants';
import { GuestRetry } from './guestRetry';

const limits = { timeout: 8, first: 0.5, maxEvery: 3, giveUpAfter: 60 };

describe('GuestRetry', () => {
  it('a new socket gets its own silence clock (an old outage never kills it before its welcome)', () => {
    const r = new GuestRetry(limits);
    r.reset(0);
    expect(r.silent(9)).toBe(true);
    r.opened(9);
    expect(r.silent(9.1)).toBe(false);
    expect(r.silent(16.9)).toBe(false);
    expect(r.silent(17.1)).toBe(true);
  });

  it('hearing from the host keeps the connection alive', () => {
    const r = new GuestRetry(limits);
    r.reset(0);
    r.heard(7);
    expect(r.silent(14)).toBe(false);
    expect(r.quietFor(14)).toBe(7);
  });

  it('backs off from the first delay, doubling, capped', () => {
    const r = new GuestRetry(limits);
    r.reset(0);
    const delays: number[] = [];
    let t = 10;
    for (let k = 0; k < 6; k++) {
      const d = r.next(t)!;
      delays.push(d);
      t += d;
    }
    expect(delays).toEqual([0.5, 1, 2, 3, 3, 3]);
  });

  it('keeps trying until the place is no longer held, then gives up', () => {
    const r = new GuestRetry(limits);
    r.reset(0);
    let t = 10;
    let tries = 0;
    let d = r.next(t);
    while (d !== null) {
      tries++;
      t += d;
      d = r.next(t);
    }
    expect(t - 10).toBeGreaterThanOrEqual(60);
    expect(t - 10).toBeLessThan(60 + limits.maxEvery);
    expect(tries).toBeGreaterThan(15);
  });

  it('a welcome starts over: the next outage gets the full time and the short first delay again', () => {
    const r = new GuestRetry(limits);
    r.reset(0);
    for (let t = 0; t < 50; t += 3) r.next(t);
    r.welcomed(50);
    expect(r.next(100)).toBe(0.5);
    expect(r.next(159)).not.toBeNull();
    expect(r.next(160)).toBeNull();
  });

  it('the real numbers keep trying for the whole away time, at most maxEvery apart', () => {
    expect(NET.reconnectMaxEvery).toBeLessThanOrEqual(3);
    expect(NET.reconnectFirst).toBeLessThanOrEqual(NET.reconnectMaxEvery);
    const r = new GuestRetry({ timeout: NET.timeout, first: NET.reconnectFirst, maxEvery: NET.reconnectMaxEvery, giveUpAfter: NET.awayTimeout });
    r.reset(0);
    let t = 0;
    let d = r.next(t);
    while (d !== null) {
      expect(d).toBeLessThanOrEqual(NET.reconnectMaxEvery);
      t += d;
      d = r.next(t);
    }
    expect(t).toBeGreaterThanOrEqual(NET.awayTimeout);
  });
});
