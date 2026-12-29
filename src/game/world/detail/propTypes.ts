import type { Vec3 } from '../mapTypes';
import type { Kit } from './geoKit';

/**
 * One detailed prop (map.detail.props): drawn only, standing at `position` (the middle of its foot), its front facing
 * -z before `yaw` turns it. Whatever blocks movement stays an ordinary solid, usually an `invisible` one under the prop.
 */
export interface PropDef {
  kind: string;
  position: Vec3;
  yaw?: number;
  /** Width, height, depth where a prop comes in different sizes. */
  size?: Vec3;
  color?: string;
  color2?: string;
  /** Lettering on signs. */
  text?: string;
  /** Picks a game, a poster, a pose, a mix of goods... */
  variant?: number;
  style?: string;
  /** Merged and culled together with the other props of this group (a shop, a stretch of walkway). */
  group: string;
  /** Casts a shadow (only worth it under the skylight). Per group: one prop asking is enough. */
  shadow?: boolean;
}

export type PropBuilder = (k: Kit, p: PropDef) => void;

/** Dusty versions of the shop colours: bright enough to read, never as clean as the players. */
export const INK = '#15161a';
export const STEEL = '#8f9499';
export const BRASS = '#b98a3e';
export const WOOD = '#6b4a30';
export const WOOD_DARK = '#3d2a1e';
export const CREAM = '#d8ccb0';
export const GOODS = ['#b8453c', '#c98a2e', '#3f7f58', '#3c6a9c', '#8a4f86', '#c9b68a', '#4f9a98', '#c4668a'];

/** A steady stand-in for chance: the same number for the same seeds on every device. */
export const pick = (a: number, b = 0) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + 1.7) * 43758.5453;
  return s - Math.floor(s);
};
export const oneOf = <T>(list: readonly T[], a: number, b = 0): T => list[Math.floor(pick(a, b) * list.length) % list.length];
