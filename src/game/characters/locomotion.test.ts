import { describe, expect, it } from 'vitest';
import { ANIM } from '../../config/constants';
import { advancePhase, blendedClipSpeed, clipSpeeds, crouchPlayRate, ease, hipTwist, locomotionWeights, playRate, stepBodyYaw } from './locomotion';

const sp = clipSpeeds(1);
const sum = (w: { idle: number; walk: number; jog: number; sprint: number }) => w.idle + w.walk + w.jog + w.sprint;

describe('locomotion blend weights', () => {
  it('stands still at zero speed', () => {
    expect(locomotionWeights(0, sp)).toEqual({ idle: 1, walk: 0, jog: 0, sprint: 0 });
  });

  it('always sums to one and blends neighbouring loops only', () => {
    for (let s = 0; s < 10; s += 0.37) {
      const w = locomotionWeights(s, sp);
      expect(sum(w)).toBeCloseTo(1);
      const nonZero = Object.values(w).filter((x) => x > 1e-9).length;
      expect(nonZero).toBeLessThanOrEqual(2);
    }
  });

  it('is pure walk, jog and sprint at their natural speeds', () => {
    expect(locomotionWeights(sp.walk, sp).jog).toBeCloseTo(0);
    expect(locomotionWeights(sp.walk, sp).walk).toBeCloseTo(1);
    expect(locomotionWeights(sp.jog, sp).jog).toBeCloseTo(1);
    expect(locomotionWeights(sp.jog, sp).sprint).toBeCloseTo(0);
    expect(locomotionWeights(sp.sprint + 2, sp).sprint).toBe(1);
  });

  it('scales the natural speeds with the model', () => {
    const small = clipSpeeds(0.5);
    expect(small.jog).toBeCloseTo(sp.jog / 2);
  });
});

describe('foot speed matching', () => {
  it('plays the loops so their feet keep pace with the ground (no sliding)', () => {
    for (const speed of [0.6, 2, 4.4, 5.5, 6]) {
      const w = locomotionWeights(speed, sp);
      const rate = playRate(speed, w, sp);
      // Feet cover blended clip speed × rate.
      expect(blendedClipSpeed(w, sp) * rate).toBeCloseTo(Math.max(speed, sp.walk * 0.6));
    }
  });

  it('caps the play rate for very fast small characters', () => {
    const tiny = clipSpeeds(0.6);
    const w = locomotionWeights(12, tiny);
    expect(playRate(12, w, tiny)).toBe(ANIM.maxTimeScale);
  });

  it('plays the crouch walk at the crouch speed so crouched feet keep stepping', () => {
    expect(crouchPlayRate(0, 1)).toBe(0);
    expect(crouchPlayRate(ANIM.crouchWalkSpeed, 1)).toBeCloseTo(1);
    expect(crouchPlayRate(ANIM.crouchWalkSpeed * 0.8, 0.8)).toBeCloseTo(1);
    expect(crouchPlayRate(1.5, 1)).toBeGreaterThan(1);
    expect(crouchPlayRate(20, 1)).toBe(ANIM.maxTimeScale);
    expect(crouchPlayRate(0.05, 1)).toBeCloseTo(0.6);
  });

  it('stops the loops at rest', () => {
    expect(playRate(0, locomotionWeights(0, sp), sp)).toBe(0);
  });

  it('advances the shared phase by rate over the blended cycle and wraps', () => {
    const w = locomotionWeights(sp.jog, sp);
    const dur = { walk: 1.33, jog: 0.92, sprint: 0.67 };
    const p = advancePhase(0.5, 1, w, dur, 0.46);
    expect(p).toBeCloseTo(0);
    expect(advancePhase(0.9, 1, w, dur, 0.092)).toBeCloseTo(0);
    expect(advancePhase(0.2, 0, w, dur, 1)).toBeCloseTo(0.2);
  });
});

describe('hip twist and turning in place', () => {
  it('faces forward when walking forward, twists for sideways, reverses for backwards', () => {
    expect(hipTwist(0)).toEqual({ twist: 0, reverse: false });
    expect(hipTwist(Math.PI / 2).twist).toBeCloseTo(Math.min(Math.PI / 2, ANIM.maxHipTwist));
    expect(hipTwist(-Math.PI / 2).twist).toBeCloseTo(-Math.min(Math.PI / 2, ANIM.maxHipTwist));
    const back = hipTwist(Math.PI);
    expect(back.reverse).toBe(true);
    expect(back.twist).toBeCloseTo(0);
    expect(hipTwist(Math.PI * 0.8).reverse).toBe(true);
  });

  it('turns in place only past the start angle, then catches up to the aim', () => {
    const s = { yaw: 0, turning: false };
    stepBodyYaw(s, 0.5, false, 1 / 60);
    expect(s.yaw).toBe(0);
    expect(s.turning).toBe(false);
    for (let i = 0; i < 120; i++) stepBodyYaw(s, 2, false, 1 / 60);
    expect(s.yaw).toBeCloseTo(2, 1);
    expect(s.turning).toBe(false);
  });

  it('follows the aim at once while moving', () => {
    const s = { yaw: 0, turning: false };
    stepBodyYaw(s, 1.2, true, 1 / 60);
    expect(s.yaw).toBe(1.2);
  });

  it('eases without overshooting', () => {
    expect(ease(0, 1, 10, 0.1)).toBeGreaterThan(0.5);
    expect(ease(0, 1, 10, 0.1)).toBeLessThan(1);
    expect(ease(0, 1, 10, 0)).toBe(0);
  });
});
