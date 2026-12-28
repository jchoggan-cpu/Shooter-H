import { ANIM } from '../../config/constants';

/**
 * Locomotion blending (pure): which loop clips play how strongly at a given ground speed, how fast the shared stride
 * phase advances so the feet do not slide, and how the hips turn for sideways and backward walking. The rig
 * (CharacterRig.ts) drives every loop from one normalised phase, offset per clip so their left feet land together.
 */

type Tuning = { readonly [K in keyof typeof ANIM]: number };

export interface LocoWeights {
  idle: number;
  walk: number;
  jog: number;
  sprint: number;
}

export const emptyWeights = (): LocoWeights => ({ idle: 1, walk: 0, jog: 0, sprint: 0 });

/** The loops' natural ground speeds for a character of model scale `scale`. */
export function clipSpeeds(scale: number, cfg: Tuning = ANIM): { walk: number; jog: number; sprint: number } {
  return { walk: cfg.walkSpeed * scale, jog: cfg.jogSpeed * scale, sprint: cfg.sprintSpeed * scale };
}

/**
 * Weights (summing to 1) for idle, walk, jog and sprint at `speed`: a linear blend between the two loops whose
 * natural speeds bracket it; above the sprint speed, all sprint.
 */
export function locomotionWeights(speed: number, sp: { walk: number; jog: number; sprint: number }, out: LocoWeights = emptyWeights()): LocoWeights {
  out.idle = out.walk = out.jog = out.sprint = 0;
  const s = Math.max(0, speed);
  if (s <= 0) out.idle = 1;
  else if (s < sp.walk) {
    out.walk = s / sp.walk;
    out.idle = 1 - out.walk;
  } else if (s < sp.jog) {
    out.jog = (s - sp.walk) / (sp.jog - sp.walk);
    out.walk = 1 - out.jog;
  } else if (s < sp.sprint) {
    out.sprint = (s - sp.jog) / (sp.sprint - sp.jog);
    out.jog = 1 - out.sprint;
  } else out.sprint = 1;
  return out;
}

/**
 * The blended loop's natural speed (m/s per cycle-per-second, i.e. stride length × cycle rate): the moving clips'
 * speeds weighted by their share. Idle contributes nothing; with only idle it is the walk speed.
 */
export function blendedClipSpeed(w: LocoWeights, sp: { walk: number; jog: number; sprint: number }): number {
  const moving = w.walk + w.jog + w.sprint;
  if (moving <= 1e-6) return sp.walk;
  return (w.walk * sp.walk + w.jog * sp.jog + w.sprint * sp.sprint) / moving;
}

/**
 * How fast the loops should play relative to their authored rate so the feet keep pace with the ground: speed over
 * the blended clip speed, capped at `maxTimeScale` (very fast little legs slide a bit rather than blur). At least the
 * walk rate while moving so a crawl never freezes mid-step.
 */
export function playRate(speed: number, w: LocoWeights, sp: { walk: number; jog: number; sprint: number }, cfg: Tuning = ANIM): number {
  if (speed <= 1e-4) return 0;
  const clip = blendedClipSpeed(w, sp);
  return Math.min(cfg.maxTimeScale, Math.max(speed, sp.walk * 0.6) / clip);
}

/**
 * Crouch-walking: how fast the CrouchWalk loop plays so the feet keep pace (speed over its natural speed at this
 * model scale, capped like the standing loops; at least 60% of that speed while moving so a creep never freezes).
 */
export function crouchPlayRate(speed: number, scale: number, cfg: Tuning = ANIM): number {
  if (speed <= 1e-4) return 0;
  const natural = cfg.crouchWalkSpeed * scale;
  return Math.min(cfg.maxTimeScale, Math.max(speed, natural * 0.6) / natural);
}

/**
 * Advances the shared stride phase (0..1, one full cycle = two steps). Each clip plays with the same normalised
 * phase, so the cycle time is a blend of the clips' durations weighted like the speeds.
 */
export function advancePhase(phase: number, rate: number, w: LocoWeights, durations: { walk: number; jog: number; sprint: number }, dt: number): number {
  const moving = w.walk + w.jog + w.sprint;
  const cycle = moving > 1e-6 ? (w.walk * durations.walk + w.jog * durations.jog + w.sprint * durations.sprint) / moving : durations.walk;
  const next = phase + (rate * dt) / Math.max(1e-3, cycle);
  return next - Math.floor(next);
}

/** The same angle within ±π (the short way round). */
export const shortAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Walking further off the facing than this plays the loop backwards; once backwards, only below `REVERSE_OFF` does it
 *  play forwards again (so a direction wavering round the boundary does not swing the hips to and fro). */
const REVERSE_ON = Math.PI * 0.62;
const REVERSE_OFF = Math.PI * 0.45;

/**
 * Hip twist for walking in a direction `moveRel` radians off where the character faces (0 = forward, positive = to
 * its right, ±π = backwards). Mostly-backward walking plays the loop in reverse with the hips facing forward-ish;
 * sideways walking turns the hips towards the walk direction by up to `maxHipTwist`. `out.reverse` is also read: it
 * is what the loop played last (see REVERSE_ON / REVERSE_OFF).
 */
export function hipTwist(moveRel: number, cfg: Tuning = ANIM, out = { twist: 0, reverse: false }): { twist: number; reverse: boolean } {
  const a = shortAngle(moveRel);
  const reverse = Math.abs(a) > (out.reverse ? REVERSE_OFF : REVERSE_ON);
  const along = reverse ? shortAngle(a - Math.PI) : a;
  out.twist = Math.max(-cfg.maxHipTwist, Math.min(cfg.maxHipTwist, along));
  out.reverse = reverse;
  return out;
}

/** Eases toward `target` (1/s) but never faster than `maxRate` per second. */
export function easeLimited(current: number, target: number, rate: number, maxRate: number, dt: number): number {
  const step = ease(current, target, rate, dt) - current;
  const most = maxRate * Math.max(0, dt);
  return current + Math.max(-most, Math.min(most, step));
}

/**
 * The lower body's own facing. Standing, it stays put and only swings round to the aim once that is more than
 * `turnStart` away, then turns at `turnRate` until within `turnStop` (a shuffle plays meanwhile). Moving, it eases
 * round to the aim. Either way it is never left more than `maxChestTurn` behind, as the chest faces the aim and a
 * waist only turns so far. Updates `s` in place; `turning` says whether the feet should shuffle.
 */
export function stepBodyYaw(s: { yaw: number; turning: boolean }, aimYaw: number, moving: boolean, dt: number, cfg: Tuning = ANIM): void {
  const diff = shortAngle(aimYaw - s.yaw);
  if (moving) {
    s.yaw += easeLimited(0, diff, cfg.followEase, cfg.followRate, dt);
    s.turning = false;
  } else {
    if (!s.turning && Math.abs(diff) > cfg.turnStart) s.turning = true;
    if (s.turning) {
      s.yaw += Math.sign(diff) * Math.min(Math.abs(diff), cfg.turnRate * dt);
      if (Math.abs(shortAngle(aimYaw - s.yaw)) <= cfg.turnStop) s.turning = false;
    }
  }
  const left = shortAngle(aimYaw - s.yaw);
  if (Math.abs(left) > cfg.maxChestTurn) s.yaw += left - Math.sign(left) * cfg.maxChestTurn;
}

/** The hip twist to draw with the chest `aimOff` off the lower body: less of it where the waist would over-turn. */
export function waistTwist(twist: number, aimOff: number, cfg: Tuning = ANIM): number {
  return Math.max(-cfg.maxChestTurn - aimOff, Math.min(cfg.maxChestTurn - aimOff, twist));
}

/**
 * How far the head turns towards something `angle` radians off the way the chest faces: up to `limit`, and less and
 * less for something behind (nothing straight behind, so it never whips from one shoulder to the other).
 */
export function lookTurn(angle: number, limit: number): number {
  const a = shortAngle(angle);
  const k = Math.max(0, Math.min(1, (Math.abs(a) - LOOK_FADE_FROM) / (LOOK_FADE_TO - LOOK_FADE_FROM)));
  return Math.max(-limit, Math.min(limit, a)) * (1 - k * k * (3 - 2 * k));
}
const LOOK_FADE_FROM = 1.5;
const LOOK_FADE_TO = 2.6;

/** Frame-rate independent ease toward a target (never overshoots). */
export const ease = (current: number, target: number, rate: number, dt: number) => target + (current - target) * Math.exp(-rate * Math.max(0, dt));
