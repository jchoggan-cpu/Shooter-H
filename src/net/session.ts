import { create } from 'zustand';
import { NET, PHYSICS, type BotLevelId } from '../config/constants';
import { isCharacterId, type CharacterId } from '../game/characters/characters';
import { getMap } from '../game/world/maps';
import { releaseCapture } from '../hooks/usePointerLock';
import { isMatchMode, useGameStore, type GameMode, type MatchResult } from '../state/gameStore';
import { net } from './link';
import {
  autoBalance,
  backToLobby,
  createLobby,
  HOST_ID,
  joinLobby,
  leaveLobby,
  lobbyMessage,
  moveTeam,
  pauseRule,
  setAway,
  setHandicap,
  setHostPlays,
  setOptions,
  startRound,
  updateProfile,
  type Lobby,
} from './lobby';
import type { GuardedPose } from './poseGuard';
import { guestResult } from './snapshot';
import { GuestRetry } from './guestRetry';
import {
  decodeFire,
  decodeJson,
  decodePose,
  decodeShots,
  encodeFire,
  encodeJson,
  freshPose,
  MSG,
  msgType,
  parseServerMsg,
  routed,
  unrouted,
  type ActMsg,
  type CountdownMsg,
  type FireMsg,
  type HeartbeatMsg,
  type JoinMsg,
  type LobbyMsg,
  type LobbyOptionsMsg,
  type NetEvent,
  type NoticeMsg,
  type OverMsg,
  type PauseMsg,
  type StartMsg,
} from './protocol';
import type { TeamId } from '../game/world/mapTypes';

/**
 * Step 3b: the home Wi-Fi game session in the browser: the WebSocket to the relay, the host's lobby and the guests'
 * view of it, starting rounds, the synced countdown, pause by anyone, results, Play again, leaving and coming back.
 * The game loop's per-step traffic (snapshots, poses, shots, events) goes through `net` (link.ts); everything the
 * screens show is in `useNetUi`.
 */

export interface NetAddress {
  name: string;
  address: string;
  url: string;
  likely: boolean;
}

export interface NetUi {
  /** Which home Wi-Fi screen: none (one device), hosting (the host's lobby), joining (the join form / guest lobby). */
  mode: 'none' | 'hosting' | 'joining';
  status: 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
  /** A friendly problem to show (null when all is well). */
  error: string | null;
  /** This page's relay id (the host is 0; -1 before welcome). */
  myId: number;
  lobby: LobbyMsg | null;
  /** The host: addresses phones can open (best first). */
  addresses: NetAddress[];
  /** Step 3c: the same on `npm run host`'s secure (https) port, which phones should use (tilt needs it); empty on
   *  the dev server. */
  secureAddresses: NetAddress[];
  /** The "host left" card: why, or null. */
  left: null | 'left' | 'lost' | 'stopped';
  /** Round trip to the host and back (ms; guests). */
  rtt: number;
  /** The host only runs the game this round (it plays no place): its screen watches. */
  watching: boolean;
  /** Who the watching screen follows (a roster index), or -1 for the whole map. */
  watch: number;
}

export const useNetUi = create<NetUi>(() => ({ mode: 'none', status: 'idle', error: null, myId: -1, lobby: null, addresses: [], secureAddresses: [], left: null, rtt: 0, watching: false, watch: -1 }));

const now = () => performance.now() / 1000;

const TOKEN_KEY = 'splat-squad:device';
let memoryToken = '';
/**
 * This device's reconnect token: random, made once and kept in the browser (localStorage; if the browser refuses,
 * for this visit only). It says who this is when the page comes back after a drop, not the name typed. Made with
 * getRandomValues, which works on a plain http:// page (randomUUID needs a secure page, which home Wi-Fi isn't).
 */
export function deviceToken(): string {
  try {
    const kept = localStorage.getItem(TOKEN_KEY);
    if (kept && /^[A-Za-z0-9_-]{8,64}$/.test(kept)) return kept;
  } catch {
    // storage refused (private browsing): use this visit's own
  }
  if (!memoryToken) {
    const bytes = new Uint8Array(12);
    try {
      crypto.getRandomValues(bytes);
    } catch {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    memoryToken = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  try {
    localStorage.setItem(TOKEN_KEY, memoryToken);
  } catch {
    // kept in memory only
  }
  return memoryToken;
}
const ui = () => useNetUi.getState();
const setUi = (p: Partial<NetUi>) => useNetUi.setState(p);
const game = () => useGameStore.getState();

/** `192.168.1.23:4173`, `http://192.168.1.23:4173/?join`... → `192.168.1.23:4173` (empty: this page's own host). */
export function normaliseAddress(raw: string, fallback: string): string {
  let a = raw.trim();
  if (!a) return fallback;
  a = a.replace(/^[a-z]+:\/\//i, '');
  a = a.split(/[/?#]/)[0];
  return a || fallback;
}

/**
 * The relay's WebSocket address for `address` (host[:port]): wss:// from a secure (https) page, which browsers
 * require (a plain ws:// socket from an https page is blocked as mixed content), ws:// from a plain one.
 */
export function relayUrl(pageProtocol: string, address: string, path: string = NET.path): string {
  return `${pageProtocol === 'https:' ? 'wss' : 'ws'}://${address}${path}`;
}

class Session {
  private ws: WebSocket | null = null;
  private intentional = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private lastLobbySent = 0;
  private lastTick = 0;
  private lastJoin = 0;
  // Host.
  lobby: Lobby | null = null;
  private round = 0;
  private heard = new Map<number, number>();
  private loaded = new Set<number>();
  private hostLoaded = false;
  private loadDeadline = 0;
  private countdownStarted = false;
  /** Guests that came back mid-round and are loading it: their place is handed back once they have. */
  private handBackOnLoad = new Set<number>();
  /** Since when (s) each away guest has been away. */
  private awaySince = new Map<number, number>();
  /** The host's game window is hidden: its browser runs nothing (no resume, no countdown until it is back). */
  private hostHidden = false;
  /** The start screen's mode before hosting or joining (null: not playing together). */
  private modeBefore: GameMode | null = null;
  /** How long an away guest keeps its place before a paint-bot plays it (s; the test hooks shorten it). */
  awayTimeout: number = NET.awayTimeout;
  private guarded: GuardedPose = { x: 0, y: 0, z: 0, how: 'first' };
  // Guest.
  private address = '';
  /** Silence, retries and giving up (pure: `guestRetry.ts`). */
  private retry = new GuestRetry({ timeout: NET.timeout, first: NET.reconnectFirst, maxEvery: NET.reconnectMaxEvery, giveUpAfter: NET.awayTimeout });
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pose = freshPose();

  get role() {
    return net.role;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Connecting
  // -------------------------------------------------------------------------------------------------------------

  private open(address: string, role: 'host' | 'guest') {
    this.closeSocket();
    this.intentional = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(relayUrl(globalThis.location?.protocol ?? 'http:', address));
    } catch {
      this.failed("That address doesn't look right. Check it and try again.");
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    // A new socket: the silence of the old one must not kill it before its welcome arrives.
    this.retry.opened(now());
    setUi({ status: ui().status === 'reconnecting' ? 'reconnecting' : 'connecting' });
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: NET.version, role }));
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      if (typeof e.data === 'string') this.onControl(e.data);
      else {
        const bytes = new Uint8Array(e.data as ArrayBuffer);
        net.count(0, bytes.length);
        if (net.role === 'host') this.onGuestFrame(bytes);
        else this.onHostFrame(bytes);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.onClosed();
    };
    ws.onerror = () => {
      // onclose follows.
    };
  }

  private send(bytes: Uint8Array, droppable = false) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    // A congested connection: skip a snapshot (the next one replaces it), never anything else.
    if (droppable && ws.bufferedAmount > NET.backlog) return;
    ws.send(bytes as Uint8Array<ArrayBuffer>);
    net.count(bytes.length, 0);
  }

  private closeSocket() {
    if (this.ws) {
      this.intentional = true;
      try {
        this.ws.close();
      } catch {
        // already closed
      }
      this.ws = null;
    }
  }

  private failed(text: string) {
    setUi({ status: 'closed', error: text });
  }

  private onControl(text: string) {
    const m = parseServerMsg(text);
    if (!m) return;
    if (m.t === 'welcome') {
      setUi({ myId: m.id, status: 'open', error: null });
      if (m.role === 'host') this.becameHost();
      else this.becameGuest();
    } else if (m.t === 'refused') {
      this.intentional = true;
      const text =
        m.reason === 'host-taken'
          ? 'Someone is already hosting a game here. Choose "Join a game" instead!'
          : m.reason === 'no-host'
            ? 'Nobody is hosting a game yet. On the computer running the game, click "Host a game" first, then try again.'
            : m.reason === 'full'
              ? 'That game is full.'
              : 'This page is older than the game on the computer. Reload the page and try again.';
      // A reconnect that finds no host: the host has gone.
      if (m.reason === 'no-host' && net.role === 'guest' && ui().status === 'reconnecting') {
        this.hostGone('left');
        return;
      }
      this.failed(text);
      this.closeSocket();
    } else if (m.t === 'peer') {
      if (!m.joined) this.guestDropped(m.id);
      else this.heard.set(m.id, now());
    } else if (m.t === 'host-left') this.hostGone('left');
  }

  private onClosed() {
    if (this.intentional) return;
    if (net.role === 'guest') {
      this.tryReconnect();
      return;
    }
    if (net.role === 'host') {
      this.endGame();
      setUi({ left: 'stopped', status: 'closed' });
      return;
    }
    this.failed("Couldn't reach the game. Is \"npm run host\" running on the computer, and are you on the same Wi-Fi?");
  }

  private startTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), NET.heartbeat * 500);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Host
  // -------------------------------------------------------------------------------------------------------------

  /** "Host a game": connect to the relay on this page's own server as the host. */
  host(): void {
    setUi({ mode: 'hosting', status: 'connecting', error: null, left: null, lobby: null });
    this.open(globalThis.location.host, 'host');
    void fetch('/net-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((info: { addresses?: NetAddress[]; secure?: { addresses?: NetAddress[] } } | null) => setUi({ addresses: info?.addresses ?? [], secureAddresses: info?.secure?.addresses ?? [] }))
      .catch(() => setUi({ addresses: [], secureAddresses: [] }));
  }

  private becameHost() {
    net.role = 'host';
    net.sendGuests = (b) => this.send(routed(0, b), b[0] === MSG.snapshot);
    const s = game();
    this.lobby = createLobby({ name: s.playerName || 'Host', character: s.characterId }, { mapId: s.mapId, teamSize: s.teamSize, ffaSize: s.ffaSize, level: s.botLevel, mode: s.matchMode });
    this.hostHidden = typeof document !== 'undefined' && document.hidden;
    game().setNet({ role: 'host', started: false, pausedBy: null, countdown: null, hostAway: false });
    this.keepMode();
    this.heard.clear();
    this.startTimer();
    this.pushLobby();
  }

  private sendTo(id: number, bytes: Uint8Array) {
    this.send(routed(id, bytes));
  }

  /** Shows the lobby here and tells every guest. */
  pushLobby() {
    if (!this.lobby) return;
    const msg = lobbyMessage(this.lobby);
    setUi({ lobby: msg });
    net.sendGuests(encodeJson(MSG.lobby, msg));
    this.lastLobbySent = now();
  }

  /** Host lobby controls. */
  setOptions(o: Partial<LobbyOptionsMsg>) {
    if (!this.lobby) return;
    setOptions(this.lobby, o);
    const s = game();
    if (o.mapId) s.setMapId(this.lobby.options.mapId);
    s.setTeamSize(this.lobby.options.teamSize);
    s.setFfaSize(this.lobby.options.ffaSize);
    if (o.level) s.setBotLevel(o.level as BotLevelId);
    // The host's pick is remembered on this computer, like its start screen's.
    if (o.mode) s.setMatchMode(this.lobby.options.mode);
    this.pushLobby();
  }
  moveTeam(id: number) {
    if (this.lobby && moveTeam(this.lobby, id)) this.pushLobby();
  }
  setHandicap(id: number, handicap: number) {
    if (!this.lobby) return;
    setHandicap(this.lobby, id, handicap);
    this.pushLobby();
  }
  balance() {
    if (!this.lobby) return;
    autoBalance(this.lobby);
    this.pushLobby();
  }
  /** "Play on this computer too" (on by default); off: this computer only runs and shows the game. */
  setHostPlays(on: boolean) {
    if (!this.lobby) return;
    setHostPlays(this.lobby, on);
    this.pushLobby();
  }
  /** The host's own name or character changed (on the lobby screen). */
  hostProfile() {
    if (!this.lobby) return;
    updateProfile(this.lobby, HOST_ID, game().playerName || 'Host', game().characterId);
    this.pushLobby();
  }

  /** Play: everyone into a round, paint-bots in the empty places. */
  play() {
    const lobby = this.lobby;
    if (!lobby || lobby.phase !== 'lobby') return;
    const roster = startRound(lobby);
    // -1 when the host only runs the game: it watches (net/Spectator.tsx) and plays no place.
    const me = lobby.players.find((p) => p.host)!.slot;
    const msg: StartMsg = { round: ++this.round, mapId: lobby.options.mapId, teamSize: lobby.options.teamSize, level: lobby.options.level, roster, started: false, mode: lobby.options.mode };
    setUi({ watching: me < 0, watch: -1 });
    this.setupRound(msg, me);
    const map = getMap(msg.mapId);
    net.makeDrives(roster, me, { maxSpeed: NET.maxSpeed, teleport: NET.teleport, teleportGrace: NET.teleportGrace, halfX: map.size / 2, halfZ: map.size / 2, minY: -60 });
    for (const d of net.drives.values()) this.heard.set(d.client, now());
    this.loaded.clear();
    this.handBackOnLoad.clear();
    this.awaySince.clear();
    this.hostLoaded = false;
    this.countdownStarted = false;
    this.loadDeadline = now() + NET.loadTimeout;
    net.sendGuests(encodeJson(MSG.start, msg));
    this.pushLobby();
  }

  /** The host's own scene has loaded the map (NetHost mounted). */
  localLoaded(round: number) {
    if (net.role === 'host' && round === this.round) {
      this.hostLoaded = true;
      this.maybeCountdown();
    } else if (net.role === 'guest') this.send(encodeJson(MSG.loaded, { round }));
  }

  private maybeCountdown() {
    const lobby = this.lobby;
    // Never while the host's window is hidden: its browser would not be running the round when it starts.
    if (!lobby || lobby.phase !== 'round' || this.countdownStarted || !this.hostLoaded || game().net.started || this.hostHidden) return;
    const waiting = lobby.players.filter((p) => !p.host && p.connected && p.slot >= 0 && !this.loaded.has(p.id));
    if (waiting.length && now() < this.loadDeadline) return;
    this.countdownStarted = true;
    net.sendGuests(encodeJson(MSG.countdown, { s: NET.countdown } satisfies CountdownMsg));
    this.runCountdown(NET.countdown);
  }

  private runCountdown(seconds: number) {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    let left = seconds;
    game().setNet({ countdown: left, started: false });
    this.countdownTimer = setInterval(() => {
      left--;
      if (left > 0) game().setNet({ countdown: left });
      else {
        if (this.countdownTimer) clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        game().setNet({ countdown: null, started: true });
      }
    }, 1000);
  }

  /** Pause or resume asked for by `who` (this device or a guest). */
  private askPause(kind: 'pause' | 'resume', who: string) {
    const s = game();
    // Nobody resumes while the host's window is hidden (its browser isn't running the game).
    if (kind === 'resume' && this.hostHidden) return;
    const playing = s.phase === 'playing' && s.net.started;
    const next = pauseRule({ by: s.net.pausedBy }, { kind, who, playing });
    if (next.by === s.net.pausedBy) return;
    this.applyPause(next.by, this.hostHidden);
    net.sendGuests(encodeJson(MSG.pause, { by: next.by, wait: this.hostHidden } satisfies PauseMsg));
  }

  private applyPause(by: string | null, wait = false) {
    game().setNet({ pausedBy: by, hostAway: wait });
    if (by) releaseCapture({ quiet: true });
  }

  /**
   * The host's game window was hidden or shown again (another window over it, minimised, the PC locked or asleep).
   * A hidden page gets no animation frames, so the game stops: the round pauses, a countdown waits, and guests see
   * "Waiting for the host's screen" until it is back (then anyone may resume).
   */
  hostScreen(hidden: boolean) {
    if (net.role !== 'host' || hidden === this.hostHidden) return;
    this.hostHidden = hidden;
    const s = game();
    if (hidden) {
      if (s.phase === 'playing' && s.net.started && !s.net.pausedBy) this.askPause('pause', s.playerName || 'Host');
      // A countdown under way starts over when the window is back.
      if (!s.net.started && this.countdownStarted) {
        if (this.countdownTimer) clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        this.countdownStarted = false;
        game().setNet({ countdown: null });
        net.sendGuests(encodeJson(MSG.countdown, { s: 0 } satisfies CountdownMsg));
      }
    }
    game().setNet({ hostAway: hidden });
    net.sendGuests(encodeJson(MSG.pause, { by: game().net.pausedBy, wait: hidden } satisfies PauseMsg));
    if (!hidden) this.maybeCountdown();
  }

  /** The round ended on the host: everyone sees the results. */
  finished(result: MatchResult, stats: [number, number, number][], flagStats?: [number, number, number][]) {
    if (net.role !== 'host') return;
    const msg: OverMsg = { winner: result.winner, endReason: result.endReason, scores: result.scores, awards: result.awards, stats, mode: result.mode ?? 'splat', ...(flagStats ? { flagStats } : {}), ...(result.ranking ? { ranking: result.ranking } : {}) };
    net.sendGuests(encodeJson(MSG.over, msg));
  }

  /** Play again for round `round`: everyone back to the lobby with the same people (only once that round is over). */
  private again(round: number) {
    const lobby = this.lobby;
    if (!lobby || lobby.phase !== 'round' || round !== this.round || game().phase !== 'over') return;
    backToLobby(lobby);
    this.leaveRound();
    this.pushLobby();
  }

  private leaveRound() {
    setUi({ watching: false, watch: -1 });
    net.setup = null;
    net.resetRound();
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    game().setNet({ started: false, pausedBy: null, countdown: null });
    if (game().phase !== 'setup') game().backToMenu();
  }

  private onGuestFrame(frame: Uint8Array) {
    const { from, payload } = unrouted(frame);
    const lobby = this.lobby;
    if (!lobby) return;
    this.heard.set(from, now());
    const type = msgType(payload);
    const player = lobby.players.find((p) => p.id === from);
    // Talking again on the same connection: back from a paint-bot's care, or from being quiet (away).
    if (player && !player.host && type !== MSG.join && type !== MSG.act) {
      if (!player.connected) this.rejoined(from, false);
      else if (this.quietIds.delete(from)) this.markAway(from, false);
    }
    const slot = player?.slot ?? -1;
    try {
      switch (type) {
        case MSG.join: {
          const j = decodeJson<JoinMsg>(payload);
          const before = lobby.players.find((p) => !p.host && p.token && p.token === j.token)?.id;
          const r = joinLobby(lobby, from, j.name, isCharacterId(j.character) ? j.character : 'whiskers', j.token);
          if (!r.ok) {
            this.sendTo(from, encodeJson(MSG.notice, { kind: 'full', text: `That game is full (${NET.maxPlayers} players).` } satisfies NoticeMsg));
            return;
          }
          // The same device on a new connection (its token): its own place, loading the round again.
          if (r.rejoined && lobby.phase === 'round' && r.player.slot >= 0 && before !== from) this.rejoined(from);
          this.pushLobby();
          break;
        }
        case MSG.profile: {
          const j = decodeJson<JoinMsg>(payload);
          if (updateProfile(lobby, from, j.name, j.character)) this.pushLobby();
          break;
        }
        case MSG.loaded: {
          const j = decodeJson<{ round: number }>(payload);
          if (j.round === this.round) {
            this.loaded.add(from);
            // A guest that came back mid-round has loaded: its place is handed back now.
            if (this.handBackOnLoad.delete(from) && slot >= 0 && lobby.phase === 'round') this.handBack(slot, from);
            this.maybeCountdown();
          }
          break;
        }
        case MSG.pose: {
          const d = slot >= 0 ? net.drives.get(slot) : undefined;
          if (!d || !d.connected) return;
          const p = decodePose(payload, this.pose);
          if (p.epoch !== d.epoch) {
            d.stale++;
            return;
          }
          // The pose's own send time: how long since the last one really was, and where it belongs on this clock.
          const t = now();
          const gap = d.clock.push(p.t, t);
          if (gap < 0) return; // old or repeated
          d.poses++;
          const g = d.guard.apply(p.x, p.y, p.z, gap, t, this.guarded);
          d.buffer.push({ t: d.clock.host, x: g.x, y: g.y, z: g.z, yaw: p.yaw, pitch: p.pitch, vx: p.vx, vy: p.vy, vz: p.vz });
          d.buffer.trimBefore(t - 1);
          d.grounded = p.grounded;
          d.crouched = p.crouched;
          d.aiming = p.aiming;
          d.special = p.special;
          d.shots = p.shots;
          d.held = p.held;
          break;
        }
        case MSG.fire:
          if (slot >= 0) net.fireIn.push({ index: slot, msg: decodeFire(payload) });
          break;
        case MSG.act: {
          const a = decodeJson<ActMsg>(payload);
          const name = player?.name ?? 'Someone';
          if (a.a === 'pause' || a.a === 'resume') this.askPause(a.a, name);
          else if (a.a === 'away') {
            if (!a.on && player && !player.connected) this.rejoined(from, false);
            else this.markAway(from, a.on);
          } else if (a.a === 'again') this.again(a.round);
          else if (a.a === 'bye') this.guestGone(from);
          else if (a.a === 'team') {
            if (moveTeam(lobby, from, a.team as TeamId)) this.pushLobby();
          } else if (slot >= 0) net.actsIn.push({ index: slot, act: a });
          break;
        }
        case MSG.hb: {
          const j = decodeJson<HeartbeatMsg>(payload);
          this.sendTo(from, encodeJson(MSG.pong, j));
          break;
        }
      }
    } catch {
      // A garbled message: ignore it.
    }
  }

  /**
   * A guest whose place is in the round came back. A new connection (`fresh`) loads the round again (its place stays
   * as it was: away, or the paint-bot's, until it has loaded); the same connection talking again has it already.
   * Then `handBack` gives it the place where it stands.
   */
  private rejoined(id: number, fresh = true) {
    const lobby = this.lobby;
    if (!lobby) return;
    const p = lobby.players.find((x) => x.id === id);
    if (!p) return;
    p.connected = true;
    this.heard.set(id, now());
    this.quietIds.delete(id);
    const setup = net.setup;
    if (lobby.phase !== 'round' || !setup || p.slot < 0) {
      this.pushLobby();
      return;
    }
    const d = net.drives.get(p.slot);
    if (d) {
      d.client = id;
      // A person's place that was waiting for them stays still and shielded while they load.
      if (d.connected) d.away = true;
    }
    if (fresh) {
      const msg: StartMsg = { round: setup.round, mapId: setup.mapId, teamSize: setup.teamSize, level: setup.level as BotLevelId, roster: setup.roster.map((r, i) => (i === p.slot ? { ...r, client: id } : r)), started: true, mode: setup.mode };
      setup.roster = msg.roster;
      this.loaded.delete(id);
      this.handBackOnLoad.add(id);
      this.sendTo(id, encodeJson(MSG.start, msg));
    } else {
      this.loaded.add(id);
      this.handBack(p.slot, id);
    }
    const pausedBy = game().net.pausedBy;
    if (pausedBy || this.hostHidden) this.sendTo(id, encodeJson(MSG.pause, { by: pausedBy, wait: this.hostHidden } satisfies PauseMsg));
    this.pushLobby();
  }

  /**
   * Place `slot` is its person's again, right where it is now: a new spawn epoch (their old poses no longer count),
   * told to everyone at once (also while paused: the scene's NetHost sends it straight away).
   */
  private handBack(slot: number, id: number) {
    const lobby = this.lobby;
    const p = lobby?.players.find((x) => x.id === id);
    const d = net.drives.get(slot);
    if (!lobby || !p || !d) return;
    p.connected = true;
    p.away = false;
    this.awaySince.delete(id);
    d.client = id;
    d.connected = true;
    d.away = false;
    net.handBack?.(slot);
    this.pushLobby();
  }

  /** Guests marked away because they went quiet (not because their page said it was hidden). */
  private quietIds = new Set<number>();

  /** A guest's page hidden or shown again, or its connection dropped: its place waits, still and shielded. */
  private markAway(id: number, on: boolean) {
    const lobby = this.lobby;
    if (!lobby) return;
    const p = setAway(lobby, id, on);
    if (!p) return;
    if (on) {
      if (!this.awaySince.has(id)) this.awaySince.set(id, now());
    } else this.awaySince.delete(id);
    const d = p.slot >= 0 ? net.drives.get(p.slot) : undefined;
    if (d && d.client === id && d.connected) d.away = on;
    this.pushLobby();
  }

  /** A guest's connection closed: in the lobby it leaves; in a round its place waits for it (away) for a while. */
  private guestDropped(id: number) {
    const lobby = this.lobby;
    const p = lobby?.players.find((x) => x.id === id && !x.host);
    if (!lobby || !p) return;
    if (lobby.phase === 'lobby' || p.slot < 0 || !p.connected) {
      this.guestGone(id);
      return;
    }
    this.handBackOnLoad.delete(id);
    this.markAway(id, true);
  }

  /** A guest's connection went (or it stopped answering). */
  private guestGone(id: number) {
    const lobby = this.lobby;
    this.heard.delete(id);
    this.loaded.delete(id);
    this.awaySince.delete(id);
    this.handBackOnLoad.delete(id);
    this.quietIds.delete(id);
    if (!lobby) return;
    const p = leaveLobby(lobby, id);
    if (!p) return;
    if (p.slot >= 0) {
      const d = net.drives.get(p.slot);
      if (d && d.client === id) {
        d.connected = false;
        d.away = false;
      }
    }
    this.pushLobby();
    this.maybeCountdown();
  }

  // -------------------------------------------------------------------------------------------------------------
  // Guest
  // -------------------------------------------------------------------------------------------------------------

  /** "Join": connect to `address` (blank: the computer this page came from) with the remembered name and character. */
  join(rawAddress: string) {
    this.address = normaliseAddress(rawAddress, globalThis.location.host);
    this.retry.reset(now());
    setUi({ mode: 'joining', status: 'connecting', error: null, left: null, lobby: null });
    this.open(this.address, 'guest');
  }

  private becameGuest() {
    net.role = 'guest';
    net.sendHost = (b) => this.send(b);
    // Stamped with the host's match time as this page's synced clock has it (rate check, pause, lag compensation).
    net.fire = (f) => {
      const msg = f as FireMsg;
      msg.t = net.clock.now(now());
      this.send(encodeFire(msg));
    };
    net.act = (a) => this.send(encodeJson(MSG.act, a));
    this.retry.welcomed(now());
    const s = game();
    // A reconnect mid-round keeps the round's state (the host sends the round again).
    if (s.net.role !== 'guest') game().setNet({ role: 'guest', started: false, pausedBy: null, countdown: null, hostAway: false });
    this.keepMode();
    this.sendJoin();
    this.startTimer();
  }

  private sendJoin() {
    const s = game();
    this.send(encodeJson(MSG.join, { name: s.playerName || 'Player', character: s.characterId, token: deviceToken() } satisfies JoinMsg));
  }

  /** The guest changed its name or character in the lobby. */
  guestProfile() {
    if (net.role !== 'guest') return;
    const s = game();
    this.send(encodeJson(MSG.profile, { name: s.playerName || 'Player', character: s.characterId } satisfies JoinMsg));
  }

  /** A guest asking for its own team. */
  askTeam(team: TeamId) {
    if (net.role === 'guest') net.act({ a: 'team', team });
  }

  private onHostFrame(bytes: Uint8Array) {
    this.retry.heard(now());
    try {
      switch (msgType(bytes)) {
        case MSG.lobby: {
          const m = decodeJson<LobbyMsg>(bytes);
          setUi({ lobby: m });
          if (m.phase === 'lobby' && net.setup) this.leaveRound();
          if (m.options.mapId !== game().mapId && game().phase === 'setup') game().setMapId(m.options.mapId);
          break;
        }
        case MSG.start:
          this.startAsGuest(decodeJson<StartMsg>(bytes));
          break;
        case MSG.countdown: {
          const c = decodeJson<CountdownMsg>(bytes).s;
          if (!net.setup) break;
          // 0: a countdown called off (the host's window was hidden).
          if (c > 0) this.runCountdown(c);
          else {
            if (this.countdownTimer) clearInterval(this.countdownTimer);
            this.countdownTimer = null;
            game().setNet({ countdown: null });
          }
          break;
        }
        case MSG.snapshot:
          if (net.setup) {
            // Its own copy (the socket's buffer is not ours), with when it arrived for the clock.
            net.snapshotsIn.push(bytes.slice());
            net.snapshotTimes.push(now());
            if (net.snapshotsIn.length > 8) {
              net.snapshotsIn.shift();
              net.snapshotTimes.shift();
            }
          }
          break;
        case MSG.shots:
          if (net.setup) decodeShots(bytes, net.shotsIn, net.shotPool);
          break;
        case MSG.events:
          if (net.setup) for (const ev of decodeJson<NetEvent[]>(bytes)) net.eventsIn.push(ev);
          break;
        case MSG.pause: {
          const m = decodeJson<PauseMsg>(bytes);
          this.applyPause(m.by, !!m.wait);
          break;
        }
        case MSG.over:
          this.overAsGuest(decodeJson<OverMsg>(bytes));
          break;
        case MSG.notice: {
          const n = decodeJson<NoticeMsg>(bytes);
          setUi({ error: n.text });
          if (n.kind === 'full') this.leave(false);
          break;
        }
        case MSG.pong: {
          const j = decodeJson<HeartbeatMsg>(bytes);
          const rtt = performance.now() - j.t;
          setUi({ rtt: Math.round(ui().rtt ? ui().rtt * 0.7 + rtt * 0.3 : rtt) });
          net.traffic.rtt = ui().rtt;
          break;
        }
      }
    } catch {
      // A garbled message: ignore it.
    }
  }

  private startAsGuest(m: StartMsg) {
    const me = m.roster.findIndex((r) => r.client === ui().myId);
    if (me < 0) return;
    const s = game();
    // Back after a dropped connection with this round still loaded: carry on in it (no reload).
    const setup = net.setup;
    if (setup && setup.round === m.round && setup.me === me && setup.mapId === m.mapId && s.phase === 'playing') {
      setup.roster = m.roster;
      if (m.started) game().setNet({ started: true, countdown: null });
      this.localLoaded(m.round);
      return;
    }
    this.setupRound(m, me);
    net.makeFeeds(m.roster.length);
    const mine = m.roster[me].character;
    if (mine && isCharacterId(mine) && mine !== s.characterId) s.setCharacter(mine as CharacterId);
    if (m.started) game().setNet({ started: true, countdown: null });
  }

  /** Both sides: this device is set up for round `m`, playing roster place `me`. */
  private setupRound(m: StartMsg, me: number) {
    net.resetRound();
    const mode = isMatchMode(m.mode) ? m.mode : 'splat';
    net.setup = { round: m.round, mapId: m.mapId, teamSize: m.teamSize, level: m.level, roster: m.roster, me, started: m.started, mode };
    const s = game();
    s.setMapId(m.mapId);
    s.setTeamSize(m.teamSize);
    s.setBotLevel(m.level);
    if (s.mode !== 'team') s.setMode('team');
    game().setNet({ started: false, pausedBy: null, countdown: null });
    // The round's mode is the host's, never this device's own start-screen pick (it shows on get-ready at once).
    game().startMatch(mode);
  }

  private overAsGuest(m: OverMsg) {
    const setup = net.setup;
    if (!setup) return;
    game().endMatch(guestResult(m, setup.me));
    releaseCapture({ quiet: true });
  }

  private tryReconnect() {
    // Keeps trying (backing off, at most `reconnectMaxEvery` s apart) while the host still holds this place.
    const delay = this.retry.next(now());
    if (delay === null) {
      this.hostGone('lost');
      return;
    }
    setUi({ status: 'reconnecting' });
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.open(this.address, 'guest'), delay * 1000);
  }

  private hostGone(why: 'left' | 'lost') {
    this.intentional = true;
    this.closeSocket();
    this.endGame();
    setUi({ left: why, status: 'closed' });
  }

  /**
   * The guest's page was hidden or shown again. Shown again after a while (an iPhone freezes hidden pages, and its
   * connection is usually gone by then): connect again straight away; the host knows this device by its token and
   * hands its place back.
   */
  setAway(on: boolean) {
    if (net.role !== 'guest') return;
    if (!on && ui().status !== 'closed' && ui().left === null) {
      const quiet = this.retry.quietFor(now()) > 3;
      if (!this.ws || quiet) {
        this.closeSocket();
        this.intentional = false;
        this.retry.reset(now());
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.open(this.address, 'guest');
        return;
      }
    }
    net.act({ a: 'away', on });
  }

  /** Test hooks: the connection drops as if the Wi-Fi went (the page reconnects by itself). */
  dropConnection() {
    const ws = this.ws;
    if (!ws) return;
    this.intentional = false;
    try {
      ws.close();
    } catch {
      // gone already
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Both
  // -------------------------------------------------------------------------------------------------------------

  /** This player pressed Pause (or Esc), or Resume. */
  pause() {
    if (net.role === 'host') this.askPause('pause', game().playerName || 'Host');
    else if (net.role === 'guest') net.act({ a: 'pause' });
  }
  resume() {
    if (net.role === 'host') this.askPause('resume', game().playerName || 'Host');
    else if (net.role === 'guest') net.act({ a: 'resume' });
  }
  /** Play again (anyone, on the results screen): everyone back to the lobby. */
  playAgain() {
    const round = net.setup?.round ?? -1;
    if (net.role === 'host') this.again(round);
    else if (net.role === 'guest') net.act({ a: 'again', round });
  }

  private tick() {
    const t = now();
    // This page itself stood still for a while (a long frame, a busy computer, a page in the background): nobody
    // else is to blame for the silence, so the timeouts start over instead of dropping everyone at once.
    const stalled = t - this.lastTick > 2;
    this.lastTick = t;
    if (stalled) {
      for (const id of this.heard.keys()) this.heard.set(id, t);
      this.retry.heard(t);
    }
    if (net.role === 'host' && this.lobby) {
      if (this.lobby.phase === 'lobby' && t - this.lastLobbySent > 2) this.pushLobby();
      // Mid-round: a guest that stopped answering is away (still and shielded in its place); one away for
      // `awayTimeout` s is gone, and a paint-bot plays its place until it is back. In the lobby the relay's own ping
      // finds dead connections.
      for (const p of [...this.lobby.players]) {
        if (p.host || !p.connected || this.lobby.phase === 'lobby' || p.slot < 0) continue;
        const since = this.awaySince.get(p.id);
        if (p.away && since !== undefined && t - since > this.awayTimeout) {
          this.guestGone(p.id);
          continue;
        }
        // Still loading the map (shaders can take a while on a phone): not quiet yet.
        if (!this.loaded.has(p.id)) continue;
        const heard = this.heard.get(p.id) ?? t;
        if (!this.heard.has(p.id)) this.heard.set(p.id, t);
        if (!p.away && t - heard > NET.timeout) {
          this.quietIds.add(p.id);
          this.markAway(p.id, true);
        }
      }
      this.maybeCountdown();
    } else if (net.role === 'guest' && this.ws) {
      this.send(encodeJson(MSG.hb, { t: performance.now() } satisfies HeartbeatMsg));
      // Not in the host's list (it gave up on this page while it stood still): ask to join again.
      const l = ui().lobby;
      if (l && ui().status === 'open' && !l.players.some((p) => p.id === ui().myId) && t - this.lastJoin > 2) {
        this.lastJoin = t;
        this.sendJoin();
      }
      if (this.retry.silent(t) && !document.hidden) {
        // Nothing from the host for a while: try the connection again.
        this.closeSocket();
        this.intentional = false;
        this.tryReconnect();
      }
    }
  }

  /** Leaves the game (Leave / Stop hosting / Back to the start screen). */
  leave(clearError = true) {
    // Leaving on purpose: the host gives the place to a paint-bot at once (no waiting for a comeback).
    if (net.role === 'guest') net.act({ a: 'bye' });
    this.intentional = true;
    this.closeSocket();
    this.endGame();
    setUi({ mode: 'none', status: 'idle', lobby: null, left: null, myId: -1, watching: false, watch: -1, ...(clearError ? { error: null } : {}) });
  }

  /** Back to a game on one device. */
  private endGame() {
    if (this.timer) clearInterval(this.timer);
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.timer = this.countdownTimer = null;
    this.reconnectTimer = null;
    this.lobby = null;
    net.setup = null;
    net.resetRound();
    net.role = 'solo';
    net.sendGuests = net.sendHost = () => {};
    net.fire = () => {};
    net.act = () => {};
    const s = game();
    s.setNet({ role: 'solo', started: false, pausedBy: null, countdown: null, hostAway: false });
    this.hostHidden = false;
    this.awayTimeout = NET.awayTimeout;
    net.rewindCap = NET.maxRewind;
    if (s.phase !== 'setup') s.backToMenu();
    // The start screen as it was before (Practice stays Practice).
    if (this.modeBefore !== null && game().mode !== this.modeBefore) game().setMode(this.modeBefore);
    this.modeBefore = null;
    releaseCapture({ quiet: true });
  }

  /** Playing together is a team round (its match mode is the host's lobby pick): remembers the start screen's mode
   *  once, for `endGame` to put back. */
  private keepMode() {
    const s = game();
    if (this.modeBefore === null) this.modeBefore = s.mode;
    if (s.mode !== 'team') s.setMode('team');
  }

  /** Test hooks and the bandwidth report. */
  inspect() {
    return {
      role: net.role,
      status: ui().status,
      myId: ui().myId,
      me: net.setup?.me ?? -1,
      round: net.setup?.round ?? 0,
      lobby: ui().lobby,
      rtt: ui().rtt,
      sentPerSecond: Math.round(net.traffic.sentRate),
      receivedPerSecond: Math.round(net.traffic.receivedRate),
      drives: [...net.drives.values()].map((d) => ({ index: d.index, client: d.client, connected: d.connected, away: d.away, poses: d.poses, stale: d.stale, epoch: d.epoch })),
      feeds: net.feeds.map((f) => f.seen),
      away: [...this.awaySince.keys()],
      fire: { ...net.fireStats },
      hostHidden: this.hostHidden,
      myEpoch: net.myEpoch,
      error: ui().error,
      left: ui().left,
    };
  }
}

export const session = new Session();

// Test hooks (dev server with ?testhooks only): drive and read the session from a headless browser.
if (__SPLAT_TESTHOOKS__ && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('testhooks')) {
  (window as unknown as { __net?: unknown }).__net = {
    inspect: () => session.inspect(),
    host: () => session.host(),
    join: (address = '') => session.join(address),
    play: () => session.play(),
    pause: () => session.pause(),
    resume: () => session.resume(),
    again: () => session.playAgain(),
    leave: () => session.leave(),
    away: (on: boolean) => session.setAway(on),
    options: (o: Partial<LobbyOptionsMsg>) => session.setOptions(o),
    hostPlays: (on: boolean) => session.setHostPlays(on),
    drop: () => session.dropConnection(),
    awayTimeout: (s: number) => (session.awayTimeout = s),
    /** The lag compensation cap (s), at most what the position history holds. */
    maxRewind: (s: number) => (net.rewindCap = Math.max(0, Math.min(s, (NET.historySize - 4) * PHYSICS.timeStep))),
    hostScreen: (hidden: boolean) => session.hostScreen(hidden),
    token: () => deviceToken(),
  };
}
