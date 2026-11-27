/**
 * Hit / painted-out / respawn state machine (pure), shared by balloons, practice buddies and, in step 2,
 * bots and players: take `hitsToOut` splats, then sit out for `respawnTime` seconds, then come back clean.
 */

export interface TargetRules {
  hitsToOut: number;
  respawnTime: number;
}

export type TargetStatus = 'ready' | 'out';

export interface TargetState {
  status: TargetStatus;
  /** Splats taken since the last respawn. */
  hits: number;
  /** Seconds until back in play while out; 0 when ready. */
  respawnIn: number;
}

/** What a hit did: counted (still in play), painted the target out, or nothing (already out). */
export type HitResult = 'splat' | 'out' | 'ignored';

export const freshTarget = (): TargetState => ({ status: 'ready', hits: 0, respawnIn: 0 });

export function hitTarget(s: TargetState, rules: TargetRules): { state: TargetState; result: HitResult } {
  if (s.status === 'out') return { state: s, result: 'ignored' };
  const hits = s.hits + 1;
  if (hits >= rules.hitsToOut) return { state: { status: 'out', hits, respawnIn: rules.respawnTime }, result: 'out' };
  return { state: { ...s, hits }, result: 'splat' };
}

/** Advances the respawn timer; `respawned` is true on the tick the target comes back. */
export function tickTarget(s: TargetState, dt: number): { state: TargetState; respawned: boolean } {
  if (s.status !== 'out') return { state: s, respawned: false };
  const respawnIn = s.respawnIn - dt;
  if (respawnIn <= 1e-9) return { state: freshTarget(), respawned: true };
  return { state: { ...s, respawnIn }, respawned: false };
}

/** 0 right after going out, rising to 1 as the target comes back (for out/return animations). */
export const outProgress = (s: TargetState, rules: TargetRules) =>
  s.status === 'out' ? Math.min(1, Math.max(0, 1 - s.respawnIn / rules.respawnTime)) : 1;
