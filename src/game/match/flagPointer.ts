import type { FlagState } from './flagState';
import { otherTeam, type TeamId } from './teams';

/**
 * Capture the Flag: the HUD's edge pointer towards the player's current goal (the other team's flag, home while
 * carrying it, or their own flag while it lies dropped; `flagGoal`). Changes every physics step, so it lives here as a plain object
 * (written by MatchRuntime, read by the HUD's FlagPointer each frame), never in the store.
 */
export const flagPointer = {
  show: false,
  /** Direction of the goal relative to where the player looks (radians, 0 = straight ahead, positive = right). */
  angle: 0,
  /** Horizontal distance (m). */
  dist: 0,
  color: '#ffffff',
  /** What the goal is, in a word or two ("Teal flag", "Home", "Your flag"). */
  label: '',
};

/** What the pointer points at: the player's home pad, their own dropped flag, or the other team's flag. */
export type FlagGoalKind = 'home' | 'own' | 'enemy';

/**
 * The pointer's goal for someone on `team` (pure; writes `out`, allocates nothing): their own flag while it lies
 * dropped (touch it to send it home), else home while they carry the other flag, else the other team's flag. Never
 * a carrier of their own flag: that would point through walls at a moving person.
 */
export function flagGoal(
  flags: Record<TeamId, Pick<FlagState, 'status' | 'x' | 'z' | 'homeX' | 'homeZ'>>,
  team: TeamId,
  carrying: boolean,
  out: { x: number; z: number; kind: FlagGoalKind },
): void {
  const own = flags[team];
  const enemy = flags[otherTeam(team)];
  if (own.status === 'dropped') {
    out.x = own.x;
    out.z = own.z;
    out.kind = 'own';
  } else if (carrying) {
    out.x = own.homeX;
    out.z = own.homeZ;
    out.kind = 'home';
  } else {
    out.x = enemy.x;
    out.z = enemy.z;
    out.kind = 'enemy';
  }
}
