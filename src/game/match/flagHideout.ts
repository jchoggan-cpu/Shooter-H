import { UNDERGROUND } from '../../config/constants';
import type { GameMap } from '../world/mapTypes';

/**
 * Capture the Flag (pure): nobody sits on a flag where the paint-bots can't come. A carrier who stays in the tunnels
 * (map.underground) or up in a crow's nest (map.flagLimits) for `UNDERGROUND.flagHide` s drops it (it lands within reach,
 * flagPlacement.ts); `flagGrace` s out in the open starts the count over, so hopping out for a moment doesn't. The match's
 * referee runs it for everyone; each device also runs it for its own player, only to show the warning.
 */
export interface HideoutState {
  /** Seconds spent hidden with the flag, and seconds since last hidden. */
  hidden: number;
  away: number;
}
export const freshHideout = (): HideoutState => ({ hidden: 0, away: 0 });

/** Whether feet at (x, y, z) are somewhere a flag may not stay. */
export function inHideout(map: GameMap, x: number, y: number, z: number): boolean {
  if (map.underground && y < map.underground.below) return true;
  for (const { rect, above } of map.flagLimits ?? []) if (y > above && x > rect[0] && x < rect[2] && z > rect[1] && z < rect[3]) return true;
  return false;
}

/** One step: `warn` exactly once, `UNDERGROUND.flagWarn` s before the `drop`. */
export function stepHideout(s: HideoutState, carrying: boolean, hiding: boolean, dt: number): 'none' | 'warn' | 'drop' {
  if (!carrying) {
    s.hidden = s.away = 0;
    return 'none';
  }
  if (!hiding) {
    s.away += dt;
    if (s.away >= UNDERGROUND.flagGrace) s.hidden = 0;
    return 'none';
  }
  s.away = 0;
  const was = s.hidden;
  s.hidden += dt;
  if (s.hidden >= UNDERGROUND.flagHide) {
    s.hidden = 0;
    return 'drop';
  }
  const warn = UNDERGROUND.flagHide - UNDERGROUND.flagWarn;
  return was < warn && s.hidden >= warn ? 'warn' : 'none';
}
