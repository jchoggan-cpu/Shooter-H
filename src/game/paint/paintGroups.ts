/**
 * How colliders treat paint, via Rapier collision groups. Groups are 32 bits: the high 16 say which groups a
 * collider is in, the low 16 which groups it interacts with. Colliders are in every group by default. Two bits
 * matter for paint; physics never changes, because every collider stays in other groups and interacts with all 16.
 *
 * - STOP_BIT: paintballs stop here. Paint rays only look at colliders in this group (PAINT_RAY_GROUPS).
 * - PAINT_BIT: the collider's surface is drawn exactly (a visible primitive), so a splat may sit on it.
 *
 * So: visible primitives (default) stop paint and keep splats; boundary walls stop paint silently (no splat, no
 * droplets: there is nothing to see); model bounding boxes and invisible stand-in colliders let paint through,
 * and the paint system tests the drawn meshes there instead (paintSurfaces.ts), so paint lands on the real
 * tree or rock, or flies through the gap.
 */
export const PAINT_BIT = 1 << 15;
export const STOP_BIT = 1 << 14;

const groups = (membership: number, filter = 0xffff) => (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;

/** Boundary walls: stop paint, show nothing. */
export const PAINT_BLOCK_GROUPS = groups(0xffff & ~PAINT_BIT);
/** Model bounding boxes and invisible stand-ins: paint passes through. */
export const PAINT_PASS_GROUPS = groups(0xffff & ~PAINT_BIT & ~STOP_BIT);
/** The groups a paint ray casts with: it only sees colliders that stop paint. */
export const PAINT_RAY_GROUPS = groups(0xffff, STOP_BIT);

/** Whether a collider with these collision groups shows splats. */
export const keepsPaint = (collisionGroups: number) => ((collisionGroups >>> 16) & PAINT_BIT) !== 0;

/**
 * Step 2.5 ragdolls. A painted-out ragdoll's limbs only collide with the world (floors, walls, cover, loose props),
 * never with the player's or bots' capsules (a ragdoll spawned inside its own capsule would
 * explode out of it), and nothing that moves characters or casts paint ever sees them:
 * - BODY_BIT: "solid for ragdolls". Every collider has it by default; character capsules drop it.
 * - RAGDOLL_BIT: ragdoll limbs are in this group only (so paint rays, sight rays and character controllers, which
 *   filter on other bits, pass straight through them).
 */
export const BODY_BIT = 1 << 12;
export const RAGDOLL_BIT = 1 << 13;
/**
 * Ragdoll limbs: in the ragdoll group, colliding with world solids only. Not with each other: a ragdoll's own limbs
 * overlap where they meet (both thighs at the hips, hands against the belly), and pushing those apart launches it
 * into the sky; two tumbling ragdolls passing through each other for a second is never noticed.
 */
export const RAGDOLL_GROUPS = groups(RAGDOLL_BIT, BODY_BIT);
/** Player and bot capsules: everything as before (paint stops on them) except being solid for ragdolls. */
export const CAPSULE_GROUPS = groups(0xffff & ~BODY_BIT & ~RAGDOLL_BIT);
/** Groups for character-controller moves and other body queries: they ignore ragdoll limbs. */
export const MOVE_QUERY_GROUPS = groups(0xffff, 0xffff & ~RAGDOLL_BIT);
/**
 * Moving platforms (glass elevators): the cabin floor's top slab is in its own group. It stops paint (no splat: it
 * moves) and holds up ragdolls and bots, but the player's character controller skips it, because Rapier's
 * controller sticks fast (time of impact 0, normal up, no movement) when walking across the top of a collider on a
 * kinematic body that is moved every step; the player stands on it through the mover's carry instead
 * (`platformCarry`, `moverRuntime.ts`). The column below it stays solid for everyone.
 */
export const MOVER_BIT = 1 << 11;
export const MOVER_FLOOR_GROUPS = groups(STOP_BIT | MOVER_BIT | BODY_BIT);
/** The player's own moves: MOVE_QUERY_GROUPS without the mover floors (and the bits only special colliders have). */
export const PLAYER_MOVE_GROUPS = groups(0xffff, 0xffff & ~RAGDOLL_BIT & ~MOVER_BIT & ~STOP_BIT & ~BODY_BIT);
/** Whether two colliders with these groups interact (Rapier's rule: each one's membership meets the other's filter). */
export const interacts = (a: number, b: number) => ((a >>> 16) & b & 0xffff) !== 0 && ((b >>> 16) & a & 0xffff) !== 0;

/**
 * Step 2.6 mines and pop-up shields: sensor colliders in the paint group only, so paint rays stop on them (a shield
 * blocks paint, a painted mine pops harmlessly) while character controllers, bot sight rays and the aim ray, which
 * all skip sensors, never notice them, and they collide with nothing.
 */
export const GEAR_SENSOR_GROUPS = groups(STOP_BIT, STOP_BIT);
