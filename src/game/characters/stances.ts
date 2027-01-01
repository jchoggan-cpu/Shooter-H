import type { CharacterId } from './characters';

/**
 * Signature stances (pure): how each character stands about with its paintball blaster when it isn't aiming it, on
 * the title screen and the character page. Directions are the character's own: x towards its left, y up, z forward.
 * Hands are placed from the shoulder in arm lengths, so one stance fits short and long arms; CharacterRig bends the
 * elbows to match and points the blaster.
 */
type V3 = readonly [number, number, number];
export interface ArmPose {
  /** Where the hand goes, from its shoulder, in arm lengths (at most 1 away). */
  hand: V3;
  /** Which way the elbow points. */
  elbow: V3;
}
export interface StancePose {
  right: ArmPose;
  left: ArmPose;
  /** Where the barrel points and which way its top faces. */
  barrel: V3;
  top: V3;
  /** Body: leaning (forward above 0), hips swung to its left, chest turned to its left; head tilted to its left,
   *  turned left and nodding down (radians). */
  lean?: number;
  sway?: number;
  twist?: number;
  tilt?: number;
  turn?: number;
  nod?: number;
  /** Feet off the ground (m at scale 1): hopping on the spot. */
  hop?: number;
}

const { sin, cos, abs, max } = Math;

export const STANCES: Record<CharacterId, (t: number) => StancePose> = {
  // Blaster slung over the shoulder, a paw on the hip, all her weight on one leg.
  whiskers: (t) => ({
    right: { hand: [-0.62, 0.02, 0.4], elbow: [-0.7, -0.9, 0] },
    left: { hand: [0.3, -0.6, 0.12], elbow: [1, 0, -0.35] },
    barrel: [-0.12, 0.9, -0.42],
    top: [-0.3, 0.3, 0.9],
    lean: -0.05,
    sway: 0.14 + sin(t * 1.3) * 0.02,
    twist: -0.15,
    tilt: -0.16 + sin(t * 0.9) * 0.05,
    turn: 0.1,
  }),
  // Cuddles it against his tummy in both arms like a teddy, rocking gently.
  bigBonk: (t) => ({
    right: { hand: [0.06, -0.78, 0.6], elbow: [-1, -0.3, -0.1] },
    left: { hand: [-0.02, -0.74, 0.62], elbow: [1, -0.3, -0.1] },
    barrel: [0.72, 0.66, 0.2],
    top: [-0.55, 0.7, 0.45],
    sway: sin(t * 1.5) * 0.09,
    tilt: 0.14 + sin(t * 1.5) * 0.08,
    nod: 0.12,
    lean: 0.02,
  }),
  // Blaster held up to the sky, a fist pumping, bouncing on his toes.
  pip: (t) => ({
    right: { hand: [-0.84, 0.5 + sin(t * 9) * 0.05, 0.3], elbow: [-1, 0.1, 0] },
    left: { hand: [0.42, -0.1 + abs(sin(t * 4.5)) * 0.55, 0.5], elbow: [1, -0.6, 0] },
    barrel: [-0.3, 1, 0.12],
    top: [0.1, -0.1, 1],
    hop: max(0, sin(t * 9)) * 0.1,
    sway: sin(t * 4.5) * 0.06,
    tilt: sin(t * 4.5) * 0.1,
    lean: -0.06,
  }),
  // On parade: blaster upright at the chest, a smart salute.
  glub: (t) => ({
    right: { hand: [0.3, -0.36, 0.62], elbow: [-1, -0.5, 0] },
    left: { hand: [0.4, 0.74 + sin(t * 1.4) * 0.01, 0.34], elbow: [1, -0.2, 0.1] },
    barrel: [0.06, 1, 0.06],
    top: [0, -0.06, 1],
    lean: -0.1,
    nod: -0.1,
    turn: sin(t * 0.7) * 0.12,
  }),
  // Twirls it round and round on a wrist that has no end, the other arm out like a showman.
  zappy: (t) => {
    const a = t * 9;
    return {
      right: { hand: [-0.46, -0.2, 0.62], elbow: [-0.7, -0.8, 0] },
      left: { hand: [0.72, 0.18 + sin(t * 3) * 0.12, 0.34], elbow: [0.3, -1, 0] },
      barrel: [0, sin(a), cos(a)],
      top: [0, cos(a), -sin(a)],
      sway: sin(t * 3) * 0.08,
      tilt: sin(t * 3) * 0.14,
      lean: -0.03,
    };
  },
  // Held like a royal sceptre, with a royal wave.
  bloop: (t) => ({
    right: { hand: [-0.84, -0.22, 0.42], elbow: [-0.6, -1, 0] },
    left: { hand: [0.7 + sin(t * 5) * 0.14, 0.62, 0.3], elbow: [1, -0.5, 0] },
    barrel: [-0.18, 1, 0.1],
    top: [0, -0.1, 1],
    lean: -0.09,
    sway: -0.08,
    tilt: sin(t * 2.5) * 0.1,
    nod: -0.06,
  }),
  // One-handed from the hip without looking, leaning back, rocking from foot to foot.
  waddles: (t) => ({
    right: { hand: [-0.34, -0.62, 0.4], elbow: [-0.6, -0.1, -1] },
    left: { hand: [0.5, -0.66, -0.16], elbow: [0.6, 0, -1] },
    barrel: [-0.42, 0.1, 0.9],
    top: [-0.35, 0.94, 0],
    lean: -0.15,
    sway: sin(t * 2.2) * 0.13,
    tilt: -sin(t * 2.2) * 0.1,
    turn: 0.22,
    nod: -0.08,
  }),
};

/** In action for the cameras (the title, shooting on the character page): blaster out to the side and firing ahead,
 *  never in front of a face as the real aiming pose holds it. */
const arm = (hand: [number, number, number], elbow: [number, number, number]) => ({ hand, elbow });
export const ACTION: Record<CharacterId, StancePose> = {
  whiskers: { right: arm([-0.72, 0.1, 0.62], [-0.5, -1, 0]), left: arm([0.72, 0.5, 0.42], [1, -0.4, 0]), barrel: [-0.3, 0.1, 1], top: [0, 1, 0], tilt: -0.14, lean: 0.12 },
  bigBonk: { right: arm([-0.8, 0.6, 0.3], [-1, -0.3, 0]), left: arm([0.8, 0.6, 0.3], [1, -0.3, 0]), barrel: [-0.45, 0.9, 0.3], top: [0.2, -0.2, 1], lean: -0.08 },
  pip: { right: arm([-0.74, -0.08, 0.62], [-0.5, -1, 0]), left: arm([0.62, 0.68, 0.2], [1, -0.2, 0]), barrel: [-0.35, 0.1, 1], top: [0, 1, 0], tilt: 0.16, lean: -0.05 },
  glub: { right: arm([-0.74, -0.02, 0.64], [-0.5, -1, 0]), left: arm([0.66, 0.26, 0.66], [0.6, -1, 0]), barrel: [-0.3, 0.05, 1], top: [0, 1, 0], twist: -0.15 },
  zappy: { right: arm([-0.78, 0.02, 0.58], [-0.5, -1, 0]), left: arm([0.84, 0.3, 0.3], [0.3, -1, 0]), barrel: [-0.25, 0.12, 1], top: [0, 1, 0], tilt: 0.12 },
  bloop: { right: arm([-0.88, 0.16, 0.38], [-0.4, -1, 0]), left: arm([0.8, 0.56, 0.16], [1, -0.4, 0]), barrel: [-0.45, 0.35, 0.85], top: [0, 1, -0.3], tilt: -0.1, lean: -0.1 },
  waddles: { right: arm([-0.74, -0.18, 0.6], [-0.5, -1, 0]), left: arm([0.94, 0.24, -0.1], [0, -1, 0]), barrel: [-0.35, 0.12, 1], top: [0, 1, 0], tilt: 0.1 },
};
