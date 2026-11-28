import { Quaternion, Vector3 } from 'three';

/**
 * Two-bone IK (pure maths on three.js vectors, no scene): bends a hip-knee-ankle (or shoulder-elbow-wrist) chain so
 * its end reaches a target, keeping the bend in the plane the animation already has (or, for a straight limb, the
 * plane containing `bendHint`). Used for foot planting on slopes and stairs.
 *
 * Returns world-space rotations: `r0` turns the whole chain about the root `a`, `r1` bends the middle joint `b`, and
 * `r2` swings the bent chain about `a` onto the target. Apply them as
 *   root world rotation   ← r2 · r0 · root
 *   middle world rotation ← r2 · r1 · r0 · middle
 * (see `applyTwoBone`). The target is clamped to what the chain can reach.
 */
export interface TwoBoneResult {
  r0: Quaternion;
  r1: Quaternion;
  r2: Quaternion;
}

const tmp = {
  ab: new Vector3(),
  ac: new Vector3(),
  at: new Vector3(),
  ba: new Vector3(),
  bc: new Vector3(),
  axis: new Vector3(),
  c2: new Vector3(),
  b1: new Vector3(),
  q: new Quaternion(),
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const angleBetween = (u: Vector3, v: Vector3) => {
  const d = u.length() * v.length();
  return d < 1e-12 ? 0 : Math.acos(clamp(u.dot(v) / d, -1, 1));
};

export function solveTwoBone(a: Vector3, b: Vector3, c: Vector3, target: Vector3, bendHint: Vector3, out: TwoBoneResult): TwoBoneResult {
  const lab = tmp.ab.subVectors(b, a).length();
  const lcb = tmp.bc.subVectors(c, b).length();
  const eps = 1e-4;
  const lat = clamp(tmp.at.subVectors(target, a).length(), eps, lab + lcb - eps);
  tmp.ac.subVectors(c, a);
  tmp.ba.subVectors(a, b);

  // Current angles at the root (between root→end and root→middle) and at the middle joint.
  const acab0 = angleBetween(tmp.ac, tmp.ab);
  const babc0 = angleBetween(tmp.ba, tmp.bc);
  // Wanted angles for a root→end distance of lat (law of cosines).
  const acab1 = Math.acos(clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const babc1 = Math.acos(clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));

  // Bend axis: normal of the current bend plane; a straight limb uses the hint (e.g. forward for a knee).
  tmp.axis.crossVectors(tmp.ac, tmp.ab);
  if (tmp.axis.lengthSq() < 1e-10) tmp.axis.crossVectors(tmp.ac, bendHint);
  if (tmp.axis.lengthSq() < 1e-10) tmp.axis.set(1, 0, 0);
  tmp.axis.normalize();

  out.r0.setFromAxisAngle(tmp.axis, acab1 - acab0);
  out.r1.setFromAxisAngle(tmp.axis, babc1 - babc0);

  // Where the end lands after r0 and r1, then swing it onto the target.
  tmp.b1.copy(tmp.ab).applyQuaternion(out.r0).add(a);
  tmp.c2.copy(tmp.ac).applyQuaternion(out.r0).add(a).sub(tmp.b1).applyQuaternion(out.r1).add(tmp.b1).sub(a);
  out.r2.setFromUnitVectors(tmp.c2.normalize(), tmp.at.normalize());
  return out;
}

export const newTwoBoneResult = (): TwoBoneResult => ({ r0: new Quaternion(), r1: new Quaternion(), r2: new Quaternion() });

/** New world rotations of the root and middle bones for a solve (see the formula above), written to the outs. */
export function applyTwoBone(r: TwoBoneResult, rootWorld: Quaternion, midWorld: Quaternion, rootOut: Quaternion, midOut: Quaternion): void {
  rootOut.copy(r.r2).multiply(r.r0).multiply(rootWorld);
  midOut.copy(r.r2).multiply(r.r1).multiply(r.r0).multiply(midWorld);
}
