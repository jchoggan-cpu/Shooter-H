import { SKILL_TUNING } from '../../config/constants';
import type { SkillDef } from './characters';

/**
 * Character skills (pure): the cooldown / active timer every skill shares, and the maths of each effect. The Player
 * applies them (Player.tsx); the HUD shows the cooldown. All timers only advance while the game runs (paused = dt 0).
 */
export interface SkillState {
  /** Seconds until it can be used again (0 = ready). */
  cooldown: number;
  /** Seconds its effect has left (0 = not active). */
  active: number;
  /** Times used, for the test hooks. */
  uses: number;
}

export const freshSkill = (): SkillState => ({ cooldown: 0, active: 0, uses: 0 });

export const skillReady = (s: SkillState) => s.cooldown <= 0;

/** Uses the skill if it is ready: starts its cooldown and its effect. Returns whether it fired. */
export function useSkill(s: SkillState, def: SkillDef): boolean {
  if (!skillReady(s)) return false;
  s.cooldown = def.cooldown;
  s.active = def.duration;
  s.uses++;
  return true;
}

/** Advances the timers in place; returns true on the step the effect ends. */
export function tickSkill(s: SkillState, dt: number): boolean {
  if (dt <= 0) return false;
  s.cooldown = Math.max(0, s.cooldown - dt);
  if (s.active <= 0) return false;
  s.active = Math.max(0, s.active - dt);
  return s.active === 0;
}

/** Share of the cooldown still to wait, 1 just used → 0 ready (for the HUD). */
export const cooldownFraction = (s: SkillState, def: SkillDef) => (def.cooldown > 0 ? Math.min(1, s.cooldown / def.cooldown) : 0);

type Tuning = { readonly [K in keyof typeof SKILL_TUNING]: number };

/** Pounce: launch velocity along the facing (yaw 0 faces -z, like the camera). */
export function pounceVelocity(yaw: number, cfg: Tuning = SKILL_TUNING): { x: number; y: number; z: number } {
  return { x: -Math.sin(yaw) * cfg.pounceForward, y: cfg.pounceUp, z: -Math.cos(yaw) * cfg.pounceForward };
}

/**
 * Ground Stomp's push on someone standing (dx, dz) from the stomper: away from the centre, strongest close by and
 * fading to nothing at the edge, with an upward pop and a stun (off balance, cannot fire). Null when out of reach.
 * Someone standing right on the centre is pushed along +x so the push always has a direction. `dy` is their feet's
 * height above the stomper's: the shockwave runs along the ground, so beyond `stompHeight` up or down it misses.
 */
export function stompKnock(dx: number, dz: number, dy = 0, cfg: Tuning = SKILL_TUNING): { vx: number; vz: number; vy: number; stun: number } | null {
  const d = Math.hypot(dx, dz);
  if (d >= cfg.stompRadius || Math.abs(dy) >= cfg.stompHeight) return null;
  const k = 1 - d / cfg.stompRadius;
  const nx = d > 1e-6 ? dx / d : 1;
  const nz = d > 1e-6 ? dz / d : 0;
  const push = cfg.stompPush * (0.35 + 0.65 * k);
  return { vx: nx * push, vz: nz * push, vy: cfg.stompPop * k, stun: cfg.stompStun * (0.4 + 0.6 * k) };
}

/** Super Jump: take-off speed, then how strongly gravity pulls while the propeller hovers (falling only). */
export const superJumpSpeed = (cfg: Tuning = SKILL_TUNING) => cfg.superJumpSpeed;
export function hoverGravityScale(active: boolean, vy: number, cfg: Tuning = SKILL_TUNING): number {
  return active && vy < 0 ? cfg.hoverGravity : 1;
}

/** Overclock: fire-rate multiplier (1 when not active). */
export const fireRateBoost = (s: SkillState, isOverclock: boolean, cfg: Tuning = SKILL_TUNING) => (isOverclock && s.active > 0 ? cfg.overclockBoost : 1);

/** A dropped bounce pad: where it lies and how long it stays. */
export interface BouncePad {
  x: number;
  y: number;
  z: number;
  life: number;
}

/**
 * Whether someone with feet at (x, y, z) falling or standing (vy <= 0) is on the pad: within its radius and within
 * 0.35 m above its top. A bounce then launches them at `padLaunch` m/s.
 */
export function onPad(pad: BouncePad | null, x: number, y: number, z: number, vy: number, cfg: Tuning = SKILL_TUNING): boolean {
  if (!pad || pad.life <= 0 || vy > 0) return false;
  return Math.hypot(x - pad.x, z - pad.z) <= cfg.padRadius && y >= pad.y - 0.1 && y <= pad.y + 0.35;
}

/** Belly Slide: speed along the facing at `t` seconds into a slide lasting `duration` (eases down). */
export function slideSpeed(t: number, duration: number, cfg: Tuning = SKILL_TUNING): number {
  const k = Math.min(1, Math.max(0, t / Math.max(1e-6, duration)));
  return cfg.slideSpeed + (cfg.slideEnd - cfg.slideSpeed) * k * k;
}
