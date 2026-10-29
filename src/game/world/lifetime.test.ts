import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLifetime } from './lifetime';

describe('createLifetime', () => {
  let t = 0;
  const now = () => t;
  beforeEach(() => {
    vi.useFakeTimers();
    t = 0;
  });
  afterEach(() => vi.useRealTimers());
  const advance = (ms: number) => {
    t += ms;
    vi.advanceTimersByTime(ms);
  };

  it('frees a resource once its last holder has been gone for the delay', () => {
    const free = vi.fn();
    const l = createLifetime(free, 100, now);
    const v = l.use('a', () => 'A');
    l.hold('a', v);
    l.release('a');
    advance(50);
    expect(free).not.toHaveBeenCalled();
    advance(60);
    expect(free).toHaveBeenCalledWith('A', 'a');
    expect(l.keys()).toEqual([]);
  });

  it('hands a shared resource from the old map to the new one without freeing it', () => {
    const free = vi.fn();
    const l = createLifetime(free, 100, now);
    l.hold('a', l.use('a', () => 'A')); // old map
    const v = l.use('a', () => 'other'); // new map renders first and gets the cached value
    expect(v).toBe('A');
    l.release('a'); // old map unmounts
    l.hold('a', v); // new map mounts
    advance(500);
    expect(free).not.toHaveBeenCalled();
  });

  it('keeps a resource a suspended map has rendered with, then frees it if that map never mounts', () => {
    const free = vi.fn();
    const l = createLifetime(free, 100, now);
    l.hold('a', l.use('a', () => 'A'));
    l.release('a');
    advance(80);
    l.use('a', () => 'X'); // rendered again, not mounted yet
    advance(30); // first timer fires but the resource was just used
    expect(free).not.toHaveBeenCalled();
    l.hold('a', 'A');
    l.release('a');
    advance(200);
    expect(free).toHaveBeenCalledTimes(1);
  });

  it('re-registers a value held after it was freed, so it can be freed again later', () => {
    const free = vi.fn();
    const l = createLifetime(free, 100, now);
    l.hold('a', l.use('a', () => 'A'));
    l.release('a');
    advance(200);
    l.hold('a', 'A');
    expect(l.keys()).toEqual(['a']);
    l.release('a');
    advance(200);
    expect(free).toHaveBeenCalledTimes(2);
  });

  it('survives a StrictMode double mount', () => {
    const free = vi.fn();
    const l = createLifetime(free, 100, now);
    const v = l.use('a', () => 'A');
    l.hold('a', v);
    l.release('a');
    l.hold('a', v);
    advance(500);
    expect(free).not.toHaveBeenCalled();
  });
});
