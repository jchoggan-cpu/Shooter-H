import { RAGDOLL } from '../../config/constants';

/**
 * The painted-out tumble's lifecycle (pure). When someone is painted out they go floppy: a physics ragdoll if one of
 * the `cap` slots is free, otherwise the animated flop. Either way: `tumble` for `tumbleTime`, then `getUp` (the
 * pose blends back to the animation over `getUpTime`), then `off`. Respawning or unmounting ends it at once
 * (`endTumble`), which also frees the slot. Timers only advance while the game runs.
 */
export type TumblePhase = 'off' | 'tumble' | 'getUp';

export interface Tumble {
  phase: TumblePhase;
  /** Seconds into the current phase. */
  t: number;
  /** Whether this tumble holds a physics ragdoll slot (false = the animated flop). */
  physics: boolean;
}

export const idleTumble = (): Tumble => ({ phase: 'off', t: 0, physics: false });

/** Hands out at most `cap` ragdoll slots at once. */
export class RagdollBudget {
  active = 0;
  /** Ragdolls started, and tumbles that had to fall back to the animation (for the test hooks). */
  started = 0;
  refused = 0;
  constructor(readonly cap: number = RAGDOLL.cap) {}

  acquire(): boolean {
    if (this.active >= this.cap) {
      this.refused++;
      return false;
    }
    this.active++;
    this.started++;
    return true;
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
  }
}

/** Starts a tumble (ends one already going first, so a slot is never held twice). Returns whether it is physical. */
export function startTumble(s: Tumble, budget: RagdollBudget, wantPhysics = true): boolean {
  endTumble(s, budget);
  s.phase = 'tumble';
  s.t = 0;
  s.physics = wantPhysics && budget.acquire();
  return s.physics;
}

/** Ends a tumble now (respawn, unmount): frees its slot. Safe to call when off. */
export function endTumble(s: Tumble, budget: RagdollBudget): void {
  if (s.physics) budget.release();
  s.phase = 'off';
  s.t = 0;
  s.physics = false;
}

/**
 * The physics ragdoll failed mid-tumble (it fell through the floor): keep tumbling, but as the animated flop, and
 * free the slot. Returns whether it changed anything.
 */
export function fallBackToFlop(s: Tumble, budget: RagdollBudget): boolean {
  if (!s.physics) return false;
  budget.release();
  s.physics = false;
  return true;
}

/**
 * Advances the tumble; returns 'getUp' on the step the get-up starts (the physics bodies are removed then and the
 * slot is freed, since the blend only needs the last pose), 'done' on the step it ends, otherwise null.
 */
export function stepTumble(s: Tumble, dt: number, budget: RagdollBudget, cfg: { tumbleTime: number; getUpTime: number } = RAGDOLL): 'getUp' | 'done' | null {
  if (s.phase === 'off' || !(dt > 0)) return null;
  s.t += dt;
  if (s.phase === 'tumble' && s.t >= cfg.tumbleTime) {
    s.phase = 'getUp';
    s.t -= cfg.tumbleTime;
    if (s.physics) {
      budget.release();
      s.physics = false;
    }
    if (s.t >= cfg.getUpTime) {
      endTumble(s, budget);
      return 'done';
    }
    return 'getUp';
  }
  if (s.phase === 'getUp' && s.t >= cfg.getUpTime) {
    endTumble(s, budget);
    return 'done';
  }
  return null;
}

/**
 * How much of the frozen tumble pose still shows (1 = all of it, 0 = back to the animation): 1 while tumbling, then
 * a smooth ease out over the get-up.
 */
export function tumblePoseWeight(s: Tumble, cfg: { getUpTime: number } = RAGDOLL): number {
  if (s.phase === 'tumble') return 1;
  if (s.phase !== 'getUp') return 0;
  const k = Math.min(1, s.t / cfg.getUpTime);
  return 1 - k * k * (3 - 2 * k);
}
