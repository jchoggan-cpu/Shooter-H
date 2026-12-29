import type { useRapier } from '@react-three/rapier';
import { CHARACTER, ESCALATOR } from '../../config/constants';
import type { EscalatorDef } from './detail/escalator';
import { nearBelt, stepRide, type Ride } from './escalatorRide';

type World = ReturnType<typeof useRapier>['world'];
type Controller = Pick<ReturnType<World['createCharacterController']>, 'computeColliderMovement' | 'computedMovement' | 'enableSnapToGround' | 'disableSnapToGround'>;
type Collider = Parameters<Controller['computeColliderMovement']>[0];

/** The other people, as far as an escalator needs them. */
export interface Crowd {
  /** Whether a collider is somebody's body. */
  isPerson(c: Collider): boolean;
  /** Whether somebody else's body comes within `gap` m of one with these feet (0: they overlap). */
  touches(x: number, y: number, z: number, gap: number): boolean;
}
/** `self` among the match's people; `size` is its own body now. */
export function crowdOf(world: Pick<World, 'getCollider'>, people: { participants: readonly { feet: { x: number; y: number; z: number }; height: number; collider: number }[]; byCollider: ReadonlyMap<number, number> }, self: number, size: () => { radius: number; height: number }): Crowd {
  return {
    isPerson: (c) => people.byCollider.has(c.handle),
    touches: (x, y, z, gap) => {
      const me = size();
      for (let i = 0; i < people.participants.length; i++) {
        const o = people.participants[i];
        if (i === self || o.collider < 0 || y > o.feet.y + o.height || o.feet.y > y + me.height) continue;
        // (Painted out: nobody is in anybody's way.)
        const c = world.getCollider(o.collider);
        if (c?.isEnabled() && Math.hypot(x - o.feet.x, z - o.feet.z) < me.radius + c.radius() + gap) return true;
      }
      return false;
    },
  };
}

/**
 * Carries a character along with the escalator under it, before its own move of the step (glue: the player, the bots and
 * escalatorWalk.test.ts). The carry goes through the character controller, so walls, rails and people stop it; then the
 * collider is put where it ended (its middle `centre` m over the feet), for the walk to start from. Returns how far it
 * went, or null when nothing carries it.
 *
 * Somebody standing at the end must not stop everyone behind them: after a moment (`ESCALATOR.patience`) a rider goes
 * through them and rolls on until clear. `ride.through` says so for the walk too (skip people with it), and also lets two
 * people inside one another near the steps walk apart.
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
  crowd?: Crowd | null,
): { x: number; y: number; z: number } | null {
  if (!defs.length) return null;
  ride.through =
    !!crowd &&
    (ride.through ? crowd.touches(feet.x, feet.y, feet.z, 0.1) : ride.held >= ESCALATOR.patience || (nearBelt(defs, feet.x, feet.y, feet.z) && crowd.touches(feet.x, feet.y, feet.z, 0)));
  const any = stepRide(ride, defs, feet.x, feet.y, feet.z, vy, grounded, dt);
  const off = ride.on ? feet.z - defs[ride.last].position[2] : 0;
  ride.rail = ride.on && Math.abs(off) >= defs[ride.last].width / 2 - collider.radius() ? Math.sign(off) : 0;
  if (!any) return null;
  collider.setTranslation({ x: feet.x, y: feet.y + centre, z: feet.z });
  // In the air it must not be pulled down on to the floor.
  if (!grounded || vy > 0) controller.disableSnapToGround();
  controller.computeColliderMovement(collider, { x: ride.dx, y: ride.dy, z: 0 }, flags, groups, ride.through ? (c) => !crowd!.isPerson(c) : undefined);
  controller.enableSnapToGround(CHARACTER.snapToGround);
  const m = controller.computedMovement();
  const stopped = Math.abs(m.x) < Math.abs(ride.dx) * 0.5;
  ride.held = ride.on && stopped ? ride.held + dt : 0;
  // Something is in the way: no speed left over to push with once it is gone.
  if (!ride.on && stopped) ride.vx = 0;
  collider.setTranslation({ x: feet.x + m.x, y: feet.y + m.y + centre, z: feet.z + m.z });
  return m;
}
