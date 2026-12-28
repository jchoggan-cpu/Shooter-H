import type { Special } from '../game/characters/CharacterRig';
import type { GearId } from '../game/gear/gearDefs';
import type { ParticipantState } from '../game/match/splatState';
import type { EntityState } from './protocol';

/**
 * Step 3b (pure): one participant in the host's snapshots, both ways. The host fills an `EntityState` from its
 * participant (`entityOf`); a guest puts the paint state of each entry back into its mirror (`applyEntity`). Where
 * everyone stands is not applied here: a guest's own player moves itself, everyone else is drawn from the
 * interpolation buffer (Puppets.tsx).
 */

/** The parts of a match participant snapshots carry (matchRuntime.ts `Participant`). */
export interface SnapshotParticipant {
  state: ParticipantState;
  feet: { x: number; y: number; z: number };
  vel: { x: number; z: number };
  yaw: number;
  stunUntil: number;
  epoch: number;
  look: { pitch: number; vy: number; grounded: boolean; crouched: boolean; aiming: boolean; special: Special; shots: number; away: boolean };
}

/** Host: participant `p` as the snapshot sends it. `held` is what it has in hand, `connected` false while a bot plays a gone guest's place. */
export function entityOf(p: SnapshotParticipant, elapsed: number, held: GearId, connected: boolean, out: EntityState): EntityState {
  const st = p.state;
  const isOut = st.target.status === 'out';
  out.x = p.feet.x;
  out.y = p.feet.y;
  out.z = p.feet.z;
  out.yaw = p.yaw;
  out.pitch = p.look.pitch;
  out.vx = p.vel.x;
  out.vy = p.look.vy;
  out.vz = p.vel.z;
  out.grounded = p.look.grounded;
  out.crouched = p.look.crouched;
  out.out = isOut;
  out.shielded = !isOut && st.shield > 0;
  out.stunned = elapsed < p.stunUntil;
  out.aiming = p.look.aiming;
  out.away = p.look.away;
  out.connected = connected;
  out.special = p.look.special;
  out.shots = p.look.shots & 0xff;
  out.held = held;
  out.hits = st.target.hits;
  out.respawnIn = isOut ? st.target.respawnIn : 0;
  out.shield = isOut ? 0 : st.shield;
  out.epoch = p.epoch;
  return out;
}

/** What `applyEntity` changed, so the guest can react (a tumble starting, someone back in play). */
export interface EntityChange {
  wentOut: boolean;
  cameBack: boolean;
}

/**
 * Guest: the host's word on one participant's paint state. `mine` is this device's own player: its look stays its
 * own (it is the one moving it) and being knocked off balance comes from the host's knock events.
 */
export function applyEntity(p: SnapshotParticipant, e: EntityState, elapsed: number, mine: boolean, change: EntityChange = { wentOut: false, cameBack: false }): EntityChange {
  const t = p.state.target;
  const wasOut = t.status === 'out';
  t.status = e.out ? 'out' : 'ready';
  t.hits = e.hits;
  t.respawnIn = e.out ? e.respawnIn : 0;
  p.state.shield = e.out ? 0 : e.shield;
  change.wentOut = !wasOut && e.out;
  change.cameBack = wasOut && !e.out;
  p.look.away = e.away;
  if (mine) return change;
  p.stunUntil = e.stunned ? elapsed + 0.2 : -Infinity;
  p.epoch = e.epoch;
  p.look.pitch = e.pitch;
  p.look.vy = e.vy;
  p.look.grounded = e.grounded;
  p.look.crouched = e.crouched;
  p.look.aiming = e.aiming;
  p.look.special = e.special;
  p.look.shots = e.shots;
  return change;
}

/** Guest: the splat feed from the host's score event ([id, by, victim]), as the match keeps it. */
export function feedFrom(list: readonly [number, number, number][], at: number): { id: number; by: number; victim: number; at: number }[] {
  return list.map(([id, by, victim]) => ({ id, by, victim, at }));
}
