import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { applyTwoBone, newTwoBoneResult, solveTwoBone } from './ik';

/** Moves the chain's points by a solve: r0 about a, r1 about the middle, r2 about a. */
function endAfter(a: Vector3, b: Vector3, c: Vector3, t: Vector3, hint = new Vector3(0, 0, 1)) {
  const r = solveTwoBone(a, b, c, t, hint, newTwoBoneResult());
  const b1 = b.clone().sub(a).applyQuaternion(r.r0).add(a);
  const c1 = c.clone().sub(a).applyQuaternion(r.r0).add(a);
  const c2 = c1.clone().sub(b1).applyQuaternion(r.r1).add(b1);
  const b3 = b1.clone().sub(a).applyQuaternion(r.r2).add(a);
  const c3 = c2.clone().sub(a).applyQuaternion(r.r2).add(a);
  return { b: b3, c: c3, r };
}

describe('two-bone IK', () => {
  const hip = new Vector3(0, 1, 0);
  const knee = new Vector3(0, 0.55, 0.08);
  const ankle = new Vector3(0, 0.1, 0);

  it('puts the foot on a reachable target and keeps the bone lengths', () => {
    for (const t of [new Vector3(0, 0.25, 0), new Vector3(0.1, 0.3, 0.1), new Vector3(0, 0.12, -0.05)]) {
      const { b, c } = endAfter(hip, knee, ankle, t);
      expect(c.distanceTo(t)).toBeLessThan(1e-3);
      expect(b.distanceTo(hip)).toBeCloseTo(knee.distanceTo(hip), 5);
      expect(c.distanceTo(b)).toBeCloseTo(ankle.distanceTo(knee), 5);
    }
  });

  it('reaches as far as it can toward an unreachable target', () => {
    const t = new Vector3(0, -2, 0);
    const { c } = endAfter(hip, knee, ankle, t);
    const full = knee.distanceTo(hip) + ankle.distanceTo(knee);
    expect(c.distanceTo(hip)).toBeCloseTo(full, 2);
    expect(c.x).toBeCloseTo(0, 2);
  });

  it('keeps the knee bending the way it already bends', () => {
    const { b } = endAfter(hip, knee, ankle, new Vector3(0, 0.3, 0));
    expect(b.z).toBeGreaterThan(0);
  });

  it('bends a straight limb in the hinted plane', () => {
    const straightKnee = new Vector3(0, 0.55, 0);
    const { b, c } = endAfter(hip, straightKnee, ankle, new Vector3(0, 0.4, 0), new Vector3(1, 0, 0));
    expect(c.y).toBeCloseTo(0.4, 3);
    // The knee goes the hinted way (+x here), not sideways.
    expect(b.x).toBeGreaterThan(0.05);
    expect(Math.abs(b.z)).toBeLessThan(1e-6);
  });

  it('turns the solve into new world rotations for the bones', () => {
    const r = solveTwoBone(hip, knee, ankle, new Vector3(0, 0.3, 0), new Vector3(0, 0, 1), newTwoBoneResult());
    const root = new Quaternion();
    const mid = new Quaternion();
    applyTwoBone(r, new Quaternion(), new Quaternion(), root, mid);
    expect(root.equals(r.r2.clone().multiply(r.r0))).toBe(true);
    expect(mid.equals(r.r2.clone().multiply(r.r1).multiply(r.r0))).toBe(true);
  });
});
