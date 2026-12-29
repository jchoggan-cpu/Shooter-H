import { HIDE, NET, PAINT, SKILL_TUNING } from '../config/constants';
import { getCharacter, isCharacterId } from '../game/characters/characters';
import type { Special } from '../game/characters/CharacterRig';
import type { GearId } from '../game/gear/gearDefs';
import { InterpBuffer, HostClock } from './interpolation';
import { PoseClock, PositionHistory, ShotGate, SkillGate } from './hostRules';
import { PoseGuard, type GuardLimits } from './poseGuard';
import type { MatchMode } from '../state/gameStore';
import type { MiniMapOptions } from '../game/minimap/miniMapOptions';
import type { RoundSettings } from '../game/match/roundSettings';
import { freshEntity, type ActMsg, type EntityState, type FireMsg, type NetEvent, type RosterMsg, type ShotMsg } from './protocol';

/**
 * Step 3b: what the game loop on this device shares with the network session (refs, not store: it changes every
 * physics step). The session (session.ts) fills the inbound queues as messages arrive and sends what the game
 * queues outbound; the scene's components (PaintSystem, Bots, Puppets, NetHost, NetGuest) drain and fill them in
 * their physics steps. One instance per page (`net`); `role` is 'solo' for a game on one device, where none of
 * this is used.
 */

export type LinkRole = 'solo' | 'host' | 'guest';

/** Host side: a guest's player as the host moves it (from that guest's poses). */
export interface RemoteDrive {
  index: number;
  client: number;
  /** Its poses (already through the guard), on the host's clock. */
  buffer: InterpBuffer;
  guard: PoseGuard;
  /** The guest's pose times mapped onto the host's clock. */
  clock: PoseClock;
  /** Its fire events' rate and tank check. */
  gate: ShotGate;
  /** Spawn epoch poses must carry (bumped by every respawn the host makes). */
  epoch: number;
  /** Whether a person plays the place (else a paint-bot does), and whether they are away (page hidden, connection
   *  dropped, or still loading the round after coming back): still and shielded. */
  connected: boolean;
  away: boolean;
  /** The latest pose's discrete parts. */
  grounded: boolean;
  crouched: boolean;
  aiming: boolean;
  special: Special;
  shots: number;
  held: GearId;
  /** Poses received, and ones refused (old epoch). */
  poses: number;
  stale: number;
}

/** Guest side: one other player or bot as this device draws it. */
export interface PuppetFeed {
  buffer: InterpBuffer;
  /** The newest snapshot's state for it. */
  latest: EntityState;
  /** Snapshots seen. */
  seen: number;
}

export interface MatchSetup {
  round: number;
  mapId: string;
  teamSize: number;
  level: string;
  roster: RosterMsg[];
  me: number;
  started: boolean;
  /** The round's game mode (from the lobby options, in the round start). */
  mode: MatchMode;
  settings: RoundSettings;
  miniMap: MiniMapOptions;
}

const interpOpts = { maxExtrapolate: NET.maxExtrapolate, maxGap: NET.maxGap };

export class NetLink {
  role: LinkRole = 'solo';
  /** The round this device is set up for (null between rounds). */
  setup: MatchSetup | null = null;

  // Host side.
  readonly drives = new Map<number, RemoteDrive>();
  readonly fireIn: { index: number; msg: FireMsg }[] = [];
  readonly actsIn: { index: number; act: ActMsg }[] = [];
  readonly shotsOut: ShotMsg[] = [];
  readonly eventsOut: NetEvent[] = [];
  /** While the host launches paint for a guest's own fire event (that guest already drew it). */
  forGuest = false;
  /** Host: guests' fire events taken, and refused by kind (for the test hooks and the smoke's report). */
  readonly fireStats = { ok: 0, rate: 0, tank: 0, reach: 0, gear: 0, role: 0, pause: 0, lastWantMs: 0, lastRewindMs: 0, pads: 0, padsRefused: 0, skillsRefused: 0 };
  /** While the host launches a guest's shot: how far back (s) its hits are judged (lag compensation). */
  rewind = 0;
  /** The most it rewinds (s): `NET.maxRewind`; the smoke test raises it, as SwiftShader pages answer seconds late. */
  rewindCap: number = NET.maxRewind;
  /** How far behind guests draw everyone, and the host moves guests (s): home Wi-Fi's, or the longer online ones. */
  interpDelay: number = NET.interpDelay;
  hostDelay: number = NET.hostDelay;
  /** Guest: poses a second. */
  poseRate: number = NET.poseRate;
  /** Everyone's recent positions, for judging guests' shots where they saw people (NetHost records them). */
  history: PositionHistory | null = null;
  /** Host: guests' skill requests (shield, stomp), checked for the skill they have and its cooldown. */
  readonly skills = new SkillGate(NET.skillSlack);
  /** Hands a place back to its person (NetHost: a new spawn epoch where the bot left it, told to everyone at once). */
  handBack: ((index: number) => void) | null = null;

  // Guest side.
  readonly snapshotsIn: Uint8Array[] = [];
  /** When each snapshot arrived (performance.now() / 1000), for the clock. */
  readonly snapshotTimes: number[] = [];
  readonly eventsIn: NetEvent[] = [];
  readonly shotsIn: ShotMsg[] = [];
  /** Shot messages to reuse (decodeShots takes from here; PaintSystem puts them back). */
  readonly shotPool: ShotMsg[] = [];
  /** The puppets' step, run by NetGuest right after the step's snapshots are applied. */
  afterSnapshots: (() => void) | null = null;
  feeds: PuppetFeed[] = [];
  readonly clock = new HostClock();
  /** Spawn epoch of this guest's own player (from the host's spawn events). */
  myEpoch = 0;

  /** Sends set by the session: to every guest (host), or to the host (guest). */
  sendGuests: (bytes: Uint8Array) => void = () => {};
  sendHost: (bytes: Uint8Array) => void = () => {};
  /** Guest: a fire event or a request for the host (set by the session). */
  /** (The session stamps it with the synced match time when it goes.) */
  fire: (msg: Omit<FireMsg, 't'>) => void = () => {};
  act: (msg: ActMsg) => void = () => {};
  /** Host: a guest's own fire (or acts) arrive here first; the scene drains them. */

  /** Traffic counters (bytes), for the test hooks and the bandwidth report. */
  readonly traffic = { sent: 0, received: 0, since: 0, sentRate: 0, receivedRate: 0, rtt: 0 };

  get host(): boolean {
    return this.role === 'host';
  }
  get guest(): boolean {
    return this.role === 'guest';
  }

  /** Clears everything about a round (a new one starts, or the game ends). */
  resetRound(): void {
    this.drives.clear();
    this.fireIn.length = 0;
    this.actsIn.length = 0;
    this.shotsOut.length = 0;
    this.eventsOut.length = 0;
    this.snapshotsIn.length = 0;
    this.snapshotTimes.length = 0;
    this.eventsIn.length = 0;
    this.shotPool.push(...this.shotsIn.splice(0));
    this.history?.clear();
    this.skills.clear();
    this.rewind = 0;
    this.feeds = [];
    this.myEpoch = 0;
    this.forGuest = false;
  }

  /** Host: a drive for each guest's place in the roster. */
  makeDrives(roster: readonly RosterMsg[], me: number, limits: GuardLimits, mode: MatchMode = 'splat'): void {
    this.drives.clear();
    roster.forEach((r, index) => {
      if (!r.human || index === me) return;
      this.drives.set(index, {
        index,
        client: r.client,
        buffer: new InterpBuffer(NET.bufferSize, interpOpts),
        guard: new PoseGuard(limits),
        clock: new PoseClock(),
        gate: new ShotGate(gateRules(r.character, mode)),
        epoch: 0,
        connected: true,
        away: false,
        grounded: true,
        crouched: false,
        aiming: true,
        special: 'none',
        shots: 0,
        held: 'splatShot',
        poses: 0,
        stale: 0,
      });
    });
  }

  /** Guest: a feed for everyone (its own place too, unused for drawing). */
  makeFeeds(count: number): void {
    this.feeds = Array.from({ length: count }, () => ({ buffer: new InterpBuffer(NET.bufferSize, interpOpts), latest: freshEntity(), seen: 0 }));
  }

  driveForClient(client: number): RemoteDrive | null {
    for (const d of this.drives.values()) if (d.client === client) return d;
    return null;
  }

  /** Counts traffic and keeps a rate per second (smoothed over a few seconds). */
  count(sent: number, received: number): void {
    const t = this.traffic;
    t.sent += sent;
    t.received += received;
    const now = performance.now() / 1000;
    if (!t.since) t.since = now;
    const span = now - t.since;
    if (span >= 2) {
      t.sentRate = t.sentRate ? t.sentRate * 0.5 + (t.sent / span) * 0.5 : t.sent / span;
      t.receivedRate = t.receivedRate ? t.receivedRate * 0.5 + (t.received / span) * 0.5 : t.received / span;
      t.sent = t.received = 0;
      t.since = now;
    }
  }
}

/** A guest's Paint Popper as its character has it (for the host's fire check). */
function gateRules(character: string | null, mode: MatchMode) {
  const c = character && isCharacterId(character) ? getCharacter(character) : null;
  // Overclock fires faster for a while: allowed all the time (the check is generous by design).
  const boost = c?.skill === 'overclock' ? SKILL_TUNING.overclockBoost : 1;
  const fireRate = (c?.fireRate ?? PAINT.fireRate) * boost;
  if (mode === 'hide') return { tankSize: HIDE.tankSize, fireRate: fireRate * HIDE.rateShare, reloadTime: HIDE.reloadTime };
  return { tankSize: c?.tankSize ?? PAINT.tankSize, fireRate, reloadTime: PAINT.reloadTime };
}

export const net = new NetLink();
