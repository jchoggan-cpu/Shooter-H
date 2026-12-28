/**
 * Small pure helpers for moving a bot along its path: the stuck detector and the wish velocity for following
 * waypoints or strafing around a target. No three.js or Rapier, so they are unit-tested.
 */

/**
 * Watches for a bot that wants to move but makes no progress: less than `distance` metres from where it was
 * `time` seconds ago (counting only while it is trying to move). `update` returns true once per stuck spell.
 */
export class StuckWatch {
  private ax = 0;
  private az = 0;
  private t = 0;
  private armed = false;

  constructor(
    private readonly time: number,
    private readonly distance: number,
  ) {}

  reset(x: number, z: number): void {
    this.ax = x;
    this.az = z;
    this.t = 0;
    this.armed = true;
  }

  update(x: number, z: number, dt: number, wantsToMove: boolean): boolean {
    if (!this.armed) this.reset(x, z);
    if (!wantsToMove) {
      this.reset(x, z);
      return false;
    }
    if (Math.hypot(x - this.ax, z - this.az) >= this.distance) {
      this.reset(x, z);
      return false;
    }
    this.t += dt;
    if (this.t < this.time) return false;
    this.reset(x, z);
    return true;
  }
}

export interface PathCursor {
  /** Waypoints x, y, z. */
  points: Float32Array;
  count: number;
  /** Index of the waypoint being walked to. */
  next: number;
}

/**
 * Advances past reached waypoints and writes the unit direction (x, z) towards the next one into `out`;
 * returns false (and a zero direction) when the path is done.
 */
export function followPath(c: PathCursor, x: number, z: number, reach: number, out: { x: number; z: number }): boolean {
  while (c.next < c.count) {
    const dx = c.points[c.next * 3] - x;
    const dz = c.points[c.next * 3 + 2] - z;
    const d = Math.hypot(dx, dz);
    // Reached, or the last waypoint is behind us on a straight bit: move on.
    if (d <= reach) {
      c.next++;
      continue;
    }
    out.x = dx / d;
    out.z = dz / d;
    return true;
  }
  out.x = 0;
  out.z = 0;
  return false;
}

/**
 * Sideways (and backwards) wish direction around a target at (tx, tz): `strafe` -1 / 1 steps left / right,
 * `backOff` adds a step away. Written into `out` (unit length, or zero when standing still).
 */
export function strafeDirection(x: number, z: number, tx: number, tz: number, strafe: number, backOff: boolean, out: { x: number; z: number }): void {
  const dx = tx - x;
  const dz = tz - z;
  const d = Math.hypot(dx, dz) || 1;
  const fx = dx / d;
  const fz = dz / d;
  // Right of the facing direction (fx, fz) is (-fz, fx).
  let wx = -fz * strafe;
  let wz = fx * strafe;
  if (backOff) {
    wx -= fx;
    wz -= fz;
  }
  const l = Math.hypot(wx, wz);
  out.x = l > 1e-6 ? wx / l : 0;
  out.z = l > 1e-6 ? wz / l : 0;
}

/** Moves a horizontal velocity towards `wish * speed` by at most `accel * dt` (writes into `vel`). */
export function accelerate(vel: { x: number; z: number }, wishX: number, wishZ: number, speed: number, accel: number, dt: number): void {
  const tx = wishX * speed;
  const tz = wishZ * speed;
  const dx = tx - vel.x;
  const dz = tz - vel.z;
  const d = Math.hypot(dx, dz);
  const max = accel * dt;
  if (d <= max) {
    vel.x = tx;
    vel.z = tz;
  } else {
    vel.x += (dx / d) * max;
    vel.z += (dz / d) * max;
  }
}
