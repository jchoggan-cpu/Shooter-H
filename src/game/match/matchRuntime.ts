import { Vector3 } from 'three';
import { BOTS, MATCH, type BotLevelId } from '../../config/constants';
import { matchRunning, useGameStore, type AwardLine, type FeedLine } from '../../state/gameStore';
import { buildTeamGoals, type TeamGoals } from '../bots/botGoals';
import { yawToward, wrapAngle } from '../bots/botBrain';
import { buildNavGrid, type NavGrid } from '../bots/navGrid';
import { playPaintedOut } from '../paint/paintAudio';
import type { GameMap, SpawnPoint } from '../world/mapTypes';
import { awards, createMatch, recordHit, recordPaintOut, recordSplat, tickMatch, type MatchRules, type MatchState } from './matchState';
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
  /** Rapier collider handle of its body (-1 until registered). */
  collider: number;
  /** Puts it at a spawn point, facing the spawn's way (set by the Player / Bots component). */
  respawnAt: ((sp: SpawnPoint) => void) | null;
  /** Reaction to a splat that counted (bots show a paint blob). */
  onSplat: ((point: Vector3, shooter: number, result: SplatResult) => void) | null;
  /** Who painted it out last. */
  outBy: number;
  /** Where the latest splat came from (x, z) and when (match seconds), for bots to turn round. */
  hitX: number;
  hitZ: number;
  hitTime: number;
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
  /** Set by the bots while mounted: what each bot is doing (for the test hooks). */
  inspectBots: (() => unknown[]) | null = null;
  /** Bot logic time per physics step in ms (moving average, and the worst step), for the test hooks. */
  botStepMs = 0;
  botStepMaxMs = 0;
  /** The most time one step spent on sight rays, and on one path plan (ms). */
  sightMaxMs = 0;
  planMaxMs = 0;
  /** Shown values last written to the store. */
  private shown = { clock: -1, outIn: -1, shielded: false, ended: false };

  constructor(
    readonly map: GameMap,
    opts: { teamSize: number; level: BotLevelId; handicap: number },
    rand: () => number = Math.random,
  ) {
    this.roster = buildRoster(opts.teamSize, { level: opts.level, playerHits: opts.handicap, botHits: MATCH.hitsToOut }, rand);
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
        collider: -1,
        respawnAt: null,
        onSplat: null,
        outBy: -1,
        hitX: 0,
        hitZ: 0,
        hitTime: -Infinity,
      };
    });
  }

  /** The spawn point a participant starts the match at (spread over the team's spawns). */
  startSpawn(index: number): SpawnPoint {
    const team = this.roster[index].team;
    const nth = this.roster.filter((r) => r.team === team).findIndex((r) => r.index === index);
    const list = this.spawns[team];
    return list[nth % list.length];
  }

  get running(): boolean {
    return matchRunning();
  }

  get player(): Participant {
    return this.participants[0];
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
    if (this.running) recordSplat(this.match, shooter);
  }

  /** A paintball from `shooter` hit participant `victim` at `point`, travelling along (dirX, dirZ). */
  splat(victim: number, shooter: number, point: Vector3, dirX: number, dirZ: number): SplatResult {
    const v = this.participants[victim];
    const s = this.participants[shooter];
    if (!v || !s || this.match.over || !this.running) return 'ignored';
    const r = splatParticipant(v.state, s.entry.team, v.entry.team, v.rules);
    v.state = r.state;
    if (r.result !== 'splat' && r.result !== 'out') return r.result;
    recordSplat(this.match, shooter);
    recordHit(this.match, shooter);
    v.hitX = point.x - dirX * 10;
    v.hitZ = point.z - dirZ * 10;
    v.hitTime = this.match.elapsed;
    v.onSplat?.(point, shooter, r.result);
    const store = useGameStore.getState();
    if (shooter === 0) store.addHit();
    if (victim === 0) {
      // Edge splotch: where the paint came from, relative to where the player looks (positive = right).
      const from = yawToward(-dirX, -dirZ);
      store.flashSplat(-wrapAngle(from - v.yaw), teamColor(s.entry.team));
      store.setMe({ splats: r.state.target.hits });
    }
    if (r.result === 'out') {
      v.outBy = shooter;
      const won = recordPaintOut(this.match, shooter, victim, this.roster, this.rules);
      playPaintedOut(victim === 0 ? 0 : v.feet.distanceTo(this.player.feet));
      store.setScores({ ...this.match.scores });
      store.setFeed(this.match.feed.map((f) => this.feedLine(f.id, f.by, f.victim)));
      if (victim === 0) store.setMe({ out: { by: s.entry.name, byTeam: s.entry.team, respawnIn: MATCH.respawnTime } });
      if (shooter === 0) store.setMe({ paintOuts: this.match.stats[0].paintOuts });
      if (won) this.finish();
    }
    return r.result;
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
        p.respawnAt?.(sp);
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
    const s0 = m.stats[0];
    useGameStore.getState().endMatch({
      winner: m.winner ?? 'tie',
      endReason: m.endReason ?? 'time',
      scores: { ...m.scores },
      awards: lines,
      mine: { paintOuts: s0.paintOuts, timesOut: s0.timesOut, splatsPlaced: s0.splatsPlaced },
    });
    if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
  }
}
