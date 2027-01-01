import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../../game/characters/characters';
import { BUTTONS, CAST, CUTS, cutAt, FREEZE, moment, shot } from './introScript';

describe('the action intro', () => {
  it('lasts three to four seconds, buttons included', () => {
    expect(FREEZE).toBeGreaterThanOrEqual(3);
    expect(BUTTONS).toBeLessThanOrEqual(4);
  });

  it('gives everyone a part before the whole squad comes together', () => {
    const soloists = new Set(CAST.slice(0, 3).flat());
    for (const c of CHARACTERS) {
      expect(soloists.has(c.id), c.id).toBe(true);
      expect(CAST[3]).toContain(c.id);
    }
  });

  it('moves everyone smoothly inside each shot', () => {
    for (const tall of [false, true])
      for (const c of CHARACTERS) {
        let last: { cut: number; p: number[] } | null = null;
        for (let t = 0; t <= FREEZE; t += 1 / 60) {
          const f = moment(c.id, t, tall);
          if (!f) continue;
          const p = [f.x, f.y, f.z];
          expect(p.every(Number.isFinite)).toBe(true);
          if (last?.cut === cutAt(t)) expect(Math.hypot(...p.map((v, i) => v - last!.p[i])), `${c.id} at ${t.toFixed(2)}`).toBeLessThan(0.6);
          last = { cut: cutAt(t), p };
        }
      }
  });

  it('keeps the frozen squad in frame, wide or tall', () => {
    for (const [tall, aspect] of [[false, 16 / 9], [false, 1.33], [true, 390 / 844], [true, 768 / 1024]] as const) {
      const cam = shot(FREEZE, tall);
      for (const c of CHARACTERS) {
        const f = moment(c.id, FREEZE, tall)!;
        const d = cam.eye[2] - f.z;
        const half = Math.tan((cam.fov / 2) * (Math.PI / 180)) * d * aspect;
        // The head's middle is inside the picture (an arm or a boot may run off it, like any action shot).
        expect(Math.abs(f.x - cam.eye[0] + cam.side * 2 * half), `${c.id} on ${aspect.toFixed(2)}`).toBeLessThan(half * 0.95);
      }
    }
  });

  it('starts each shot where the last one ends', () => {
    expect([...CUTS]).toEqual([...CUTS].sort((a, b) => a - b));
    expect(cutAt(0)).toBe(0);
    expect(cutAt(FREEZE)).toBe(3);
  });
});
