import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../characters/characters';
import { LEVEL, renderTake, SOUND_IDS, soundDef, type SoundId } from './catalog';
import { at, loudness, rng, SR, Svf } from './dsp';
import { falloff, placeSound, type Placed } from './mixing';
import { SWINGER_SOUNDS } from './playgroundSounds';
import { SOUND } from '../../config/constants';
import { SWINGER_KINDS } from '../world/swingers';
import { SPEAKERS } from './voiceSounds';

const length = (d: Float32Array) => {
  let peak = 0;
  for (const v of d) peak = Math.max(peak, Math.abs(v));
  let last = d.length - 1;
  while (last > 0 && Math.abs(d[last]) < peak * 0.01) last--;
  return last / SR;
};
/** Share of the energy between two frequencies (steep enough: two filters each way). */
const share = (d: Float32Array, lo: number, hi: number) => {
  const a = new Svf();
  const b = new Svf();
  a.set(lo, 0.7);
  b.set(hi, 0.7);
  let all = 0;
  let part = 0;
  for (const v of d) {
    a.run(v);
    b.run(a.high);
    all += v * v;
    part += b.low * b.low;
  }
  return part / all;
};
/** Milliseconds from the first sound to 70 % of the loudest half millisecond. */
const attack = (d: Float32Array) => {
  const w = Math.round(SR * 0.0005);
  const env: number[] = [];
  for (let i = 0; i + w <= d.length; i += w) {
    let m = 0;
    for (let k = 0; k < w; k++) m += Math.abs(d[i + k]);
    env.push(m / w);
  }
  const peak = Math.max(...env);
  return ((env.findIndex((v) => v > 0.7 * peak) - env.findIndex((v) => v > 0.05 * peak)) * w * 1000) / SR;
};
const takes = (id: SoundId) => Array.from({ length: soundDef(id).takes }, (_, k) => renderTake(id, k));

describe('every sound', () => {
  it('is clean (finite, unclipped, no click at either end) and none is far louder than its table says', () => {
    for (const id of SOUND_IDS)
      takes(id).forEach((d, k) => {
        let peak = 0;
        let ok = true;
        for (const v of d) {
          if (!Number.isFinite(v)) ok = false;
          peak = Math.max(peak, Math.abs(v));
        }
        expect(ok, id).toBe(true);
        expect(peak, `${id} ${k}`).toBeLessThanOrEqual(0.981);
        const l = loudness(d);
        expect(l, `${id} ${k}`).toBeLessThanOrEqual(LEVEL * 1.01);
        // Nothing so bass-heavy that a phone's speaker would lose it.
        expect(l, `${id} ${k}`).toBeGreaterThan(LEVEL * 0.3);
        if (soundDef(id).loop) expect(Math.abs(d[0] - d[d.length - 1]), id).toBeLessThan(0.35);
        else expect(Math.abs(d[d.length - 1]), id).toBeLessThan(0.02);
        expect(d.length / SR, id).toBeLessThan(2);
      });
  });

  it('renders the same every time, and each take differs from the others', () => {
    expect(renderTake('shot.starter', 1)).toEqual(renderTake('shot.starter', 1));
    for (const id of SOUND_IDS) {
      const all = takes(id);
      for (let k = 1; k < all.length; k++) expect(all[k].some((v, i) => Math.abs(v - (all[0][i] ?? 0)) > 0.02), id).toBe(true);
    }
  });

  it('is small enough for a phone: under 150 s of samples in all', () => {
    let n = 0;
    for (const id of SOUND_IDS) for (const d of takes(id)) n += d.length;
    expect(n / SR).toBeLessThan(150);
  });
});

describe('blasters', () => {
  it('the starter is a paintball marker: instant attack, a thump under a broadband crack, gone in a quarter second', () => {
    for (const d of takes('shot.starter')) {
      expect(attack(d)).toBeLessThan(3);
      expect(share(d, 80, 250)).toBeGreaterThan(0.15);
      expect(share(d, 2000, 15000)).toBeGreaterThan(0.15);
      expect(length(d)).toBeGreaterThan(0.12);
      expect(length(d)).toBeLessThan(0.27);
    }
  });
  it('every shot has weight, and the big ones more of it', () => {
    for (const id of ['shot.starter', 'shot.pump', 'shot.buzz', 'shot.dripFull'] as const) expect(share(renderTake(id, 0), 20, 250), id).toBeGreaterThan(0.2);
    expect(share(renderTake('shot.pump', 0), 20, 250)).toBeGreaterThan(share(renderTake('shot.starter', 0), 20, 250));
    // The Buzz Blaster's fits between its shots (ten a second).
    for (const d of takes('shot.buzz')) expect(length(d)).toBeLessThan(0.14);
  });
  it('the paint balloon booms, then rains for the best part of a second', () => {
    for (const d of takes('balloon.burst')) {
      expect(share(d, 20, 200)).toBeGreaterThan(0.25);
      expect(length(d)).toBeGreaterThan(0.7);
    }
  });
});

describe('voices', () => {
  it('everyone has at least 3 short reactions and 2 longer painted-out ones', () => {
    expect([...SPEAKERS].sort()).toEqual(['bot', ...CHARACTERS.map((c) => c.id)].sort());
    for (const who of SPEAKERS) {
      const hits = takes(`voice.${who}.hit`);
      const outs = takes(`voice.${who}.out`);
      expect(hits.length, who).toBeGreaterThanOrEqual(3);
      expect(outs.length, who).toBeGreaterThanOrEqual(2);
      for (const d of hits) {
        expect(length(d), who).toBeGreaterThan(0.1);
        expect(length(d), who).toBeLessThan(0.36);
      }
      for (const d of outs) {
        expect(length(d), who).toBeGreaterThan(0.5);
        expect(length(d), who).toBeLessThan(1.12);
      }
    }
  });
  it('a snow giant is deeper than a small child', () => {
    expect(share(renderTake('voice.bigBonk.hit', 0), 20, 200)).toBeGreaterThan(share(renderTake('voice.pip.hit', 0), 20, 200) + 0.1);
  });
  it('every character has a sound for its own special move', () => {
    for (const c of CHARACTERS) expect(SOUND_IDS, c.id).toContain(`skill.${c.skill}`);
  });
});

describe('Hide-and-Seek', () => {
  it('every character has its own short giveaway noise, starting at once, that is still there half a map away', () => {
    const heard = new Set<string>();
    for (const who of SPEAKERS) {
      const all = takes(`hide.noise.${who}`);
      expect(all.length, who).toBeGreaterThanOrEqual(2);
      for (const d of all) {
        expect(length(d), who).toBeGreaterThan(0.25);
        expect(length(d), who).toBeLessThan(0.8);
        // A sharp start and some highs tell left from right; the middle survives the air (about 2800 Hz at 40 m).
        const top = (v: Float32Array) => v.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
        expect(top(d.subarray(0, 0.05 * SR)), who).toBeGreaterThan(0.25 * top(d));
        expect(share(d, 300, 2800), who).toBeGreaterThan(0.4);
        expect(share(d, 1500, 15000), who).toBeGreaterThan(0.02);
      }
      heard.add(Array.from(all[0].subarray(1000, 1040), (v) => v.toFixed(3)).join());
    }
    expect(heard.size).toBe(SPEAKERS.length);
  });
  it('is placed: left and right differ, and it carries further than any voice', () => {
    const def = soundDef('hide.noise.pip');
    const out: Placed = { gain: 0, pan: 0, lowpass: 0 };
    const me = { x: 0, y: 0, z: 0, yaw: 0 };
    const right = placeSound(out, me, 40, 0, -5, def).pan;
    expect(right).toBeGreaterThan(0.6);
    expect(out.gain).toBeGreaterThan(SOUND.silence * 10);
    expect(placeSound(out, me, -40, 0, -5, def).pan).toBeCloseTo(-right, 5);
    expect(falloff(40, def.near, def.far)).toBeGreaterThan(3 * falloff(40, soundDef('voice.pip.out').near, soundDef('voice.pip.out').far));
  });
});

describe('the playground', () => {
  it('everything that moves has a sound; the bell rings on, the creaks are dry', () => {
    for (const k of Object.keys(SWINGER_KINDS) as (keyof typeof SWINGER_KINDS)[]) expect(SOUND_IDS, k).toContain(SWINGER_SOUNDS[k]);
    for (const d of takes('play.bell')) expect(length(d)).toBeGreaterThan(0.7);
    for (const d of takes('play.creak')) expect(length(d)).toBeLessThan(0.75);
    expect(length(renderTake('play.trapdoor', 0))).toBeGreaterThan(0.6);
  });
});

describe('sample maths', () => {
  it('tracks run straight between their points and hold at the ends', () => {
    const t = [[0.2, 1], [0.6, 3]] as const;
    expect(at(t, 0)).toBe(1);
    expect(at(t, 0.4)).toBeCloseTo(2, 9);
    expect(at(t, 1)).toBe(3);
  });
  it('the random numbers repeat for a seed', () => {
    const a = rng(5);
    const b = rng(5);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    expect(rng(6)()).not.toBe(rng(5)());
  });
});
