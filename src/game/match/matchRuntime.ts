import { Vector3, type Object3D } from 'three';
import { releaseCapture } from '../../hooks/usePointerLock';
import { BOTS, CTF, FFA, HIDE, MATCH, TEAM_COLORS, type BotLevelId } from '../../config/constants';
import { matchRunning, modeRules, useGameStore, type AwardLine, type BoardRow, type FeedLine, type FlagChip, type MatchMode, type RankLine } from '../../state/gameStore';
import { buildFfaGoals, buildTeamGoals, type TeamGoals } from '../bots/botGoals';
import { yawToward, wrapAngle } from '../bots/botBrain';
import { buildNavGrid, nearestNode, type NavGrid } from '../bots/navGrid';
import { hideSpotFinder } from '../bots/hideSpots';
import { castMember, type CastMember } from '../audio/cast';
import { playFlag, playReaction } from '../audio/gameSounds';
import { RagdollBudget } from '../characters/ragdollState';
import type { GameMap, SpawnPoint } from '../world/mapTypes';
import type { Special } from '../characters/CharacterRig';
import type { MatchResult } from '../../state/gameStore';
import { addSkillShow, awards, createMatch, endByHost, ffaAwards, ffaRanking, recordHit, recordPaintOut, recordSplat, tickMatch, type FeedEntry, type MatchRules, type MatchState } from './matchState';
import { carriedBy, createFlags, dropFlag, flagAwards, flagEventToMatch, stepFlags, type FlagEventKind, type FlagLander, type FlagListener, type FlagMatchState, type FlagPerson, type FlagRules } from './flagState';
import { createHide, giveAway, hiddenFor, hiddenLeft, hideAwards, isHeld, markFound, maySplat, mirrorHide, seekerCount, seekerMask, stepCloseCalls, stepHide, stepNoises, type HidePhase, type HideState } from './hideState';
import { playFound, playHideNoise, playSeekStart } from './hideSounds';
import { defaultSettings, type RoundSettings } from './roundSettings';
import { freshHideout, inHideout, stepHideout, type HideoutState } from './flagHideout';
import { flagDropSpot, flagSpots } from '../world/flagPlacement';
import { ffaSpots, ffaStartSeed, ffaStartSpots } from '../world/ffaSpawns';
import { flagGoal, flagPointer, type FlagGoalKind } from './flagPointer';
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
import { buildFfaRoster, buildHideRoster, buildRoster, hideTeam, otherTeam, paintColorOf, pickSpawn, rivalSides, sideOf, TEAM_NAMES, TEAMS, teamSpawns, type RosterEntry, type Side, type TeamId } from './teams';

/** The pointer's words for the other team's flag (built once). */
const FLAG_LABEL: Record<TeamId, string> = { pink: `${TEAM_NAMES.pink} flag`, teal: `${TEAM_NAMES.teal} flag` };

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
  /**
   * Its drawn body's root (feet at its origin, facing its +z), set by whoever draws it (the Player, Bots, a guest's
   * Puppets) and null while not drawn. Capture the Flag hangs a carried flag on it, so the flag moves with the body
   * as drawn (and hides with it in first person).
   */
  body: Object3D | null;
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
  /** `flagStats`: Capture the Flag only, per participant: grabs, captures, returns. */
  finished(result: MatchResult, stats: [number, number, number][], flagStats?: [number, number, number][], hideStats?: [number, number][]): void;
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
  readonly rules: MatchRules;
  /** The game mode: Team Splat, or Capture the Flag (`flags` set). */
  readonly mode: MatchMode;
  /**
   * Capture the Flag state (null in Team Splat): both flags, captures and everyone's flag numbers. Stepped here on
   * the device that decides (one device, the host); a Step 3b guest's copy is for drawing and is not stepped.
   */
  readonly flags: FlagMatchState | null;
  readonly flagRules: FlagRules = {
    grabRadius: CTF.grabRadius,
    captureRadius: CTF.captureRadius,
    reachHeight: CTF.reachHeight,
    returnTime: CTF.returnTime,
    capturesToWin: CTF.capturesToWin,
    jumpDrop: CTF.jumpDrop,
  };
  /** Told about every flag event (grab, capture, return, home, drop) after the match has handled it (net seam). */
  flagListener: FlagListener | null = null;
  private readonly flagPeople: FlagPerson[];
  /** Hide-and-Seek state (null in other modes): stepped where the match decides, mirrored from snapshots on a guest. */
  readonly hide: HideState | null;
  /** Hide-and-Seek: a hider made a noise (the seeker bots listen), and the pings showing (HideWorld.tsx draws them). */
  onHideNoise: ((place: number, x: number, y: number, z: number) => void) | null = null;
  readonly pings: { x: number; y: number; z: number; at: number }[] = [];
  readonly match: MatchState;
  readonly spawns: Record<TeamId, SpawnPoint[]>;
  /** Free-for-All: the spawn spots everyone comes back at (the map's own or derived; empty in team modes). */
  readonly ffaSpawns: SpawnPoint[];
  /** Each place's side (`sideOf`: their team, or in Free-for-All their own) and paint colour (`paintColorOf`). */
  readonly sides: Side[];
  readonly colors: string[];
  /** Everyone's voice and size, for their sounds (audio/cast.ts). */
  readonly cast: CastMember[];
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
    opts: { teamSize: number; ffaSize?: number; level: BotLevelId; playerHits: number; ragdollCap?: number; roster?: RosterEntry[]; me?: number; authority?: boolean; mode?: MatchMode; round?: number; settings?: RoundSettings; seekers?: readonly number[] },
    rand: () => number = Math.random,
  ) {
    this.mode = opts.mode ?? 'splat';
    const settings = opts.settings ?? defaultSettings(this.mode);
    const mr = modeRules(this.mode, settings);
    const hiding = this.mode === 'hide';
    this.flagRules.capturesToWin = mr.scoreToWin;
    this.rules = { scoreToWin: mr.scoreToWin, duration: hiding ? settings.hide : mr.duration, feedSize: MATCH.feedSize, paintOutsScore: mr.paintOutsScore, perPlace: mr.perPlace };
    this.ragdolls = new RagdollBudget(opts.ragdollCap);
    this.me = opts.me ?? 0;
    this.spectator = this.me < 0;
    this.authority = opts.authority ?? true;
    const line = { level: opts.level, playerHits: opts.playerHits, botHits: MATCH.hitsToOut };
    this.roster =
      opts.roster ??
      (hiding
        ? buildHideRoster(opts.ffaSize ?? FFA.defaultSize, opts.seekers ?? [0], line, rand)
        : this.mode === 'ffa'
          ? buildFfaRoster(opts.ffaSize ?? FFA.defaultSize, line, rand)
          : buildRoster(opts.teamSize, line, rand));
    this.cast = this.roster.map((e) => castMember(e.isPlayer && !e.character ? { ...e, character: useGameStore.getState().characterId } : e));
    this.sides = this.roster.map((e) => sideOf(this.mode, e));
    this.colors = this.roster.map((e) => paintColorOf(this.mode, e));
    this.spawns = { pink: teamSpawns(map, 'pink'), teal: teamSpawns(map, 'teal') };
    const nav = navGridFor(map);
    this.nav = nav.grid;
    this.navMs = nav.ms;
    const pos = (team: TeamId) => this.spawns[team].map((s) => s.position);
    const goalOpts = { lanes: BOTS.lanes, spawnKeepOut: BOTS.spawnKeepOut };
    // Free-for-All spots (given or derived); should a map ever yield none, its plain spawn points (every map has some).
    // Hide-and-Seek starts its hiders on them too, away from where the seekers wait (their base).
    const spread = this.mode === 'ffa' || hiding;
    let ffa = spread ? ffaSpots(map, this.nav) : [];
    if (hiding) {
      const apart = ffa.filter((s) => this.spawns.pink.every((b) => Math.hypot(b.position[0] - s.position[0], b.position[2] - s.position[2]) >= HIDE.startApart));
      if (apart.length >= 3) ffa = apart;
    }
    this.ffaSpawns = spread && !ffa.length ? map.spawnPoints : ffa;
    if (spread) {
      // No teams: every bot roams the same points spread over the whole map (botGoals.ts).
      const roam = buildFfaGoals(this.nav, this.ffaSpawns.map((s) => s.position), { count: hiding ? HIDE.roamPoints : FFA.roamPoints, lanes: FFA.lanes, keepOut: FFA.spawnKeepOut });
      this.goals = { pink: roam, teal: roam };
    } else
      this.goals = {
        pink: buildTeamGoals(this.nav, map.size, pos('pink'), pos('teal'), goalOpts),
        teal: buildTeamGoals(this.nav, map.size, pos('teal'), pos('pink'), goalOpts),
      };
    const starts = spread ? ffaStartSpots(this.ffaSpawns, this.roster.length, ffaStartSeed(this.roster.map((e) => e.name), opts.round ?? 0)) : [];
    let waiting = 0;
    this.ffaStart = hiding ? this.roster.map((e, i) => (e.team === 'pink' ? this.spawns.pink[waiting++ % this.spawns.pink.length] : starts[i])) : starts;
    this.hide = hiding
      ? createHide(
          this.roster.length,
          this.roster.flatMap((e) => (e.team === 'pink' ? [e.index] : [])),
          { hideTime: settings.hide, seekTime: settings.time },
        )
      : null;
    this.match = createMatch(this.roster.length, this.rules);
    if (this.hide) this.match.scores.teal = hiddenLeft(this.hide);
    this.shots = this.roster.map(() => 0);
    this.lastShot = new Float64Array(this.roster.length).fill(-Infinity);
    this.hideouts = this.roster.map(freshHideout);
    const slot = { pink: 0, teal: 0 };
    this.participants = this.roster.map((entry, i) => {
      // Hide-and-Seek: one splat and you are found, then a short moment before playing on.
      const rules: ParticipantRules = { hitsToOut: hiding ? 1 : entry.hitsToOut, respawnTime: hiding ? HIDE.foundTime : MATCH.respawnTime, shieldTime: MATCH.shieldTime };
      const list = this.spawns[entry.team];
      const sp = this.ffaStart[i] ?? list[slot[entry.team]++ % list.length];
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
        body: null,
      };
    });
    // Captures are counted straight into the match's scores (one count; Capture the Flag never scores paint-outs).
    this.flags = this.mode === 'flag' ? createFlags(flagSpots(map, this.nav), this.roster.length, this.match.scores) : null;
    this.feetOf = this.participants.map((p) => p.feet);
    this.flagPeople = this.participants.map((p) => ({ team: p.entry.team, x: p.feet.x, y: p.feet.y, z: p.feet.z, inPlay: true }));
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
      body: null,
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

  /** Free-for-All: where each place starts (spread over the spots, ffaStartSpots); empty in team modes. */
  private readonly ffaStart: SpawnPoint[];

  /** The spawn point a participant starts the match at (spread over the team's spawns, or the Free-for-All spots). */
  startSpawn(index: number): SpawnPoint {
    if (this.ffaStart[index]) return this.ffaStart[index];
    if (!this.roster[index]) return this.spawns.pink[0];
    const team = this.roster[index].team;
    const nth = this.roster.filter((r) => r.team === team).findIndex((r) => r.index === index);
    const list = this.spawns[team];
    return list[nth % list.length];
  }

  /**
   * Where participant `index` goes when put back without being painted out (stuck and rescued, fell out of the map):
   * in Free-for-All the spot farthest from everyone else in play (not its fixed start spot, which may be crowded by
   * now); in team modes its start spawn, as before.
   */
  rescueSpawn(index: number): SpawnPoint {
    if (this.hide?.seeker[index]) return pickSpawn(this.spawns.pink, this.othersInPlay(index));
    if (this.hide) return pickSpawn(this.ffaSpawns, this.othersInPlay(index), Infinity);
    if (this.mode !== 'ffa' || !this.ffaSpawns.length) return this.startSpawn(index);
    return pickSpawn(this.ffaSpawns, this.othersInPlay(index), Infinity);
  }

  /** Feet of everyone but `index` who is in play (for picking a spawn away from them). */
  private othersInPlay(index: number): { x: number; z: number }[] {
    const others: { x: number; z: number }[] = [];
    for (const o of this.participants) if (o.entry.index !== index && !isOut(o.state)) others.push(o.feet);
    return others;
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

  /**
   * Test hooks only: paint-bots stand still and hold their fire (Bots.tsx), so the multiplayer smoke's Capture the
   * Flag checks are not undone by a bot grabbing or capturing meanwhile. Only `setTestBotsHeld` sets it (behind
   * `?testhooks`); a production build never sets or reads it.
   */
  botsHeld = false;

  /** See `botsHeld`: called only from the `?testhooks` hooks. */
  setTestBotsHeld(on: boolean): void {
    if (__SPLAT_TESTHOOKS__) this.botsHeld = on;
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

  /**
   * Whether participants `a` and `b` are against each other (`rivals` in teams.ts: the other team, or in Free-for-All
   * anyone else). Never yourself, never someone outside the roster.
   */
  rivals(a: number, b: number): boolean {
    // The sides worked out once at the start (no strings made per call: this runs in the paint filter and bot loops).
    const sa = this.sides[a];
    const sb = this.sides[b];
    return a !== b && sa !== undefined && sb !== undefined && rivalSides(sa, sb);
  }

  /** Participant `index`'s paint colour (their team's, or in Free-for-All their own); Pink for anyone unknown. */
  paintColor(index: number): string {
    return this.colors[index] ?? TEAM_COLORS.pink;
  }

  /** Whether paint from `shooter` should pass straight through participant `victim` (own body, not a rival, painted out). */
  passesThrough(shooter: number, victim: number): boolean {
    const v = this.participants[victim];
    if (!v || !this.rivals(shooter, victim)) return true;
    return isOut(v.state);
  }

  /** Someone fired: their spawn shield drops at once. */
  fired(index: number): void {
    const p = this.participants[index];
    if (!p) return;
    p.state = dropShield(p.state);
    this.shots[index]++;
    this.sawShot(index);
  }

  /** Match time of everyone's latest shot, as this device knows it (a shot gives away someone hidden in a ball pit). */
  private readonly lastShot: Float64Array;
  /** A shot by `index` seen here (a guest hears of the others' from the host's paint). */
  sawShot(index: number): void {
    if (index >= 0 && index < this.lastShot.length) this.lastShot[index] = this.match.elapsed;
  }
  /** Seconds since `index` last fired. */
  sinceShot(index: number): number {
    return this.match.elapsed - (this.lastShot[index] ?? -Infinity);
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
    // Hide-and-Seek: only a seeker's paint counts, and only once the seeking is on.
    if (this.hide && !maySplat(this.hide, shooter)) return 'ignored';
    const r = splatParticipant(v.state, this.sides[shooter], this.sides[victim], v.rules);
    v.state = r.state;
    if (r.result === 'shielded') this.netHooks?.hit(victim, shooter, point, dirX, dirZ, 'shielded');
    if (r.result !== 'splat' && r.result !== 'out') return r.result;
    recordSplat(this.match, shooter);
    recordHit(this.match, shooter);
    v.hitX = point.x - dirX * 10;
    v.hitZ = point.z - dirZ * 10;
    v.hitTime = this.match.elapsed;
    v.onSplat?.(point, shooter, r.result, dirX, dirZ);
    this.react(victim, r.result, point);
    this.netHooks?.hit(victim, shooter, point, dirX, dirZ, r.result);
    const store = useGameStore.getState();
    if (shooter === this.me) store.addHit();
    if (victim === this.me) {
      // Edge splotch: where the paint came from, relative to where the player looks (positive = right).
      const from = yawToward(-dirX, -dirZ);
      store.flashSplat(-wrapAngle(from - v.yaw), this.paintColor(shooter));
      store.setMe({ splats: r.state.target.hits });
    }
    if (r.result === 'out') {
      v.outBy = shooter;
      // Capture the Flag: a carrier painted out drops the flag at their feet (before the score line).
      this.dropCarried(victim, shooter);
      const won = recordPaintOut(this.match, shooter, victim, this.roster, this.rules);
      this.found(victim, shooter);
      this.showScores();
      this.netHooks?.score();
      if (victim === this.me) store.setMe({ out: { by: s.entry.name, byTeam: s.entry.team, byColor: this.paintColor(shooter), respawnIn: v.rules.respawnTime } });
      if (shooter === this.me) store.setMe({ paintOuts: this.match.stats[this.me].paintOuts });
      if (won) this.finish();
    }
    return r.result;
  }

  /** Hide-and-Seek: a seeker painted a hider out, who is found and seeks too from now on. */
  private found(victim: number, by: number): void {
    if (!this.hide || !markFound(this.hide, victim, by)) return;
    this.rolesChanged();
    playFound(this.cast[victim], victim === this.me ? null : this.participants[victim].feet);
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
      t.respawnIn = v.rules.respawnTime;
      v.outBy = shooter;
      this.match.stats[shooter].paintOuts++;
      this.match.stats[victim].timesOut++;
      this.found(victim, shooter);
    } else t.hits++;
    this.match.stats[shooter].splatsPlaced++;
    v.hitX = point.x - dirX * 10;
    v.hitZ = point.z - dirZ * 10;
    v.hitTime = this.match.elapsed;
    v.onSplat?.(point, shooter, result, dirX, dirZ);
    this.react(victim, result, point);
    const store = useGameStore.getState();
    if (shooter === this.me) store.addHit();
    if (victim === this.me) {
      const from = yawToward(-dirX, -dirZ);
      store.flashSplat(-wrapAngle(from - v.yaw), this.paintColor(shooter));
      store.setMe({ splats: t.hits });
    }
    if (result === 'out') {
      if (victim === this.me) store.setMe({ out: { by: s.entry.name, byTeam: s.entry.team, byColor: this.paintColor(shooter), respawnIn: v.rules.respawnTime } });
      if (shooter === this.me) store.setMe({ paintOuts: this.match.stats[this.me].paintOuts });
    }
  }

  /** Whoever was hit makes a noise about it (every device hears it from there). */
  private react(victim: number, result: 'splat' | 'out', at: Vector3): void {
    playReaction(victim, this.cast[victim], result === 'out' ? 'out' : 'hit', victim === this.me ? null : at);
  }

  /** Writes the score and the splat feed to the store (the host's own match, or a guest's from the host's events). */
  showScores(): void {
    const store = useGameStore.getState();
    store.setScores({ ...this.match.scores });
    store.setFeed(this.match.feed.map((f) => this.feedLine(f)));
    if (this.mode === 'ffa') store.setBoard(this.board(), this.me);
  }

  /** Free-for-All: everyone's points, best first, as the leaderboard shows them. */
  board(): BoardRow[] {
    // Points, then the lower index: the same order on every device (a guest has no splat or times-out numbers).
    return this.rows([]);
  }

  /** Free-for-All: the full ranking for the results screen (ties broken by the host's numbers, `ffaRanking`). */
  ranking(): RankLine[] {
    const m = this.match;
    return this.rows(m.stats).map((r) => ({ ...r, paintOuts: m.stats[r.index]?.paintOuts ?? 0, timesOut: m.stats[r.index]?.timesOut ?? 0 }));
  }

  private rows(stats: MatchState['stats']): BoardRow[] {
    return ffaRanking(this.match.points, stats).map(({ index, place }) => ({
      index,
      place,
      name: this.roster[index]?.name ?? '?',
      color: this.paintColor(index),
      points: this.match.points[index] ?? 0,
    }));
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
   * A Ground Stomp from `by` at (x, z): every rival (`rivals`) in play within reach is pushed away and knocked off
   * balance for a moment (friendly fire is off, so team-mates are left alone). Anyone painted out or behind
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
    this.showSkill('stomp', by, x, y, z, 0.6);
    for (const p of this.participants) {
      if (!this.rivals(by, p.entry.index) || isOut(p.state) || isShielded(p.state) || this.held(p.entry.index)) continue;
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

  private feedLine(f: Pick<FeedEntry, 'id' | 'by' | 'victim' | 'kind' | 'flag'>): FeedLine {
    const b = this.roster[f.by];
    const v = this.roster[f.victim];
    if (f.kind) {
      const flag = f.flag ?? 'pink';
      return { id: f.id, by: b?.name ?? '', byTeam: b?.team ?? flag, byColor: b ? this.paintColor(f.by) : TEAM_COLORS[flag], victim: '', victimTeam: flag, victimColor: TEAM_COLORS[flag], kind: f.kind, flag };
    }
    return {
      id: f.id,
      by: b?.name ?? '?',
      byTeam: b?.team ?? 'pink',
      byColor: this.paintColor(f.by),
      victim: v?.name ?? '?',
      victimTeam: v?.team ?? 'teal',
      // Hide-and-Seek: whoever was found shows as the hider they were.
      victimColor: v && !this.hide ? this.paintColor(f.victim) : TEAM_COLORS.teal,
    };
  }

  // ------------------------------------------------------------------------------------------
  // Hide-and-Seek
  // ------------------------------------------------------------------------------------------

  /** Whether participant `index` waits with their eyes covered (a seeker while the others hide): no moving, no looking. */
  held(index: number): boolean {
    return !!this.hide && isHeld(this.hide, index);
  }

  /** Whether participant `index` may fire paint (Hide-and-Seek: only seekers, once the seeking is on). */
  mayFire(index: number): boolean {
    return !this.hide || maySplat(this.hide, index);
  }

  /** Whether participant `index` is hiding right now. */
  hidden(index: number): boolean {
    return this.hide?.seeker[index] === false;
  }

  /** Whether this device draws `index`'s name (a hider's would give them away). */
  showsTag(index: number): boolean {
    return !this.hidden(index);
  }

  /** Whether this device draws `index` at all: a screen that only watches never shows who is still hidden. */
  showsBody(index: number): boolean {
    return !this.spectator || !this.hidden(index);
  }

  private roleSerial = 0;

  /** Sides, colours and the count follow the roles; the HUD and the drawn bodies hear of it. */
  private rolesChanged(): void {
    const h = this.hide!;
    this.roster.forEach((e, i) => {
      e.team = hideTeam(h.seeker[i]);
      this.sides[i] = sideOf(this.mode, e);
      this.colors[i] = paintColorOf(this.mode, e);
    });
    this.match.scores.teal = hiddenLeft(h);
    this.match.scores.pink = h.starter.length - h.starter.filter(Boolean).length - hiddenLeft(h);
    this.roleSerial++;
    const store = useGameStore.getState();
    if (this.me >= 0 && store.myPaint !== this.paintColor(this.me)) store.setMyPaint(this.paintColor(this.me));
    this.syncHideHud();
  }

  /** Writes the Hide-and-Seek HUD to the store. */
  syncHideHud(): void {
    const h = this.hide;
    if (!h) return;
    useGameStore.getState().setHide({ phase: h.phase, role: this.spectator ? 'watcher' : h.seeker[this.me] ? 'seeker' : 'hider', hidden: hiddenLeft(h), seekers: seekerCount(h), serial: this.roleSerial, mask: seekerMask(h), heard: this.heardBelow() });
  }

  /** Guest: the phase, the roles and the clock from a snapshot. */
  mirrorHide(phase: HidePhase, mask: number): void {
    const h = this.hide;
    if (!h) return;
    const before = h.phase;
    const was = seekerMask(h);
    if (mirrorHide(h, phase, mask, this.match.timeLeft)) this.rolesChanged();
    // Someone found (or given away by the tunnels) whose paint this page hasn't heard of yet, or never will. (A page that
    // joins in the middle starts in the hiding phase: those were found before it came.)
    if (before === 'seek') for (let i = 0; i < h.seeker.length; i++) if (h.seeker[i] && !(was & (1 << i))) playFound(this.cast[i], i === this.me ? null : this.participants[i].feet);
    if (before === 'hide' && h.phase === 'seek' && h.sought < 3) playSeekStart();
    this.hideNoises();
  }

  /** The hiders' noises, on every device by itself (hideState.ts): the sound, the late ping, and the seeker bots' ears. */
  private hideNoises(): void {
    const h = this.hide!;
    const given = stepNoises(h, this.isBelow, (i, ping) => {
      const f = this.participants[i].feet;
      // Down in a tunnel it is heard, and drawn, through the ground.
      const y = this.isBelow(i) ? 0 : f.y;
      playHideNoise(this.cast[i], i === this.me ? null : { x: f.x, y, z: f.z });
      if (ping) {
        if (this.pings.length >= 8) this.pings.shift();
        this.pings.push({ x: f.x, y, z: f.z, at: this.match.elapsed });
      }
      this.onHideNoise?.(i, f.x, y, f.z);
    });
    if (this.heardBelow() !== !!useGameStore.getState().hide?.heard) this.syncHideHud();
    if (!given || !this.authority) return;
    for (let i = 0; i < this.participants.length; i++) if (given & (1 << i) && giveAway(h, i)) {
      this.rolesChanged();
      playFound(this.cast[i], i === this.me ? null : this.participants[i].feet);
    }
  }
  /** Whether this device's hider has been down in the tunnels for so long that they had better come up. */
  private heardBelow(): boolean {
    return this.hidden(this.me) && this.hide!.below[this.me] >= HIDE.belowTime - HIDE.belowWarn;
  }
  private readonly isBelow = (i: number): boolean => !!this.map.underground && this.participants[i].feet.y < this.map.underground.below;

  /**
   * The seeking begins: other devices' seekers start exactly where they waited, whatever their pages said meanwhile (a new
   * spawn epoch, so none of their earlier poses count; Bots.tsx kept them there).
   */
  private reseatSeekers(): void {
    for (const p of this.participants) {
      const i = p.entry.index;
      if (!p.entry.isPlayer || i === this.me || !this.hide!.seeker[i]) continue;
      p.epoch = (p.epoch + 1) & 0xff;
      this.netHooks?.respawned(i, { id: 'seek', position: [p.feet.x, p.feet.y, p.feet.z], yaw: p.yaw });
    }
  }

  private stepHideRules(dt: number): void {
    const h = this.hide!;
    const m = this.match;
    const what = stepHide(h, m, dt);
    if (what === 'seek') {
      this.reseatSeekers();
      playSeekStart();
      this.syncHideHud();
    } else if (what) {
      m.over = true;
      m.winner = what === 'found' ? 'pink' : 'teal';
      m.endReason = what === 'found' ? 'score' : 'time';
      this.syncHud();
      this.finish();
      return;
    }
    // Bots pick their spots from the map's nooks, worked out a little each step.
    hideSpotFinder(this.nav).step();
    this.hideNoises();
    stepCloseCalls(h, this.feetOf, (i) => !isOut(this.participants[i].state));
    this.syncHud();
  }
  private readonly feetOf: Vector3[];

  /** Where someone just found plays on: right there when a grown-up-sized body fits, else from the seekers' start. */
  private foundSpawn(p: Participant): SpawnPoint {
    const n = nearestNode(this.nav, p.feet.x, p.feet.y, p.feet.z, HIDE.foundRing);
    if (n >= 0 && Math.abs(this.nav.y[n] - p.feet.y) <= HIDE.foundRise) return { id: 'found', position: [this.nav.x[n], this.nav.y[n], this.nav.z[n]], yaw: p.yaw };
    return pickSpawn(this.spawns.pink, this.othersInPlay(p.entry.index));
  }

  // ------------------------------------------------------------------------------------------
  // Capture the Flag
  // ------------------------------------------------------------------------------------------

  /** The team whose flag participant `index` carries, or null (always null in Team Splat). */
  carrying(index: number): TeamId | null {
    return this.flags ? carriedBy(this.flags, index) : null;
  }

  /** Share of their walking speed participant `index` moves at: `CTF.carrierSpeedScale` while carrying a flag, else 1. */
  carrierScale(index: number): number {
    return this.carrying(index) ? CTF.carrierSpeedScale : 1;
  }

  /**
   * Participant `index` carrying a flag drops it at their feet, moved onto the nav grid (flagPlacement.ts; with no
   * walkable spot near it goes home, told as 'drop' then 'home'). `by`: who painted them out (-1: nobody, e.g. they
   * left or were moved). They can't pick it straight up again (flagState.ts). Only where the match decides. Returns
   * whether a flag dropped.
   */
  dropCarried(index: number, by = -1): boolean {
    const f = this.flags;
    const p = this.participants[index];
    if (!f || !p || !this.authority) return false;
    if (!dropFlag(f, index, p.feet.x, p.feet.y, p.feet.z, by, this.flagRules, this.onFlag, this.landFlag)) return false;
    this.syncFlagHud();
    return true;
  }

  /** Where a dropped flag lands: on the nav grid near the spot (flagPlacement.ts), or nowhere (it goes home). */
  private readonly landFlag: FlagLander = (x, y, z, out) => {
    const at = flagDropSpot(this.nav, x, y, z, this.map);
    if (!at) return false;
    out[0] = at[0];
    out[1] = at[1];
    out[2] = at[2];
    return true;
  };

  /**
   * Someone left their place (a guest's page went away, or a paint-bot took over a person's place), or was put
   * somewhere else without being painted out (a fall out of the map, a stuck bot moved): a flag they carry drops
   * where they were, and they can't grab it straight back. `step` also catches any such jump (`CTF.jumpDrop`).
   */
  leftPlace(index: number): void {
    this.dropCarried(index, -1);
  }

  /** A flag event, as the rules tell it: feed lines, captures (and the win), the HUD, then the listener. */
  private readonly onFlag: FlagListener = (kind: FlagEventKind, team: TeamId, by: number) => {
    if (flagEventToMatch(this.match, kind, team, by, this.rules)) this.flagWon = true;
    if (kind !== 'drop') {
      this.showScores();
      this.netHooks?.score();
    }
    playFlag(kind);
    this.flagListener?.(kind, team, by);
  };
  private flagWon = false;

  /** How long each carrier has been out of the bots' reach (flagHideout.ts). */
  private readonly hideouts: HideoutState[];
  private readonly myHideout = freshHideout();
  /** This device's own player, for the warning only: whether their flag is about to slip away (true on one step). */
  hideoutWarning(dt: number): boolean {
    if (!this.flags || !this.running || this.spectator) return false;
    const f = this.player.feet;
    return stepHideout(this.myHideout, this.carrying(this.me) !== null, inHideout(this.map, f.x, f.y, f.z), dt) === 'warn';
  }

  /** One step of the flag rules from everyone's feet (in play: not painted out and not away). */
  private stepFlagRules(dt: number): void {
    const f = this.flags;
    if (!f) return;
    for (let i = 0; i < this.participants.length; i++) {
      const p = this.participants[i];
      const q = this.flagPeople[i];
      q.x = p.feet.x;
      q.y = p.feet.y;
      q.z = p.feet.z;
      q.inPlay = !isOut(p.state) && !p.look.away;
      // An away carrier (or one painted out some other way) drops the flag on the nav grid.
      if (!q.inPlay && f.flags[otherTeam(p.entry.team)].carrier === i) this.dropCarried(i, -1);
      if (stepHideout(this.hideouts[i], q.inPlay && carriedBy(f, i) !== null, inHideout(this.map, q.x, q.y, q.z), dt) === 'drop') this.dropCarried(i, -1);
    }
    stepFlags(f, this.flagPeople, dt, this.flagRules, this.onFlag, this.landFlag);
    if (this.flagWon) {
      this.flagWon = false;
      if (this.match.over) this.finish();
    }
  }

  /** Flag values last written to the store, compared field by field (no strings or objects built per step). */
  private readonly flagShown = {
    valid: false,
    team: 'pink' as TeamId,
    carrying: false,
    ownHome: true,
    status: { pink: 'home', teal: 'home' } as Record<TeamId, FlagChip['status']>,
    carrier: { pink: -1, teal: -1 } as Record<TeamId, number>,
    returnIn: { pink: 0, teal: 0 } as Record<TeamId, number>,
  };
  private readonly goal = { x: 0, z: 0, kind: 'enemy' as FlagGoalKind };

  /**
   * Capture the Flag HUD: the flag chips and the carrier banner (store, only when a shown value changes; `force`
   * writes them anyway, e.g. when the HUD was just reset) and the edge pointer (each step). Runs on every device:
   * the match director's step where the match decides, NetGuest's step on a guest.
   */
  syncFlagHud(force = false): void {
    const f = this.flags;
    if (!f) return;
    const me = this.player;
    const team = me.entry.team;
    const carrying = carriedBy(f, this.me) !== null;
    const ownHome = f.flags[team].status === 'home';
    const shown = this.flagShown;
    let changed = force || !shown.valid || shown.team !== team || shown.carrying !== carrying || shown.ownHome !== ownHome;
    for (const t of TEAMS) {
      const x = f.flags[t];
      const carrier = x.status === 'carried' ? x.carrier : -1;
      const returnIn = x.status === 'dropped' ? Math.ceil(x.returnIn - 1e-9) : 0;
      if (shown.status[t] !== x.status || shown.carrier[t] !== carrier || shown.returnIn[t] !== returnIn) changed = true;
      shown.status[t] = x.status;
      shown.carrier[t] = carrier;
      shown.returnIn[t] = returnIn;
    }
    if (changed) {
      shown.valid = true;
      shown.team = team;
      shown.carrying = carrying;
      shown.ownHome = ownHome;
      const chip = (t: TeamId): FlagChip => ({ status: shown.status[t], by: shown.carrier[t] >= 0 ? (this.roster[shown.carrier[t]]?.name ?? null) : null, returnIn: shown.returnIn[t] });
      useGameStore.getState().setFlags({ pink: chip('pink'), teal: chip('teal'), team, carrying, ownHome });
    }
    // The pointer (flagPointer.ts): their own dropped flag, home while carrying, otherwise the other team's flag.
    const g = this.goal;
    flagGoal(f.flags, team, carrying, g);
    const dx = g.x - me.feet.x;
    const dz = g.z - me.feet.z;
    flagPointer.show = !this.spectator && !isOut(me.state) && !this.match.over;
    flagPointer.dist = Math.hypot(dx, dz);
    flagPointer.angle = -wrapAngle(yawToward(dx, dz) - me.yaw);
    if (g.kind === 'own') {
      flagPointer.label = 'Your flag';
      flagPointer.color = TEAM_COLORS[team];
    } else if (g.kind === 'home') {
      flagPointer.label = 'Home';
      flagPointer.color = TEAM_COLORS[team];
    } else {
      const other = otherTeam(team);
      flagPointer.label = FLAG_LABEL[other];
      flagPointer.color = TEAM_COLORS[other];
    }
  }

  /** One physics step of match time: respawns, shields, the clock and the HUD. Only call while running. */
  step(dt: number): void {
    if (this.match.over) return;
    for (let i = 0; i < this.participants.length; i++) {
      const p = this.participants[i];
      if (!isOut(p.state) && p.state.shield <= 0) continue;
      if (tickParticipant(p.state, dt, p.rules)) {
        const others = this.othersInPlay(i);
        // Free-for-All: the spot farthest from everyone in play; team modes: the team's spawns, in order past 6 m.
        const sp = this.hide ? this.foundSpawn(p) : this.mode === 'ffa' ? pickSpawn(this.ffaSpawns, others, Infinity) : pickSpawn(this.spawns[p.entry.team], others);
        p.feet.set(...sp.position);
        p.yaw = sp.yaw;
        p.epoch = (p.epoch + 1) & 0xff;
        p.respawnAt?.(sp);
        this.netHooks?.respawned(i, sp);
      }
    }
    if (this.hide) {
      this.stepHideRules(dt);
      return;
    }
    if (this.flags) {
      this.stepFlagRules(dt);
      if (this.match.over) return;
    }
    const ended = tickMatch(this.match, dt);
    this.syncHud();
    this.syncFlagHud();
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
        store.setMe({ out: { by: by.name, byTeam: by.team, byColor: this.paintColor(by.index), respawnIn: outIn } });
      } else if (wasOut) store.setMe({ out: null, splats: 0 });
    }
    const shielded = isShielded(me);
    if (shielded !== this.shown.shielded) {
      this.shown.shielded = shielded;
      store.setMe({ shielded });
    }
  }

  /** Ends the round now (the host's "End round"): whoever leads wins; in Hide-and-Seek whoever is still hidden. */
  endNow(): void {
    const m = this.match;
    if (!this.authority || m.over) return;
    endByHost(m);
    if (this.hide) m.winner = hiddenLeft(this.hide) ? 'teal' : 'pink';
    this.syncHud();
    this.finish();
  }

  private finish(): void {
    if (this.shown.ended) return;
    this.shown.ended = true;
    const m = this.match;
    const list = this.hide ? hideAwards(this.hide) : this.flags ? flagAwards(m, this.flags) : this.mode === 'ffa' ? ffaAwards(m) : awards(m);
    const lines: AwardLine[] = list.map((a) => {
      const who = a.winner >= 0 ? this.roster[a.winner] : null;
      return { title: a.title, detail: a.detail, name: who?.name ?? null, team: who?.team ?? null, color: who ? this.paintColor(a.winner) : null, value: a.value };
    });
    const s0 = m.stats[this.me] ?? { paintOuts: 0, timesOut: 0, splatsPlaced: 0 };
    const result: MatchResult = {
      winner: m.winner ?? 'tie',
      endReason: m.endReason ?? 'time',
      scores: { ...m.scores },
      awards: lines,
      mine: { paintOuts: s0.paintOuts, timesOut: s0.timesOut, splatsPlaced: s0.splatsPlaced },
    };
    if (this.flags) {
      const f0 = this.flags.stats[this.me] ?? { grabs: 0, captures: 0, returns: 0 };
      result.mode = 'flag';
      result.flagMine = { grabs: f0.grabs, captures: f0.captures, returns: f0.returns };
      flagPointer.show = false;
    }
    if (this.mode === 'ffa') {
      result.mode = 'ffa';
      result.ranking = this.ranking();
      result.myIndex = this.me;
    }
    const h = this.hide;
    if (h) {
      result.mode = 'hide';
      result.stillHidden = this.roster.filter((e) => !h.seeker[e.index]).map((e) => e.name);
      if (this.me >= 0) result.hideMine = { finds: h.finds[this.me], hiddenFor: h.starter[this.me] ? -1 : Math.round(hiddenFor(h, this.me)) };
    }
    useGameStore.getState().endMatch(result);
    this.netHooks?.finished(
      result,
      m.stats.map((x) => [x.paintOuts, x.timesOut, x.splatsPlaced]),
      this.flags?.stats.map((x) => [x.grabs, x.captures, x.returns]),
      h?.finds.map((n, i) => [n, h.starter[i] ? -1 : Math.round(hiddenFor(h, i))]),
    );
    releaseCapture({ quiet: true });
  }
}
