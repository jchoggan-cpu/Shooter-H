import { describe, expect, it } from 'vitest';
import { SOUND } from '../../config/constants';
import { freshEars, hear } from './soundHealth';

const loud = new Float32Array(4).fill(0.4);
const none = new Float32Array(4);
describe('looking after the output', () => {
  it('raises no alarm on a slow page that looks seldom and mostly between sounds', () => {
    const e = freshEars();
    let clock = 0;
    for (let t = 0; t < 120; t += 1.7) hear(e, t, true, (clock += 1.7), t % 17 < 1.7 ? loud : none, false);
    expect(e.wrong).toBe('');
    // Half the looks in the middle of a sound miss it: still none, as they never miss it often enough running.
    for (let k = 0; k < 100; k++) hear(e, 200 + k, true, (clock += 1), k % 4 ? none : loud, true);
    expect(e.wrong).toBe('');
  });
  it('one long hang of the page is no standing clock', () => {
    const e = freshEars();
    hear(e, 0, true, 5, none, false);
    hear(e, 20, true, 5, none, false);
    hear(e, 20.01, true, 5, none, false);
    expect(e.wrong).toBe('');
  });
  it('is over when the clock moves or something is heard, but never after a broken number', () => {
    const e = freshEars();
    for (let k = 0; k <= 10; k++) hear(e, k * 0.25, true, 5, none, true);
    expect(e.wrong).toBe('stalled');
    hear(e, 3, true, 6, none, false);
    expect(e.wrong).toBe('');
    for (let k = 0; k < SOUND.silentLooks; k++) hear(e, 4 + k, true, 10 + k, none, true);
    expect(e.wrong).toBe('silent');
    hear(e, 30, true, 40, loud, true);
    expect(e.wrong).toBe('');
    hear(e, 31, true, 41, new Float32Array([0, NaN]), true);
    hear(e, 32, true, 42, loud, true);
    expect(e.wrong).toBe('broken');
  });
});
