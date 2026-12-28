import { describe, expect, it } from 'vitest';
import { QUALITY } from '../config/constants';
import { FrameWatch, pickQuality, tierBelow, tierSettings } from './quality';

describe('pickQuality', () => {
  it('starts phones and tablets at the phone tier (adaptive) and computers at high', () => {
    expect(pickQuality('', { touch: true })).toEqual({ tier: 'medium', auto: true, lowfx: false });
    expect(pickQuality('?map=village', { touch: false })).toEqual({ tier: 'high', auto: false, lowfx: false });
  });

  it('?quality overrides the device and turns adapting off; nonsense is ignored', () => {
    expect(pickQuality('?quality=high', { touch: true })).toEqual({ tier: 'high', auto: false, lowfx: false });
    expect(pickQuality('?quality=low', { touch: false })).toEqual({ tier: 'low', auto: false, lowfx: false });
    expect(pickQuality('?quality=medium&lowfx', { touch: false })).toEqual({ tier: 'medium', auto: false, lowfx: false });
    expect(pickQuality('?quality=ultra', { touch: false })).toEqual({ tier: 'high', auto: false, lowfx: false });
  });

  it('?lowfx keeps its old meaning (its own profile, never adapted)', () => {
    expect(pickQuality('?lowfx', { touch: false })).toEqual({ tier: 'low', auto: false, lowfx: true });
    expect(pickQuality('?lowfx', { touch: true })).toEqual({ tier: 'low', auto: false, lowfx: true });
    const l = tierSettings('low', true);
    expect(l).toEqual(QUALITY.lowfx);
    expect(l.shadowMapSize).toBe(2048);
    expect(l.maxDpr).toBe(2);
    expect(l.effects).toBe('none');
    expect(l.decorDensity).toBe(0.5);
  });

  it('every tier keeps the colour grading (no tier drops the effect chain; only ?lowfx does)', () => {
    for (const t of ['high', 'medium', 'low'] as const) expect(tierSettings(t).effects).not.toBe('none');
  });
});

describe('tiers', () => {
  it('steps down high → medium → low and stops', () => {
    expect(tierBelow('high')).toBe('medium');
    expect(tierBelow('medium')).toBe('low');
    expect(tierBelow('low')).toBeNull();
  });

  it('each tier down is never heavier than the one above', () => {
    const order = ['high', 'medium', 'low'] as const;
    for (let i = 1; i < order.length; i++) {
      const a = tierSettings(order[i - 1]);
      const b = tierSettings(order[i]);
      expect(b.maxDpr).toBeLessThanOrEqual(a.maxDpr);
      expect(b.shadowMapSize).toBeLessThanOrEqual(a.shadowMapSize);
      expect(b.decorDensity).toBeLessThanOrEqual(a.decorDensity);
      expect(b.weather).toBeLessThanOrEqual(a.weather);
      expect(b.ragdolls).toBeLessThanOrEqual(a.ragdolls);
    }
    expect(tierSettings('medium').maxDpr).toBeGreaterThanOrEqual(1.25);
    expect(tierSettings('medium').maxDpr).toBeLessThanOrEqual(1.5);
  });
});

describe('FrameWatch (adaptive step-down)', () => {
  const t = { warmup: 1, window: 2, stepDownMs: 30, ignoreAbove: 0.5 };
  const feed = (w: FrameWatch, dt: number, seconds: number) => {
    let fired = 0;
    for (let s = 0; s < seconds; s += dt) if (w.push(dt)) fired++;
    return fired;
  };

  it('never steps down while frames are fast', () => {
    expect(feed(new FrameWatch(t), 1 / 60, 30)).toBe(0);
  });

  it('steps down once per slow window after the warm-up, and warms up again after', () => {
    const w = new FrameWatch(t);
    expect(feed(w, 0.04, 0.99)).toBe(0); // still warming up
    expect(feed(w, 0.04, 3.2)).toBe(1); // one full slow window
    expect(feed(w, 0.04, 0.9)).toBe(0); // warming up again
  });

  it('ignores long hitches (tab switches, loading)', () => {
    const w = new FrameWatch(t);
    feed(w, 1 / 60, 1.2);
    for (let i = 0; i < 20; i++) expect(w.push(2)).toBe(false);
    expect(feed(w, 1 / 60, 5)).toBe(0);
  });

  it('starts over whenever nobody is playing (menus, pause, loading), so those frames never count', () => {
    const w = new FrameWatch(t);
    feed(w, 0.04, 2.5); // warmed up and most of a slow window gathered
    expect(w.push(0.04, false)).toBe(false); // paused
    expect(feed(w, 0.04, 2.9)).toBe(0); // warming up again, then not yet a full window
    let fired = 0;
    for (let s = 0; s < 200; s += 0.04) if (w.push(0.04, false)) fired++;
    expect(fired).toBe(0); // slow menus never step down
  });

  it('reset starts the warm-up over (a new map or round)', () => {
    const w = new FrameWatch(t);
    feed(w, 0.04, 2.9);
    w.reset();
    expect(feed(w, 0.04, 2.9)).toBe(0);
  });

  it('uses the tuned defaults', () => {
    expect(new FrameWatch().push(QUALITY.adapt.ignoreAbove + 1)).toBe(false);
  });
});
