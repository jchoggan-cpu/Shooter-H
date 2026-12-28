import { freshTarget, hitTarget, tickTarget, type TargetRules, type TargetState } from '../paint/targetState';
import { paintCounts, type TeamId } from './teams';

/**
 * A player's or bot's paint state (pure): Step 1's target state machine (take `hitsToOut` splats, sit out
 * `respawnTime` seconds, come back clean) plus the spawn shield: after coming back nobody can splat you for
 * `shieldTime` seconds, unless you fire first, which drops it at once.
 */
export interface ParticipantRules extends TargetRules {
  shieldTime: number;
}

export interface ParticipantState {
  target: TargetState;
  /** Seconds of spawn shield left (0 = none). */
  shield: number;
}

/** What a paintball did to someone: counted, painted them out, or nothing (team-mate, shielded, already out). */
export type SplatResult = 'splat' | 'out' | 'friendly' | 'shielded' | 'ignored';

/** Fresh at the start of a match: in play, no splats, with a spawn shield. */
export const freshParticipant = (rules: ParticipantRules): ParticipantState => ({ target: freshTarget(), shield: rules.shieldTime });

export const isOut = (s: ParticipantState) => s.target.status === 'out';
export const isShielded = (s: ParticipantState) => !isOut(s) && s.shield > 0;
/** Whether anyone should aim at this one: in play and not shielded. */
export const isTargetable = (s: ParticipantState) => !isOut(s) && s.shield <= 0;

export function splatParticipant(
  s: ParticipantState,
  shooterTeam: TeamId,
  victimTeam: TeamId,
  rules: ParticipantRules,
): { state: ParticipantState; result: SplatResult } {
  if (!paintCounts(shooterTeam, victimTeam)) return { state: s, result: 'friendly' };
  if (isOut(s)) return { state: s, result: 'ignored' };
  if (s.shield > 0) return { state: s, result: 'shielded' };
  const r = hitTarget(s.target, rules);
  return { state: { ...s, target: r.state }, result: r.result };
}

/**
 * Advances respawn and shield timers in place (every physics step, so no allocation); returns true on the tick
 * they come back, with a fresh shield.
 */
export function tickParticipant(s: ParticipantState, dt: number, rules: ParticipantRules): boolean {
  if (isOut(s)) {
    if (!tickTarget(s.target, dt)) return false;
    s.shield = rules.shieldTime;
    return true;
  }
  if (s.shield > 0) s.shield = Math.max(0, s.shield - dt);
  return false;
}

/** Firing paint drops your own spawn shield straight away. */
export const dropShield = (s: ParticipantState): ParticipantState => (s.shield > 0 ? { ...s, shield: 0 } : s);
