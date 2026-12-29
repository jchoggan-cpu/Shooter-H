import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { Vector3, type Sprite } from 'three';
import { ANIM, BALL_PIT, BOT_LEVELS, BOTS, BRAIN, CHARACTER, GEAR, HIDE, NET, PAINT, PHYSICS, PLAYER, RAGDOLL, UNDERGROUND, type BotLevel } from '../../config/constants';
import { rivalSides } from '../match/teams';
import { useGameStore } from '../../state/gameStore';
import { hideSpotFinder } from './hideSpots';
import { freshHider, freshSeeker, hearNoise, hideLevelOn, lookRoundYaw, noticeTime, noticing, pitBeside, pitLooks, SearchBoard, searchGoal, thinkHider, type HiderInput, type HiderMind, type HideBotLevel, type SeekerMind, type Threat } from './hideBots';
import { balloonDef, blasterDef, mineDef } from '../gear/gearDefs';
import { activeGear } from '../gear/inventory';
import { choosePickup, extraUse, preferredSlot, steerAroundMines, wantsItem, type ExtraContext, type ItemSeen } from './botGear';
import { botFace, botVariant, characterVariant, nameSeed, type BotVariant } from '../characters/botVariants';
import { getCharacter } from '../characters/characters';
import { restInput, type CharacterRig, type RigInput } from '../characters/CharacterRig';
import { botLook, characterLook, makeBotRig, makeCharacterRig } from '../characters/characterRigs';
import { Ragdoll } from '../characters/ragdoll';
import { endTumble, fallBackToFlop, startTumble, stepTumble } from '../characters/ragdollState';
import { useCharacterKit } from '../characters/useCharacterKit';
import { useDeferredDispose } from '../characters/useRigDisposal';
import { capsuleHalfHeight } from '../player/movementMath';
import { CAPSULE_GROUPS, MOVE_QUERY_GROUPS, PLAYER_MOVE_GROUPS } from '../paint/paintGroups';
import { surfaceHeightAt } from '../world/surface';
import { hiddenInPit, pitAt } from '../world/ballPit';
import type { MatchRuntime, Participant } from '../match/matchRuntime';
import { isOut, isShielded, isTargetable } from '../match/splatState';
import { spreadDirection, type Vec3Like } from '../paint/ballistics';
import { PAINT_RAY_GROUPS } from '../paint/paintGroups';
import type { PaintRuntime } from '../paint/paintRuntime';
import { paintSurfaces } from '../paint/paintSurfaces';
import { fullTank, stepTank, type TankConfig, type TankState } from '../paint/tank';
import { clipToMovement } from '../player/movementMath';
import type { SpawnPoint } from '../world/mapTypes';
import type { MoverRuntime } from '../world/moverRuntime';
import { carryAlong, crowdOf, type Crowd } from '../world/escalatorMove';
import { beltSpeed, beltSpeedAt, endRide, freshRide, type Ride } from '../world/escalatorRide';
import {
  createMemory,
  arriveRadiusFor,
  goForItem,
  inViewCone,
  onStuck,
  resetBrain,
  think,
  turnToward,
  wrapAngle,
  yawToward,
  type BotMemory,
  type BrainConfig,
  type BrainInput,
  type SeenEnemy,
} from './botBrain';
import { accelerate, followPath, StuckWatch, strafeDirection, type PathCursor } from './botMotion';
import { nearestNode } from './navGrid';
import { NavSearch, smoothPath } from './navPath';
import { BotBody } from './BotBody';
import { chooseFlagGoal, flagRoles, freshFlagGoal, type FlagView } from './botFlag';
import { net, type RemoteDrive } from '../../net/link';
import { freshSample } from '../../net/interpolation';
import { guestMoves } from '../../net/hostRules';
import { sanePitch } from '../../net/poseGuard';
import { sightOrder } from './sightTurns';

type CharacterController = ReturnType<ReturnType<typeof useRapier>['world']['createCharacterController']>;

const THINK_EVERY = Math.max(1, Math.round(1 / PHYSICS.timeStep / BOTS.thinkRate));


/** One bot's simulation (refs only; nothing here goes through React). */
interface BotSim {
  index: number;
  p: Participant;
  level: BotLevel;
  tankCfg: TankConfig;
  tank: TankState;
  parts: { body: RapierRigidBody; collider: RapierCollider; controller: CharacterController } | null;
  feet: Vector3;
  prevFeet: Vector3;
  vel: { x: number; z: number };
  vy: number;
  /** The escalator carrying it along (world/escalatorRide.ts). */
  ride: Ride;
  crowd: Crowd;
  grounded: boolean;
  yaw: number;
  mem: BotMemory;
  path: PathCursor;
  /** Goal serial the current path was planned for. */
  pathSerial: number;
  stuck: StuckWatch;
  /** Plans that failed in a row (no walkable spot near it or its goal, or no path): see `planFailed`. */
  failStreak: number;
  /** Seconds spent down in the map's tunnels (map.underground). */
  belowFor: number;
  /** Last line-of-sight answer per participant index, and its match time (reused when the step's ray budget is spent). */
  sightClear: Uint8Array;
  sightAt: Float32Array;
  seen: SeenEnemy[];
  input: BrainInput;
  reloadQueued: boolean;
  wasOut: boolean;
  thinkPhase: number;
  wish: { x: number; z: number };
  /** After getting stuck: walk this way for a moment (match time until when), then follow the new path. */
  unstickUntil: number;
  unstick: { x: number; z: number };
  rand: () => number;
  /** Its body: size, hats and the rest (botVariants.ts), and the animated rig. */
  variant: BotVariant;
  rig: CharacterRig;
  rigInput: RigInput;
  lookAt: Vector3;
  tag: Sprite | null;
  /** The painted-out physics ragdoll while it tumbles (null for the animated flop or when not out). */
  ragdoll: Ragdoll | null;
  /** The latest splat: which way the paint travelled and when (match time). */
  hitDirX: number;
  hitDirZ: number;
  splatAt: number;
  /** Hit reactions and knocks, for the test hooks. */
  hitReactions: number;
  knocks: number;
  /** Step 2.6 gear: when it next thinks about gear (match time), enemy mines it has noticed, what it last used. */
  gearAt: number;
  mines: { x: number; z: number }[];
  mineCount: number;
  /** Aiming at an enemy shield or mine (Buddy and Tricky paint them down) instead of a person. */
  gearTarget: boolean;
  extrasUsed: number;
  pickupsWanted: number;
  // Counters for the test hooks.
  shots: number;
  stuckCount: number;
  planFails: number;
  rescues: number;
  /**
   * Step 3b (host): another device's player. Its own poses move it while that device is connected (`driven`); a
   * paint-bot plays the place while it is gone. `pitch` is the pose's look up or down.
   */
  human: boolean;
  drive: RemoteDrive | null;
  driven: boolean;
  pitch: number;
  sample: ReturnType<typeof freshSample>;
  /** Hide-and-Seek: what a paint-bot has in mind in either role, when it last thought, and the seekers it knows of. */
  hider: HiderMind;
  seeker: SeekerMind;
  hideThought: number;
  threats: Threat[];
  /** Which look round at a place this is, and the way it faced when it began. */
  lookStartFor: number;
  lookStart: number;
  /** Its level with a seeker's shorter sight, and no flanking. */
  seekLevel: BotLevel;
  hideLevel: HideBotLevel;
}

/**
 * The paint-bots of a Team Splat match: everyone but the player. Each one is a Rapier kinematic capsule moved by its
 * own character controller (so it climbs the same steps and ramps as the player and never walks through walls),
 * steered along A* paths on the map's nav grid, thinking about ten times a second (botBrain.ts) with line-of-sight
 * ray casts, and firing real paintballs through the paint system (same flight, hits and splats as the player's).
 *
 * Work per physics step is kept small: each bot thinks on its own step of six (so one or two bots think per step),
 * sight rays are capped per think and per step with recent answers reused (`canSee`), only `BOTS.pathsPerStep`
 * paths are planned per step, and every buffer (paths, sight lists, scratch vectors) is allocated once. Nothing runs
 * while the match is paused or over. A bot that cannot plan a path walks a random way and, failing that, is put on
 * the nearest walkable spot (`planFailed`), so none stands idle for good.
 */
export function Bots({ match, runtime, movers = null }: { match: MatchRuntime; runtime: PaintRuntime; movers?: MoverRuntime | null }) {
  const { world, rapier } = useRapier();
  const gear = runtime.gear!;
  /** Items lying in the arena, as bots see them (refreshed when a bot thinks about gear). */
  const itemsSeen = useMemo<ItemSeen[]>(() => gear.items.map((it, index) => ({ index, gear: it.gear, amount: 0, x: 0, y: 0, z: 0 })), [gear]);
  // Bots decide swaps themselves when they walk over something better than a nearly dry blaster.
  // Step 3b: another device's player swaps when that person presses Swap, unless a paint-bot plays the place.
  useEffect(() => {
    for (const sim of sims) {
      const gp = gear.people[sim.index];
      if (gp) gp.swapRule = (inv, g, a) => !sim.driven && wantsItem(inv, g, a) === 'swap';
    }
  });
  const extraCtx = useMemo<ExtraContext>(() => ({ x: 0, y: 0, z: 0, hand: 0, seeing: false, tx: 0, ty: 0, tz: 0, lostFor: Infinity, holding: false, sinceSplat: Infinity }), []);
  const charKit = useCharacterKit();
  const search = useMemo(() => new NavSearch(match.nav), [match]);

  const sims = useMemo<BotSim[]>(
    () =>
      match.participants
        .filter((p) => p.entry.index !== match.me)
        .map((p, k) => {
          const level = BOT_LEVELS[p.entry.level];
          const sp = match.startSpawn(p.entry.index);
          const feet = new Vector3(sp.position[0], sp.position[1] + PLAYER.spawnLift, sp.position[2]);
          // (In Hide-and-Seek who is against whom changes during the round.)
          const enemies = match.hide ? match.participants.length : match.participants.filter((o) => match.rivals(p.entry.index, o.entry.index)).length;
          let seed = (p.entry.index * 2654435761) >>> 0;
          const rand = () => {
            seed = (seed + 0x6d2b79f5) >>> 0;
            let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
          };
          // Step 3b: another device's player looks like the character it picked (a bot plays it only while it is gone).
          const human = p.entry.isPlayer;
          const def = human ? getCharacter(p.entry.character) : null;
          const variant = def ? characterVariant(def) : botVariant(nameSeed(p.entry.name));
          const rig = def ? makeCharacterRig(charKit, def.id, match.paintColor(p.entry.index)) : makeBotRig(charKit, variant, match.paintColor(p.entry.index));
          const drive = human ? (net.drives.get(p.entry.index) ?? null) : null;
          const tankCfg = match.hide
            ? { tankSize: HIDE.tankSize, fireRate: PAINT.fireRate * level.fireFraction, reloadTime: HIDE.reloadTime }
            : { tankSize: PAINT.tankSize, fireRate: PAINT.fireRate * level.fireFraction, reloadTime: PAINT.reloadTime };
          const seen = Array.from({ length: enemies }, () => ({ index: -1, x: 0, y: 0, z: 0, vx: 0, vz: 0, h: BOTS.height, targetable: false }));
          const sim: BotSim = {
            index: p.entry.index,
            p,
            level,
            tankCfg,
            tank: fullTank(tankCfg),
            parts: null,
            feet,
            prevFeet: feet.clone(),
            vel: { x: 0, z: 0 },
            vy: 0,
            ride: freshRide(),
            crowd: crowdOf(world, match, p.entry.index, () => variant),
            grounded: false,
            yaw: sp.yaw,
            mem: createMemory(),
            path: { points: new Float32Array(BOTS.maxWaypoints * 3), count: 0, next: 0 },
            pathSerial: -1,
            stuck: new StuckWatch(BOTS.stuckTime, BOTS.stuckDistance),
            failStreak: 0,
            belowFor: 0,
            sightClear: new Uint8Array(match.participants.length),
            sightAt: new Float32Array(match.participants.length).fill(-Infinity),
            seen,
            input: { time: 0, x: 0, y: 0, z: 0, shots: 0, tankSize: PAINT.tankSize, reloading: false, seen, seenCount: 0, hitX: 0, hitZ: 0, hitTime: -Infinity },
            reloadQueued: false,
            wasOut: false,
            thinkPhase: k % THINK_EVERY,
            wish: { x: 0, z: 0 },
            unstickUntil: -1,
            unstick: { x: 0, z: 0 },
            rand,
            variant,
            rig,
            rigInput: { ...restInput(), feet: feet.clone() },
            lookAt: new Vector3(),
            tag: null,
            ragdoll: null,
            hitDirX: 0,
            hitDirZ: 0,
            splatAt: -Infinity,
            hitReactions: 0,
            knocks: 0,
            gearAt: k * 0.07,
            mines: Array.from({ length: GEAR.botMineMemory }, () => ({ x: 0, z: 0 })),
            mineCount: 0,
            gearTarget: false,
            extrasUsed: 0,
            pickupsWanted: 0,
            shots: 0,
            stuckCount: 0,
            planFails: 0,
            rescues: 0,
            human,
            drive,
            driven: !!drive?.connected,
            pitch: 0,
            sample: freshSample(),
            hider: freshHider(),
            seeker: freshSeeker(match.participants.length),
            hideThought: 0,
            threats: [],
            lookStartFor: -1,
            lookStart: 0,
            hideLevel: hideLevelOn(p.entry.level, match.map),
            seekLevel: { ...level, viewRange: hideLevelOn(p.entry.level, match.map).view, flankChance: 0 } as unknown as BotLevel,
          };
          resetBrain(sim.mem, match.goals[p.entry.team], level, 0, rand);
          return sim;
        }),
    [match, charKit],
  );
  // Capture the Flag: each bot's role (attack or defend), and the flag goal reused every decision.
  const flagBits = useMemo(() => {
    const flags = match.flags;
    const view: FlagView | null = flags
      ? { index: -1, team: 'pink', role: 'attacker', x: 0, z: 0, own: flags.flags.pink, enemy: flags.flags.teal, slot: 0, slots: 1, prev: 'none' }
      : null;
    return { roles: flagRoles(match.roster), goal: freshFlagGoal(), view };
  }, [match]);
  // Hide-and-Seek: the places seeker bots check (nooks, and points all over the map), and their ears: a hider's noise
  // sends some of them to roughly where it came from.
  const board = useMemo(() => (match.hide ? new SearchBoard() : null), [match]);
  const roles = useGameStore((s) => s.hide?.serial ?? 0);
  useEffect(() => {
    if (!board) return;
    match.onHideNoise = (_place, x, y, z) => {
      for (const sim of sims) {
        if (sim.driven || !match.mayFire(sim.index) || isOut(sim.p.state)) continue;
        hearNoise(sim.seeker, board, sim.index, sim.feet, { x, y, z }, sim.hideLevel, match.match.elapsed, sim.rand);
      }
    };
    return () => {
      match.onHideNoise = null;
    };
  }, [match, board, sims]);
  // Whoever was found wears the seekers' colour from then on.
  useEffect(() => {
    if (!roles) return;
    for (const sim of sims) {
      const paint = match.paintColor(sim.index);
      sim.rig.repaint(sim.human ? characterLook(charKit, getCharacter(sim.p.entry.character).id, paint) : botLook(charKit, sim.variant, paint), paint);
    }
  }, [roles, sims, match, charKit]);
  // Their drawn bodies carry a flag on their backs (FlagWorld hangs it on the rig's root).
  useEffect(() => {
    for (const sim of sims) sim.p.body = sim.rig.root;
    return () => {
      for (const sim of sims) if (sim.p.body === sim.rig.root) sim.p.body = null;
    };
  }, [sims]);
  // The rigs go when the match does (deferred a tick: StrictMode mounts effects twice in development).
  useDeferredDispose(useMemo(() => ({ dispose: () => sims.forEach((sim) => sim.rig.dispose()) }), [sims]));

  const brainCfg = useMemo<BrainConfig>(
    () => ({
      lowPaint: BOTS.lowPaint,
      minRange: BOTS.minRange,
      chaseTime: BOTS.chaseTime,
      muzzleSpeed: PAINT.muzzleSpeed,
      gravity: PAINT.gravity,
      aimShare: BOTS.aimShare,
      fireHeight: BOTS.muzzle[1],
    }),
    [],
  );

  /** Hide-and-Seek's small tank: refill only when nearly dry, and come close before standing to shoot. */
  const hideCfg = useMemo<BrainConfig>(() => ({ ...brainCfg, lowPaint: 1, minRange: 2.5 }), [brainCfg]);

  // Scratch for the hot loop.
  const tmp = useMemo(
    () => ({
      nodes: new Int32Array(BOTS.maxPathNodes),
      from: { x: 0, y: 0, z: 0 } as Vec3Like,
      dir: { x: 0, y: 0, z: 0 } as Vec3Like,
      shot: { x: 0, y: 0, z: 0 } as Vec3Like,
      muzzle: { x: 0, y: 0, z: 0 } as Vec3Like,
      desired: { x: 0, y: 0, z: 0 },
      v: new Vector3(),
      step: 0,
      pathCursor: 0,
      sinceStep: 0,
      lastElapsed: 0,
      /** Line-of-sight rays left this physics step, and in the current think. */
      sightRays: 0,
      thinkRays: 0,
      sightMs: 0,
      /** Rays cast in all (for the test hooks). */
      raysCast: 0,
      /** Rivals in view, oldest sight answer first (sightTurns.ts), and what `sightEligible` reads. */
      sightTurn: new Int32Array(16),
      sightSim: null as BotSim | null,
      sightCone: 0,
      sightRange: 0,
    }),
    [],
  );

  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const notPeople = useMemo(() => (c: RapierCollider) => !match.byCollider.has(c.handle), [match]);
  /** Sight rays look past every player and bot (they are what is being looked for), and through sensors. */
  const sightFilter = useMemo(() => (c: RapierCollider) => !match.byCollider.has(c.handle), [match]);

  /**
   * How far paint gets along the straight line between two points before walls, cover, props or drawn models (trees,
   * rocks) stop it: the distance to the first thing in the way, or -1 when the line is clear. `nearest` finds the
   * closest drawn surface (to launch paint just in front of it); without it any one will do (line of sight).
   */
  const blockedAt = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, nearest: boolean): number => {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) return -1;
    ray.origin.x = ax;
    ray.origin.y = ay;
    ray.origin.z = az;
    ray.dir.x = dx / len;
    ray.dir.y = dy / len;
    ray.dir.z = dz / len;
    const hit = world.castRay(ray, len, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, PAINT_RAY_GROUPS, undefined, undefined, sightFilter);
    let at = hit && hit.timeOfImpact < len - 0.05 ? hit.timeOfImpact : -1;
    if (at >= 0 && !nearest) return at;
    tmp.from.x = ax;
    tmp.from.y = ay;
    tmp.from.z = az;
    tmp.dir.x = ray.dir.x;
    tmp.dir.y = ray.dir.y;
    tmp.dir.z = ray.dir.z;
    const reach = at >= 0 ? at : len;
    if (!nearest) return paintSurfaces.blocked(tmp.from, tmp.dir, reach) ? 0 : -1;
    const s = paintSurfaces.raycast(tmp.from, tmp.dir, reach);
    if (s && s.distance < reach) at = s.distance;
    return at;
  };

  /**
   * Whether `sim` can see participant `o` (eye to chest). Rays are costly, so each think casts at most
   * `BOTS.sightRaysPerThink` (and each step at most `sightRaysPerStep` across all bots), only for pairs not checked
   * in the last `sightRefresh` s (the current target is asked first, see perceiveAndThink); the others reuse their
   * last answer while it is younger than `sightReuse` s (an older one is not trusted: not seen). Pairs take turns,
   * since a pair just checked waits while staler ones get the rays.
   */
  const canSee = (sim: BotSim, o: Participant, time: number): boolean => {
    const i = o.entry.index;
    const age = time - sim.sightAt[i];
    if (age <= 0) return sim.sightClear[i] === 1; // already checked this think
    // Crouched down in a ball pit and not close by: out of sight (the balls stop no ray).
    if (hiddenInPit(match.map.ballPits, o.feet.x, o.feet.y, o.feet.z, o.look.crouched || o.look.special === 'slide', sim.feet.x, sim.feet.y + sim.variant.eyeHeight, sim.feet.z, match.sinceShot(i))) {
      sim.sightClear[i] = 0;
      sim.sightAt[i] = time;
      return false;
    }
    const wanted = age >= BOTS.sightRefresh;
    if (!wanted || tmp.thinkRays <= 0 || tmp.sightRays <= 0 || tmp.sightMs >= BOTS.sightBudgetMs) return age < BOTS.sightReuse && sim.sightClear[i] === 1;
    tmp.thinkRays--;
    tmp.sightRays--;
    tmp.raysCast++;
    const t0 = performance.now();
    const clear = blockedAt(sim.feet.x, sim.feet.y + sim.variant.eyeHeight, sim.feet.z, o.feet.x, o.feet.y + o.height * BOTS.aimShare, o.feet.z, false) < 0;
    tmp.sightMs += performance.now() - t0;
    sim.sightClear[i] = clear ? 1 : 0;
    sim.sightAt[i] = time;
    return clear;
  };

  /** A rival `sightOrder` may hand a ray: in play, targetable and inside the current bot's view cone. */
  const sightEligible = (i: number): boolean => {
    const sim = tmp.sightSim!;
    const o = match.participants[i];
    return match.rivals(sim.index, i) && isTargetable(o.state) && inViewCone(sim.feet.x, sim.feet.z, sim.yaw, o.feet.x, o.feet.z, tmp.sightRange, tmp.sightCone);
  };

  /** Puts a bot at a spawn point, fresh: full tank, new brain, no paint on it. */
  const placeAt = (sim: BotSim, sp: SpawnPoint) => {
    // Capture the Flag: put somewhere else without being painted out (fell out of the map, rescued): a flag it
    // carries drops where it was (flagState.ts also catches the jump).
    match.leftPlace(sim.index);
    sim.feet.set(sp.position[0], sp.position[1] + PLAYER.spawnLift, sp.position[2]);
    sim.prevFeet.copy(sim.feet);
    sim.vel.x = sim.vel.z = sim.vy = 0;
    endRide(sim.ride);
    sim.yaw = sp.yaw;
    sim.tank = fullTank(sim.tankCfg);
    sim.path.count = sim.path.next = 0;
    sim.pathSerial = -1;
    sim.failStreak = 0;
    sim.unstickUntil = -1;
    sim.stuck.reset(sim.feet.x, sim.feet.z);
    resetBrain(sim.mem, match.goals[sim.p.entry.team], sim.level, match.match.elapsed, sim.rand);
    endRagdoll(sim);
    endTumble(sim.rig.tumble, match.ragdolls);
    sim.rig.resetTumble();
    sim.p.stunUntil = -Infinity;
    sim.p.knock.pending = false;
    // Step 3b: another device's player starts over there (its poses from before are dropped by the spawn epoch).
    if (sim.drive) {
      sim.drive.buffer.clear();
      sim.drive.guard.reset(sim.feet.x, sim.feet.y, sim.feet.z);
    }
    const parts = sim.parts;
    if (parts) {
      parts.body.setTranslation(sim.feet, true);
      parts.body.setNextKinematicTranslation(sim.feet);
      world.propagateModifiedBodyPositionsToColliders();
    }
  };

  /** Removes a bot's ragdoll bodies (the get-up, a respawn or unmounting). */
  const endRagdoll = (sim: BotSim) => {
    if (!sim.ragdoll) return;
    sim.ragdoll.destroy();
    sim.ragdoll = null;
    sim.rig.ragdollSource = null;
  };

  /** Painted out: go floppy. A physics ragdoll if a slot is free (thrown the way the paint flew), else the animated flop. */
  const startFlop = (sim: BotSim) => {
    if (!startTumble(sim.rig.tumble, match.ragdolls, true)) return;
    const k = RAGDOLL.hitPush;
    sim.ragdoll = new Ragdoll(world, rapier, sim.rig, { x: sim.hitDirX * k, y: RAGDOLL.hitPop, z: sim.hitDirZ * k }, { x: sim.vel.x, y: Math.max(0, sim.vy), z: sim.vel.z });
    sim.rig.ragdollSource = sim.ragdoll.pose;
  };

  // Bodies, colliders and character controllers. A layout effect, so its clean-up runs before <Physics> frees the world
  // on a map switch (see Player.tsx).
  useLayoutEffect(() => {
    const cleanups: (() => void)[] = [];
    for (const sim of sims) {
      const { x, y, z } = sim.feet;
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
      body.userData = { role: 'bot', participant: sim.index };
      const { radius, height } = sim.variant;
      const half = capsuleHalfHeight(height, radius);
      const collider = world.createCollider(
        rapier.ColliderDesc.capsule(half, radius)
          .setTranslation(0, radius + half, 0)
          .setCollisionGroups(CAPSULE_GROUPS),
        body,
      );
      const controller = world.createCharacterController(CHARACTER.offset);
      controller.enableAutostep(CHARACTER.stepHeight, CHARACTER.stepMinWidth, false);
      controller.enableSnapToGround(CHARACTER.snapToGround);
      controller.setMaxSlopeClimbAngle(CHARACTER.maxClimbAngle);
      controller.setMinSlopeSlideAngle(CHARACTER.minSlideAngle);
      controller.setApplyImpulsesToDynamicBodies(true);
      controller.setCharacterMass(CHARACTER.mass);
      sim.parts = { body, collider, controller };
      const unregister = match.register(sim.index, collider.handle);
      sim.p.respawnAt = (sp) => placeAt(sim, sp);
      sim.p.onSplat = (point, shooter, _result, dirX, dirZ) => {
        // Flinch away from the paint (a spring-damper sway of the spine and head), stumble a little the way it flew,
        // and wear a blob of the shooter's paint where it hit.
        const len = Math.hypot(dirX, dirZ) || 1;
        sim.hitDirX = dirX / len;
        sim.hitDirZ = dirZ / len;
        sim.splatAt = match.match.elapsed;
        sim.vel.x += sim.hitDirX * ANIM.staggerPush;
        sim.vel.z += sim.hitDirZ * ANIM.staggerPush;
        sim.rig.hit(point, sim.hitDirX, 0, sim.hitDirZ, match.paintColor(shooter), sim.yaw);
        sim.hitReactions++;
      };
      sim.p.onKnock = (dx, dz) => {
        sim.rig.stagger(dx, dz, sim.yaw);
        sim.knocks++;
      };
      cleanups.push(() => {
        unregister();
        sim.p.respawnAt = null;
        sim.p.onSplat = null;
        sim.p.onKnock = null;
        endRagdoll(sim);
        endTumble(sim.rig.tumble, match.ragdolls);
        sim.parts = null;
        world.removeCharacterController(controller);
        if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
      });
    }
    return () => cleanups.forEach((c) => c());
  }, [world, rapier, sims, match]);

  /** Plans a path to the bot's current goal (snapping the goal to the nearest walkable spot). */
  const plan = (sim: BotSim) => {
    const g = match.nav;
    const m = sim.mem;
    sim.pathSerial = m.goalSerial;
    sim.path.count = sim.path.next = 0;
    const start = nearestNode(g, sim.feet.x, sim.feet.y, sim.feet.z, BOTS.planStartRing);
    const goal = nearestNode(g, m.goalX, m.goalY, m.goalZ, BOTS.planGoalRing);
    const n = start >= 0 && goal >= 0 ? search.find(start, goal, tmp.nodes) : 0;
    if (n === 0) {
      planFailed(sim, start < 0);
      return;
    }
    sim.failStreak = 0;
    m.goalX = g.x[goal];
    m.goalY = g.y[goal];
    m.goalZ = g.z[goal];
    sim.path.count = smoothPath(g, tmp.nodes, n, sim.path.points);
    sim.stuck.reset(sim.feet.x, sim.feet.z);
  };

  /** Starts the short random walk that shakes a bot loose. */
  const startUnstick = (sim: BotSim) => {
    const a = sim.rand() * Math.PI * 2;
    sim.unstick.x = Math.cos(a);
    sim.unstick.z = Math.sin(a);
    sim.unstickUntil = match.match.elapsed + BOTS.unstickTime;
  };

  /**
   * No path: try another goal; after a couple of failures in a row (or straight away when its feet are off the grid)
   * take the random walk too, and after several, put it on the nearest walkable spot (or back at its base), so a bot
   * never stands idle for good.
   */
  const planFailed = (sim: BotSim, offGrid: boolean) => {
    sim.planFails++;
    sim.failStreak++;
    onStuck(sim.mem, match.goals[sim.p.entry.team], match.match.elapsed, sim.rand);
    if (sim.failStreak >= BOTS.rescueAfterFails) {
      sim.failStreak = 0;
      toNearestPath(sim);
    } else if (offGrid || sim.failStreak >= BOTS.unstickAfterFails) startUnstick(sim);
  };

  /** Hide-and-Seek: a hider bot's decision (hideBots.ts): it knows of a seeker it can see, or hears one close by. */
  const hiderThinks = (sim: BotSim, time: number, dt: number) => {
    const hide = match.hide!;
    tmp.thinkRays = BOTS.sightRaysPerThink;
    let n = 0;
    for (const o of match.participants) {
      const i = o.entry.index;
      if (!hide.seeker[i] || isOut(o.state)) continue;
      const d = o.feet.distanceTo(sim.feet);
      if (d > HIDE.alertRange * 2) continue;
      const clear = canSee(sim, o, time);
      if (!clear && d > HIDE.alertRange) continue;
      const t = (sim.threats[n] ??= { x: 0, y: 0, z: 0, yaw: 0, clear: false });
      n++;
      t.x = o.feet.x;
      t.y = o.feet.y;
      t.z = o.feet.z;
      t.yaw = o.yaw;
      t.clear = clear;
    }
    const inp: HiderInput = {
      x: sim.feet.x,
      y: sim.feet.y,
      z: sim.feet.z,
      time,
      dt,
      speed: sim.level.speed * sim.variant.speed,
      hideLeft: hide.phase === 'hide' ? match.match.timeLeft : 0,
      threats: sim.threats.slice(0, n),
      spots: hideSpotFinder(match.nav).spots,
      taken: sims.flatMap((s) => (s !== sim && !s.driven && s.hider.spot && match.hidden(s.index) ? [s.hider.spot] : [])),
    };
    thinkHider(sim.hider, sim.mem, inp, match.goals[sim.p.entry.team], sim.hideLevel, sim.rand);
  };

  /** Rescue: on to the nearest walkable spot, or back to its base when there is none. */
  const toNearestPath = (sim: BotSim) => {
    const g = match.nav;
    const n = nearestNode(g, sim.feet.x, sim.feet.y, sim.feet.z, BOTS.rescueRing);
    if (n < 0) {
      placeAt(sim, match.rescueSpawn(sim.index));
      return;
    }
    match.leftPlace(sim.index);
    sim.feet.set(g.x[n], g.y[n] + 0.05, g.z[n]);
    sim.prevFeet.copy(sim.feet);
    sim.vel.x = sim.vel.z = sim.vy = 0;
    endRide(sim.ride);
    sim.path.count = sim.path.next = 0;
    sim.stuck.reset(sim.feet.x, sim.feet.z);
    sim.parts?.body.setNextKinematicTranslation(sim.feet);
    sim.rescues++;
  };

  /** Looks around (view cone, range, sight rays) and decides what to do. */
  const perceiveAndThink = (sim: BotSim) => {
    const hideLevel = match.hide ? sim.hideLevel : null;
    const hideDt = Math.min(0.5, Math.max(0, match.match.elapsed - sim.hideThought));
    sim.hideThought = match.match.elapsed;
    if (match.hidden(sim.index)) {
      hiderThinks(sim, match.match.elapsed, hideDt);
      return;
    }
    const inp = sim.input;
    // (A seeker bot looks for people from nearer by: its sight is Hide-and-Seek's own.)
    const lvl = hideLevel ? sim.seekLevel : sim.level;
    const time = match.match.elapsed;
    inp.time = time;
    inp.x = sim.feet.x;
    inp.y = sim.feet.y;
    inp.z = sim.feet.z;
    const main = gear.people[sim.index].inv;
    if (main.active === 'main' && main.main) {
      // A pickup blaster: its own paint, nothing to refill.
      inp.shots = main.main.paint;
      inp.tankSize = main.main.paint;
      inp.reloading = false;
    } else {
      inp.shots = sim.tank.shots;
      inp.tankSize = sim.tankCfg.tankSize;
      inp.reloading = sim.tank.reloading > 0;
    }
    inp.hitX = sim.p.hitX;
    inp.hitZ = sim.p.hitZ;
    inp.hitTime = sim.p.hitTime;
    // Just splatted: aware all round for a moment.
    const cone = time - sim.p.hitTime < BRAIN.awareTime ? Math.PI : lvl.viewCone;
    tmp.thinkRays = BOTS.sightRaysPerThink;
    // The current target gets its ray first; the loop below then reuses that answer.
    const tgt = sim.mem.target >= 0 ? match.participants[sim.mem.target] : undefined;
    if (tgt && isTargetable(tgt.state) && inViewCone(sim.feet.x, sim.feet.z, sim.yaw, tgt.feet.x, tgt.feet.z, lvl.viewRange, cone)) canSee(sim, tgt, time);
    // Then the rivals in view, oldest answer first, so every one takes turns at the few rays (sightTurns.ts).
    tmp.sightSim = sim;
    tmp.sightCone = cone;
    tmp.sightRange = lvl.viewRange;
    const turns = sightOrder(match.participants.length, sim.sightAt, sightEligible, tmp.sightTurn);
    for (let k = 0; k < turns && tmp.thinkRays > 0; k++) canSee(sim, match.participants[tmp.sightTurn[k]], time);
    let n = 0;
    let inSight = 0;
    for (const o of match.participants) {
      if (!match.rivals(sim.index, o.entry.index)) continue;
      const targetable = isTargetable(o.state);
      // Out or shielded enemies are never aimed at; only the one it was chasing is noted (so it stops chasing).
      if (!targetable && o.entry.index !== sim.mem.target) continue;
      if (targetable) {
        if (!inViewCone(sim.feet.x, sim.feet.z, sim.yaw, o.feet.x, o.feet.z, lvl.viewRange, cone)) continue;
        if (!canSee(sim, o, time)) continue;
        if (hideLevel) {
          // Someone hiding is noticed only after a moment in clear sight, later when far off or keeping still.
          const need = noticeTime(hideLevel, o.feet.distanceTo(sim.feet), Math.hypot(o.vel.x, o.vel.z) > 0.5, o.look.crouched);
          if (!noticing(sim.seeker, o.entry.index, true, need, hideDt)) continue;
          inSight |= 1 << o.entry.index;
        }
      }
      const e = sim.seen[n++];
      e.index = o.entry.index;
      e.x = o.feet.x;
      e.y = o.feet.y;
      e.z = o.feet.z;
      // (On an escalator they move even while standing still.)
      e.vx = o.vel.x + beltSpeedAt(match.map, o.feet.x, o.feet.y, o.feet.z);
      e.vz = o.vel.z;
      e.h = o.height;
      e.targetable = targetable;
    }
    inp.seenCount = n;
    // Capture the Flag: the flag goal for this decision (botFlag.ts), which the brain follows.
    let flagGoal = null;
    const flags = match.flags;
    const v = flagBits.view;
    if (flags && v) {
      const team = sim.p.entry.team;
      v.index = sim.index;
      v.team = team;
      v.role = flagBits.roles[sim.index] ?? 'attacker';
      v.x = sim.feet.x;
      v.z = sim.feet.z;
      v.own = flags.flags[team];
      v.enemy = flags.flags[team === 'pink' ? 'teal' : 'pink'];
      v.slot = sim.mem.lane;
      v.slots = match.goals[team].lanes.length;
      v.prev = sim.mem.goalKind;
      flagGoal = chooseFlagGoal(v, match.goals[team], flagBits.goal);
    }
    if (hideLevel && board) {
      // The places to check, once they are known (more nooks join in a moment).
      const finder = hideSpotFinder(match.nav);
      if (finder.done && !board.points.length) {
        // (Only the sharpest bots know every nook; the others know every other one, and have to look round for the rest.)
        board.add(sim.p.entry.level === 'tricky' ? finder.spots : finder.spots.filter((_, i) => i % 2 === 0));
        for (const [x, y, z] of match.goals[sim.p.entry.team].attack) board.add([{ x, y, z }]);
        // Whoever ducks down in a ball pit is hidden from afar: seekers wade in and look.
        board.add(pitLooks(match.map.ballPits));
      }
      board.visit(sim.feet.x, sim.feet.y, sim.feet.z, time);
      for (let i = 0; i < match.participants.length; i++) if (!(inSight & (1 << i))) noticing(sim.seeker, i, false, 1, hideDt);
      // Found by someone else meanwhile: nobody to chase.
      if (sim.mem.target >= 0 && !match.rivals(sim.index, sim.mem.target)) sim.mem.target = -1;
      flagGoal = searchGoal(sim.seeker, board, sim.index, sim.feet, hideLevel, time, sim.rand, flagBits.goal);
      // It keeps after whoever it noticed while the tank refills, instead of backing off.
      inp.reloading = false;
      if (sim.tank.reloading > 0) inp.shots = 0;
    }
    const d = think(sim.mem, inp, match.goals[sim.p.entry.team], lvl, match.hide ? hideCfg : brainCfg, sim.rand, flagGoal);
    if (hideLevel) {
      if (sim.tank.reloading > 0) d.reload = false;
      if (d.reload) sim.reloadQueued = true;
      if (!d.hasAim && d.hold) {
        // At a place: once all the way round, instead of watching one side.
        if (sim.seeker.lookFrom !== sim.lookStartFor) {
          sim.lookStartFor = sim.seeker.lookFrom;
          sim.lookStart = sim.yaw;
        }
        const yaw = lookRoundYaw(sim.seeker, sim.lookStart, time);
        d.hasLook = true;
        d.lookX = sim.feet.x - Math.sin(yaw) * 5;
        d.lookZ = sim.feet.z - Math.cos(yaw) * 5;
      } else if (!d.hasAim) {
        // Walking by a ball pit: a glance into it.
        const k = pitBeside(match.map.ballPits, sim.feet);
        if (k >= 0) {
          const r = match.map.ballPits![k].rect;
          d.hasLook = true;
          d.lookX = (r[0] + r[2]) / 2;
          d.lookZ = (r[1] + r[3]) / 2;
        }
      }
      return;
    }
    if (d.reload) sim.reloadQueued = true;
    if (time >= sim.gearAt) {
      sim.gearAt = time + GEAR.botGearEvery;
      thinkGear(sim);
    }
    if (sim.gearTarget && !d.hasAim) aimAtGear(sim);
  };

  /**
   * Gear decisions (Step 2.6, botGear.ts), a couple of times a second: the blaster for the range, walking over to an
   * item worth having when nobody is around, throwing a balloon (or lobbing one over cover), dropping a mine,
   * opening a shield, noticing enemy mines (to walk round them) and, for Buddy and Tricky, enemy shields and mines
   * worth painting down.
   */
  const thinkGear = (sim: BotSim) => {
    const lvl = sim.level;
    const me = gear.people[sim.index];
    const d = sim.mem.out;
    const time = match.match.elapsed;
    const team = match.sides[sim.index];
    // Blaster for the range.
    const dist = d.hasAim ? Math.hypot(d.aimX - sim.feet.x, d.aimZ - sim.feet.z) : Infinity;
    gear.choose(sim.index, preferredSlot(me.inv.main?.id ?? null, dist));
    // Mines noticed: enemy ones within sight distance.
    sim.mineCount = 0;
    for (const mine of gear.mines) {
      if (mine.status === 'gone' || !rivalSides(mine.team, team) || sim.mineCount >= sim.mines.length) continue;
      if (Math.hypot(mine.x - sim.feet.x, mine.z - sim.feet.z) > lvl.mineSight) continue;
      const m = sim.mines[sim.mineCount++];
      m.x = mine.x;
      m.z = mine.z;
    }
    // Items: only when not fighting and not already on the way to one; in Capture the Flag only while the flag goal
    // allows a detour (`flagBits.goal` still holds this bot's goal: thinkGear runs right after its think).
    if (!d.hasAim && sim.mem.goalKind !== 'pickup' && (!match.flags || flagBits.goal.detour)) {
      let n = 0;
      for (const it of gear.items) {
        if (it.status !== 'resting' && it.status !== 'dropped') continue;
        if (it.lockBy === sim.index && it.lockTimer > 0) continue;
        const e = itemsSeen[n++];
        e.index = it.id;
        e.gear = it.gear;
        e.amount = it.amount;
        e.x = it.x;
        e.y = it.y;
        e.z = it.z;
      }
      const k = choosePickup(lvl, me.inv, sim.feet.x, sim.feet.z, itemsSeen, n, sim.rand());
      if (k >= 0) {
        const e = itemsSeen[k];
        goForItem(sim.mem, e.x, e.y, e.z, time);
        sim.pickupsWanted++;
      }
    }
    // The extra item.
    const extra = me.inv.extra?.id ?? null;
    if (extra) {
      const c = extraCtx;
      const tgt = sim.mem.target >= 0 ? match.participants[sim.mem.target] : undefined;
      c.x = sim.feet.x;
      c.y = sim.feet.y;
      c.z = sim.feet.z;
      c.hand = BOTS.muzzle[1] * sim.variant.scale;
      c.seeing = d.hasAim && !!tgt;
      const tx = tgt ? tgt.feet.x : sim.mem.lastSeenX;
      const ty = tgt ? tgt.feet.y : sim.mem.lastSeenY;
      const tz = tgt ? tgt.feet.z : sim.mem.lastSeenZ;
      c.tx = c.seeing ? tx : sim.mem.lastSeenX;
      c.ty = c.seeing ? ty : sim.mem.lastSeenY;
      c.tz = c.seeing ? tz : sim.mem.lastSeenZ;
      c.lostFor = time - sim.mem.lastSeenTime;
      c.holding = d.hold;
      c.sinceSplat = time - sim.p.hitTime;
      const u = extraUse(lvl, extra, c, balloonDef().throwSpeed, PAINT.gravity, sim.rand());
      if (u.use) {
        const yaw = yawToward(u.x - sim.feet.x, u.z - sim.feet.z);
        tmp.dir.x = -Math.sin(yaw);
        tmp.dir.y = 0;
        tmp.dir.z = -Math.cos(yaw);
        tmp.muzzle.x = sim.feet.x;
        tmp.muzzle.y = sim.feet.y + c.hand;
        tmp.muzzle.z = sim.feet.z;
        const throws = extra === 'waterBalloons';
        if (gear.useExtra(sim.index, tmp.muzzle, tmp.dir, throws || extra === 'popShield' ? yaw : sim.yaw, throws ? u.pitch : -1)) {
          sim.extrasUsed++;
          match.fired(sim.index);
        }
      }
    }
    // Enemy shields and mines in the way: paint them down when nobody else is to be fought.
    sim.gearTarget = false;
    if (lvl.shootsGear && !d.hasAim) {
      let best = 14;
      for (const sh of gear.shields) {
        if (sh.gone || !rivalSides(sh.team, team)) continue;
        const dd = Math.hypot(sh.x - sim.feet.x, sh.z - sim.feet.z);
        if (dd < best) {
          best = dd;
          sim.gearTarget = true;
          gearAim.x = sh.x;
          gearAim.y = sh.y + 1.2;
          gearAim.z = sh.z;
        }
      }
      for (let k = 0; k < sim.mineCount; k++) {
        const m = sim.mines[k];
        const dd = Math.hypot(m.x - sim.feet.x, m.z - sim.feet.z);
        if (dd < best && dd > 3) {
          best = dd;
          sim.gearTarget = true;
          gearAim.x = m.x;
          gearAim.y = sim.feet.y + 0.15;
          gearAim.z = m.z;
        }
      }
    }
  };
  const gearAim = useMemo(() => ({ x: 0, y: 0, z: 0 }), []);
  /** Aims (and fires) at the enemy shield or mine chosen in thinkGear. */
  const aimAtGear = (sim: BotSim) => {
    const d = sim.mem.out;
    d.hasAim = true;
    d.aimX = gearAim.x;
    d.aimY = gearAim.y;
    d.aimZ = gearAim.z;
    d.errYaw = d.errPitch = 0;
    d.fire = sim.tank.shots > 0 && sim.tank.reloading <= 0;
    d.hold = true;
    d.strafe = 0;
    d.backOff = false;
  };

  /**
   * Step 3b (host): another device's player. While that device plays it, its poses move it (already through the
   * sanity guard as they arrived, blended a moment behind); a bot takes over while it is gone. Handing the place
   * back (a new spawn epoch where the bot left it) is NetHost's, so it also happens while paused. Returns whether the
   * pose did the step (the bot's own steering is skipped).
   */
  const updateDriven = (sim: BotSim): boolean => {
    const drive = sim.drive;
    const p = sim.p;
    const driven = !!drive && drive.connected;
    if (driven !== sim.driven) {
      sim.driven = driven;
      if (!driven) {
        // Gone: a paint-bot plays the place from here (a flag the person carried drops where they were).
        match.leftPlace(sim.index);
        // (Hide-and-Seek: the paint-bot stays hidden where the person was.)
        sim.hider = freshHider();
        resetBrain(sim.mem, match.goals[p.entry.team], sim.level, match.match.elapsed, sim.rand);
        sim.path.count = sim.path.next = 0;
        sim.pathSerial = -1;
        sim.stuck.reset(sim.feet.x, sim.feet.z);
      }
    }
    if (!driven || !drive) return false;
    endRide(sim.ride);
    const parts = sim.parts!;
    const s = sim.sample;
    // (Hide-and-Seek: a seeker with their eyes covered stays put, whatever their page sends.)
    if (guestMoves(match.held(sim.index), drive.buffer, performance.now() / 1000 - net.hostDelay, s) && !isOut(p.state)) {
      sim.feet.set(s.x, s.y, s.z);
      sim.vel.x = Number.isFinite(s.vx) ? Math.max(-NET.maxSpeed, Math.min(NET.maxSpeed, s.vx)) : 0;
      sim.vel.z = Number.isFinite(s.vz) ? Math.max(-NET.maxSpeed, Math.min(NET.maxSpeed, s.vz)) : 0;
      sim.vy = Number.isFinite(s.vy) ? Math.max(-40, Math.min(40, s.vy)) : 0;
      sim.yaw = Number.isFinite(s.yaw) ? s.yaw : sim.yaw;
      sim.pitch = sanePitch(s.pitch);
      parts.body.setNextKinematicTranslation(sim.feet);
    } else if (isOut(p.state) || match.held(sim.index)) sim.vel.x = sim.vel.z = 0;
    sim.grounded = drive.grounded;
    p.feet.copy(sim.feet);
    p.vel.x = sim.vel.x;
    p.vel.z = sim.vel.z;
    p.yaw = sim.yaw;
    p.height = sim.variant.height;
    const look = p.look;
    look.pitch = sim.pitch;
    look.vy = sim.vy;
    look.grounded = drive.grounded;
    look.crouched = drive.crouched;
    look.aiming = drive.aiming;
    look.special = drive.special;
    look.shots = drive.shots;
    look.away = drive.away;
    return true;
  };

  useBeforePhysicsStep(() => {
    if (!match.running) {
      // Paused or over: everyone stays exactly where they are (and the frame blend has nothing to blend), except
      // other devices' players: their own poses keep moving them (a page held still by a test, a guest still
      // walking in the moment before it hears of the pause).
      for (const sim of sims) {
        sim.prevFeet.copy(sim.feet);
        if (sim.human && sim.parts) updateDriven(sim);
      }
      return;
    }
    const t0 = performance.now();
    const dt = PHYSICS.timeStep;
    const step = ++tmp.step;
    const count = sims.length;
    tmp.sightRays = BOTS.sightRaysPerStep;
    tmp.sightMs = 0;

    // Paths: a few per step, taking turns.
    let served = 0;
    for (let k = 0; k < count && served < BOTS.pathsPerStep; k++) {
      const sim = sims[(tmp.pathCursor + k) % count];
      if (sim.driven || isOut(sim.p.state) || sim.mem.goalSerial === sim.pathSerial) continue;
      const tp = performance.now();
      plan(sim);
      const pm = performance.now() - tp;
      if (pm > match.planMaxMs) match.planMaxMs = pm;
      served++;
    }
    tmp.pathCursor = (tmp.pathCursor + 1) % count;

    for (const sim of sims) {
      const parts = sim.parts;
      if (!parts) continue;
      const p = sim.p;
      const out = isOut(p.state);
      if (out !== sim.wasOut) {
        sim.wasOut = out;
        // Painted out: paint and people pass through while it spins; back on when it respawns.
        parts.collider.setEnabled(!out);
        if (out) startFlop(sim);
      }
      // The tumble: ragdoll (or flop) for a moment, then the get-up blend where it landed, before the respawn.
      if (sim.rig.tumble.phase !== 'off' && stepTumble(sim.rig.tumble, dt, match.ragdolls) === 'getUp') {
        if (sim.ragdoll) sim.rig.beginGetUp(sim.ragdoll.hipsPosition(tmp.v), sim.feet);
        endRagdoll(sim);
      }
      sim.prevFeet.copy(sim.feet);
      if (sim.human && updateDriven(sim)) continue;
      if (out) {
        sim.vel.x = sim.vel.z = 0;
        p.vel.x = p.vel.z = 0;
        continue;
      }
      // Test hooks only (`__match.holdBots`): paint-bots stand still and hold their fire.
      // Hide-and-Seek: seeker bots wait like everyone else's seekers while the others hide.
      if (match.held(sim.index) || (__SPLAT_TESTHOOKS__ && match.botsHeld)) {
        sim.vel.x = sim.vel.z = 0;
        p.vel.x = p.vel.z = 0;
        continue;
      }

      if ((step + sim.thinkPhase) % THINK_EVERY === 0) perceiveAndThink(sim);
      const d = sim.mem.out;

      // Where to go: along the path, or strafing / backing off around the target while trading paint.
      let speed = sim.level.speed * sim.variant.speed;
      const stunned = match.match.elapsed < p.stunUntil;
      if (p.knock.pending) {
        // A Ground Stomp: thrown back and up, then a wobbly moment with no firing.
        p.knock.pending = false;
        sim.vel.x += p.knock.x;
        sim.vel.z += p.knock.z;
        // A stomp throws up as well; a hose's push (y <= 0) only shoves.
        if (p.knock.y > 0) {
          sim.vy = p.knock.y;
          sim.grounded = false;
        }
      }
      sim.wish.x = sim.wish.z = 0;
      // Whether it means to get somewhere (for the stuck watch): any time it is not holding a spot or shaking loose,
      // including while it has no path yet or its path ran out short of the goal.
      let wantsToMove = false;
      if (match.match.elapsed < sim.unstickUntil) {
        sim.wish.x = sim.unstick.x;
        sim.wish.z = sim.unstick.z;
      } else if (stunned) {
        // Knocked off balance: no steering until it finds its feet.
      } else if (d.hold) {
        if (d.hasAim && (d.strafe !== 0 || d.backOff)) {
          strafeDirection(sim.feet.x, sim.feet.z, d.aimX, d.aimZ, d.strafe, d.backOff, sim.wish);
          speed *= BOTS.strafeSpeed;
        } else if (movers && sim.ride.on) {
          // Keeping its place on an escalator: it walks against the steps, instead of being carried off and coming back.
          sim.wish.x = -Math.sign(beltSpeed(movers.escalators[sim.ride.last]));
          speed = Math.min(speed, Math.abs(sim.ride.vx));
        }
      } else {
        const m = sim.mem;
        const gx = m.goalX - sim.feet.x;
        const gz = m.goalZ - sim.feet.z;
        const far = Math.hypot(gx, gz);
        wantsToMove = far > arriveRadiusFor(m.goalKind);
        if (sim.pathSerial === m.goalSerial && !followPath(sim.path, sim.feet.x, sim.feet.z, BOTS.waypointReach, sim.wish) && wantsToMove) {
          // Path walked (or empty) but not there yet: head straight for the goal; the stuck watch catches a wall.
          sim.wish.x = gx / far;
          sim.wish.z = gz / far;
        }
      }
      // Walk round enemy mines it has noticed; heavy gear slows it while firing.
      if (sim.mineCount > 0 && (sim.wish.x !== 0 || sim.wish.z !== 0)) steerAroundMines(sim.feet.x, sim.feet.z, sim.wish, sim.mines, sim.mineCount, mineDef().triggerRadius + 0.8);
      speed *= gear.people[sim.index].moveScale * match.carrierScale(sim.index);
      if (match.map.ballPits && pitAt(match.map.ballPits, sim.feet.x, sim.feet.y, sim.feet.z) >= 0) speed *= BALL_PIT.speedScale;
      accelerate(sim.vel, sim.wish.x, sim.wish.z, speed, stunned ? BOTS.accel * 0.15 : BOTS.accel, dt);
      sim.vy = sim.grounded && sim.vy <= 0 ? -1 : Math.max(sim.vy + PHYSICS.gravity[1] * dt, -40);
      const desired = tmp.desired;
      desired.x = sim.vel.x * dt;
      desired.y = sim.vy * dt;
      desired.z = sim.vel.z * dt;
      // Bots never plan rides, but a stomp or the hose can push one into an elevator: carried while it travels, and
      // walked out of the open side at the next landing (moverRuntime.botCarry).
      let ride = null as ReturnType<MoverRuntime['botCarry']>;
      if (movers) {
        movers.prepare(world);
        ride = movers.botCarry(sim.feet.x, sim.feet.y, sim.feet.z, sim.vy, sim.variant.radius);
        if (ride) {
          sim.feet.x += ride.dx;
          sim.feet.y += ride.dy;
          sim.feet.z += ride.dz;
          parts.collider.setTranslation({ x: sim.feet.x, y: sim.feet.y + sim.variant.radius + capsuleHalfHeight(sim.variant.height, sim.variant.radius), z: sim.feet.z });
          if (ride.riding) {
            if (desired.y < 0) desired.y = 0;
            sim.vy = 0;
          }
          endRide(sim.ride);
        } else {
          const m = carryAlong(sim.ride, movers.escalators, parts.controller, parts.collider, sim.feet, sim.variant.radius + capsuleHalfHeight(sim.variant.height, sim.variant.radius), sim.vy, sim.grounded, movers.advanced, rapier.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_QUERY_GROUPS, sim.crowd);
          if (sim.ride.rail && Math.sign(desired.z) === sim.ride.rail) desired.z = 0;
          if (m) {
            sim.feet.x += m.x;
            sim.feet.y += m.y;
            sim.feet.z += m.z;
          }
        }
      }
      // While carried, skip the cabin's floor slab like the player does: its collider still sits at the step's start
      // height while the controller runs, so a descending bot's carried feet would start inside it and stick fast.
      parts.controller.computeColliderMovement(
        parts.collider, desired, rapier.QueryFilterFlags.EXCLUDE_SENSORS, ride?.riding ? PLAYER_MOVE_GROUPS : MOVE_QUERY_GROUPS, sim.ride.through ? notPeople : undefined);
      const moved = parts.controller.computedMovement();
      sim.grounded = !!ride?.riding || parts.controller.computedGrounded() || (sim.grounded && sim.ride.on && sim.vy <= 0);
      // Like the player: running into a wall drops the into-wall speed, but climbing a step or ramp keeps it.
      const clipped = clipToMovement(sim.vel, desired, moved, dt);
      sim.vel.x = clipped.x;
      sim.vel.z = clipped.z;
      sim.feet.x += moved.x;
      sim.feet.y += moved.y;
      sim.feet.z += moved.z;
      if (sim.feet.y < PLAYER.killY) placeAt(sim, match.rescueSpawn(sim.index));
      else parts.body.setNextKinematicTranslation(sim.feet);

      // Down in the tunnels (knocked into an exit; bots never plan to go there): back up on the nearest path after a while.
      if (match.map.underground && sim.feet.y < match.map.underground.below - 0.6) {
        sim.belowFor += dt;
        if (sim.belowFor > UNDERGROUND.botRescue) {
          sim.belowFor = 0;
          toNearestPath(sim);
        }
      } else sim.belowFor = 0;

      if (sim.stuck.update(sim.feet.x, sim.feet.z, dt, wantsToMove)) {
        // No progress for a while: shuffle off in a random direction for a moment, then head for a new goal.
        sim.stuckCount++;
        startUnstick(sim);
        onStuck(sim.mem, match.goals[p.entry.team], match.match.elapsed, sim.rand);
      }

      // Facing: the target while aiming, a point of interest, or the way it walks.
      let want = sim.yaw;
      if (d.hasAim) want = yawToward(d.aimX - sim.feet.x, d.aimZ - sim.feet.z);
      else if (d.hasLook) want = yawToward(d.lookX - sim.feet.x, d.lookZ - sim.feet.z);
      else if (Math.hypot(sim.vel.x, sim.vel.z) > BOTS.faceMoveSpeed) want = yawToward(sim.vel.x, sim.vel.z);
      sim.yaw = turnToward(sim.yaw, want, BOTS.turnRate * dt);

      // Paint: same tank rules as the player, at the level's share of the fire rate, only when facing the target.
      const aligned = Math.abs(wrapAngle(want - sim.yaw)) < BOTS.fireAlign;
      const gp = gear.people[sim.index];
      const usingMain = gp.inv.active === 'main' && !!gp.inv.main;
      const wantFire = d.fire && d.hasAim && aligned && !stunned;
      const r = stepTank(sim.tank, { triggerHeld: wantFire && !usingMain, reloadPressed: sim.reloadQueued, pulses: 0 }, dt, sim.tankCfg);
      sim.reloadQueued = false;
      sim.tank = r.state;
      for (let k = 0; k < r.fired; k++) fire(sim);
      if (usingMain && stunned) gear.cancel(sim.index); // knocked off balance: a charge or spin-up is lost, nothing fires
      else if (usingMain) {
        // A pickup blaster: hold the trigger (a Long Drip is let go at full charge, so the drop flies), at the
        // level's share of the fire rate like the Paint Popper's tank.
        const def = blasterDef(gp.inv.main!.id);
        const held = wantFire && !(def.mode === 'charge' && gp.trig.charge >= 0.98);
        if (held || gp.trig.charge > 0) aimFrom(sim);
        const t = gear.trigger(sim.index, held, 0, dt, tmp.muzzle, tmp.dir, null, sim.level.fireFraction);
        if (t.fired > 0) {
          match.fired(sim.index);
          sim.shots += t.fired;
        }
      } else gp.moveScale = 1;

      p.feet.copy(sim.feet);
      p.vel.x = sim.vel.x;
      p.vel.z = sim.vel.z;
      p.yaw = sim.yaw;
      p.height = sim.variant.height;
      // Step 3b: how it looks, for the host's snapshots.
      const look = p.look;
      look.pitch = d.hasAim ? Math.atan2(d.aimY - (sim.feet.y + BOTS.muzzle[1] * sim.variant.scale), Math.hypot(d.aimX - sim.feet.x, d.aimZ - sim.feet.z)) : 0;
      look.vy = sim.vy;
      look.grounded = sim.grounded;
      // A hider bot ducks in its spot.
      look.crouched = d.hold && match.hidden(sim.index);
      if (look.crouched) p.height = sim.variant.height * 0.75;
      look.aiming = d.hasAim;
      look.special = 'none';
      look.shots = sim.shots;
      look.away = false;
    }
    const ms = performance.now() - t0;
    match.botStepMs = match.botStepMs * 0.98 + ms * 0.02;
    if (ms > match.botStepMaxMs) match.botStepMaxMs = ms;
    if (tmp.sightMs > match.sightMaxMs) match.sightMaxMs = tmp.sightMs;
  });

  /** Launches one paintball from the bot's blaster towards its aim point, with its level's aim error. */
  const fire = (sim: BotSim) => {
    aimFrom(sim);
    spreadDirection(tmp.dir, PAINT.spread, sim.rand(), sim.rand(), tmp.shot);
    runtime.launch(tmp.muzzle, tmp.shot, sim.index);
    match.fired(sim.index);
    sim.shots++;
  };

  /** Where paint leaves the bot's blaster (tmp.muzzle) and the way to its aim point with its aim error (tmp.dir). */
  const aimFrom = (sim: BotSim) => {
    const d = sim.mem.out;
    const k = sim.variant.scale;
    const mr = BOTS.muzzle[0] * k;
    const mu = BOTS.muzzle[1] * k;
    const mf = BOTS.muzzle[2] * k;
    const s = Math.sin(sim.yaw);
    const c = Math.cos(sim.yaw);
    // Forward (-sin, -cos) and right (cos, -sin) in the camera yaw convention.
    const m = tmp.muzzle;
    m.x = sim.feet.x + c * mr - s * mf;
    m.y = sim.feet.y + mu;
    m.z = sim.feet.z - s * mr - c * mf;
    // The muzzle sticks out past the capsule: pressed against thin cover it can poke through. Check the stretch
    // from the body to the muzzle and launch from just in front of anything in the way instead (the paint then
    // splats on the cover, as it should).
    const cy = sim.feet.y + mu;
    const blocked = blockedAt(sim.feet.x, cy, sim.feet.z, m.x, m.y, m.z, true);
    if (blocked >= 0) {
      const ox = m.x - sim.feet.x;
      const oz = m.z - sim.feet.z;
      const k = Math.max(0, blocked - 0.05) / Math.hypot(ox, oz);
      m.x = sim.feet.x + ox * k;
      m.z = sim.feet.z + oz * k;
    }
    const dx = d.aimX - m.x;
    const dy = d.aimY - m.y;
    const dz = d.aimZ - m.z;
    const yaw = yawToward(dx, dz) + d.errYaw;
    const pitch = Math.atan2(dy, Math.hypot(dx, dz)) + d.errPitch;
    tmp.dir.x = -Math.sin(yaw) * Math.cos(pitch);
    tmp.dir.y = Math.sin(pitch);
    tmp.dir.z = -Math.cos(yaw) * Math.cos(pitch);
  };

  // Drawing: blend between physics steps like the player's camera, then animate each rig (locomotion, aim, flinches,
  // the tumble) with detail by distance: far bots skip look-at, foot planting and springs, and animate every 2nd or
  // 4th frame.
  const camera = useThree((st) => st.camera);
  const groundAt = useMemo(() => (x: number, z: number, ceiling: number) => surfaceHeightAt(match.map, x, z, ceiling), [match]);
  useFrame((_, rawDt) => {
    tmp.sinceStep = (tmp.sinceStep + Math.min(Math.max(rawDt, 0), 0.5)) % PHYSICS.timeStep;
    const alpha = tmp.sinceStep / PHYSICS.timeStep;
    const running = match.running;
    // Animation time is the game time that passed since the last frame (none while paused).
    const now = match.match.elapsed;
    const dt = Math.min(0.1, Math.max(0, now - tmp.lastElapsed));
    tmp.lastElapsed = now;
    const ta = performance.now();
    for (const sim of sims) {
      sim.ragdoll?.setPaused(!running);
      if (sim.ragdoll && running && !sim.ragdoll.sync()) {
        // Fell out of the world (should not happen): finish the tumble with the animated flop instead, freeing the
        // slot and forgetting the sunk pose.
        endRagdoll(sim);
        fallBackToFlop(sim.rig.tumble, match.ragdolls);
        sim.rig.dropRagdollPose();
      }
      const st = sim.p.state;
      const out = isOut(st);
      const d = sim.mem.out;
      const inp = sim.rigInput;
      inp.dt = dt;
      inp.feet.lerpVectors(sim.prevFeet, sim.feet, alpha);
      inp.yaw = sim.yaw;
      inp.vx = sim.vel.x;
      inp.vz = sim.vel.z;
      inp.vy = sim.vy;
      inp.grounded = sim.grounded;
      inp.shots = sim.shots;
      inp.aiming = d.hasAim && !out;
      inp.pitch = d.hasAim ? Math.atan2(d.aimY - (sim.feet.y + BOTS.muzzle[1] * sim.variant.scale), Math.hypot(d.aimX - sim.feet.x, d.aimZ - sim.feet.z)) : 0;
      inp.crouched = sim.p.look.crouched && !out;
      inp.special = 'none';
      inp.out = out;
      inp.shielded = isShielded(st);
      inp.stunned = match.match.elapsed < sim.p.stunUntil;
      inp.face = botFace({ out, stunned: inp.stunned, sinceSplat: match.match.elapsed - sim.splatAt, aiming: d.hasAim });
      const dist = camera.position.distanceTo(inp.feet);
      inp.detail = dist < ANIM.detailDistance ? 0 : dist < ANIM.halfRateDistance ? 1 : dist < ANIM.quarterRateDistance ? 2 : 3;
      inp.distance = dist;
      if (d.hasAim) inp.lookAt = sim.lookAt.set(d.aimX, d.aimY, d.aimZ);
      else if (d.hasLook) inp.lookAt = sim.lookAt.set(d.lookX, sim.feet.y + sim.variant.eyeHeight, d.lookZ);
      else inp.lookAt = null;
      if (sim.driven && sim.drive) {
        // Step 3b: another device's player, as its poses say.
        const look = sim.p.look;
        inp.shots = look.shots;
        inp.aiming = look.aiming && !out;
        inp.pitch = look.pitch;
        inp.crouched = look.crouched;
        inp.special = out ? 'none' : look.special;
        inp.lookAt = null;
        inp.face = botFace({ out, stunned: inp.stunned, sinceSplat: match.match.elapsed - sim.splatAt, aiming: look.aiming });
      }
      inp.groundAt = groundAt;
      sim.rig.holdGear(match.hidden(sim.index) ? 'none' : activeGear(gear.people[sim.index].inv), match.paintColor(sim.index));
      sim.rig.update(inp);
      sim.rig.root.visible = match.showsBody(sim.index);
      if (sim.tag) {
        sim.tag.position.set(inp.feet.x, inp.feet.y + sim.variant.height + 0.35, inp.feet.z);
        sim.tag.visible = !out && match.showsTag(sim.index);
      }
    }
    const ms = performance.now() - ta;
    match.botAnimMs = match.botAnimMs * 0.95 + ms * 0.05;
    if (running && ms > match.botAnimMaxMs) match.botAnimMaxMs = ms;
  });

  // Step 3b: where each one's blaster tip is drawn (paint fired for it elsewhere starts there).
  useEffect(() => {
    const byIndex = new Map(sims.map((s) => [s.index, s]));
    runtime.muzzleOf = (index, out) => {
      const sim = byIndex.get(index);
      if (!sim) return false;
      sim.rig.muzzleWorld(out);
      return true;
    };
    return () => {
      runtime.muzzleOf = null;
    };
  }, [runtime, sims]);

  // Test hooks: what each bot is doing (dev server with ?testhooks only).
  useEffect(() => {
    match.inspectBots = () =>
      sims.map((s) => ({
        index: s.index,
        name: s.p.entry.name,
        human: s.human,
        driven: s.driven,
        team: s.p.entry.team,
        feet: s.feet.toArray().map((x) => +x.toFixed(2)),
        yaw: +s.yaw.toFixed(2),
        mode: s.mem.mode,
        role: s.mem.role,
        flagRole: match.flags ? (flagBits.roles[s.index] ?? null) : null,
        goal: s.mem.goalKind,
        target: s.mem.target,
        hits: s.p.state.target.hits,
        status: s.p.state.target.status,
        shield: +s.p.state.shield.toFixed(2),
        shots: s.shots,
        paint: s.tank.shots,
        path: s.path.count - s.path.next,
        waypoint: s.path.next < s.path.count ? Array.from(s.path.points.subarray(s.path.next * 3, s.path.next * 3 + 3)).map((x) => +x.toFixed(2)) : null,
        vel: [+s.vel.x.toFixed(2), +s.vy.toFixed(2), +s.vel.z.toFixed(2)],
        grounded: s.grounded,
        hold: s.mem.out.hold,
        stuck: s.stuckCount,
        planFails: s.planFails,
        rescues: s.rescues,
        hiding: match.hide ? { hidden: match.hidden(s.index), spot: s.hider.spot, running: s.hider.running, following: s.seeker.following, place: s.seeker.place } : null,
        size: s.variant.size,
        look: { hat: s.variant.hat, antenna: s.variant.antenna, backpack: s.variant.backpack, goggles: s.variant.goggles },
        stunned: match.stunned(s.index),
        hitReactions: s.hitReactions,
        knocks: s.knocks,
        ragdoll: !!s.ragdoll,
        ragdollHipsY: s.ragdoll ? +s.ragdoll.hipsPosition(new Vector3()).y.toFixed(2) : null,
        anim: s.rig.inspect(),
        gear: {
          active: activeGear(gear.people[s.index].inv),
          extra: gear.people[s.index].inv.extra?.id ?? null,
          extrasUsed: s.extrasUsed,
          pickupsWanted: s.pickupsWanted,
          taken: gear.people[s.index].walkedTakes,
          minesNoticed: s.mineCount,
          shootingGear: s.gearTarget,
        },
      }));
    return () => {
      match.inspectBots = null;
    };
  }, [match, sims, gear, flagBits]);

  return (
    <>
      {sims.map((s) => (
        <BotBody key={s.index} rig={s.rig} color={match.paintColor(s.index)} name={s.p.entry.name} friendly={!match.spectator && !match.rivals(match.me, s.index)} tagRef={(t) => void (s.tag = t)} />
      ))}
    </>
  );
}
