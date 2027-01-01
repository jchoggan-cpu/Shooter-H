import { describe, expect, it } from 'vitest';
import { FACE_CELLS, faceCell, shownFace } from './faceStyle';
import { MOODS, THEMES, TRAITS } from './personalities';
import { CHARACTERS } from './characters';
import { STANCES } from './stances';

describe('expressions', () => {
  it('give every painted face its own version of every expression', () => {
    const moods = Object.values(MOODS);
    for (const m of moods) expect(Object.keys(m).sort()).toEqual([...FACE_CELLS].sort());
    for (const cell of ['happy', 'quirk', 'determined', 'cheer'] as const) expect(new Set(moods.map((m) => JSON.stringify(m[cell]))).size, cell).toBe(moods.length);
  });

  it('never leave anyone staring wide-eyed at rest: an eyelid, a cheek or a brow is always at work', () => {
    for (const [id, m] of Object.entries(MOODS)) {
      const e = m.happy.eyes;
      expect((e.open ?? 1) < 0.95 || (e.cheek ?? 0) > 0.05, id).toBe(true);
    }
  });

  it('beam through a special move, and keep the game’s own faces otherwise', () => {
    expect(shownFace('happy', true, 0)).toBe('cheer');
    expect(shownFace('determined', true, 0)).toBe('cheer');
    expect(shownFace('dizzy', true, 0)).toBe('dizzy');
    expect(shownFace('surprised', true, 0)).toBe('surprised');
    expect(shownFace('determined', false, 6)).toBe('determined');
  });

  it('show a habit now and then while nothing happens', () => {
    const seen = Array.from({ length: 130 }, (_, i) => shownFace('happy', false, i / 10));
    const share = seen.filter((f) => f === 'quirk').length / seen.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.4);
  });

  it('blink only with eyes that are open', () => {
    expect(faceCell('happy', true)).toBe('blink');
    expect(faceCell('dizzy', true)).toBe('dizzy');
    expect(faceCell('cheer', true)).toBe('cheer');
  });
});

describe('personalities', () => {
  it('cover the whole roster, each with its own stance within arm’s reach', () => {
    const poses = new Set<string>();
    for (const c of CHARACTERS) {
      expect(TRAITS[c.id]).toBeTruthy();
      expect(THEMES[c.id]).toBeTruthy();
      for (let t = 0; t < 6; t += 0.1) {
        const p = STANCES[c.id](t);
        for (const arm of [p.left, p.right]) expect(Math.hypot(...arm.hand), c.id).toBeLessThanOrEqual(1.12);
        expect(Math.hypot(...p.barrel)).toBeGreaterThan(0.5);
      }
      poses.add(JSON.stringify(STANCES[c.id](0).right));
    }
    expect(poses.size).toBe(CHARACTERS.length);
  });
});
