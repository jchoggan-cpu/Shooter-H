import { spreadDirection, type Vec3Like } from '../paint/ballistics';

/**
 * Where each pellet of a Bloop Pump blast goes (pure): one down the middle and the rest in a ring at 75% of the
 * spread, turned by `twist` (radians) so no two blasts look alike, each nudged by up to 25% of the spread. A fixed
 * ring rather than random pellets means a blast is always a fair, even spread: no lucky or unlucky clumps.
 */
export function pelletDirection(forward: Vec3Like, spread: number, k: number, n: number, twist: number, r1: number, r2: number, out: Vec3Like): Vec3Like {
  // Basis round `forward` (as in spreadDirection): u = forward × up (or +x when looking straight up or down), w = forward × u.
  const ax = Math.abs(forward.y) < 0.99 ? 0 : 1;
  const ay = 1 - ax;
  let ux = -forward.z * ay;
  let uy = forward.z * ax;
  let uz = forward.x * ay - forward.y * ax;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const wx = forward.y * uz - forward.z * uy;
  const wy = forward.z * ux - forward.x * uz;
  const wz = forward.x * uy - forward.y * ux;
  let a = 0;
  let b = 0;
  if (k > 0) {
    const theta = twist + ((k - 1) / Math.max(1, n - 1)) * Math.PI * 2;
    const t = Math.tan(spread * 0.75);
    a = Math.cos(theta) * t;
    b = Math.sin(theta) * t;
  }
  // A little jitter so the ring is not a perfect stamp.
  const jt = Math.tan(spread * 0.25) * Math.sqrt(r1);
  a += Math.cos(r2 * Math.PI * 2) * jt;
  b += Math.sin(r2 * Math.PI * 2) * jt;
  const dx = forward.x + ux * a + wx * b;
  const dy = forward.y + uy * a + wy * b;
  const dz = forward.z + uz * a + wz * b;
  const l = Math.hypot(dx, dy, dz) || 1;
  out.x = dx / l;
  out.y = dy / l;
  out.z = dz / l;
  return out;
}

/** A random direction within `spread` of `forward` (the other blasters): Step 1's spread, re-exported for gear code. */
export const sprayDirection = spreadDirection;

/**
 * The upward angle (radians) to throw something at `speed` m/s so it lands `dist` m away and `dy` m higher, under
 * `gravity`: the low arc, or the high arc (`high`, a lob over cover). Null when it cannot reach.
 */
export function throwPitch(dist: number, dy: number, speed: number, gravity: number, high = false): number | null {
  const v2 = speed * speed;
  const disc = v2 * v2 - gravity * (gravity * dist * dist + 2 * dy * v2);
  if (disc < 0 || dist < 1e-6) return null;
  const root = Math.sqrt(disc);
  return Math.atan((v2 + (high ? root : -root)) / (gravity * dist));
}
