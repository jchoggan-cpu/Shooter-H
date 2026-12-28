import { describe, expect, it } from 'vitest';
import { RingSlots } from './ringBuffer';

describe('RingSlots (splat ring buffer)', () => {
  it('hands out slots in order, then recycles the oldest', () => {
    const r = new RingSlots(3);
    expect([r.next(), r.next(), r.next(), r.next(), r.next()]).toEqual([0, 1, 2, 0, 1]);
    expect(r.total).toBe(5);
    expect(r.used).toBe(3);
  });

  it('finds the newest and older items and forgets recycled ones', () => {
    const r = new RingSlots(600);
    for (let i = 0; i < 1000; i++) r.next();
    expect(r.used).toBe(600);
    expect(r.slotOf(0)).toBe(999 % 600);
    expect(r.slotOf(599)).toBe(400 % 600);
    expect(r.slotOf(600)).toBe(-1);
  });

  it('clears and rejects bad capacities', () => {
    const r = new RingSlots(2);
    r.next();
    r.clear();
    expect(r.used).toBe(0);
    expect(r.next()).toBe(0);
    expect(() => new RingSlots(0)).toThrow();
  });
});
