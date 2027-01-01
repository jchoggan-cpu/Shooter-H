import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../../game/characters/characters';
import { ACT_TIME, actFrame, SHOW, SLIDE_Y, type Act, type ActFrame } from './acts';

const ACTS: Act[] = ['enter', 'pose', 'shoot', 'special', 'picked'];
const frames = (c: (typeof CHARACTERS)[number], act: Act) => {
  const out: ActFrame[] = [];
  for (let t = 0; t <= ACT_TIME[act]; t += 1 / 60) out.push(actFrame(c, act, t));
  return out;
};

describe('the character page show', () => {
  it('shows standing, shooting and the special move in turn', () => {
    expect(new Set(SHOW)).toEqual(new Set(['pose', 'shoot', 'special']));
  });

  for (const c of CHARACTERS)
    it(`${c.name}: every act stays on the stage, ends where the next begins, and moves smoothly`, () => {
      for (const act of ACTS) {
        const all = frames(c, act);
        const last = all[all.length - 1];
        expect(Math.hypot(last.x, last.z), `${act} ends in the middle`).toBeLessThan(0.05);
        expect(last.y, `${act} ends on the floor`).toBeLessThan(0.05);
        all.forEach((f, i) => {
          for (const v of [f.x, f.y, f.z, f.yaw, f.pitch]) expect(Number.isFinite(v)).toBe(true);
          expect(Math.hypot(f.x, f.z)).toBeLessThan(0.9);
          expect(f.y).toBeGreaterThanOrEqual(SLIDE_Y);
          expect(f.y).toBeLessThan(1.8);
          if (!i) return;
          const p = all[i - 1];
          expect(Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z), `${act} jumps at ${(i / 60).toFixed(2)} s`).toBeLessThan(0.25);
          expect(f.shots).toBeGreaterThanOrEqual(p.shots);
          expect(f.incoming).toBeGreaterThanOrEqual(p.incoming);
        });
      }
    });

  it('fires in the shooting act, faster for the fast shooters', () => {
    const shots = (id: string) => frames(CHARACTERS.find((c) => c.id === id)!, 'shoot').at(-1)!.shots;
    for (const c of CHARACTERS) expect(shots(c.id)).toBeGreaterThanOrEqual(8);
    expect(shots('pip')).toBeGreaterThan(shots('bigBonk'));
  });

  it('shows what each special move does', () => {
    const special = (id: string) => frames(CHARACTERS.find((c) => c.id === id)!, 'special');
    expect(special('whiskers').some((f) => f.special === 'pounce' && f.y > 0.9)).toBe(true);
    expect(special('bigBonk').some((f) => f.ring > 0 && f.grounded)).toBe(true);
    expect(special('pip').some((f) => f.special === 'hover' && f.y > 0.9)).toBe(true);
    expect(special('glub').some((f) => f.shielded && f.incoming > 5)).toBe(true);
    expect(special('zappy').at(-1)!.shots).toBeGreaterThan(20);
    expect(special('bloop').some((f) => f.pad === 1 && f.y > 1.2)).toBe(true);
    expect(special('waddles').some((f) => f.special === 'slide')).toBe(true);
  });
});
