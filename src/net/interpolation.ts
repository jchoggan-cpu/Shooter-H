/**
 * Step 3b (pure): smooth motion for players and bots driven over the network.
 *
 * `InterpBuffer` keeps one entity's recent samples in time order and answers "where was it at time t?" by blending
 * the two samples either side (the shorter way round for angles). Guests draw everyone `NET.interpDelay` behind the
 * newest snapshot so there is nearly always a pair to blend; the host moves guests' bodies `NET.hostDelay` behind
 * their newest pose. Samples may arrive out of order (inserted in place) or twice (the newer copy wins). Two samples
 * further apart than `maxGap` are a jump (a respawn, a frozen tab): the older one holds until the newer one's time,
 * then it snaps. Past the newest sample it carries on along the last velocity for at most `maxExtrapolate` s, then
 * holds, so a late packet never sends anyone flying off.
 *
 * `HostClock` turns the host's match time (carried by every snapshot, standing still while paused) into "now" on
 * the guest's own clock, smoothing network jitter and never going backwards.
 */

export interface MotionSample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
}

export type SampleKind = 'empty' | 'hold' | 'interp' | 'extrap';

export const freshSample = (): MotionSample => ({ t: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 });

const TAU = Math.PI * 2;
/** Shortest signed turn from a to b. */
export const angleDelta = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
export const lerpAngle = (a: number, b: number, k: number) => a + angleDelta(a, b) * k;

function copySample(to: MotionSample, from: MotionSample) {
  to.t = from.t;
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.yaw = from.yaw;
  to.pitch = from.pitch;
  to.vx = from.vx;
  to.vy = from.vy;
  to.vz = from.vz;
}

export interface InterpOptions {
  maxExtrapolate: number;
  maxGap: number;
}

export class InterpBuffer {
  /** Samples in time order (a fixed pool of objects; `count` are in use). */
  private readonly pool: MotionSample[];
  private count = 0;

  constructor(
    readonly capacity: number,
    readonly opts: InterpOptions,
  ) {
    this.pool = Array.from({ length: capacity }, freshSample);
  }

  get size(): number {
    return this.count;
  }

  /** The newest sample, or null. */
  get newest(): MotionSample | null {
    return this.count ? this.pool[this.count - 1] : null;
  }

  get oldest(): MotionSample | null {
    return this.count ? this.pool[0] : null;
  }

  clear(): void {
    this.count = 0;
  }

  /** Adds a sample in time order. Returns false when it was dropped (older than everything kept in a full buffer). */
  push(s: MotionSample): boolean {
    const p = this.pool;
    // Same time as one kept: the newer copy replaces it.
    let i = this.count - 1;
    while (i >= 0 && p[i].t > s.t) i--;
    if (i >= 0 && p[i].t === s.t) {
      copySample(p[i], s);
      return true;
    }
    const at = i + 1; // insert position
    if (this.count === this.capacity) {
      if (at === 0) return false; // older than everything kept
      // Forget the oldest to make room (shift the front out).
      const first = p[0];
      for (let k = 0; k < at - 1; k++) p[k] = p[k + 1];
      p[at - 1] = first;
      copySample(first, s);
      return true;
    }
    const spare = p[this.count];
    for (let k = this.count; k > at; k--) p[k] = p[k - 1];
    p[at] = spare;
    copySample(spare, s);
    this.count++;
    return true;
  }

  /** Forgets samples older than `t`, keeping the last one at or before it (still needed to blend from). */
  trimBefore(t: number): void {
    const p = this.pool;
    let k = 0;
    while (k + 1 < this.count && p[k + 1].t <= t) k++;
    if (k === 0) return;
    for (let j = 0; j < k; j++) {
      const s = p.shift()!;
      p.push(s);
    }
    this.count -= k;
  }

  /** Where it was at time `t`, written into `out`. */
  sample(t: number, out: MotionSample): SampleKind {
    const n = this.count;
    if (!n) return 'empty';
    const p = this.pool;
    if (t <= p[0].t) {
      copySample(out, p[0]);
      out.t = t;
      return 'hold';
    }
    const last = p[n - 1];
    if (t >= last.t) {
      copySample(out, last);
      const ahead = Math.min(t - last.t, this.opts.maxExtrapolate);
      out.x += last.vx * ahead;
      out.y += last.vy * ahead;
      out.z += last.vz * ahead;
      out.t = t;
      return ahead > 0 ? 'extrap' : 'hold';
    }
    let i = n - 2;
    while (i > 0 && p[i].t > t) i--;
    const a = p[i];
    const b = p[i + 1];
    const span = b.t - a.t;
    if (span > this.opts.maxGap) {
      // A jump: stay where it was until the newer sample's time.
      copySample(out, a);
      out.t = t;
      return 'hold';
    }
    const k = span > 0 ? (t - a.t) / span : 1;
    out.t = t;
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.z = a.z + (b.z - a.z) * k;
    out.yaw = lerpAngle(a.yaw, b.yaw, k);
    out.pitch = a.pitch + (b.pitch - a.pitch) * k;
    out.vx = a.vx + (b.vx - a.vx) * k;
    out.vy = a.vy + (b.vy - a.vy) * k;
    out.vz = a.vz + (b.vz - a.vz) * k;
    return 'interp';
  }
}

/**
 * The host's match time as seen on a guest. `observe(hostTime, localTime, running)` with each snapshot; `now(local)`
 * the host time right now (smoothed, monotonic while running; exactly the last time while paused).
 */
export class HostClock {
  private offset = 0;
  private known = false;
  private running = false;
  private last = 0;
  private lastNow = -Infinity;

  constructor(
    /** How far each sample pulls the estimate (0..1), and how far off (s) it must be to snap instead. */
    readonly smoothing = 0.08,
    readonly snapAt = 0.25,
  ) {}

  observe(hostTime: number, localTime: number, running: boolean): void {
    const offset = hostTime - localTime;
    if (!running) {
      this.running = false;
      this.last = hostTime;
      this.known = true;
      this.offset = offset;
      this.lastNow = hostTime;
      return;
    }
    if (!this.known || !this.running || Math.abs(offset - this.offset) > this.snapAt) {
      this.offset = offset;
      // Coming back from a pause: start from the paused time (no jump backwards either).
      if (this.running === false && this.known) this.lastNow = Math.min(this.lastNow, hostTime);
    } else this.offset += (offset - this.offset) * this.smoothing;
    this.known = true;
    this.running = true;
    this.last = hostTime;
  }

  get ready(): boolean {
    return this.known;
  }

  now(localTime: number): number {
    if (!this.known) return 0;
    if (!this.running) return this.last;
    const t = localTime + this.offset;
    if (t < this.lastNow) return this.lastNow;
    this.lastNow = t;
    return t;
  }
}
