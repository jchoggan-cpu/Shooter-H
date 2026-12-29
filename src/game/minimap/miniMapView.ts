import type { MatchMode } from '../../state/gameStore';
import type { MiniMapOptions } from './miniMapOptions';

/**
 * Where things go on the mini-map (pure). North (-z) is always up and east (+x) right; the player sits in the middle and
 * the map slides under them. Pixels are from the middle of the map.
 */
export const toMapX = (x: number, meX: number, pxPerM: number) => (x - meX) * pxPerM;
export const toMapY = (z: number, meZ: number, pxPerM: number) => (z - meZ) * pxPerM;

/** The triangle's turn in canvas radians (0 = up, clockwise) for a player looking along `yaw` (0 looks down -z, π/2 down -x). */
export const triangleAngle = (yaw: number) => -yaw;

/** What decides whether someone shows. */
export interface Sighting {
  rival: boolean;
  /** Painted out or away. */
  gone: boolean;
  /** Crouched in a ball pit where the player can't see them (hiddenInPit). */
  pit: boolean;
  /** Down in the tunnels: they, and the player whose map it is. */
  below: boolean;
  meBelow: boolean;
}

/** Whether someone else gets a dot at all. Nobody ever does in Hide-and-Seek. */
export function showsDot(mode: MatchMode, o: MiniMapOptions, s: Sighting): boolean {
  if (!o.on || mode === 'hide' || s.gone) return false;
  // The tunnels are a secret: nobody shows across the ground, either way.
  if (s.below !== s.meBelow) return false;
  return s.rival ? o.foes && !s.pit : o.mates;
}

export interface DotSpot {
  x: number;
  y: number;
  /** Held at the rim: farther away than the map reaches. */
  pinned: boolean;
}

/**
 * Puts a dot inside a map reaching `half` px from the middle, its corners rounded by `corner`: team-mates past the edge wait
 * at the rim, opponents don't show.
 */
export function placeDot(x: number, y: number, half: number, rival: boolean, out: DotSpot, corner = 0): boolean {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  let k = Math.min(1, half / Math.max(ax, ay, 1e-6));
  const c = half - corner;
  if (corner > 0 && ax * k > c && ay * k > c && Math.hypot(ax * k - c, ay * k - c) > corner) {
    // Where the way out to it crosses the corner's arc (centre (c, c)).
    const a = ax * ax + ay * ay;
    const b = c * (ax + ay);
    k = Math.min(k, (b + Math.sqrt(Math.max(0, b * b - a * (2 * c * c - corner * corner)))) / a);
  }
  out.pinned = k < 1;
  if (out.pinned && rival) return false;
  out.x = x * k;
  out.y = y * k;
  return true;
}
