import type { RefObject } from 'react';
import { Vector3, type Camera, type DirectionalLight, type Scene, type WebGLRenderer } from 'three';
import type { LookAngles } from '../../hooks/lookMath';
import type { MoveInput } from '../../hooks/useMoveInput';
import { useGameStore, type MatchMode } from '../../state/gameStore';
import type { MiniMapOptions } from '../minimap/miniMapOptions';
import { miniMapScreen } from '../minimap/miniMapScreen';
import type { RoundSettings } from '../match/roundSettings';
import { localControls } from '../../input/inputState';
import { PHYSICS, type QualityTier } from '../../config/constants';
import { NO_KEYS, type MoveKeys } from './movementMath';
import type { PlayerSim } from './Player';
import type { FireInput } from '../../hooks/useFireInput';
import type { MatchRuntime } from '../match/matchRuntime';
import type { PaintRuntime } from '../paint/paintRuntime';
import { paintSurfaces } from '../paint/paintSurfaces';
import { isCharacterId } from '../characters/characters';
import type { GearRuntime } from '../gear/gearRuntime';
import { isPickupGear } from '../gear/gearDefs';
import { dropItem } from '../gear/pickups';
import { flagWinner } from '../match/flagState';

/**
 * `?testhooks` (dev server only) exposes `window.__player`, `window.__paint` and `window.__match` so a headless browser, where
 * pointer lock never works, can drive and inspect the player and the paint blaster. Production builds never
 * include it.
 *
 * `__paint`: `fire(n = 1)` queues n shots (they go off at the normal fire rate and use paint from the tank, no
 * mouse needed), `reload()` presses R, `state()` returns counts (shots left, refilling, shots fired, splats
 * placed / drawn, paintballs in flight, target hits, balloons popped, buddies painted out) and what the latest
 * paintball hit and `targets()`
 * lists every target with its position and state. Aim first with `__player.look(yaw, pitch)`.
 */
const enabled = __SPLAT_TESTHOOKS__ && new URLSearchParams(window.location.search).has('testhooks');

interface HookSources {
  sim: RefObject<PlayerSim>;
  view: RefObject<{ alpha: number; eye: number; dip: number; bob: { strength: number } }>;
  input: RefObject<MoveInput>;
  look: RefObject<LookAngles>;
  respawn: () => void;
  placeAt: (feet: Vector3, yaw: number) => void;
  camera: Camera;
  /** The character: id, skill timers, animation state, ragdoll, whether it is drawn. */
  character: () => unknown;
  /** Moving platforms: each cabin's height and the latest step's carry of the player (null on maps without any). */
  platforms?: () => unknown;
}

/**
 * `__player` (Step 2.5 additions): `character()` reads the character, its skill timers and animation / tumble state;
 * `pick(id)` picks another character (the player is rebuilt); `skill()` presses E; `thirdPerson(on)` sets the camera.
 */
export function exposePlayerTestHooks({ sim, view, input, look, respawn, placeAt, camera, character, platforms }: HookSources): (() => void) | undefined {
  if (!enabled) return;
  const hooks = {
    state: () => {
      const s = sim.current;
      return {
        feet: s.feet.toArray(),
        vel: { ...s.vel, y: s.vertical.vy },
        grounded: s.grounded,
        crouched: s.crouched,
        eye: view.current.eye,
        bob: view.current.bob.strength,
        /** Camera blend between the last two physics steps at the latest frame. */
        alpha: view.current.alpha,
        camera: camera.position.toArray(),
        yaw: look.current.yaw,
        /** Jump presses the physics step has taken (Step 3a: a touch Jump reached the player). */
        jumps: s.jumpSeen,
        takeoffs: s.takeoffs,
        platforms: platforms?.() ?? null,
      };
    },
    /** Holds exactly these keys (the rest are released). */
    keys: (held: Partial<MoveKeys>) => (input.current.keys = { ...NO_KEYS, ...held }),
    jump: () => input.current.jumpPresses++,
    skill: () => input.current.skillPresses++,
    character,
    pick: (id: string) => {
      if (isCharacterId(id)) useGameStore.getState().setCharacter(id);
      return useGameStore.getState().characterId;
    },
    thirdPerson: (on = true) => {
      if (useGameStore.getState().thirdPerson !== on) useGameStore.getState().toggleThirdPerson();
    },
    look: (yaw: number, pitch = 0) => (look.current = { yaw, pitch }),
    respawn,
    teleport: (x: number, y: number, z: number, yaw = look.current.yaw) => placeAt(new Vector3(x, y, z), yaw),
    /** Step 3a: a copy of the shared control state (keys, touch stick, crouch toggle, press counts, trigger). */
    controls: () => JSON.parse(JSON.stringify(localControls)),
    /** Hides the start screen as if the mouse were captured, for screenshots. */
    fakeLock: () => useGameStore.getState().setPointerLocked(true),
  };
  (window as unknown as { __player?: typeof hooks }).__player = hooks;
  return () => {
    delete (window as unknown as { __player?: typeof hooks }).__player;
  };
}

interface PaintHookSources {
  runtime: PaintRuntime;
  input: RefObject<FireInput>;
  splatsVisible: () => number;
  inFlight: () => number;
}

export function exposePaintTestHooks({ runtime, input, splatsVisible, inFlight }: PaintHookSources): (() => void) | undefined {
  if (!enabled) return;
  const hooks = {
    fire: (n = 1) => (input.current.pulses += n),
    reload: () => input.current.reloadPresses++,
    state: () => ({
      shots: runtime.tank.shots,
      refilling: runtime.tank.reloading > 0,
      shotsFired: runtime.shotsFired,
      queued: input.current.pulses,
      splatsPlaced: runtime.splatsPlaced,
      splatsVisible: splatsVisible(),
      inFlight: inFlight(),
      targetHits: runtime.targetHits,
      balloonsPopped: runtime.balloonsPopped,
      buddiesPaintedOut: runtime.buddiesPaintedOut,
      muzzle: runtime.muzzle.toArray(),
      /** What the latest paintball hit: 'surface' (a drawn model or decor mesh), 'collider' (a visible solid),
       *  'loose' (a dynamic prop), 'target', 'boundary' (an invisible wall: no splat, no droplets), or 'none'. */
      lastHit: { kind: runtime.lastHit.kind, point: runtime.lastHit.point.toArray() },
    }),
    targets: () =>
      [...runtime.targets.values()]
        .sort((a, b) => a.index - b.index)
        .map((t) => ({ index: t.index, kind: t.def.kind, position: t.position().toArray(), ...t.state() })),
    /** Times `n` random line-of-sight checks against the drawn surfaces (eye height, 10-40 m, starting within
     *  `half` m of the centre): ms p50 / p90 / max. */
    sightProfile: (n = 300, half = 45) => {
      let seed = 1;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const times: number[] = [];
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2;
        const from = { x: (rnd() * 2 - 1) * half * 0.8, y: 1.5, z: (rnd() * 2 - 1) * half * 0.8 };
        const t0 = performance.now();
        paintSurfaces.blocked(from, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 10 + rnd() * 30);
        times.push(performance.now() - t0);
      }
      times.sort((x, y) => x - y);
      const at = (q: number) => +times[Math.min(n - 1, Math.floor(q * n))].toFixed(3);
      return { surfaces: paintSurfaces.size, p50: at(0.5), p90: at(0.9), max: at(1) };
    },
  };
  (window as unknown as { __paint?: typeof hooks }).__paint = hooks;
  return () => {
    delete (window as unknown as { __paint?: typeof hooks }).__paint;
  };
}

/**
 * `__gear` (Step 2.6): `give(gear, who = 0)` hands someone an item as if they had walked over it; `select(slot)`
 * presses 1 / 2 ('starter' | 'main'), Q ('last') or turns the wheel ('toggle'); `use()` presses G (the extra item);
 * `swap()` presses F; `useFor(who, yaw)` makes a bot use its extra item facing `yaw`; `state()` lists everyone's
 * gear, the items (status, where, holder, timers), mines, shields and soak; `drop(gear, x, y, z)` lays an item on the
 * floor there (as if dropped); `spots()` the map's pickup spots. Shots go through `__paint.fire(n)` (a pulse is a
 * full charge for the Long Drip).
 */
export function exposeGearTestHooks(gear: GearRuntime, input: RefObject<FireInput>): (() => void) | undefined {
  if (!enabled) return;
  const hooks = {
    give: (id: string, who = 0) => (isPickupGear(id) ? gear.give(who, id) : false),
    select: (slot: 'starter' | 'main' | 'last' | 'toggle') => input.current.gear.push(slot),
    use: () => input.current.gear.push('extra'),
    swap: () => input.current.gear.push('swap'),
    useFor: (who: number, yaw: number, pitch = 0.3) => {
      const b = gear.bodies[who];
      if (!b) return false;
      const fwd = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
      return gear.useExtra(who, { x: b.x, y: b.y + 1.3, z: b.z }, fwd, yaw);
    },
    drop: (id: string, x: number, y: number, z: number) => {
      const it = gear.items.find((i) => i.gear === id && i.status !== 'held');
      if (!it) return false;
      dropItem(it, x, y, z, it.amount, -1, { dropLife: 20, respawnDelay: 12, regrabLock: 0, spotClearance: 6 });
      return true;
    },
    spots: () => gear.spots.map((s) => ({ position: [...s.position], gear: s.gear ?? null })),
    state: () => gear.inspect(),
  };
  (window as unknown as { __gear?: typeof hooks }).__gear = hooks;
  return () => {
    delete (window as unknown as { __gear?: typeof hooks }).__gear;
  };
}

/**
 * `__match` (Team Splat): `start()` starts a match with the start-screen options and fakes the mouse capture (so it
 * runs in a headless browser); `pause()` / `resume()`; `state()` (phase, running, scores, clock, feed, the player,
 * shots and stats per participant, nav build time); `bots()` (each bot's position, mode, goal, target, splats,
 * status, shield, shots, paint, path left, stuck count); `setTimeLeft(s)` fast-forwards the clock; `splat(victim,
 * by)` lands one splat as if `by` had hit `victim` (participant indices, 0 = the player).
 */
export function exposeMatchTestHooks(match: MatchRuntime | null): (() => void) | undefined {
  if (!enabled) return;
  const store = useGameStore.getState;
  const hooks = {
    start: (opts: { teamSize?: number; ffaSize?: number; level?: 'rookie' | 'buddy' | 'tricky'; handicap?: number; matchMode?: MatchMode; settings?: Partial<RoundSettings>; miniMap?: Partial<MiniMapOptions> } = {}) => {
      const s = store();
      if (opts.matchMode) s.setMatchMode(opts.matchMode);
      if (opts.settings) s.setSettings(store().matchMode, opts.settings);
      if (opts.miniMap) s.setMiniMap(opts.miniMap);
      if (opts.teamSize) s.setTeamSize(opts.teamSize);
      if (opts.ffaSize) s.setFfaSize(opts.ffaSize);
      if (opts.level) s.setBotLevel(opts.level);
      if (opts.handicap) s.setHandicap(opts.handicap);
      store().startMatch();
      store().setPointerLocked(true);
    },
    pause: () => store().setPointerLocked(false),
    /** Holds everything still without the pause screen (screenshots of a moment), or lets it go again. */
    freeze: (on = true) => {
      if (!match) return;
      match.frozen = on;
      match.advance = 0;
    },
    /** While frozen: runs this many more seconds of game time, then holds still again (poll `advancing()`). */
    advance: (seconds: number) => {
      if (match) match.advance = Math.max(0, Math.round(seconds / PHYSICS.timeStep));
    },
    advancing: () => (match ? match.advance > 0 : false),
    /** Paint on the player bounces off (true) or counts again (false). */
    protect: (on = true) => {
      match?.setTestProtection(on);
    },
    /** Paint-bots stand still and hold their fire (on the device that runs them: one device, or the host). */
    holdBots: (on = true) => {
      match?.setTestBotsHeld(on);
    },
    resume: () => store().setPointerLocked(true),
    state: () => {
      const s = store();
      if (!match) return { phase: s.phase, mode: s.mode, running: false };
      const m = match.match;
      const me = match.player;
      return {
        phase: s.phase,
        mode: s.mode,
        running: match.running,
        scores: { ...m.scores },
        timeLeft: m.timeLeft,
        elapsed: m.elapsed,
        over: m.over,
        winner: m.winner,
        feed: m.feed.map((f) => (f.kind ? `${match.roster[f.by]?.name ?? '-'} ${f.kind} ${f.flag}` : `${match.roster[f.by].name} painted out ${match.roster[f.victim].name}`)),
        matchMode: match.mode,
        player: { feet: me.feet.toArray(), status: me.state.target.status, hits: me.state.target.hits, shield: me.state.shield, hitsToOut: me.rules.hitsToOut },
        roster: match.roster.map((r) => ({ index: r.index, name: r.name, team: r.team })),
        // Step 3b: this device's place and everyone as this device sees them.
        me: match.me,
        authority: match.authority,
        people: match.participants.map((p) => ({ name: p.entry.name, human: p.entry.isPlayer, feet: p.feet.toArray().map((x) => +x.toFixed(2)), yaw: +p.yaw.toFixed(2), status: p.state.target.status, hits: p.state.target.hits, shield: +p.state.shield.toFixed(2), away: p.look.away })),
        shots: [...match.shots],
        skillShows: match.skillShows.map((k) => ({ kind: k.kind, index: k.index, at: +k.at.toFixed(2), life: k.life })),
        spectator: match.spectator,
        stats: m.stats.map((x) => ({ ...x })),
        navMs: +match.navMs.toFixed(1),
        navNodes: match.nav.reachableCount,
        botStepMs: +match.botStepMs.toFixed(3),
        botStepMaxMs: +match.botStepMaxMs.toFixed(2),
        sightMaxMs: +match.sightMaxMs.toFixed(2),
        planMaxMs: +match.planMaxMs.toFixed(2),
        botAnimMs: +match.botAnimMs.toFixed(2),
        botAnimMaxMs: +match.botAnimMaxMs.toFixed(2),
      };
    },
    bots: () => match?.inspectBots?.() ?? [],
    /** Physics ragdoll slots: in use, cap, started and refused (fell back to the animated flop). */
    ragdolls: () => (match ? { active: match.ragdolls.active, cap: match.ragdolls.cap, started: match.ragdolls.started, refused: match.ragdolls.refused } : null),
    /** Clears the worst-step timings (after warm-up: the first steps include JIT and one-off setup). */
    resetPerf: () => {
      if (!match) return;
      match.botStepMaxMs = match.sightMaxMs = match.planMaxMs = match.botAnimMaxMs = 0;
    },
    setTimeLeft: (seconds: number) => {
      if (match) match.match.timeLeft = seconds;
    },
    /**
     * Capture the Flag: both flags (status, carrier, where, home, seconds to return), captures, everyone's flag
     * numbers, the winner and what the HUD shows; null in Team Splat.
     */
    flags: () => {
      const f = match?.flags;
      if (!match || !f) return null;
      const one = (t: 'pink' | 'teal') => {
        const x = f.flags[t];
        return { status: x.status, carrier: x.carrier, at: [x.x, x.y, x.z].map((v) => +v.toFixed(2)), home: [x.homeX, x.homeY, x.homeZ], returnIn: +x.returnIn.toFixed(2) };
      };
      return {
        pink: one('pink'),
        teal: one('teal'),
        captures: { ...f.captures },
        stats: f.stats.map((x) => ({ ...x })),
        winner: flagWinner(f, match.flagRules),
        carrying: match.carrying(match.me),
        speedScale: match.carrierScale(match.me),
        hud: store().flags,
        // Per team: whether its carried flag hangs (shown) on the carrier's drawn body on this device.
        onBack: Object.fromEntries(
          (['pink', 'teal'] as const).map((t) => {
            const x = f.flags[t];
            const body = x.status === 'carried' ? match.participants[x.carrier]?.body : null;
            return [t, !!body?.children.some((c) => c.userData.carriedFlag === t && c.visible)];
          }),
        ),
      };
    },
    /**
     * Capture the Flag: participant `index` carries `team`'s flag at once (as if they had walked into it). Test hooks
     * only: it changes the state directly, without the flag event a real grab tells (no feed line, sound or net event;
     * the next snapshot still carries the flag). Teleport first, then give: a carrier teleported drops the flag.
     */
    giveFlag: (team: 'pink' | 'teal', index: number) => {
      const f = match?.flags?.flags[team];
      const p = match?.participants[index];
      if (!f || !p || p.entry.team === team) return false;
      f.status = 'carried';
      f.carrier = index;
      f.returnIn = 0;
      f.noGrab = -1;
      f.x = p.feet.x;
      f.y = p.feet.y;
      f.z = p.feet.z;
      match!.syncFlagHud();
      return true;
    },
    /** Capture the Flag: puts `team`'s flag back on its pad at once (wherever it was). Like `giveFlag`, no flag event. */
    sendHome: (team: 'pink' | 'teal') => {
      const f = match?.flags?.flags[team];
      if (!f) return;
      f.status = 'home';
      f.carrier = -1;
      f.returnIn = 0;
      f.noGrab = -1;
      f.x = f.homeX;
      f.y = f.homeY;
      f.z = f.homeZ;
      match!.syncFlagHud();
    },
    /** Capture the Flag: fast-forwards a dropped flag's return timer to `seconds` left. */
    setReturnIn: (team: 'pink' | 'teal', seconds: number) => {
      const f = match?.flags?.flags[team];
      if (f && f.status === 'dropped') f.returnIn = seconds;
    },
    /**
     * Free-for-All: everyone's points, paint colours and sides, who finished first, the spawn spots in use and what
     * the leaderboard shows on this device; null in team modes.
     */
    ffa: () => {
      if (!match || match.mode !== 'ffa') return null;
      const s = store();
      return {
        points: [...match.match.points],
        colors: [...match.colors],
        sides: [...match.sides],
        spawns: match.ffaSpawns.map((sp) => ({ id: sp.id, position: [...sp.position] })),
        board: s.board.map((r) => ({ ...r })),
        myIndex: s.myIndex,
        rivals: match.participants.map((_, i) => match.rivals(match.me, i)),
      };
    },
    /**
     * Hide-and-Seek: the phase and its clock, everyone's role, finds and place, noises made, what the HUD shows and
     * whether this device draws each one's name; null in other modes.
     */
    hide: () => {
      const h = match?.hide;
      if (!match || !h) return null;
      return {
        phase: h.phase,
        timeLeft: +match.match.timeLeft.toFixed(1),
        sought: +h.sought.toFixed(1),
        seekers: h.seeker.flatMap((x, i) => (x ? [i] : [])),
        starters: h.starter.flatMap((x, i) => (x ? [i] : [])),
        foundAt: [...h.foundAt],
        finds: [...h.finds],
        closeCalls: [...h.closeCalls],
        noises: [...h.noise],
        nextNoise: h.nextNoise.map((t) => +t.toFixed(1)),
        below: h.below.map((t) => +t.toFixed(1)),
        pings: match.pings.length,
        mayFire: match.participants.map((_, i) => match.mayFire(i)),
        held: match.participants.map((_, i) => match.held(i)),
        tags: match.participants.map((_, i) => match.showsTag(i)),
        sides: [...match.sides],
        colors: [...match.colors],
        hud: store().hide,
      };
    },
    /** The mini-map as last drawn: its choice, level, where it is centred and turned, and everyone on it (px from the middle). */
    miniMap: () => {
      const f = miniMapScreen.canvas ? miniMapScreen.frame : null;
      return { round: store().roundMiniMap, mine: store().miniMap, shown: !!f, level: miniMapScreen.level, label: miniMapScreen.label?.textContent ?? '', x: f?.x, z: f?.z, yaw: f?.yaw, color: f?.color, size: f?.size, pxPerM: f?.pxPerM, dots: f ? f.dots.slice(0, f.dotCount).map((d) => ({ ...d })) : [], pads: f ? f.pads.map((p) => ({ ...p })) : [] };
    },
    /** The round's settings as this device plays them. */
    settings: () => (match ? { mode: match.mode, round: store().roundSettings, scoreToWin: match.rules.scoreToWin, duration: match.rules.duration, capturesToWin: match.flagRules.capturesToWin } : null),
    /** (dirX, dirZ): the way the paint travels (default: from the shooter towards the victim). */
    splat: (victim: number, by: number, dirX?: number, dirZ?: number) => {
      if (!match) return 'ignored';
      const v = match.participants[victim];
      const b = match.participants[by];
      let dx = dirX ?? v.feet.x - b.feet.x;
      let dz = dirZ ?? v.feet.z - b.feet.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) [dx, dz] = [0, -1];
      else [dx, dz] = [dx / len, dz / len];
      const frozen = match.frozen;
      match.frozen = false; // a held-still match still takes the splat
      try {
        return match.splat(victim, by, new Vector3(v.feet.x - dx * 0.3, v.feet.y + 1.1, v.feet.z - dz * 0.3), dx, dz);
      } finally {
        match.frozen = frozen;
      }
    },
  };
  (window as unknown as { __match?: typeof hooks }).__match = hooks;
  return () => {
    delete (window as unknown as { __match?: typeof hooks }).__match;
  };
}

/**
 * Step 3a: `window.__quality` (`?testhooks`, dev only). `set(tier)` changes the quality tier as a step down would;
 * `state()` returns the tier, the scene's environment map id (it must stay the same across a tier change: no HDRI
 * reload), the sun's shadow map size and the pixel ratio.
 */
export function exposeQualityTestHooks(scene: Scene, gl: WebGLRenderer): (() => void) | undefined {
  if (!enabled) return;
  const hooks = {
    set: (tier: QualityTier) => useGameStore.getState().setQuality(tier, false),
    state: () => {
      let shadow = 0;
      scene.traverse((o) => {
        const l = o as DirectionalLight;
        if (l.isDirectionalLight && l.castShadow) shadow = l.shadow.map?.width ?? l.shadow.mapSize.x;
      });
      return { tier: useGameStore.getState().quality, environment: scene.environment?.uuid ?? null, shadow, dpr: gl.getPixelRatio() };
    },
  };
  (window as unknown as { __quality?: typeof hooks }).__quality = hooks;
  return () => {
    delete (window as unknown as { __quality?: typeof hooks }).__quality;
  };
}

/** `__park`: `swingers()` lists the playground's moving things with their angles and speeds. */
export function exposeParkTestHooks(hooks: { swingers: () => unknown }): (() => void) | undefined {
  if (!enabled) return;
  (window as unknown as { __park?: typeof hooks }).__park = hooks;
  return () => {
    delete (window as unknown as { __park?: typeof hooks }).__park;
  };
}
