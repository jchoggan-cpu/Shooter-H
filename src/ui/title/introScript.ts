import type { CharacterId } from '../../game/characters/characters';
import type { ActFrame } from '../show/acts';
import { restFrame, SLIDE_Y } from '../show/acts';

/**
 * The title's action intro, as data (pure: time in, one moment out): four quick shots on a paintball field, then the
 * whole squad leaps at you and time stops. Metres, seconds; the camera looks down -z, yaw π faces it.
 *
 * 1. Chase: Pip sprints at the camera, Whiskers pounces past him, Waddles slides through underneath.
 * 2. Duel: Zappy, overclocked, hoses Captain Glub's bubble; Bloop sails over both off his bounce pad.
 * 3. Stomp: Big Bonk drops out of the sky.
 * 4. Squad: everyone jumps, blasters up. Freeze.
 */
export const CUTS = [0, 1.0, 1.85, 2.5] as const;
/** When time stops, and when the buttons come in. */
export const FREEZE = 3.15;
export const BUTTONS = 3.6;

export const cutAt = (t: number) => (t < CUTS[1] ? 0 : t < CUTS[2] ? 1 : t < CUTS[3] ? 2 : 3);

export interface Shot {
  /** Camera position and what it looks at, and its lens (vertical degrees). */
  eye: [number, number, number];
  look: [number, number, number];
  fov: number;
  roll: number;
  /** How far right of the middle the picture's centre sits (a share of the width). */
  side: number;
}

/** On wide screens the squad's centre sits this far right of the middle (menus.css puts the rays' centre there too). */
export const SIDE = 0.17;
/** Screens narrower than this (width over height) get the upright layout (the same number as in menus.css). */
export const TALL_BELOW = 1.15;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
/** Fast at first, then settling. */
const out = (k: number) => 1 - (1 - clamp01(k)) ** 3;

/**
 * Where each of the squad hangs when time stops. Screens wider than they are tall have the logo and buttons on the
 * left and the squad on the right; upright ones have it between the logo and the buttons.
 */
type Place = [x: number, y: number, z: number, yaw: number];
const WIDE: Record<CharacterId, Place> = {
  bigBonk: [0.02, 0.78, -1.3, 0],
  glub: [-1.32, 0.8, -0.9, -0.15],
  bloop: [1.34, 0.95, -0.9, 0.2],
  whiskers: [-0.86, 0.42, 0.25, -0.1],
  zappy: [0.9, 0.02, 0.3, 0.15],
  pip: [0.04, 0.0, 1.1, 0.05],
  waddles: [-0.98, -0.52, 0.95, -0.2],
};
const TALL: Record<CharacterId, Place> = {
  bigBonk: [0, 1.15, -1.6, 0],
  glub: [-1.12, 0.95, -0.9, -0.15],
  bloop: [1.1, 1.15, -1.0, 0.2],
  whiskers: [-0.66, 0.4, 0.2, -0.1],
  zappy: [0.68, -0.05, 0.1, 0.14],
  pip: [0.04, -0.2, 1.05, 0.04],
  waddles: [-0.8, -0.4, 0.75, -0.15],
};

/** Who is on in each shot. */
export const CAST: readonly (readonly CharacterId[])[] = [
  ['pip', 'whiskers', 'waddles'],
  ['zappy', 'glub', 'bloop'],
  ['bigBonk'],
  ['whiskers', 'bigBonk', 'pip', 'glub', 'zappy', 'bloop', 'waddles'],
];

/** One of the squad at time `t` (null: not in this shot). `tall`: an upright screen. */
export function moment(id: CharacterId, t: number, tall: boolean): ActFrame | null {
  const cut = cutAt(t);
  if (!CAST[cut].includes(id)) return null;
  const s = t - CUTS[cut];
  const f = restFrame();
  if (cut === 0) {
    if (id === 'pip') {
      f.z = -6.5 + s * 6.6;
      f.x = 0.45 + Math.sin(s * 5) * 0.12;
      f.vz = 6.6;
      f.face = 'cheer';
      f.stance = true;
      f.shots = Math.floor(clamp01((s - 0.3) / 0.7) * 6);
    } else if (id === 'whiskers') {
      const k = clamp01((s - 0.12) / 0.75);
      f.x = -1.25 + k * 0.55;
      f.z = -5.2 + s * 5.4;
      f.y = 4 * 1.35 * k * (1 - k);
      f.grounded = k <= 0 || k >= 1;
      f.vy = f.grounded ? 0 : 5 * (1 - 2 * k);
      f.vz = 5.4;
      f.special = k > 0 && k < 0.8 ? 'pounce' : 'none';
      f.face = 'determined';
    } else {
      f.x = 3.4 - s * 5.2;
      f.z = -1.3 + s * 0.9;
      f.yaw = Math.PI / 2 + 0.17;
      f.vx = -5.2;
      f.vz = 0.9;
      f.special = 'slide';
      f.y = SLIDE_Y;
      f.face = 'cheer';
    }
  } else if (cut === 1) {
    if (id === 'zappy') {
      f.x = -1.75 + s * 0.3;
      f.yaw = -Math.PI / 2 - 0.35;
      f.aiming = true;
      f.face = 'cheer';
      f.aura = 1;
      f.shots = Math.floor(s * 20);
    } else if (id === 'glub') {
      f.x = 1.65;
      f.z = 0.1;
      f.yaw = Math.PI / 2 + 0.5;
      f.aiming = true;
      f.shielded = true;
      f.face = 'determined';
    } else {
      const k = clamp01(s / 0.85);
      f.x = -0.9 + k * 1.7;
      f.z = -0.9;
      f.y = 0.2 + 4 * 1.25 * (k * 0.8 + 0.12) * (1 - (k * 0.8 + 0.12));
      f.grounded = false;
      f.vy = 5 * (0.76 - 1.6 * k);
      f.yaw = Math.PI - 0.2 + k * 1.1;
      f.stance = true;
      f.face = 'cheer';
    }
  } else if (cut === 2) {
    const k = clamp01(s / 0.26);
    f.y = 4.2 * (1 - k * k);
    f.grounded = k >= 1;
    f.vy = f.grounded ? 0 : -12;
    f.crouched = k >= 1;
    f.special = k >= 1 ? 'stomp' : 'none';
    f.ring = k >= 1 ? s - 0.26 : -1;
    f.face = 'cheer';
  } else {
    const [x, y, z, yaw] = (tall ? TALL : WIDE)[id];
    const k = out(s / (FREEZE - CUTS[3]));
    f.x = mix(x * 0.7, x, k);
    f.y = mix(y - 1.1, y, k);
    f.z = mix(z - 3.2, z, k);
    f.yaw = Math.PI + yaw;
    f.grounded = false;
    f.vy = 2.5 * (1 - k);
    // (`stance` here is its ACTION pose, stances.ts.)
    f.stance = true;
    f.shots = s > 0.3 ? 1 : 0;
    f.face = id === 'glub' || id === 'whiskers' || id === 'waddles' ? 'determined' : 'cheer';
  }
  // Upright screens: everyone closer to the middle.
  if (tall && cut < 2) f.x *= TALL_SQUEEZE[cut];
  return f;
}
const TALL_SQUEEZE = [0.6, 0.5];

/** The camera at time `t`; past the freeze it drifts slowly round the frozen squad (`since` seconds, `px` / `py`: the pointer, -1 to 1). */
export function shot(t: number, tall: boolean, since = 0, px = 0, py = 0): Shot {
  const cut = cutAt(t);
  const s = t - CUTS[cut];
  if (cut === 0) return { eye: [0.1 - s * 0.25, 0.4, 2.5 - s * 0.3], look: [-0.1, 1.05, -2], fov: tall ? 60 : 43, roll: 0.09 - s * 0.07, side: 0 };
  if (cut === 1) return { eye: [0.8 - s * 1.4, 0.55, tall ? 7.2 : 4.3], look: [0, 1.25, 0], fov: tall ? 50 : 43, roll: -0.07 + s * 0.06, side: 0 };
  if (cut === 2) {
    const hit = s - 0.26;
    const shake = hit > 0 ? Math.sin(hit * 85) * 0.09 * Math.exp(-hit * 9) : 0;
    return { eye: [0.5, 0.3 + shake, tall ? 4.1 : 2.75], look: [0, 1.25 + shake, 0], fov: tall ? 52 : 50, roll: 0.06, side: 0 };
  }
  const k = out(s / (FREEZE - CUTS[3]));
  const sway = Math.sin(since * 0.35) * Math.min(1, since) * 0.4 + px * 0.4;
  const far = tall ? 8.6 : 5.9;
  return {
    eye: [sway, mix(0.5, 1.0, k) + py * 0.15, far + mix(-0.9, 0, k)],
    look: [sway * 0.12, tall ? 0.92 : 1.12, 0],
    fov: tall ? 40 : 34,
    roll: mix(0.1, 0, k),
    side: tall ? 0 : SIDE * k,
  };
}
