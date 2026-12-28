import { AUTO_SPLAT } from '../config/constants';
import type { FireMode } from '../game/gear/gearDefs';
import { rivals, type TeamId } from '../game/match/teams';
import type { MatchMode } from '../state/gameStore';

/**
 * Step 3c auto-splat, pure (PaintSystem.tsx does the glue: who is where, the line-of-sight ray, the blaster in hand).
 * A touch-only help, on by default in the Tilt and Thumbs controls: while the crosshair is on a visible other-team
 * player or paint-bot (not painted out, not shielded) within reach of the blaster in hand, the trigger is held for the
 * player. It goes through the shared control state (`localControls.fire.autoHeld`), so fire rate, the paint tank,
 * refills, spin-up and charging work exactly as for a held Fire button, and a guest's shots still go to the host's
 * checks unchanged. Bots and mouse players never have it.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Someone the crosshair might be on. */
export interface AutoCandidate {
  index: number;
  /** On the other team, in play and not shielded. */
  enemy: boolean;
  targetable: boolean;
  /** The aim point (the middle of the body). */
  x: number;
  y: number;
  z: number;
  /** Body radius (m). */
  radius: number;
}

export interface AutoPick {
  index: number;
  distance: number;
  /** Angle (radians) from the crosshair to the aim point. */
  angle: number;
}

/** Someone in the match as auto-splat reads them (MatchRuntime's `Participant` fits). */
export interface AutoPerson {
  entry: { index: number; team: TeamId };
  /** Painted out or spawn-shielded people are not targetable (`isTargetable` in splatState.ts). */
  state: unknown;
  feet: Vec3Like;
  height: number;
  look: { away: boolean };
}

/**
 * This step's candidates (pure, pooled: `pool` keeps one object per participant seen so far, `list` is refilled):
 * everyone but `me`, marked an enemy when they are `me`'s rival in `mode` (`rivals` in match/teams.ts: the other team,
 * or in Free-for-All anyone else), targetable when `targetable(state)` (not
 * painted out, not shielded) and not away, aimed at `aimHeight` of their body. Works the same in every match mode:
 * in Capture the Flag a flag carrier is a target like anyone else, and team-mates never are.
 */
export function fillAutoCandidates<P extends AutoPerson>(
  people: readonly P[],
  me: number,
  mode: MatchMode,
  targetable: (state: P['state']) => boolean,
  pool: AutoCandidate[],
  list: AutoCandidate[],
  aimHeight: number = AUTO_SPLAT.aimHeight,
  radius: number = AUTO_SPLAT.bodyRadius,
): AutoCandidate[] {
  list.length = 0;
  const mine = people.find((p) => p.entry.index === me)?.entry;
  for (const p of people) {
    if (p.entry.index === me) continue;
    let c = pool[list.length];
    if (!c) {
      c = { index: 0, enemy: false, targetable: false, x: 0, y: 0, z: 0, radius };
      pool.push(c);
    }
    c.index = p.entry.index;
    c.enemy = !!mine && rivals(mode, mine, p.entry);
    c.targetable = targetable(p.state) && !p.look.away;
    c.x = p.feet.x;
    c.y = p.feet.y + p.height * aimHeight;
    c.z = p.feet.z;
    c.radius = radius;
    list.push(c);
  }
  return list;
}

/**
 * The candidate the crosshair is on, or null: within `reach` m, and within its body's angular size plus `cone`
 * radians of the camera's forward `fwd` (unit). Nearest angle first (then nearest distance). Sight lines are checked
 * by the caller, for the pick only (one ray a step).
 */
export function pickAutoTarget(eye: Vec3Like, fwd: Vec3Like, candidates: readonly AutoCandidate[], reach: number, cone: number = AUTO_SPLAT.cone): AutoPick | null {
  let best: AutoPick | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (!c.enemy || !c.targetable) continue;
    const dx = c.x - eye.x;
    const dy = c.y - eye.y;
    const dz = c.z - eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (!(d > 0.05) || d > reach) continue;
    const along = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d;
    if (along <= 0) continue;
    const angle = Math.acos(Math.min(1, along));
    const allowed = Math.atan2(c.radius, d) + cone;
    if (angle > allowed) continue;
    // Prefer the one most centred relative to its allowance, then the nearer.
    const score = angle / allowed + d * 1e-4;
    if (score < bestScore) {
      bestScore = score;
      best = { index: c.index, distance: d, angle };
    }
  }
  return best;
}

/** How far auto-splat fires with a blaster whose paint reaches `blasterReach` m. */
export const autoReach = (blasterReach: number, share: number = AUTO_SPLAT.reachShare, max: number = AUTO_SPLAT.maxRange) => Math.max(0, Math.min(max, blasterReach * share));

export interface AutoTriggerState {
  /** Held last step. */
  held: boolean;
  /** Seconds since the crosshair was last on a target (Infinity: never). */
  lostFor: number;
}

export const freshAutoTrigger = (): AutoTriggerState => ({ held: false, lostFor: Infinity });

export interface AutoTriggerInput {
  /** On a visible target in reach this step. */
  onTarget: boolean;
  /** The trigger mode of the blaster in hand ('auto' for the Paint Popper). */
  mode: FireMode;
  /** The Long Drip's charge 0..1. */
  charge: number;
  /** Paint to fire with and not refilling (holding while empty or refilling only sputters). */
  ready: boolean;
  /** Allowed at all (touch mode, the option on, playing, not painted out or knocked off balance). */
  enabled: boolean;
  dt: number;
}

export interface AutoTuning {
  keepFor: number;
  releaseAt: number;
  lostGrace: number;
}

const TUNING: AutoTuning = { keepFor: AUTO_SPLAT.keepFor, releaseAt: AUTO_SPLAT.releaseAt, lostGrace: AUTO_SPLAT.lostGrace };

/**
 * Whether auto-splat holds the trigger this physics step (updates `s`). Pump, spin-up, stream and the Paint Popper:
 * held while on target and `keepFor` s after (so a spin-up doesn't wind down when the crosshair flickers off an
 * edge). The Long Drip (charge): held while on target until the charge reaches `releaseAt`, then let go for one step
 * so it fires the full drop; a charge started on target is kept `lostGrace` s after losing it (it may come back),
 * then let go (a charge always fires when let go: the drop goes where the crosshair is).
 */
export function autoTrigger(s: AutoTriggerState, i: AutoTriggerInput, t: AutoTuning = TUNING): boolean {
  s.lostFor = i.onTarget ? 0 : s.lostFor + Math.max(0, i.dt);
  let hold: boolean;
  if (!i.enabled || !i.ready) hold = false;
  else if (i.mode === 'charge') {
    if (i.onTarget) hold = !(s.held && i.charge >= t.releaseAt);
    else hold = s.held && i.charge > 0 && s.lostFor <= t.lostGrace;
  } else hold = i.onTarget || (s.held && s.lostFor <= t.keepFor);
  s.held = hold;
  return hold;
}
