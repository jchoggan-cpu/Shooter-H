import type { useRapier } from '@react-three/rapier';
import { CHARACTER } from '../../config/constants';
import type { EscalatorDef } from './detail/escalator';
import { stepRide, type Ride } from './escalatorRide';

type World = ReturnType<typeof useRapier>['world'];
type Controller = Pick<ReturnType<World['createCharacterController']>, 'computeColliderMovement' | 'computedMovement' | 'enableSnapToGround' | 'disableSnapToGround'>;
type Collider = Parameters<Controller['computeColliderMovement']>[0];

/**
 * Carries a character along with the escalator under it, before its own move of the step (glue: the player, the bots and
 * escalatorWalk.test.ts). The carry goes through the character controller, so walls, rails and people stop it; then the
 * collider is put where it ended (its middle `centre` m over the feet), for the walk to start from. Returns how far it
 * went, or null when nothing carries it.
 */
export function carryAlong(
  ride: Ride,
  defs: readonly EscalatorDef[],
  controller: Controller,
  collider: Collider,
  feet: { x: number; y: number; z: number },
  centre: number,
  vy: number,
  grounded: boolean,
  dt: number,
  flags: number,
  groups?: number,
): { x: number; y: number; z: number } | null {
  if (!stepRide(ride, defs, feet.x, feet.y, feet.z, vy, grounded, dt)) return null;
  collider.setTranslation({ x: feet.x, y: feet.y + centre, z: feet.z });
  // In the air it must not be pulled down on to the floor.
  if (!grounded || vy > 0) controller.disableSnapToGround();
  controller.computeColliderMovement(collider, { x: ride.dx, y: ride.dy, z: 0 }, flags, groups);
  controller.enableSnapToGround(CHARACTER.snapToGround);
  const m = controller.computedMovement();
  // Something is in the way: no speed left over to push with once it is gone.
  if (!ride.on && Math.abs(m.x) < Math.abs(ride.dx) * 0.5) ride.vx = 0;
  collider.setTranslation({ x: feet.x + m.x, y: feet.y + m.y + centre, z: feet.z + m.z });
  return m;
}
