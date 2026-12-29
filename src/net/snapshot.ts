import type { Special } from '../game/characters/CharacterRig';
import type { GearId } from '../game/gear/gearDefs';
import type { FlagMatchState } from '../game/match/flagState';
import type { FeedEntry } from '../game/match/matchState';
import type { ParticipantState } from '../game/match/splatState';
import { TEAMS } from '../game/match/teams';
import type { MatchResult } from '../state/gameStore';
import { flagFeedCode, flagFeedOf, freshFlagWire, type EntityState, type FeedTuple, type FlagWire, type OverMsg } from './protocol';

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

/** Host: one feed line as the score event sends it ([id, by, victim], or [id, by, -1, code] for a flag line). */
export function feedTuple(f: Pick<FeedEntry, 'id' | 'by' | 'victim' | 'kind' | 'flag'>): FeedTuple {
  return f.kind ? [f.id, f.by, -1, flagFeedCode(f.kind, f.flag ?? 'pink')] : [f.id, f.by, f.victim];
}

/** Guest: the feed from the host's score event, as the match keeps it (flag lines with their kind and flag). */
export function feedFrom(list: readonly FeedTuple[], at: number): FeedEntry[] {
  return list.map((t) => {
    const flag = t.length > 3 ? flagFeedOf(t[3] ?? 0) : null;
    return flag ? { id: t[0], by: t[1], victim: -1, kind: flag.kind, flag: flag.flag, at } : { id: t[0], by: t[1], victim: t[2], at };
  });
}

/** Host: both flags as a snapshot carries them (pink, teal), into `out` (reused); empty in Team Splat. */
export function flagsOf(state: FlagMatchState | null, out: FlagWire[]): FlagWire[] {
  if (!state) {
    out.length = 0;
    return out;
  }
  TEAMS.forEach((team, i) => {
    const f = state.flags[team];
    const w = out[i] ?? (out[i] = freshFlagWire());
    w.status = f.status;
    w.carrier = f.status === 'carried' ? f.carrier : -1;
    w.x = f.x;
    w.y = f.y;
    w.z = f.z;
    w.returnIn = f.status === 'dropped' ? f.returnIn : 0;
  });
  out.length = TEAMS.length;
  return out;
}

/**
 * Guest: the host's word on both flags (a snapshot's `flags`, pink then teal) and the captures (the snapshot's
 * scores), put into this device's mirror of the flag state. A carrier index outside the roster leaves the flag at
 * home. Returns whether anything a screen shows changed (status, carrier, whole seconds left), so the HUD is
 * written only then; positions are copied every time.
 */
export function applyFlags(state: FlagMatchState, wire: readonly FlagWire[], captures: { pink: number; teal: number }, participants: number): boolean {
  let changed = false;
  for (let i = 0; i < TEAMS.length && i < wire.length; i++) {
    const w = wire[i];
    const f = state.flags[TEAMS[i]];
    const carried = w.status === 'carried' && w.carrier >= 0 && w.carrier < participants;
    const status = w.status === 'carried' && !carried ? 'home' : w.status;
    const carrier = carried ? w.carrier : -1;
    const returnIn = status === 'dropped' ? w.returnIn : 0;
    if (f.status !== status || f.carrier !== carrier || Math.ceil(f.returnIn - 1e-9) !== Math.ceil(returnIn - 1e-9)) changed = true;
    f.status = status;
    f.carrier = carrier;
    f.returnIn = returnIn;
    if (status === 'home') {
      f.x = f.homeX;
      f.y = f.homeY;
      f.z = f.homeZ;
    } else {
      f.x = w.x;
      f.y = w.y;
      f.z = w.z;
    }
  }
  for (const t of TEAMS) {
    if (state.captures[t] !== captures[t]) changed = true;
    state.captures[t] = captures[t];
  }
  return changed;
}

/**
 * Guest, Free-for-All: the host's points per place copied into the mirror's list, in place (whole numbers, never
 * negative; places the host did not send, or not numbers, stay as they were; extra entries are ignored).
 */
export function applyPoints(points: number[], pts: readonly unknown[]): void {
  const n = Math.min(points.length, pts.length);
  for (let i = 0; i < n; i++) {
    const v = pts[i];
    if (typeof v === 'number' && Number.isFinite(v)) points[i] = Math.max(0, Math.round(v));
  }
}

/** Guest: the host's results as this device's results screen shows them (its own numbers are its place's, `me`). */
export function guestResult(m: OverMsg, me: number): MatchResult {
  const [paintOuts, timesOut, splatsPlaced] = m.stats[me] ?? [0, 0, 0];
  const result: MatchResult = { winner: m.winner, endReason: m.endReason, scores: m.scores, awards: m.awards, mine: { paintOuts, timesOut, splatsPlaced } };
  if (m.mode === 'flag') {
    const [grabs, captures, returns] = m.flagStats?.[me] ?? [0, 0, 0];
    result.mode = 'flag';
    result.flagMine = { grabs, captures, returns };
  }
  if (m.mode === 'ffa') {
    result.mode = 'ffa';
    result.ranking = m.ranking ?? [];
    result.myIndex = me;
  }
  if (m.mode === 'hide') {
    const [finds, hiddenFor] = m.hideStats?.[me] ?? [0, -1];
    result.mode = 'hide';
    result.stillHidden = m.stillHidden ?? [];
    result.hideMine = { finds, hiddenFor };
  }
  return result;
}
