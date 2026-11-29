/**
 * Step 3b (pure): the host's sanity check on each pose a guest sends, before it goes into that guest's motion buffer.
 *
 * Guests move themselves (client-authoritative movement: no waiting for the host on every step), which is fine in a
 * family game on home Wi-Fi, but a glitch (a bad number, a page that hiccupped) must never fling a body across the
 * map. Each pose carries the guest's own send time, so the guard knows how long it really was since the previous one
 * (network bunching or a slow page can't make a walk look like a jump):
 * - it may move at most `maxSpeed` m/s × that time (pounce, bounce pad and stomp knocks stay under it);
 * - further than `teleport` m plus that is a glitch, held back unless the guest keeps asking for it for
 *   `teleportGrace` s of real time (then it really is somewhere else, e.g. it fell off the map and came back);
 * - positions stay inside the map's bounds; bad numbers become harmless.
 * A new spawn epoch (the host respawned it) starts over with `reset`.
 */

export interface GuardLimits {
  maxSpeed: number;
  teleport: number;
  teleportGrace: number;
  /** Half the map's size (m): positions are kept within this of the centre (plus a margin). */
  halfX: number;
  halfZ: number;
  minY: number;
}

export interface GuardedPose {
  x: number;
  y: number;
  z: number;
  /** What happened: taken as is, slowed down, held back as a glitch, or snapped there after the grace time. */
  how: 'ok' | 'clamped' | 'held' | 'snapped' | 'first';
}

const MARGIN = 2;
/** The shortest time between poses the guard believes (s): two poses can't be closer than about a frame. */
const MIN_GAP = 1 / 120;
/** The longest (s): a page that stood still for a minute still only earns a few seconds of movement. */
const MAX_GAP = 2;

export class PoseGuard {
  private has = false;
  private x = 0;
  private y = 0;
  private z = 0;
  /** Since when (real time, s) the guest has been asking for a far-away spot, or -1. */
  private farSince = -1;

  constructor(readonly limits: GuardLimits) {}

  /** Starts over at (x, y, z) (a respawn), or with no position at all. */
  reset(x?: number, y?: number, z?: number): void {
    if (x === undefined || y === undefined || z === undefined) {
      this.has = false;
    } else {
      this.has = true;
      this.x = x;
      this.y = y;
      this.z = z;
    }
    this.farSince = -1;
  }

  get position(): { x: number; y: number; z: number } | null {
    return this.has ? { x: this.x, y: this.y, z: this.z } : null;
  }

  /**
   * The position to believe for a pose that wants (wx, wy, wz), sent `gap` s after the previous pose (on the
   * guest's clock), arriving at real time `now` (s).
   */
  apply(wx: number, wy: number, wz: number, gap: number, now: number, out: GuardedPose): GuardedPose {
    const L = this.limits;
    // Inside the map (a bad number becomes the middle).
    const tx = Number.isFinite(wx) ? Math.max(-L.halfX - MARGIN, Math.min(L.halfX + MARGIN, wx)) : 0;
    const ty = Number.isFinite(wy) ? Math.max(L.minY, Math.min(200, wy)) : 0;
    const tz = Number.isFinite(wz) ? Math.max(-L.halfZ - MARGIN, Math.min(L.halfZ + MARGIN, wz)) : 0;
    if (!this.has) {
      this.has = true;
      this.set(tx, ty, tz, out, 'first');
      return out;
    }
    const span = Number.isFinite(gap) ? Math.max(MIN_GAP, Math.min(MAX_GAP, gap)) : MIN_GAP;
    const dx = tx - this.x;
    const dy = ty - this.y;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dy, dz);
    const reach = L.maxSpeed * span;
    if (d > L.teleport + reach) {
      if (this.farSince < 0) this.farSince = now;
      if (now - this.farSince >= L.teleportGrace) {
        this.farSince = -1;
        this.set(tx, ty, tz, out, 'snapped');
        return out;
      }
      this.set(this.x, this.y, this.z, out, 'held');
      return out;
    }
    this.farSince = -1;
    if (d <= reach) {
      this.set(tx, ty, tz, out, 'ok');
      return out;
    }
    const k = reach / d;
    this.set(this.x + dx * k, this.y + dy * k, this.z + dz * k, out, 'clamped');
    return out;
  }

  private set(x: number, y: number, z: number, out: GuardedPose, how: GuardedPose['how']) {
    this.x = x;
    this.y = y;
    this.z = z;
    out.x = x;
    out.y = y;
    out.z = z;
    out.how = how;
  }
}

/** A pitch the rig and aim maths can use (radians, just short of straight up or down). */
export const sanePitch = (p: number) => (Number.isFinite(p) ? Math.max(-1.55, Math.min(1.55, p)) : 0);
/** A speed (m/s) no faster than `max` in any direction. */
export function saneVelocity(v: { x: number; y: number; z: number }, max: number): void {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
    v.x = v.y = v.z = 0;
    return;
  }
  const l = Math.hypot(v.x, v.y, v.z);
  if (l > max) {
    v.x *= max / l;
    v.y *= max / l;
    v.z *= max / l;
  }
}
