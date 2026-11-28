import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { Quaternion, Vector3 } from 'three';
import { BOT_LEVELS, BOTS, BRAIN, CHARACTER, PAINT, PHYSICS, PLAYER, type BotLevel } from '../../config/constants';
import type { MatchRuntime, Participant } from '../match/matchRuntime';
import { isOut, isShielded, isTargetable } from '../match/splatState';
import { spreadDirection, type Vec3Like } from '../paint/ballistics';
import { PAINT_RAY_GROUPS } from '../paint/paintGroups';
import type { PaintRuntime } from '../paint/paintRuntime';
import { paintSurfaces } from '../paint/paintSurfaces';
import { fullTank, stepTank, type TankConfig, type TankState } from '../paint/tank';
import { outProgress } from '../paint/targetState';
import { buddySurface } from '../paint/Targets';
import { clipToMovement } from '../player/movementMath';
import { freshWobble, inPlayPose, outPose, startWobble, type Wobble, type WobblePose } from '../paint/wobble';
import type { SpawnPoint } from '../world/mapTypes';
import {
  createMemory,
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
import { makeBotKit } from './botKit';
import { accelerate, followPath, StuckWatch, strafeDirection, type PathCursor } from './botMotion';
import { nearestNode } from './navGrid';
import { NavSearch, smoothPath } from './navPath';
import { BOT_BLOBS, emptyBotView, PaintBot, type BotView } from './PaintBot';

type CharacterController = ReturnType<ReturnType<typeof useRapier>['world']['createCharacterController']>;

const HALF = (BOTS.height - 2 * BOTS.radius) / 2;
const THINK_EVERY = Math.max(1, Math.round(1 / PHYSICS.timeStep / BOTS.thinkRate));
const Z_AXIS = new Vector3(0, 0, 1);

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
  grounded: boolean;
  yaw: number;
  mem: BotMemory;
  path: PathCursor;
  /** Goal serial the current path was planned for. */
  pathSerial: number;
  stuck: StuckWatch;
  /** Plans that failed in a row (no walkable spot near it or its goal, or no path): see `planFailed`. */
  failStreak: number;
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
  // Counters for the test hooks.
  shots: number;
  stuckCount: number;
  planFails: number;
  rescues: number;
  // Drawing.
  view: BotView;
  wobble: Wobble;
  pose: WobblePose;
  walkPhase: number;
  walkAmp: number;
  recoil: number;
  seenShots: number;
  nextBlob: number;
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
export function Bots({ match, runtime }: { match: MatchRuntime; runtime: PaintRuntime }) {
  const { world, rapier } = useRapier();
  const kit = useMemo(() => makeBotKit(), []);
  useLayoutEffect(() => () => kit.dispose(), [kit]);
  const search = useMemo(() => new NavSearch(match.nav), [match]);

  const sims = useMemo<BotSim[]>(
    () =>
      match.participants
        .filter((p) => !p.entry.isPlayer)
        .map((p, k) => {
          const level = BOT_LEVELS[p.entry.level];
          const sp = match.startSpawn(p.entry.index);
          const feet = new Vector3(sp.position[0], sp.position[1] + PLAYER.spawnLift, sp.position[2]);
          const enemies = match.participants.filter((o) => o.entry.team !== p.entry.team).length;
          let seed = (p.entry.index * 2654435761) >>> 0;
          const rand = () => {
            seed = (seed + 0x6d2b79f5) >>> 0;
            let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
          };
          const tankCfg = { tankSize: PAINT.tankSize, fireRate: PAINT.fireRate * level.fireFraction, reloadTime: PAINT.reloadTime };
          const seen = Array.from({ length: enemies }, () => ({ index: -1, x: 0, y: 0, z: 0, vx: 0, vz: 0, targetable: false }));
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
            grounded: false,
            yaw: sp.yaw,
            mem: createMemory(),
            path: { points: new Float32Array(BOTS.maxWaypoints * 3), count: 0, next: 0 },
            pathSerial: -1,
            stuck: new StuckWatch(BOTS.stuckTime, BOTS.stuckDistance),
            failStreak: 0,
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
            shots: 0,
            stuckCount: 0,
            planFails: 0,
            rescues: 0,
            view: emptyBotView(),
            wobble: freshWobble(k * 1.7),
            pose: { rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 },
            walkPhase: k,
            walkAmp: 0,
            recoil: 0,
            seenShots: 0,
            nextBlob: 0,
          };
          resetBrain(sim.mem, match.goals[p.entry.team], level, 0, rand);
          return sim;
        }),
    [match],
  );

  const brainCfg = useMemo<BrainConfig>(
    () => ({
      lowPaint: BOTS.lowPaint,
      minRange: BOTS.minRange,
      chaseTime: BOTS.chaseTime,
      muzzleSpeed: PAINT.muzzleSpeed,
      gravity: PAINT.gravity,
      aimHeight: BOTS.aimHeight,
      fireHeight: BOTS.muzzle[1],
    }),
    [],
  );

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
      n: new Vector3(),
      q: new Quaternion(),
      q2: new Quaternion(),
      step: 0,
      pathCursor: 0,
      sinceStep: 0,
      /** Line-of-sight rays left this physics step, and in the current think. */
      sightRays: 0,
      thinkRays: 0,
      sightMs: 0,
      /** Rays cast in all (for the test hooks). */
      raysCast: 0,
    }),
    [],
  );

  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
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
    const wanted = age >= BOTS.sightRefresh;
    if (!wanted || tmp.thinkRays <= 0 || tmp.sightRays <= 0 || tmp.sightMs >= BOTS.sightBudgetMs) return age < BOTS.sightReuse && sim.sightClear[i] === 1;
    tmp.thinkRays--;
    tmp.sightRays--;
    tmp.raysCast++;
    const t0 = performance.now();
    const clear = blockedAt(sim.feet.x, sim.feet.y + BOTS.eyeHeight, sim.feet.z, o.feet.x, o.feet.y + BOTS.aimHeight, o.feet.z, false) < 0;
    tmp.sightMs += performance.now() - t0;
    sim.sightClear[i] = clear ? 1 : 0;
    sim.sightAt[i] = time;
    return clear;
  };

  /** Puts a bot at a spawn point, fresh: full tank, new brain, no paint on it. */
  const placeAt = (sim: BotSim, sp: SpawnPoint) => {
    sim.feet.set(sp.position[0], sp.position[1] + PLAYER.spawnLift, sp.position[2]);
    sim.prevFeet.copy(sim.feet);
    sim.vel.x = sim.vel.z = sim.vy = 0;
    sim.yaw = sp.yaw;
    sim.tank = fullTank(sim.tankCfg);
    sim.path.count = sim.path.next = 0;
    sim.pathSerial = -1;
    sim.failStreak = 0;
    sim.unstickUntil = -1;
    sim.stuck.reset(sim.feet.x, sim.feet.z);
    resetBrain(sim.mem, match.goals[sim.p.entry.team], sim.level, match.match.elapsed, sim.rand);
    sim.wobble.since = 0;
    sim.nextBlob = 0;
    for (const b of sim.view.blobs) if (b) b.visible = false;
    const parts = sim.parts;
    if (parts) {
      parts.body.setTranslation(sim.feet, true);
      parts.body.setNextKinematicTranslation(sim.feet);
      world.propagateModifiedBodyPositionsToColliders();
    }
  };

  // Bodies, colliders and character controllers.
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    for (const sim of sims) {
      const { x, y, z } = sim.feet;
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
      body.userData = { role: 'bot', participant: sim.index };
      const collider = world.createCollider(rapier.ColliderDesc.capsule(HALF, BOTS.radius).setTranslation(0, BOTS.radius + HALF, 0), body);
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
      sim.p.onSplat = (point, shooter) => {
        // A paint blob where it hit, in the shooter's colour, carried along by the wobble and spin.
        const w = sim.view.body;
        const blob = sim.view.blobs[sim.nextBlob % BOT_BLOBS];
        sim.nextBlob++;
        if (!w || !blob) return;
        w.updateWorldMatrix(true, false);
        const local = w.worldToLocal(tmp.v.copy(point));
        buddySurface(local, tmp.n);
        blob.position.copy(local).addScaledVector(tmp.n, 0.008);
        tmp.q.setFromUnitVectors(Z_AXIS, tmp.n);
        tmp.q2.setFromAxisAngle(Z_AXIS, sim.rand() * Math.PI * 2);
        blob.quaternion.copy(tmp.q).multiply(tmp.q2);
        blob.scale.setScalar(0.3 + sim.rand() * 0.14);
        blob.material = kit.team[match.roster[shooter].team].paint;
        blob.visible = true;
      };
      cleanups.push(() => {
        unregister();
        sim.p.respawnAt = null;
        sim.p.onSplat = null;
        sim.parts = null;
        world.removeCharacterController(controller);
        if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
      });
    }
    return () => cleanups.forEach((c) => c());
  }, [world, rapier, sims, match, kit]);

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
      const g = match.nav;
      const n = nearestNode(g, sim.feet.x, sim.feet.y, sim.feet.z, BOTS.rescueRing);
      if (n < 0) {
        placeAt(sim, match.startSpawn(sim.index));
        return;
      }
      sim.feet.set(g.x[n], g.y[n] + 0.05, g.z[n]);
      sim.prevFeet.copy(sim.feet);
      sim.vel.x = sim.vel.z = sim.vy = 0;
      sim.path.count = sim.path.next = 0;
      sim.stuck.reset(sim.feet.x, sim.feet.z);
      sim.parts?.body.setNextKinematicTranslation(sim.feet);
      sim.rescues++;
    } else if (offGrid || sim.failStreak >= BOTS.unstickAfterFails) startUnstick(sim);
  };

  /** Looks around (view cone, range, sight rays) and decides what to do. */
  const perceiveAndThink = (sim: BotSim) => {
    const inp = sim.input;
    const lvl = sim.level;
    const time = match.match.elapsed;
    inp.time = time;
    inp.x = sim.feet.x;
    inp.y = sim.feet.y;
    inp.z = sim.feet.z;
    inp.shots = sim.tank.shots;
    inp.reloading = sim.tank.reloading > 0;
    inp.hitX = sim.p.hitX;
    inp.hitZ = sim.p.hitZ;
    inp.hitTime = sim.p.hitTime;
    // Just splatted: aware all round for a moment.
    const cone = time - sim.p.hitTime < BRAIN.awareTime ? Math.PI : lvl.viewCone;
    tmp.thinkRays = BOTS.sightRaysPerThink;
    // The current target gets its ray first; the loop below then reuses that answer.
    const tgt = sim.mem.target >= 0 ? match.participants[sim.mem.target] : undefined;
    if (tgt && isTargetable(tgt.state) && inViewCone(sim.feet.x, sim.feet.z, sim.yaw, tgt.feet.x, tgt.feet.z, lvl.viewRange, cone)) canSee(sim, tgt, time);
    let n = 0;
    for (const o of match.participants) {
      if (o.entry.team === sim.p.entry.team) continue;
      const targetable = isTargetable(o.state);
      // Out or shielded enemies are never aimed at; only the one it was chasing is noted (so it stops chasing).
      if (!targetable && o.entry.index !== sim.mem.target) continue;
      if (targetable) {
        if (!inViewCone(sim.feet.x, sim.feet.z, sim.yaw, o.feet.x, o.feet.z, lvl.viewRange, cone)) continue;
        if (!canSee(sim, o, time)) continue;
      }
      const e = sim.seen[n++];
      e.index = o.entry.index;
      e.x = o.feet.x;
      e.y = o.feet.y;
      e.z = o.feet.z;
      e.vx = o.vel.x;
      e.vz = o.vel.z;
      e.targetable = targetable;
    }
    inp.seenCount = n;
    const d = think(sim.mem, inp, match.goals[sim.p.entry.team], lvl, brainCfg, sim.rand);
    if (d.reload) sim.reloadQueued = true;
  };

  useBeforePhysicsStep(() => {
    if (!match.running) {
      // Paused or over: everyone stays exactly where they are (and the frame blend has nothing to blend).
      for (const sim of sims) sim.prevFeet.copy(sim.feet);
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
      if (isOut(sim.p.state) || sim.mem.goalSerial === sim.pathSerial) continue;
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
        if (out) startWobble(sim.wobble);
      }
      sim.prevFeet.copy(sim.feet);
      if (out) {
        sim.vel.x = sim.vel.z = 0;
        p.vel.x = p.vel.z = 0;
        continue;
      }

      if ((step + sim.thinkPhase) % THINK_EVERY === 0) perceiveAndThink(sim);
      const d = sim.mem.out;

      // Where to go: along the path, or strafing / backing off around the target while trading paint.
      let speed = sim.level.speed;
      sim.wish.x = sim.wish.z = 0;
      // Whether it means to get somewhere (for the stuck watch): any time it is not holding a spot or shaking loose,
      // including while it has no path yet or its path ran out short of the goal.
      let wantsToMove = false;
      if (match.match.elapsed < sim.unstickUntil) {
        sim.wish.x = sim.unstick.x;
        sim.wish.z = sim.unstick.z;
      } else if (d.hold) {
        if (d.hasAim && (d.strafe !== 0 || d.backOff)) {
          strafeDirection(sim.feet.x, sim.feet.z, d.aimX, d.aimZ, d.strafe, d.backOff, sim.wish);
          speed *= BOTS.strafeSpeed;
        }
      } else {
        const m = sim.mem;
        const gx = m.goalX - sim.feet.x;
        const gz = m.goalZ - sim.feet.z;
        const far = Math.hypot(gx, gz);
        wantsToMove = far > BRAIN.arriveRadius;
        if (sim.pathSerial === m.goalSerial && !followPath(sim.path, sim.feet.x, sim.feet.z, BOTS.waypointReach, sim.wish) && wantsToMove) {
          // Path walked (or empty) but not there yet: head straight for the goal; the stuck watch catches a wall.
          sim.wish.x = gx / far;
          sim.wish.z = gz / far;
        }
      }
      accelerate(sim.vel, sim.wish.x, sim.wish.z, speed, BOTS.accel, dt);
      sim.vy = sim.grounded ? -1 : Math.max(sim.vy + PHYSICS.gravity[1] * dt, -40);
      const desired = tmp.desired;
      desired.x = sim.vel.x * dt;
      desired.y = sim.vy * dt;
      desired.z = sim.vel.z * dt;
      parts.controller.computeColliderMovement(parts.collider, desired, rapier.QueryFilterFlags.EXCLUDE_SENSORS);
      const moved = parts.controller.computedMovement();
      sim.grounded = parts.controller.computedGrounded();
      // Like the player: running into a wall drops the into-wall speed, but climbing a step or ramp keeps it.
      const clipped = clipToMovement(sim.vel, desired, moved, dt);
      sim.vel.x = clipped.x;
      sim.vel.z = clipped.z;
      sim.feet.x += moved.x;
      sim.feet.y += moved.y;
      sim.feet.z += moved.z;
      if (sim.feet.y < PLAYER.killY) placeAt(sim, match.startSpawn(sim.index));
      else parts.body.setNextKinematicTranslation(sim.feet);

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
      const r = stepTank(sim.tank, { triggerHeld: d.fire && d.hasAim && aligned, reloadPressed: sim.reloadQueued, pulses: 0 }, dt, sim.tankCfg);
      sim.reloadQueued = false;
      sim.tank = r.state;
      for (let k = 0; k < r.fired; k++) fire(sim);

      p.feet.copy(sim.feet);
      p.vel.x = sim.vel.x;
      p.vel.z = sim.vel.z;
      p.yaw = sim.yaw;
    }
    const ms = performance.now() - t0;
    match.botStepMs = match.botStepMs * 0.98 + ms * 0.02;
    if (ms > match.botStepMaxMs) match.botStepMaxMs = ms;
    if (tmp.sightMs > match.sightMaxMs) match.sightMaxMs = tmp.sightMs;
  });

  /** Launches one paintball from the bot's blaster towards its aim point, with its level's aim error. */
  const fire = (sim: BotSim) => {
    const d = sim.mem.out;
    const [mr, mu, mf] = BOTS.muzzle;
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
    spreadDirection(tmp.dir, PAINT.spread, sim.rand(), sim.rand(), tmp.shot);
    runtime.launch(m, tmp.shot, sim.index);
    match.fired(sim.index);
    sim.shots++;
  };

  // Drawing: blend between physics steps like the player's camera, then walk, recoil, wobble and the shield bubble.
  useFrame((_, rawDt) => {
    tmp.sinceStep = (tmp.sinceStep + Math.min(Math.max(rawDt, 0), 0.5)) % PHYSICS.timeStep;
    const alpha = tmp.sinceStep / PHYSICS.timeStep;
    const running = match.running;
    const dt = running ? Math.min(rawDt, 0.1) : 0;
    for (const sim of sims) {
      const v = sim.view;
      if (!v.root || !v.body) continue;
      v.root.position.lerpVectors(sim.prevFeet, sim.feet, alpha);
      v.root.rotation.set(0, sim.yaw, 0);
      const st = sim.p.state;
      const out = isOut(st);
      const speed = Math.hypot(sim.vel.x, sim.vel.z);
      sim.walkAmp += (Math.min(1, speed / 3) - sim.walkAmp) * Math.min(1, dt * 10);
      sim.walkPhase += speed * dt * 3.4;
      if (sim.shots !== sim.seenShots) {
        sim.recoil = 1;
        sim.seenShots = sim.shots;
      }
      sim.recoil *= Math.exp(-14 * dt);
      const pose = out ? outPose(sim.wobble, outProgress(st.target, sim.p.rules), dt, sim.pose) : inPlayPose(sim.wobble, dt, sim.pose, 0.6);
      const a = sim.walkAmp;
      const ph = sim.walkPhase;
      // Waddle: a side-to-side roll and a bob with each step.
      v.body.rotation.set(pose.rx, pose.ry, pose.rz + Math.sin(ph) * 0.09 * a);
      v.body.scale.set(pose.sx, pose.sy, pose.sz);
      v.body.position.y = Math.abs(Math.sin(ph)) * 0.06 * a;
      if (v.footL && v.footR) {
        v.footL.position.z = -0.04 + Math.sin(ph) * 0.16 * a;
        v.footR.position.z = -0.04 - Math.sin(ph) * 0.16 * a;
        v.footL.position.y = 0.07 + Math.max(0, Math.cos(ph)) * 0.06 * a;
        v.footR.position.y = 0.07 + Math.max(0, -Math.cos(ph)) * 0.06 * a;
      }
      if (v.waveArm) v.waveArm.rotation.z = -0.6 - Math.sin(ph * 0.5 + sim.wobble.t * 3) * 0.25;
      if (v.blaster) {
        v.blaster.position.z = -0.28 + sim.recoil * 0.08;
        v.blaster.rotation.x = sim.recoil * 0.25;
      }
      if (v.bubble) {
        const shielded = isShielded(st);
        v.bubble.visible = shielded;
        if (shielded) {
          const pulse = 1 + Math.sin(sim.wobble.t * 6) * 0.03;
          v.bubble.scale.set(0.78 * pulse, 1.08 * pulse, 0.78 * pulse);
        }
      }
    }
  });

  // Test hooks: what each bot is doing (dev server with ?testhooks only).
  useEffect(() => {
    match.inspectBots = () =>
      sims.map((s) => ({
        index: s.index,
        name: s.p.entry.name,
        team: s.p.entry.team,
        feet: s.feet.toArray().map((x) => +x.toFixed(2)),
        yaw: +s.yaw.toFixed(2),
        mode: s.mem.mode,
        role: s.mem.role,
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
      }));
    return () => {
      match.inspectBots = null;
    };
  }, [match, sims]);

  return (
    <>
      {sims.map((s) => (
        <PaintBot key={s.index} view={s.view} kit={kit} team={s.p.entry.team} name={s.p.entry.name} friendly={s.p.entry.team === match.roster[0].team} seed={s.index} />
      ))}
    </>
  );
}
