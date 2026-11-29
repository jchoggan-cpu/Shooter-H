import { Vector3 } from 'three';
import { releaseCapture } from '../../hooks/usePointerLock';
import { BOTS, MATCH, type BotLevelId } from '../../config/constants';
import { matchRunning, useGameStore, type AwardLine, type FeedLine } from '../../state/gameStore';
import { buildTeamGoals, type TeamGoals } from '../bots/botGoals';
import { yawToward, wrapAngle } from '../bots/botBrain';
import { buildNavGrid, type NavGrid } from '../bots/navGrid';
import { playPaintedOut } from '../paint/paintAudio';
import { RagdollBudget } from '../characters/ragdollState';
import type { GameMap, SpawnPoint } from '../world/mapTypes';
import type { Special } from '../characters/CharacterRig';
import type { MatchResult } from '../../state/gameStore';
import { addSkillShow, awards, createMatch, recordHit, recordPaintOut, recordSplat, tickMatch, type MatchRules, type MatchState } from './matchState';
import {
  dropShield,
  freshParticipant,
  isOut,
  isShielded,
  splatParticipant,
  tickParticipant,
  type ParticipantRules,
  type ParticipantState,
  type SplatResult,
} from './splatState';
import { buildRoster, pickSpawn, teamColor, teamSpawns, type RosterEntry, type TeamId } from './teams';

/** One player or bot in the match: rules, paint state and where it is (written by the Player / Bots each step). */
export interface Participant {
  entry: RosterEntry;
  rules: ParticipantRules;
  state: ParticipantState;
  /** Feet position and ground velocity after the latest physics step, and facing. */
  feet: Vector3;
  vel: { x: number; z: number };
  yaw: number;
  /** Current body height (m, feet to top of its hit capsule): lower while crouched or sliding. Bots aim at a share of it. */
  height: number;
  /** Rapier collider handle of its body (-1 until registered). */
  collider: number;
  /** Puts it at a spawn point, facing the spawn's way (set by the Player / Bots component). */
  respawnAt: ((sp: SpawnPoint) => void) | null;
  /** Reaction to a splat that counted (a flinch and a paint blob); (dirX, dirZ) is the way the paint travelled. */
  onSplat: ((point: Vector3, shooter: number, result: SplatResult, dirX: number, dirZ: number) => void) | null;
  /** Knocked off balance (a Ground Stomp): a push (m/s) the Player / Bots apply on their next step, then cleared. */
  knock: { x: number; y: number; z: number; pending: boolean };
  /** Match time until which it is knocked off balance (no firing, wobbly). */
  stunUntil: number;
  /** Reaction to a knock (the rig staggers). */
  onKnock: ((dirX: number, dirZ: number) => void) | null;
  /** Who painted it out last. */
  outBy: number;
  /** Where the latest splat came from (x, z) and when (match seconds), for bots to turn round. */
  hitX: number;
  hitZ: number;
  hitTime: number;
  /** Step 3b: bumped by every respawn the host makes (a guest's poses from before it are ignored). */
  epoch: number;
  /** Step 3b: what a snapshot needs besides feet, speed and yaw (written by the Player / Bots / guests' poses). */
  look: ParticipantLook;
}

/** Step 3b: the rest of how someone looks right now, for snapshots and drawing them on other devices. */
export interface ParticipantLook {
  pitch: number;
  vy: number;
  grounded: boolean;
  crouched: boolean;
  aiming: boolean;
  special: Special;
  /** Shots fired (the drawn blaster kicks on each). */
  shots: number;
  /** A guest's page is hidden ("away"): it stands still behind a shield until it comes back. */
  away: boolean;
}

/** Step 3b: what the host's match tells the network session (set by net/NetHost). */
export interface MatchNetHooks {
  hit(victim: number, shooter: number, point: Vector3, dirX: number, dirZ: number, result: SplatResult): void;
  score(): void;
  respawned(index: number, sp: SpawnPoint): void;
  finished(result: MatchResult, stats: [number, number, number][]): void;
  /** Someone's skill showing in the world (a stomp's ring, a bounce pad), for every device to draw. */
  skill(kind: SkillShowKind, index: number, x: number, y: number, z: number, life: number): void;
}

export type SkillShowKind = 'stomp' | 'pad';
/** A skill showing in the world for the others to see (the one who used it draws its own). */
export interface SkillShow {
  kind: SkillShowKind;
  index: number;
  x: number;
  y: number;
  z: number;
  /** Match time it started, and how long it stays (s). */
  at: number;
  life: number;
}

const navCache = new WeakMap<GameMap, { grid: NavGrid; ms: number }>();

/** The map's nav grid, built on first use and kept for the page's lifetime (with how long the build took). */
export function navGridFor(map: GameMap): { grid: NavGrid; ms: number } {
  let entry = navCache.get(map);
  if (!entry) {
    const t0 = performance.now();
    const grid = buildNavGrid(map);
    entry = { grid, ms: performance.now() - t0 };
    navCache.set(map, entry);
  }
  return entry;
}

/**
 * A Team Splat match as the game loop sees it (refs, not store): the roster, everyone's paint state and position,
 * the score and clock, the nav grid and the teams' goals. The match director steps it every physics step while the
 * match runs; paint hits arrive through `splat`. It mirrors what the HUD shows into the store, only on changes.
 */
export class MatchRuntime {
  readonly roster: RosterEntry[];
  readonly participants: Participant[];
  readonly rules: MatchRules = { scoreToWin: MATCH.scoreToWin, duration: MATCH.duration, feedSize: MATCH.feedSize };
  readonly match: MatchState;
  readonly spawns: Record<TeamId, SpawnPoint[]>;
  readonly nav: NavGrid;
  readonly navMs: number;
  readonly goals: Record<TeamId, TeamGoals>;
  readonly byCollider = new Map<number, number>();
  /** Paintballs fired per participant. */
  readonly shots: number[];
  /** Physics ragdoll slots for painted-out tumbles (the rest use the animated flop); fewer on lower quality tiers. */
  readonly ragdolls: RagdollBudget;
  /** Set by the bots while mounted: what each bot is doing (for the test hooks). */
  inspectBots: (() => unknown[]) | null = null;
  /** Bot logic time per physics step in ms (moving average, and the worst step), for the test hooks. */
  botStepMs = 0;
  botStepMaxMs = 0;
  /** Time the bots' rigs take to animate per frame in ms (moving average, and the worst frame while running). */
  botAnimMs = 0;
  botAnimMaxMs = 0;
  /** The most time one step spent on sight rays, and on one path plan (ms). */
  sightMaxMs = 0;
  planMaxMs = 0;
  /** Shown values last written to the store. */
  private shown = { clock: -1, outIn: -1, shielded: false, ended: false };
  /**
   * Step 3b: the roster index this device plays (0 on one device), and whether this device decides what paint does
   * (true on one device and on the host; a guest's copy only mirrors the host's snapshots and never decides).
   */
  readonly me: number;
  readonly authority: boolean;
  /** Step 3b (host): the network session's ears; null on one device and on guests. */
  netHooks: MatchNetHooks | null = null;
  /** Step 3b (guest): asks the host to do something this device may not decide (a stomp, a bubble shield), or tells
   *  it something the others should see (a bounce pad). */
  askHost: ((act: { a: 'stomp'; x: number; y: number; z: number } | { a: 'shield'; t: number } | { a: 'pad'; x: number; y: number; z: number }) => void) | null = null;
  /** Step 3b: others' skills showing in the world right now (net/SkillShows.tsx draws them). */
  readonly skillShows: SkillShow[] = [];
  /** Step 3b, a host that only runs the game (`me` -1): it plays no place; this stands in as "the player". */
  readonly spectator: boolean;
  private readonly watcher: Participant;

  constructor(
    readonly map: GameMap,
    /**
     * `playerHits`: splats that paint the player out (the character's number with the handicap). Step 3b: `roster`
     * (from the host's lobby) replaces the one-device line-up, `me` is this device's place in it and `authority`
     * false makes it a guest's mirror.
     */
    opts: { teamSize: number; level: BotLevelId; playerHits: number; ragdollCap?: number; roster?: RosterEntry[]; me?: number; authority?: boolean },
    rand: () => number = Math.random,
  ) {
    this.ragdolls = new RagdollBudget(opts.ragdollCap);
    this.me = opts.me ?? 0;
    this.spectator = this.me < 0;
    this.authority = opts.authority ?? true;
    this.roster = opts.roster ?? buildRoster(opts.teamSize, { level: opts.level, playerHits: opts.playerHits, botHits: MATCH.hitsToOut }, rand);
    this.spawns = { pink: teamSpawns(map, 'pink'), teal: teamSpawns(map, 'teal') };
    const nav = navGridFor(map);
    this.nav = nav.grid;
    this.navMs = nav.ms;
    const pos = (team: TeamId) => this.spawns[team].map((s) => s.position);
    const goalOpts = { lanes: BOTS.lanes, spawnKeepOut: BOTS.spawnKeepOut };
    this.goals = {
      pink: buildTeamGoals(this.nav, map.size, pos('pink'), pos('teal'), goalOpts),
      teal: buildTeamGoals(this.nav, map.size, pos('teal'), pos('pink'), goalOpts),
    };
    this.match = createMatch(this.roster.length, this.rules);
    this.shots = this.roster.map(() => 0);
    const slot = { pink: 0, teal: 0 };
    this.participants = this.roster.map((entry) => {
      const rules: ParticipantRules = { hitsToOut: entry.hitsToOut, respawnTime: MATCH.respawnTime, shieldTime: MATCH.shieldTime };
      const list = this.spawns[entry.team];
      const sp = list[slot[entry.team]++ % list.length];
      return {
        entry,
        rules,
        state: freshParticipant(rules),
        feet: new Vector3(...sp.position),
        vel: { x: 0, z: 0 },
        yaw: sp.yaw,
        height: BOTS.height,
        collider: -1,
        respawnAt: null,
        onSplat: null,
        knock: { x: 0, y: 0, z: 0, pending: false },
        stunUntil: -Infinity,
        onKnock: null,
        outBy: -1,
        hitX: 0,
        hitZ: 0,
        hitTime: -Infinity,
        epoch: 0,
        look: { pitch: 0, vy: 0, grounded: true, crouched: false, aiming: false, special: 'none', shots: 0, away: false },
      };
    });
    const watchRules: ParticipantRules = { hitsToOut: MATCH.hitsToOut, respawnTime: MATCH.respawnTime, shieldTime: MATCH.shieldTime };
    this.watcher = {
      ...this.participants[0],
      entry: { index: -1, name: 'Watching', team: 'pink', isPlayer: true, hitsToOut: MATCH.hitsToOut, level: opts.level },
      rules: watchRules,
      state: freshParticipant(watchRules),
      feet: new Vector3(0, -1000, 0),
      vel: { x: 0, z: 0 },
      knock: { x: 0, y: 0, z: 0, pending: false },
      look: { pitch: 0, vy: 0, grounded: true, crouched: false, aiming: false, special: 'none', shots: 0, away: false },
    };
  }

  /**
   * Someone's skill shows in the world: kept for drawing here, and (on the host) told to everyone. `life` is how
   * long it stays (s).
   */
  showSkill(kind: SkillShowKind, index: number, x: number, y: number, z: number, life: number): void {
    // A new pad from the same person replaces their old one; the oldest effects make room.
    addSkillShow(this.skillShows, { kind, index, x, y, z, at: this.match.elapsed, life }, MATCH.maxSkillShows);
    if (this.authority) this.netHooks?.skill(kind, index, x, y, z, life);
  }

  /** A bounce pad put down by `index` (the host tells everyone; a guest tells the host). */
  placePad(index: number, x: number, y: number, z: number, life: number): void {
    if (!this.authority) this.askHost?.({ a: 'pad', x, y, z });
    else this.showSkill('pad', index, x, y, z, life);
  }

  /** The spawn point a participant starts the match at (spread over the team's spawns). */
  startSpawn(index: number): SpawnPoint {
    if (!this.roster[index]) return this.spawns.pink[0];
    const team = this.roster[index].team;
    const nth = this.roster.filter((r) => r.team === team).findIndex((r) => r.index === index);
    const list = this.spawns[team];
    return list[nth % list.length];
  }

  /**
   * Test hooks only: holds the whole match still (like a pause, without the pause screen) for screenshots, except
   * for `advance` more physics steps (counted down by the match director), so a script can stop at an exact moment.
   */
  frozen = false;
  advance = 0;
  /**
   * Test hooks only: paint on the player bounces off like a spawn shield. Kept for the smoke script, which checks
   * the gear (pickups, each blaster, drops) in a live round among bots that would otherwise paint the player out
   * mid-check. Only `setTestProtection` sets it, which testHooks.ts calls behind `?testhooks`; a production build
   * (__SPLAT_TESTHOOKS__ false) never sets or reads it.
   */
  private protectPlayer = false;

  /** See `protectPlayer`: called only from the `?testhooks` hooks on the dev server. */
  setTestProtection(on: boolean): void {
    if (__SPLAT_TESTHOOKS__) this.protectPlayer = on;
  }

  get running(): boolean {
    return (!this.frozen || this.advance > 0) && matchRunning();
  }

  /** This device's player (participant `me`). */
  get player(): Participant {
    return this.participants[this.me] ?? this.watcher;
  }

  register(index: number, collider: number): () => void {
    this.participants[index].collider = collider;
    this.byCollider.set(collider, index);
    return () => {
      if (this.byCollider.get(collider) === index) this.byCollider.delete(collider);
      if (this.participants[index].collider === collider) this.participants[index].collider = -1;
    };
  }

  /** Whether paint from `shooter` should pass straight through participant `victim` (own body, team-mate, painted out). */
  passesThrough(shooter: number, victim: number): boolean {
    if (shooter === victim) return true;
    const v = this.participants[victim];
    const s = this.participants[shooter];
    if (!v || !s) return true;
    return s.entry.team === v.entry.team || isOut(v.state);
  }

  /** Someone fired: their spawn shield drops at once. */
  fired(index: number): void {
    const p = this.participants[index];
    if (!p) return;
    p.state = dropShield(p.state);
    this.shots[index]++;
  }

  /** A paintball from `shooter` left a splat on a surface. */
  splatPlaced(shooter: number): void {
    if (this.running && this.authority) recordSplat(this.match, shooter);
  }

  /** A paintball from `shooter` hit participant `victim` at `point`, travelling along (dirX, dirZ). */
  splat(victim: number, shooter: number, point: Vector3, dirX: number, dirZ: number): SplatResult {
    const v = this.participants[victim];
    const s = this.participants[shooter];
    // A guest never decides: its paint is only for show, the host's copy of the same paint counts.
    if (!v || !s || this.match.over || !this.running || !this.authority) return 'ignored';
    if (__SPLAT_TESTHOOKS__ && victim === this.me && this.protectPlayer) return 'shielded';
    const r = splatParticipant(v.state, s.entry.team, v.entry.team, v.rules);
    v.state = r.state;
    if (r.result === 'shielded') this.netHooks?.hit(victim, shooter, point, dirX, dirZ, 'shielded');
    if (r.result !== 'splat' && r.result !== 'out') return r.result;
    recordSplat(this.match, shooter);
    recordHit(this.match, shooter);
    v.hitX = point.x - dirX * 10;
    v.hitZ = point.z - dirZ * 10;
    v.hitTime = this.match.elapsed;
    v.onSplat?.(point, shooter, r.result, dirX, dirZ);
    this.netHooks?.hit(victim, shooter, point, dirX, dirZ, r.result);
    const store = useGameStore.getState();
    if (shooter === this.me) store.addHit();
    if (victim === this.me) {
      // Edge splotch: where the paint came from, relative to where the player looks (positive = right).
      const from = yawToward(-dirX, -dirZ);
      store.flashSplat(-wrapAngle(from - v.yaw), teamColor(s.entry.team));
      store.setMe({ splats: r.state.target.hits });
    }
    if (r.result === 'out') {
      v.outBy = shooter;
      const won = recordPaintOut(this.match, shooter, victim, this.roster, this.rules);
      playPaintedOut(victim === this.me ? 0 : v.feet.distanceTo(this.player.feet));
      this.showScores();
      this.netHooks?.score();
      if (victim === this.me) store.setMe({ out: { by: s.entry.name, byTeam: s.entry.team, respawnIn: MATCH.respawnTime } });
      if (shooter === this.me) store.setMe({ paintOuts: this.match.stats[this.me].paintOuts });
      if (won) this.finish();
    }
    return r.result;
  }

  /**
   * Step 3b (guest): the host's word that paint from `shooter` counted on `victim` (`result` splat or out). The
   * same reactions as `splat` here (flinch, the edge splotch, sounds, the HUD); the paint state itself is set to
   * match at once and the next snapshot confirms it.
   */
  mirrorHit(victim: number, shooter: number, point: Vector3, dirX: number, dirZ: number, result: 'splat' | 'out'): void {
    const v = this.participants[victim];
    const s = this.participants[shooter];
    if (!v || !s || this.authority) return;
    const t = v.state.target;
    if (result === 'out') {
      t.status = 'out';
      t.respawnIn = MATCH.respawnTime;
      v.outBy = shooter;
      this.match.stats[shooter].paintOuts++;
      this.match.stats[victim].timesOut++;
    } else t.hits++;
    this.match.stats[shooter].splatsPlaced++;
    v.hitX = point.x - dirX * 10;
    v.hitZ = point.z - dirZ * 10;
    v.hitTime = this.match.elapsed;
    v.onSplat?.(point, shooter, result, dirX, dirZ);
    const store = useGameStore.getState();
    if (shooter === this.me) store.addHit();
    if (victim === this.me) {
      const from = yawToward(-dirX, -dirZ);
      store.flashSplat(-wrapAngle(from - v.yaw), teamColor(s.entry.team));
      store.setMe({ splats: t.hits });
    }
    if (result === 'out') {
      playPaintedOut(victim === this.me ? 0 : v.feet.distanceTo(this.player.feet));
      if (victim === this.me) store.setMe({ out: { by: s.entry.name, byTeam: s.entry.team, respawnIn: MATCH.respawnTime } });
      if (shooter === this.me) store.setMe({ paintOuts: this.match.stats[this.me].paintOuts });
    }
  }

  /** Writes the score and the splat feed to the store (the host's own match, or a guest's from the host's events). */
  showScores(): void {
    const store = useGameStore.getState();
    store.setScores({ ...this.match.scores });
    store.setFeed(this.match.feed.map((f) => this.feedLine(f.id, f.by, f.victim)));
  }

  /**
   * A skill's bubble shield of `t` s on participant `index`. Step 3b: a guest asks the host (whose snapshots then
   * carry it); everywhere else it is set here.
   */
  grantShield(index: number, t: number): void {
    const p = this.participants[index];
    if (!p) return;
    if (!this.authority) {
      this.askHost?.({ a: 'shield', t });
      return;
    }
    p.state.shield = Math.max(p.state.shield, t);
  }

  /** Whether a participant is knocked off balance right now. */
  stunned(index: number): boolean {
    const p = this.participants[index];
    return !!p && this.match.elapsed < p.stunUntil;
  }

  /**
   * A Ground Stomp from `by` at (x, z): every other-team player or bot in play within reach is pushed away and
   * knocked off balance for a moment (friendly fire is off, so team-mates are left alone). Anyone painted out or behind
   * a spawn shield is left alone too, and so is anyone `clear` says a wall hides. Returns how many it reached.
   */
  stomp(
    by: number,
    x: number,
    y: number,
    z: number,
    knockFn: (dx: number, dz: number, dy: number) => { vx: number; vz: number; vy: number; stun: number } | null,
    clear: (p: Participant) => boolean = () => true,
  ): number {
    if (!this.running) return 0;
    if (!this.authority) {
      // Step 3b: a guest's stomp happens on the host (who knocks people and tells everyone).
      this.askHost?.({ a: 'stomp', x, y, z });
      return 0;
    }
    let n = 0;
    const team = this.participants[by]?.entry.team;
    this.showSkill('stomp', by, x, y, z, 0.6);
    for (const p of this.participants) {
      if (p.entry.team === team || isOut(p.state) || isShielded(p.state)) continue;
      const k = knockFn(p.feet.x - x, p.feet.z - z, p.feet.y - y);
      if (!k || !clear(p)) continue;
      p.knock.x = k.vx;
      p.knock.y = k.vy;
      p.knock.z = k.vz;
      p.knock.pending = true;
      p.stunUntil = this.match.elapsed + k.stun;
      p.onKnock?.(k.vx, k.vz);
      n++;
    }
    return n;
  }

  private feedLine(id: number, by: number, victim: number): FeedLine {
    const b = this.roster[by];
    const v = this.roster[victim];
    return { id, by: b.name, byTeam: b.team, victim: v.name, victimTeam: v.team };
  }

  /** One physics step of match time: respawns, shields, the clock and the HUD. Only call while running. */
  step(dt: number): void {
    if (this.match.over) return;
    for (let i = 0; i < this.participants.length; i++) {
      const p = this.participants[i];
      if (!isOut(p.state) && p.state.shield <= 0) continue;
      if (tickParticipant(p.state, dt, p.rules)) {
        const others: { x: number; z: number }[] = [];
        for (const o of this.participants) if (o !== p && !isOut(o.state)) others.push(o.feet);
        const sp = pickSpawn(this.spawns[p.entry.team], others);
        p.feet.set(...sp.position);
        p.yaw = sp.yaw;
        p.epoch = (p.epoch + 1) & 0xff;
        p.respawnAt?.(sp);
        this.netHooks?.respawned(i, sp);
      }
    }
    const ended = tickMatch(this.match, dt);
    this.syncHud();
    if (ended) this.finish();
  }

  /** Writes the clock and the player's status to the store when what they show changes. */
  syncHud(): void {
    const store = useGameStore.getState();
    const clock = Math.ceil(this.match.timeLeft - 1e-9);
    if (clock !== this.shown.clock) {
      this.shown.clock = clock;
      store.setClock(clock);
    }
    const me = this.player.state;
    const outIn = isOut(me) ? Math.ceil(me.target.respawnIn - 1e-9) : -1;
    if (outIn !== this.shown.outIn) {
      const wasOut = this.shown.outIn >= 0;
      this.shown.outIn = outIn;
      if (outIn >= 0) {
        const by = this.roster[this.player.outBy] ?? this.roster[0];
        store.setMe({ out: { by: by.name, byTeam: by.team, respawnIn: outIn } });
      } else if (wasOut) store.setMe({ out: null, splats: 0 });
    }
    const shielded = isShielded(me);
    if (shielded !== this.shown.shielded) {
      this.shown.shielded = shielded;
      store.setMe({ shielded });
    }
  }

  private finish(): void {
    if (this.shown.ended) return;
    this.shown.ended = true;
    const m = this.match;
    const lines: AwardLine[] = awards(m).map((a) => {
      const who = a.winner >= 0 ? this.roster[a.winner] : null;
      return { title: a.title, detail: a.detail, name: who?.name ?? null, team: who?.team ?? null, value: a.value };
    });
    const s0 = m.stats[this.me] ?? { paintOuts: 0, timesOut: 0, splatsPlaced: 0 };
    const result: MatchResult = {
      winner: m.winner ?? 'tie',
      endReason: m.endReason ?? 'time',
      scores: { ...m.scores },
      awards: lines,
      mine: { paintOuts: s0.paintOuts, timesOut: s0.timesOut, splatsPlaced: s0.splatsPlaced },
    };
    useGameStore.getState().endMatch(result);
    this.netHooks?.finished(
      result,
      m.stats.map((x) => [x.paintOuts, x.timesOut, x.splatsPlaced]),
    );
    releaseCapture({ quiet: true });
  }
}
