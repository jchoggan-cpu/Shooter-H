import { overBelt } from './escalatorRide';
import type { GameMap } from './mapTypes';
import { overMover } from './movers';

/** The toasts when a mine, shield or bounce pad would go down over an elevator, or on an escalator's steps. */
export const NOT_IN_LIFT = 'Not over the elevator!';
export const NOT_ON_STEPS = 'Not on the escalator!';

/** Why gear that lies on the floor can't go down at (x, y, z) (the floor there moves away under it), or null. */
export function noGearAt(map: GameMap, x: number, y: number, z: number, margin: number): string | null {
  if (overMover(map, x, z, margin)) return NOT_IN_LIFT;
  return overBelt(map, x, y, z) ? NOT_ON_STEPS : null;
}
