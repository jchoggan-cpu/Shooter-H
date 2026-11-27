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
