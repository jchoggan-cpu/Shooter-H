/**
 * The goofy painted-out animation (pure), shared by the practice buddies and the paint-bots: a dizzy spin that
 * winds down, a big wobble and a squish while out, then the spin unwinds and a springy bounce on coming back.
 * It only computes a pose (rotation and scale of the character's body group); the caller applies it.
 */
export interface Wobble {
  /** Running time (s), for the wobble's sway. */
  t: number;
  /** Current spin about the vertical axis (radians) and its speed (radians/s). */
  spin: number;
  spinSpeed: number;
  /** Seconds since coming back into play (large when settled). */
  since: number;
}

export interface WobblePose {
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
}

export const freshWobble = (t = 0): Wobble => ({ t, spin: 0, spinSpeed: 0, since: 10 });

/** Starts the dizzy spin (call when painted out). */
export function startWobble(w: Wobble, spinSpeed = 16): void {
  w.spinSpeed = spinSpeed;
}

/** Pose while painted out; `progress` goes 0 → 1 over the time out (see targetState's outProgress). */
export function outPose(w: Wobble, progress: number, dt: number, pose: WobblePose): WobblePose {
  w.t += dt;
  w.spinSpeed *= Math.exp(-1.2 * dt);
  w.spin += w.spinSpeed * dt;
  const wob = (1 - progress) * 0.45;
  pose.rx = Math.sin(w.t * 7) * wob;
  pose.ry = w.spin;
  pose.rz = Math.cos(w.t * 6) * wob;
  const squish = 1 - 0.22 * Math.sin(Math.min(1, progress * 3) * Math.PI * 0.5) * (1 - progress);
  pose.sx = pose.sz = 1 / Math.sqrt(squish);
  pose.sy = squish;
  return pose;
}

/** Pose in play: the leftover spin unwinds, a springy bounce right after coming back, plus a gentle idle sway. */
export function inPlayPose(w: Wobble, dt: number, pose: WobblePose, sway = 1): WobblePose {
  w.t += dt;
  w.since += dt;
  const spinBack = Math.atan2(Math.sin(w.spin), Math.cos(w.spin));
  w.spin = spinBack * Math.exp(-10 * dt);
  const bounce = w.since < 0.6 ? Math.sin((w.since / 0.6) * Math.PI * 2) * (1 - w.since / 0.6) * 0.18 : 0;
  pose.rx = Math.sin(w.t * 1.3) * 0.03 * sway;
  pose.ry = w.spin;
  pose.rz = Math.sin(w.t * 1.1) * 0.04 * sway;
  pose.sx = pose.sz = 1 - bounce * 0.5;
  pose.sy = 1 + bounce;
  return pose;
}
