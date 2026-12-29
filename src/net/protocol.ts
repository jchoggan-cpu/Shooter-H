import type { BotLevelId } from '../config/constants';
import type { CharacterId } from '../game/characters/characters';
import type { Special } from '../game/characters/CharacterRig';
import type { GearFx } from '../game/gear/gearRuntime';
import type { GearId } from '../game/gear/gearDefs';
import type { FlagEventKind, FlagStatus } from '../game/match/flagState';
import type { TeamId } from '../game/world/mapTypes';
import type { MatchMode } from '../state/gameStore';
import type { MiniMapOptions } from '../game/minimap/miniMapOptions';
import type { RoundSettings } from '../game/match/roundSettings';

/**
 * Step 3b: every message between the relay, the host's browser and the guests, defined once.
 *
 * Two layers:
 * - **Relay control** (text frames, JSON): hello / welcome / refused, guests coming and going, the host leaving. The
 *   relay (scripts/host/room.mjs) understands only these.
 * - **Game messages** (binary frames): the relay passes them on without reading them. A frame from the host starts
 *   with one routing byte (0 = every guest, else that guest's id), which the relay strips; a frame from a guest is
 *   passed to the host with the guest's id put in front. The rest is a type byte and the body: JSON for the rare
 *   messages (lobby, start, events), a compact quantised binary layout for the frequent ones (snapshots 20 times a
 *   second, guest poses 30 times a second, shots and fire events).
 *
 * Quantisation: positions to 1 cm (±327 m), speeds to 1 cm/s (±327 m/s), yaw to 1/65536 of a turn, pitch to 0.1 mrad,
 * directions to 1/32767. Everything is clamped into range first, so a bad number never wraps round.
 *
 * Capture the Flag: the mode travels in the lobby options and the round start; the flag state (each flag's status,
 * carrier, where it is, its return timer) rides in every snapshot (9 bytes a flag), so a guest that missed something
 * (a reconnect, a late join) is right again within one snapshot; what happened to a flag (grab, capture, return, drop,
 * home) also goes as an ordered event for the sounds, and the flag feed lines travel with the score event.
 *
 * Hide-and-Seek: the round start's roster says who seeks first (Pink); the phase and who seeks now ride in every snapshot
 * (one byte more, with `timeLeft` the phase's clock), so a guest that missed something is right again within one.
 */

// ---------------------------------------------------------------------------------------------------------------
// Relay control (text)
// ---------------------------------------------------------------------------------------------------------------

export type NetRole = 'host' | 'guest';

/** Client → relay. */
export interface HelloMsg {
  t: 'hello';
  v: number;
  role: NetRole;
  /** Online hosts: the secret that lets this page (only) take its room back after a broken connection, and the last
   *  guest id it knows, so a restarted server doesn't hand an old one out again. */
  key?: string;
  lastId?: number;
  /** Online: this page's build; a room holds one build only. */
  build?: string;
}

/** Relay → client. */
export type ServerMsg =
  | { t: 'welcome'; id: number; role: NetRole; resumed?: boolean; guests?: number[] }
  | { t: 'refused'; reason: 'host-taken' | 'no-host' | 'full' | 'version' | 'host-away' }
  /** To the host: a guest connected or went. */
  | { t: 'peer'; id: number; joined: boolean }
  /** To every guest: the host's page closed. */
  | { t: 'host-left' }
  /** Online: the host's connection broke (the room waits for it), it is back, "still here", the room is closing. */
  | { t: 'host-away' }
  | { t: 'host-back' }
  | { t: 'hb' }
  | { t: 'closing'; reason: string };

export function parseServerMsg(text: string): ServerMsg | null {
  try {
    const m = JSON.parse(text) as ServerMsg;
    return m && typeof m === 'object' && typeof m.t === 'string' ? m : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Game message types
// ---------------------------------------------------------------------------------------------------------------

export const MSG = {
  // Host → guests.
  lobby: 1,
  start: 2,
  countdown: 3,
  snapshot: 4,
  shots: 5,
  events: 6,
  pause: 7,
  over: 8,
  notice: 9,
  /** The host's answer to a guest's heartbeat (carries the guest's own time back: the round trip). */
  pong: 10,
  // Guest → host.
  join: 20,
  profile: 21,
  loaded: 22,
  pose: 23,
  fire: 24,
  act: 25,
  hb: 26,
} as const;
export type MsgType = (typeof MSG)[keyof typeof MSG];

/** One player in the lobby as everyone sees it. `id` is the relay's client id (the host is 0). */
export interface LobbyPlayerMsg {
  id: number;
  name: string;
  character: CharacterId;
  team: TeamId;
  /** Splats that paint this player out (2 Dad mode .. 4 Kid mode). */
  handicap: number;
  /** The place is a person's (false: they are gone for good and a paint-bot plays it). */
  connected: boolean;
  /** Their page is hidden or their connection dropped: still and shielded, waiting for them to come back. */
  away: boolean;
  host: boolean;
  /** The host only: whether the host plays on this computer too (false: it only runs and shows the game). */
  plays?: boolean;
  /** Roster index in the round being played, -1 when waiting for the next one. */
  slot: number;
}

export interface LobbyOptionsMsg {
  mapId: string;
  teamSize: number;
  level: BotLevelId;
  /** The game mode the next round is played in. */
  mode: MatchMode;
  /** Free-for-All and Hide-and-Seek: players in all (people plus paint-bots, FFA.sizes; never fewer than the people). */
  ffaSize: number;
  /** That mode's length and target (receivers check them with `cleanSettings`). */
  settings: RoundSettings;
  /** Mini-maps for everyone or nobody, and who shows on them (receivers check it with `cleanMiniMap`). */
  miniMap: MiniMapOptions;
}

export interface LobbyMsg {
  phase: 'lobby' | 'round';
  options: LobbyOptionsMsg;
  players: LobbyPlayerMsg[];
}

/** One roster line as sent at the start of a round (indices are its position). */
export interface RosterMsg {
  name: string;
  team: TeamId;
  human: boolean;
  hitsToOut: number;
  level: BotLevelId;
  character: CharacterId | null;
  /** Relay client id of the human playing it (-1 for bots). */
  client: number;
}

export interface StartMsg {
  round: number;
  mapId: string;
  teamSize: number;
  level: BotLevelId;
  roster: RosterMsg[];
  /** Late (re)join: the round is already under way, no countdown. */
  started: boolean;
  /** The round's game mode, and its length and target. */
  mode: MatchMode;
  settings: RoundSettings;
  /** Mini-maps for everyone or nobody, and who shows on them (receivers check it with `cleanMiniMap`). */
  miniMap: MiniMapOptions;
}

export interface CountdownMsg {
  s: number;
}

export interface PauseMsg {
  by: string | null;
  /** The host's game window is hidden (minimised, covered, the PC asleep): its browser has stopped running the game,
   *  so nobody can resume or start until it is back ("Waiting for the host's screen"). */
  wait?: boolean;
}

export interface OverMsg {
  winner: 'pink' | 'teal' | 'tie';
  endReason: 'score' | 'time' | 'host';
  scores: Record<TeamId, number>;
  awards: { title: string; detail: string; name: string | null; team: TeamId | null; color: string | null; value: number }[];
  /** Per roster index: paint-outs, times painted out, splats placed. */
  stats: [number, number, number][];
  /** The round's game mode, and in Capture the Flag per roster index: grabs, captures, returns. */
  mode: MatchMode;
  flagStats?: [number, number, number][];
  /** Free-for-All: everyone ranked by the host, best first (place, index, name, colour, points, paint-outs, times out). */
  ranking?: { place: number; index: number; name: string; color: string; points: number; paintOuts: number; timesOut: number }[];
  /** Hide-and-Seek: who was still hidden, and per roster index: found, seconds hidden (-1: started as a seeker). */
  stillHidden?: string[];
  hideStats?: [number, number][];
}

export interface NoticeMsg {
  kind: 'full' | 'version' | 'kicked';
  text: string;
}

export interface JoinMsg {
  name: string;
  character: CharacterId;
  /** This device's own random reconnect token (kept in the browser): who it is when it comes back, not its name. */
  token?: string;
}

export interface LoadedMsg {
  round: number;
}

/** A guest's heartbeat (its own clock, ms), echoed back by the host as a pong. */
export interface HeartbeatMsg {
  t: number;
}

/** A guest asking the host for something. */
export type ActMsg =
  | { a: 'extra'; o: [number, number, number]; f: [number, number, number]; yaw: number }
  | { a: 'choose'; how: 'starter' | 'main' | 'toggle' | 'last' }
  | { a: 'swap' }
  | { a: 'stomp'; x: number; y: number; z: number }
  | { a: 'shield'; t: number }
  | { a: 'pause' }
  | { a: 'resume' }
  | { a: 'away'; on: boolean }
  /** Play again, for the round that just ended (a late or repeated click for an older round does nothing). */
  | { a: 'again'; round: number }
  /** Leaving on purpose (the Leave button): a paint-bot takes the place at once. */
  | { a: 'bye' }
  /** A bounce pad put down at (x, y, z), so the others see it too. */
  | { a: 'pad'; x: number; y: number; z: number }
  | { a: 'team'; team: TeamId };

/** Inventory of one person, as the host tells its owner. */
export interface InvMsg {
  active: 'starter' | 'main';
  main: { id: GearId; paint: number; item: number } | null;
  extra: { id: GearId; count: number; item: number } | null;
  /** Item underfoot a swap would take (its id), or -1. */
  swap: number;
  /** The pickup toast, if a new one. */
  toast?: string;
}

/** Arena gear as the host tells everyone (items in place; mines and shields replace the lists). */
export interface GearWorldMsg {
  /** Per item: status (0 resting, 1 held, 2 dropped, 3 waiting), x, y, z, amount, timer, serial, holder. */
  items: [number, number, number, number, number, number, number, number][];
  /** id, owner, team (0 pink, 1 teal), x, y, z, status (0 arming, 1 armed, 2 triggered), t. */
  mines: [number, number, number, number, number, number, number, number][];
  /** id, owner, team, x, y, z, yaw, health, t, hitT. */
  shields: [number, number, number, number, number, number, number, number, number, number][];
}

/** Things that happened on the host, sent in order (the WebSocket keeps order and never drops). */
export type NetEvent =
  /** Paint that counted on someone (r: splat, out or shielded), travelling along (dx, dz). */
  | { k: 'hit'; v: number; s: number; x: number; y: number; z: number; dx: number; dz: number; r: 'splat' | 'out' | 'shielded' }
  /** The score and the feed: [id, by, victim] for a paint-out, [id, by, -1, flag line code] for a Capture the Flag line
   *  (`flagFeedCode`); in Free-for-All `pts`, every place's points by roster index. */
  | { k: 'score'; pink: number; teal: number; feed: FeedTuple[]; pts?: number[] }
  /** Capture the Flag: something happened to the `t` team's flag, by participant `i` (-1: nobody), for the sounds. The
   *  flag state itself comes in the snapshots. */
  | { k: 'flag'; e: FlagEventKind; t: TeamId; i: number }
  /** Someone was put somewhere new (respawn, rescue): `e` is their new spawn epoch. */
  | { k: 'spawn'; i: number; e: number; x: number; y: number; z: number; yaw: number }
  /** Someone was knocked (a stomp, a hose push): a push (m/s) and how long they are off balance. */
  | { k: 'knock'; i: number; vx: number; vy: number; vz: number; stun: number }
  | { k: 'inv'; i: number; inv: InvMsg }
  | { k: 'gear'; w: GearWorldMsg }
  | { k: 'fx'; f: GearFx; x: number; y: number; z: number; o: number }
  /** Paint splashed on the ground by something guests don't simulate (a mine popping). */
  | { k: 'paint'; x: number; y: number; z: number; o: number; r: number }
  /** Someone's skill showing in the world: a Ground Stomp's ring, or a bounce pad lying there for `life` s. */
  | { k: 'skill'; s: 'stomp' | 'pad'; i: number; x: number; y: number; z: number; life: number };

/** One feed line in a score event: [id, by, victim] or, for a Capture the Flag line, [id, by, -1, code]. */
export type FeedTuple = [number, number, number] | [number, number, number, number];

// ---------------------------------------------------------------------------------------------------------------
// Enumerations shared by the binary layouts
// ---------------------------------------------------------------------------------------------------------------

export const FLAG_FEED_KINDS = ['grab', 'capture', 'return', 'home'] as const;
export type FlagFeedKindMsg = (typeof FLAG_FEED_KINDS)[number];
/** A flag feed line's kind and flag team as one small number (1..8; 0 is never used, so a code is always truthy). */
export const flagFeedCode = (kind: FlagFeedKindMsg, flag: TeamId) => 1 + Math.max(0, FLAG_FEED_KINDS.indexOf(kind)) * 2 + (flag === 'teal' ? 1 : 0);
export function flagFeedOf(code: number): { kind: FlagFeedKindMsg; flag: TeamId } | null {
  const n = Math.floor(code) - 1;
  const kind = FLAG_FEED_KINDS[n >> 1];
  return n >= 0 && kind ? { kind, flag: n & 1 ? 'teal' : 'pink' } : null;
}
export const FLAG_STATUSES: readonly FlagStatus[] = ['home', 'carried', 'dropped'];

export const SPECIALS: readonly Special[] = ['none', 'pounce', 'slide', 'hover', 'dance', 'stomp', 'cast'];
export const GEAR_IDS: readonly GearId[] = ['splatShot', 'bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip', 'waterBalloons', 'splatMine', 'popShield'];
export const specialCode = (s: Special) => Math.max(0, SPECIALS.indexOf(s));
export const specialOf = (n: number): Special => SPECIALS[n] ?? 'none';
export const gearCode = (g: GearId) => Math.max(0, GEAR_IDS.indexOf(g));
export const gearOf = (n: number): GearId => GEAR_IDS[n] ?? 'splatShot';

// ---------------------------------------------------------------------------------------------------------------
// Quantisation
// ---------------------------------------------------------------------------------------------------------------

const TAU = Math.PI * 2;
const clampInt = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : 0);
/** Metres (or m/s) to a signed 16-bit count of centimetres, clamped. */
export const qCm = (m: number) => clampInt(m * 100, -32768, 32767);
export const dqCm = (n: number) => n / 100;
/** Yaw (any radians) to 0..65535 over one turn. */
export const qYaw = (yaw: number) => {
  if (!Number.isFinite(yaw)) return 0;
  const t = (((yaw % TAU) + TAU) % TAU) / TAU;
  return Math.round(t * 65536) & 0xffff;
};
/** Back to radians in [-π, π). */
export const dqYaw = (n: number) => {
  const a = (n / 65536) * TAU;
  return a >= Math.PI ? a - TAU : a;
};
/** Pitch (radians, about ±1.6) to tenths of a milliradian. */
export const qPitch = (p: number) => clampInt(p * 10000, -32768, 32767);
export const dqPitch = (n: number) => n / 10000;
/** A unit vector component to ±32767. */
export const qUnit = (u: number) => clampInt(u * 32767, -32767, 32767);
export const dqUnit = (n: number) => n / 32767;
/** Seconds to tenths in one byte (0..25.5 s). */
export const qTenth = (s: number) => clampInt(s * 10, 0, 255);
export const dqTenth = (n: number) => n / 10;
/** Rounds for the JSON messages (cm). */
export const r2 = (v: number) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------------------------------------------
// Byte writer / reader
// ---------------------------------------------------------------------------------------------------------------

/** A growable little-endian byte writer (reused: `reset` keeps its buffer). */
export class ByteWriter {
  private buf: ArrayBuffer;
  private view: DataView;
  private bytes: Uint8Array;
  length = 0;

  constructor(capacity = 512) {
    this.buf = new ArrayBuffer(capacity);
    this.view = new DataView(this.buf);
    this.bytes = new Uint8Array(this.buf);
  }

  reset(): this {
    this.length = 0;
    return this;
  }

  private room(n: number) {
    if (this.length + n <= this.buf.byteLength) return;
    let size = this.buf.byteLength * 2;
    while (size < this.length + n) size *= 2;
    const next = new ArrayBuffer(size);
    new Uint8Array(next).set(this.bytes.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next);
    this.bytes = new Uint8Array(next);
  }

  u8(v: number) {
    this.room(1);
    this.view.setUint8(this.length, v & 0xff);
    this.length += 1;
  }
  u16(v: number) {
    this.room(2);
    this.view.setUint16(this.length, v & 0xffff, true);
    this.length += 2;
  }
  i16(v: number) {
    this.room(2);
    this.view.setInt16(this.length, clampInt(v, -32768, 32767), true);
    this.length += 2;
  }
  u32(v: number) {
    this.room(4);
    this.view.setUint32(this.length, v >>> 0, true);
    this.length += 4;
  }
  f32(v: number) {
    this.room(4);
    this.view.setFloat32(this.length, Number.isFinite(v) ? v : 0, true);
    this.length += 4;
  }
  raw(b: Uint8Array) {
    this.room(b.length);
    this.bytes.set(b, this.length);
    this.length += b.length;
  }

  /** A copy of what was written (safe to send while the writer is reused). */
  done(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

export class ByteReader {
  private view: DataView;
  pos = 0;
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get left() {
    return this.bytes.length - this.pos;
  }
  private need(n: number) {
    if (this.pos + n > this.bytes.length) throw new RangeError('message too short');
  }
  u8() {
    this.need(1);
    return this.view.getUint8(this.pos++);
  }
  u16() {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  i16() {
    this.need(2);
    const v = this.view.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32() {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  f32() {
    this.need(4);
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  rest() {
    const b = this.bytes.subarray(this.pos);
    this.pos = this.bytes.length;
    return b;
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A JSON game message: its type byte, then UTF-8 JSON. */
export function encodeJson(type: MsgType, body: unknown): Uint8Array {
  const json = enc.encode(JSON.stringify(body));
  const out = new Uint8Array(json.length + 1);
  out[0] = type;
  out.set(json, 1);
  return out;
}

/**
 * Events as frames no bigger than `max` bytes (the relay refuses bigger ones): one frame normally; a long list (a
 * burst of events after a stall) is split in halves until each part fits. A single event bigger than `max` is left
 * out (nothing the game sends comes near: events are a few hundred bytes at most).
 */
export function encodeEvents(list: readonly unknown[], max: number, out: Uint8Array[] = []): Uint8Array[] {
  if (!list.length) return out;
  const bytes = encodeJson(MSG.events, list);
  if (bytes.length <= max) {
    out.push(bytes);
    return out;
  }
  if (list.length === 1) return out;
  const half = Math.ceil(list.length / 2);
  encodeEvents(list.slice(0, half), max, out);
  encodeEvents(list.slice(half), max, out);
  return out;
}

export function decodeJson<T>(bytes: Uint8Array): T {
  return JSON.parse(dec.decode(bytes.subarray(1))) as T;
}

export const msgType = (bytes: Uint8Array): number => (bytes.length ? bytes[0] : -1);

/** Host frames carry a routing byte for the relay: 0 = every guest, else one guest's id. */
export function routed(target: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.length + 1);
  out[0] = target & 0xff;
  out.set(payload, 1);
  return out;
}

/** A guest frame as the host receives it: the relay put the guest's id in front. */
export function unrouted(frame: Uint8Array): { from: number; payload: Uint8Array } {
  return { from: frame[0] ?? 0, payload: frame.subarray(1) };
}

// ---------------------------------------------------------------------------------------------------------------
// Snapshot (host → guests, ~20 Hz)
// ---------------------------------------------------------------------------------------------------------------

/** One player or bot in a snapshot (plain numbers; quantised on the wire). */
export interface EntityState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouched: boolean;
  out: boolean;
  shielded: boolean;
  stunned: boolean;
  aiming: boolean;
  away: boolean;
  connected: boolean;
  special: Special;
  /** Shots fired, modulo 256 (a change kicks the drawn blaster). */
  shots: number;
  held: GearId;
  /** Splats taken since back in play, seconds until back in (while out), spawn shield left (s). */
  hits: number;
  respawnIn: number;
  shield: number;
  /** Spawn epoch: bumped by every respawn, so a guest's old poses are not taken for new ones. */
  epoch: number;
}

/** Capture the Flag: one flag in a snapshot (pink first, then teal). */
export interface FlagWire {
  status: FlagStatus;
  /** Roster index carrying it, or -1. */
  carrier: number;
  /** Where it is (its home spot, the carrier's feet, or where it lies). */
  x: number;
  y: number;
  z: number;
  /** Seconds until a dropped flag goes home by itself (tenths, up to 25.5 s). */
  returnIn: number;
}

export interface Snapshot {
  seq: number;
  /** Match time (s) on the host: it stands still while paused. */
  time: number;
  timeLeft: number;
  pink: number;
  teal: number;
  running: boolean;
  entities: EntityState[];
  /** Capture the Flag: both flags (pink, teal); empty in Team Splat. */
  flags: FlagWire[];
  /** Hide-and-Seek: 0 not that mode, 1 hiding, 2 seeking; and one bit per roster index that is a seeker now. */
  hidePhase?: number;
  seekers?: number;
}

export const freshFlagWire = (): FlagWire => ({ status: 'home', carrier: -1, x: 0, y: 0, z: 0, returnIn: 0 });
export const freshSnapshot = (): Snapshot => ({ seq: 0, time: 0, timeLeft: 0, pink: 0, teal: 0, running: false, entities: [], flags: [], hidePhase: 0, seekers: 0 });

export const freshEntity = (): EntityState => ({
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  grounded: true,
  crouched: false,
  out: false,
  shielded: false,
  stunned: false,
  aiming: false,
  away: false,
  connected: true,
  special: 'none',
  shots: 0,
  held: 'splatShot',
  hits: 0,
  respawnIn: 0,
  shield: 0,
  epoch: 0,
});

const ENTITY_FLAGS = ['grounded', 'crouched', 'out', 'shielded', 'stunned', 'aiming', 'away', 'connected'] as const;

function writeEntity(w: ByteWriter, e: EntityState) {
  w.i16(qCm(e.x));
  w.i16(qCm(e.y));
  w.i16(qCm(e.z));
  w.u16(qYaw(e.yaw));
  w.i16(qPitch(e.pitch));
  w.i16(qCm(e.vx));
  w.i16(qCm(e.vy));
  w.i16(qCm(e.vz));
  let f = 0;
  ENTITY_FLAGS.forEach((k, bit) => {
    if (e[k]) f |= 1 << bit;
  });
  w.u8(f);
  w.u8(specialCode(e.special));
  w.u8(e.shots & 0xff);
  w.u8(gearCode(e.held));
  w.u8(clampInt(e.hits, 0, 255));
  w.u8(qTenth(e.respawnIn));
  w.u8(qTenth(e.shield));
  w.u8(e.epoch & 0xff);
}

function readEntity(r: ByteReader, e: EntityState): EntityState {
  e.x = dqCm(r.i16());
  e.y = dqCm(r.i16());
  e.z = dqCm(r.i16());
  e.yaw = dqYaw(r.u16());
  e.pitch = dqPitch(r.i16());
  e.vx = dqCm(r.i16());
  e.vy = dqCm(r.i16());
  e.vz = dqCm(r.i16());
  const f = r.u8();
  ENTITY_FLAGS.forEach((k, bit) => {
    e[k] = (f & (1 << bit)) !== 0;
  });
  e.special = specialOf(r.u8());
  e.shots = r.u8();
  e.held = gearOf(r.u8());
  e.hits = r.u8();
  e.respawnIn = dqTenth(r.u8());
  e.shield = dqTenth(r.u8());
  e.epoch = r.u8();
  return e;
}

/** Bytes per entity in a snapshot (for the bandwidth sums). */
export const ENTITY_BYTES = 24;
/** Bytes per flag in a snapshot (status, carrier, position, return timer), after a one-byte flag count. */
export const FLAG_BYTES = 9;
const NO_CARRIER = 0xff;

function writeFlag(w: ByteWriter, f: FlagWire) {
  w.u8(Math.max(0, FLAG_STATUSES.indexOf(f.status)));
  w.u8(f.status === 'carried' && f.carrier >= 0 && f.carrier < NO_CARRIER ? f.carrier : NO_CARRIER);
  w.i16(qCm(f.x));
  w.i16(qCm(f.y));
  w.i16(qCm(f.z));
  w.u8(f.status === 'dropped' ? qTenth(f.returnIn) : 0);
}

function readFlag(r: ByteReader, f: FlagWire): FlagWire {
  f.status = FLAG_STATUSES[r.u8()] ?? 'home';
  const c = r.u8();
  f.carrier = c === NO_CARRIER ? -1 : c;
  // A carried flag with no carrier is a garbled one: treat it as at home.
  if (f.status === 'carried' && f.carrier < 0) f.status = 'home';
  f.x = dqCm(r.i16());
  f.y = dqCm(r.i16());
  f.z = dqCm(r.i16());
  f.returnIn = dqTenth(r.u8());
  return f;
}

/** `timeLeft` on the wire for a round with no time limit. */
const NO_LIMIT = 0xffff;

export function encodeSnapshot(s: Snapshot, w: ByteWriter = new ByteWriter()): Uint8Array {
  w.reset();
  w.u8(MSG.snapshot);
  w.u16(s.seq);
  w.f32(s.time);
  w.u16(s.timeLeft === Infinity ? NO_LIMIT : clampInt(s.timeLeft * 10, 0, NO_LIMIT - 1));
  w.u8(clampInt(s.pink, 0, 255));
  w.u8(clampInt(s.teal, 0, 255));
  // Bit 0: running; bits 1-2: Hide-and-Seek's phase (then its seekers follow at the end).
  w.u8((s.running ? 1 : 0) | ((s.hidePhase ?? 0) << 1));
  w.u8(s.entities.length);
  for (const e of s.entities) writeEntity(w, e);
  const nf = Math.min(2, s.flags.length);
  w.u8(nf);
  for (let i = 0; i < nf; i++) writeFlag(w, s.flags[i]);
  if (s.hidePhase) w.u8(s.seekers ?? 0);
  return w.done();
}

/** Decodes into `into` when given (its entity objects are reused). */
export function decodeSnapshot(bytes: Uint8Array, into?: Snapshot): Snapshot {
  const r = new ByteReader(bytes);
  if (r.u8() !== MSG.snapshot) throw new Error('not a snapshot');
  const s = into ?? freshSnapshot();
  s.seq = r.u16();
  s.time = r.f32();
  const left = r.u16();
  s.timeLeft = left === NO_LIMIT ? Infinity : left / 10;
  s.pink = r.u8();
  s.teal = r.u8();
  const bits = r.u8();
  s.running = (bits & 1) === 1;
  s.hidePhase = (bits >> 1) & 3;
  const n = r.u8();
  while (s.entities.length < n) s.entities.push(freshEntity());
  s.entities.length = n;
  for (let i = 0; i < n; i++) readEntity(r, s.entities[i]);
  const nf = Math.min(2, r.u8());
  while (s.flags.length < nf) s.flags.push(freshFlagWire());
  s.flags.length = nf;
  for (let i = 0; i < nf; i++) readFlag(r, s.flags[i]);
  s.seekers = s.hidePhase ? r.u8() : 0;
  return s;
}

// ---------------------------------------------------------------------------------------------------------------
// Pose (guest → host, ~30 Hz)
// ---------------------------------------------------------------------------------------------------------------

export interface Pose {
  seq: number;
  /** When the guest sent it, on the guest's own clock (ms, wrapping at 2^32): the host measures the time between
   *  poses with it (network bunching can't make a walk look like a jump) and maps it onto its own clock. */
  t: number;
  /** The spawn epoch the guest has seen (poses from before a respawn are ignored). */
  epoch: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouched: boolean;
  aiming: boolean;
  special: Special;
  shots: number;
  held: GearId;
}

export const freshPose = (): Pose => ({ seq: 0, t: 0, epoch: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true, crouched: false, aiming: true, special: 'none', shots: 0, held: 'splatShot' });

export const POSE_BYTES = 28;

export function encodePose(p: Pose, w: ByteWriter = new ByteWriter(32)): Uint8Array {
  w.reset();
  w.u8(MSG.pose);
  w.u16(p.seq);
  w.u32(p.t);
  w.u8(p.epoch);
  w.i16(qCm(p.x));
  w.i16(qCm(p.y));
  w.i16(qCm(p.z));
  w.u16(qYaw(p.yaw));
  w.i16(qPitch(p.pitch));
  w.i16(qCm(p.vx));
  w.i16(qCm(p.vy));
  w.i16(qCm(p.vz));
  w.u8((p.grounded ? 1 : 0) | (p.crouched ? 2 : 0) | (p.aiming ? 4 : 0));
  w.u8(specialCode(p.special));
  w.u8(p.shots & 0xff);
  w.u8(gearCode(p.held));
  return w.done();
}

export function decodePose(bytes: Uint8Array, into: Pose = freshPose()): Pose {
  const r = new ByteReader(bytes);
  if (r.u8() !== MSG.pose) throw new Error('not a pose');
  into.seq = r.u16();
  into.t = r.u32();
  into.epoch = r.u8();
  into.x = dqCm(r.i16());
  into.y = dqCm(r.i16());
  into.z = dqCm(r.i16());
  into.yaw = dqYaw(r.u16());
  into.pitch = dqPitch(r.i16());
  into.vx = dqCm(r.i16());
  into.vy = dqCm(r.i16());
  into.vz = dqCm(r.i16());
  const f = r.u8();
  into.grounded = (f & 1) !== 0;
  into.crouched = (f & 2) !== 0;
  into.aiming = (f & 4) !== 0;
  into.special = specialOf(r.u8());
  into.shots = r.u8();
  into.held = gearOf(r.u8());
  return into;
}

// ---------------------------------------------------------------------------------------------------------------
// Fire (guest → host): one shot of the blaster in hand, replayed by the host with the same seed
// ---------------------------------------------------------------------------------------------------------------

export interface FireMsg {
  gear: GearId;
  /** Paint Popper: whether this ball is a Lucky Glob on the guest (only for its own drawing: the host counts its own). */
  lucky: boolean;
  /** When it was fired, in the host's match time as the guest's synced clock had it (s). The host uses it for the
   *  rate check, for the pause boundary and to look back at where everyone was drawn on that guest (lag compensation). */
  t: number;
  /** Long Drip charge 0..1. */
  charge: number;
  /** Seeds the shot's spread and pellets, so host and guest launch the very same paint. */
  seed: number;
  ox: number;
  oy: number;
  oz: number;
  /** Unit direction: the aim for pickup blasters (spread from the seed), the ball's own direction for the Paint Popper. */
  dx: number;
  dy: number;
  dz: number;
}

export const FIRE_BYTES = 24;

export function encodeFire(f: FireMsg, w: ByteWriter = new ByteWriter(32)): Uint8Array {
  w.reset();
  w.u8(MSG.fire);
  w.u8(gearCode(f.gear));
  w.u8(f.lucky ? 1 : 0);
  w.u8(clampInt(f.charge * 255, 0, 255));
  w.u32(f.seed);
  w.f32(f.t);
  w.i16(qCm(f.ox));
  w.i16(qCm(f.oy));
  w.i16(qCm(f.oz));
  w.i16(qUnit(f.dx));
  w.i16(qUnit(f.dy));
  w.i16(qUnit(f.dz));
  return w.done();
}

export function decodeFire(bytes: Uint8Array): FireMsg {
  const r = new ByteReader(bytes);
  if (r.u8() !== MSG.fire) throw new Error('not a fire event');
  const gear = gearOf(r.u8());
  const lucky = (r.u8() & 1) === 1;
  const charge = r.u8() / 255;
  const seed = r.u32();
  const t = r.f32();
  const ox = dqCm(r.i16());
  const oy = dqCm(r.i16());
  const oz = dqCm(r.i16());
  let dx = dqUnit(r.i16());
  let dy = dqUnit(r.i16());
  let dz = dqUnit(r.i16());
  const l = Math.hypot(dx, dy, dz) || 1;
  dx /= l;
  dy /= l;
  dz /= l;
  return { gear, lucky, charge, seed, t: Number.isFinite(t) ? t : 0, ox, oy, oz, dx, dy, dz };
}

// ---------------------------------------------------------------------------------------------------------------
// Shots (host → guests): every projectile the host launched, so guests fly the same paint themselves
// ---------------------------------------------------------------------------------------------------------------

export interface ShotMsg {
  owner: number;
  kind: number;
  /** Launched for a guest's own fire event: that guest already drew it. */
  fromGuest: boolean;
  power: number;
  tag: number;
  /** Seconds it may fly (Infinity: until it lands). */
  life: number;
  ox: number;
  oy: number;
  oz: number;
  vx: number;
  vy: number;
  vz: number;
}

export const SHOT_BYTES = 20;
const NO_LIFE = 0xffff;

/** Shots `start`.. of `list` (at most 255) as one frame. */
export function encodeShots(list: readonly ShotMsg[], w: ByteWriter = new ByteWriter(), start = 0): Uint8Array {
  w.reset();
  w.u8(MSG.shots);
  const n = Math.max(0, Math.min(255, list.length - start));
  w.u8(n);
  for (let i = 0; i < n; i++) {
    const s = list[start + i];
    w.u8(s.owner);
    w.u8(s.kind);
    w.u8(s.fromGuest ? 1 : 0);
    w.u8(clampInt(s.power * 200, 0, 255));
    w.u16(s.tag);
    w.u16(Number.isFinite(s.life) ? clampInt(s.life * 1000, 0, NO_LIFE - 1) : NO_LIFE);
    w.i16(qCm(s.ox));
    w.i16(qCm(s.oy));
    w.i16(qCm(s.oz));
    w.i16(qCm(s.vx));
    w.i16(qCm(s.vy));
    w.i16(qCm(s.vz));
  }
  return w.done();
}

/** Decodes a shots frame onto the end of `into`, reusing message objects from `pool` (taken from its end). */
export function decodeShots(bytes: Uint8Array, into: ShotMsg[] = [], pool: ShotMsg[] = []): ShotMsg[] {
  const r = new ByteReader(bytes);
  if (r.u8() !== MSG.shots) throw new Error('not shots');
  const n = r.u8();
  for (let i = 0; i < n; i++) {
    const s = pool.pop() ?? { owner: 0, kind: 0, fromGuest: false, power: 0, tag: 0, life: 0, ox: 0, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0 };
    s.owner = r.u8();
    s.kind = r.u8();
    s.fromGuest = (r.u8() & 1) === 1;
    s.power = r.u8() / 200;
    s.tag = r.u16();
    const lifeMs = r.u16();
    s.life = lifeMs === NO_LIFE ? Infinity : lifeMs / 1000;
    s.ox = dqCm(r.i16());
    s.oy = dqCm(r.i16());
    s.oz = dqCm(r.i16());
    s.vx = dqCm(r.i16());
    s.vy = dqCm(r.i16());
    s.vz = dqCm(r.i16());
    into.push(s);
  }
  return into;
}
