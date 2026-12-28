/**
 * Paintball flight (pure, no three.js or Rapier). A fixed pool of projectiles stored in flat typed arrays, so
 * firing and stepping never allocate. Each physics step moves every live ball along its ballistic arc and asks
 * a hit test (Rapier's ray cast in the game, a fake in the tests) whether the segment it just travelled hit
 * anything.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** What a hit test reports: how far along the segment (0..length, metres) and the surface normal there. */
export interface SegmentHit {
  distance: number;
  normal: Vec3Like;
}

/**
 * Casts the segment from `from` along unit `dir` for `length` metres; returns the first hit or null. `index` is the
 * ball's slot, so the test can look up who fired it (a shooter's own body and team-mates let paint through).
 */
export type HitTest = (from: Vec3Like, dir: Vec3Like, length: number, index: number) => SegmentHit | null;

/** Called for every ball that hit something this step, with the hit point and normal. */
export type OnHit = (index: number, point: Vec3Like, normal: Vec3Like, hit: SegmentHit) => void;

/**
 * One step of a ballistic arc under constant downward gravity: exact for constant acceleration
 * (p += v·dt + ½·g·dt², v += g·dt), so the path does not depend on the step size.
 */
export function stepBallistic(p: Vec3Like, v: Vec3Like, gravity: number, dt: number, outP: Vec3Like, outV: Vec3Like): void {
  outP.x = p.x + v.x * dt;
  outP.y = p.y + v.y * dt - 0.5 * gravity * dt * dt;
  outP.z = p.z + v.z * dt;
  outV.x = v.x;
  outV.y = v.y - gravity * dt;
  outV.z = v.z;
}

/**
 * Turns unit `forward` by a random angle of up to `spread` radians (uniform over the disc of directions),
 * writing a unit vector into `out`. `r1`, `r2` are random numbers in [0, 1).
 */
export function spreadDirection(forward: Vec3Like, spread: number, r1: number, r2: number, out: Vec3Like): Vec3Like {
  // u = normalize(forward × a) with a = up, or +x when forward is nearly vertical; then w = forward × u.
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
  const angle = spread * Math.sqrt(r1);
  const theta = r2 * Math.PI * 2;
  const t = Math.tan(angle);
  const a = Math.cos(theta) * t;
  const b = Math.sin(theta) * t;
  const dx = forward.x + ux * a + wx * b;
  const dy = forward.y + uy * a + wy * b;
  const dz = forward.z + uz * a + wz * b;
  const l = Math.hypot(dx, dy, dz) || 1;
  out.x = dx / l;
  out.y = dy / l;
  out.z = dz / l;
  return out;
}

/** Fixed-size pool of paintballs in flight. Slot data is public so the renderer can read it without copies. */
export class ProjectilePool {
  readonly capacity: number;
  /** Current and previous-step positions (x, y, z per slot); the renderer blends between them. */
  readonly pos: Float32Array;
  readonly prev: Float32Array;
  readonly vel: Float32Array;
  /** Seconds since fired. */
  readonly age: Float32Array;
  readonly alive: Uint8Array;
  /** Who fired each ball (participant index: 0 is the player). */
  readonly owner: Int16Array;
  /** Step 2.6 gear: what each ball is (gearDefs SHOT_KIND), its power (a Long Drip's charge), a tag (the Bloop Pump
   *  blast it belongs to), its own longest flight (s; short for pellets and droplets) and where it was fired from. */
  readonly kind: Uint8Array;
  readonly power: Float32Array;
  readonly tag: Int32Array;
  readonly life: Float32Array;
  readonly origin: Float32Array;
  /** Live balls (kept up to date by spawn/kill). */
  count = 0;
  private cursor = 0;
  // Scratch vectors so stepping never allocates.
  private readonly p: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly v: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly np: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly nv: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly dir: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly hitPoint: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(capacity: number) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.prev = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.age = new Float32Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.owner = new Int16Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.power = new Float32Array(capacity);
    this.tag = new Int32Array(capacity);
    this.life = new Float32Array(capacity);
    this.origin = new Float32Array(capacity * 3);
  }

  /**
   * Launches a ball fired by `owner`; when the pool is full the oldest-placed slot is reused. Returns the slot index.
   * `kind`, `power`, `tag` and `life` (its own longest flight, s) describe gear shots; the defaults are a plain ball.
   */
  spawn(origin: Vec3Like, velocity: Vec3Like, owner = 0, kind = 0, power = 1, tag = 0, life = Infinity): number {
    let i = -1;
    for (let k = 0; k < this.capacity; k++) {
      const c = (this.cursor + k) % this.capacity;
      if (!this.alive[c]) {
        i = c;
        break;
      }
    }
    if (i < 0) i = this.cursor; // full: recycle
    else this.count++;
    this.cursor = (i + 1) % this.capacity;
    const o = i * 3;
    this.pos[o] = this.prev[o] = origin.x;
    this.pos[o + 1] = this.prev[o + 1] = origin.y;
    this.pos[o + 2] = this.prev[o + 2] = origin.z;
    this.vel[o] = velocity.x;
    this.vel[o + 1] = velocity.y;
    this.vel[o + 2] = velocity.z;
    this.age[i] = 0;
    this.alive[i] = 1;
    this.owner[i] = owner;
    this.kind[i] = kind;
    this.power[i] = power;
    this.tag[i] = tag;
    this.life[i] = life;
    this.origin[o] = origin.x;
    this.origin[o + 1] = origin.y;
    this.origin[o + 2] = origin.z;
    return i;
  }

  /** How far (m, straight line) ball `i` is from where it was fired. */
  travelled(i: number): number {
    const o = i * 3;
    return Math.hypot(this.pos[o] - this.origin[o], this.pos[o + 1] - this.origin[o + 1], this.pos[o + 2] - this.origin[o + 2]);
  }

  kill(i: number): void {
    if (!this.alive[i]) return;
    this.alive[i] = 0;
    this.count--;
  }

  clear(): void {
    this.alive.fill(0);
    this.count = 0;
  }

  /**
   * Advances every live ball by `dt`. Each one's travelled segment is passed to `hitTest`; on a hit the ball
   * stops at the hit point, `onHit` is called and the ball is removed. Balls older than `maxAge` or below
   * `minY` are removed silently. Returns the number of hits.
   */
  step(dt: number, gravity: number, hitTest: HitTest, onHit: OnHit, maxAge = Infinity, minY = -Infinity): number {
    let hits = 0;
    const { p, v, np, nv, dir, hitPoint } = this;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      const o = i * 3;
      p.x = this.pos[o];
      p.y = this.pos[o + 1];
      p.z = this.pos[o + 2];
      v.x = this.vel[o];
      v.y = this.vel[o + 1];
      v.z = this.vel[o + 2];
      stepBallistic(p, v, gravity, dt, np, nv);
      this.prev[o] = p.x;
      this.prev[o + 1] = p.y;
      this.prev[o + 2] = p.z;
      const dx = np.x - p.x;
      const dy = np.y - p.y;
      const dz = np.z - p.z;
      const len = Math.hypot(dx, dy, dz);
      const hit = len > 1e-9 ? hitTest(p, ((dir.x = dx / len), (dir.y = dy / len), (dir.z = dz / len), dir), len, i) : null;
      if (hit) {
        hitPoint.x = p.x + dir.x * hit.distance;
        hitPoint.y = p.y + dir.y * hit.distance;
        hitPoint.z = p.z + dir.z * hit.distance;
        this.pos[o] = hitPoint.x;
        this.pos[o + 1] = hitPoint.y;
        this.pos[o + 2] = hitPoint.z;
        hits++;
        onHit(i, hitPoint, hit.normal, hit);
        this.kill(i);
        continue;
      }
      this.pos[o] = np.x;
      this.pos[o + 1] = np.y;
      this.pos[o + 2] = np.z;
      this.vel[o] = nv.x;
      this.vel[o + 1] = nv.y;
      this.vel[o + 2] = nv.z;
      this.age[i] += dt;
      if (this.age[i] > Math.min(maxAge, this.life[i]) || np.y < minY) this.kill(i);
    }
    return hits;
  }
}

/**
 * Whether the segment from `from` along unit `dir` for `length` metres passes within `r` of the centre (cx, cy, cz):
 * the cheap first test before ray-casting a drawn mesh.
 */
export function segmentNearSphere(from: Vec3Like, dir: Vec3Like, length: number, cx: number, cy: number, cz: number, r: number): boolean {
  const ox = cx - from.x;
  const oy = cy - from.y;
  const oz = cz - from.z;
  const t = Math.min(Math.max(ox * dir.x + oy * dir.y + oz * dir.z, 0), length);
  const dx = ox - dir.x * t;
  const dy = oy - dir.y * t;
  const dz = oz - dir.z * t;
  return dx * dx + dy * dy + dz * dz <= r * r;
}
