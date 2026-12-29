import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { Vector3 } from 'three';
import { BALL_PIT, BOB, CAMERA, CHARACTER, MOVE, PHYSICS, PLAYER, RAGDOLL, SKILL_TUNING, THIRD_PERSON, PAINT } from '../../config/constants';
import { useMouseLook } from '../../hooks/useMouseLook';
import { useMoveInput } from '../../hooks/useMoveInput';
import { mergedMoveKeys, stickAxis } from '../../input/inputState';
import { useGameStore } from '../../state/gameStore';
import { restInput, type CharacterRig, type RigInput, type Special } from '../characters/CharacterRig';
import { characterLook, makeCharacterRig } from '../characters/characterRigs';
import { getCharacter, SKILLS } from '../characters/characters';
import { Ragdoll } from '../characters/ragdoll';
import { botFace } from '../characters/botVariants';
import { endTumble, fallBackToFlop, RagdollBudget, startTumble, stepTumble } from '../characters/ragdollState';
import { fireRateBoost, freshSkill, hoverGravityScale, onPad, pounceVelocity, slideSpeed, stompKnock, superJumpSpeed, tickSkill, useSkill, type BouncePad } from '../characters/skills';
import { useCharacterKit } from '../characters/useCharacterKit';
import { useDeferredDispose } from '../characters/useRigDisposal';
import { playBoing, playSmallBoing } from '../audio/gameSounds';
import type { MatchRuntime } from '../match/matchRuntime';
import { isOut, isShielded } from '../match/splatState';
import { CAPSULE_GROUPS, MOVE_QUERY_GROUPS, PLAYER_MOVE_GROUPS } from '../paint/paintGroups';
import { paintSurfaces } from '../paint/paintSurfaces';
import type { GameMap, SpawnPoint } from '../world/mapTypes';
import type { MoverRuntime } from '../world/moverRuntime';
import { noGearAt } from '../world/noGear';
import { carryAlong, crowdOf } from '../world/escalatorMove';
import { endRide, freshRide } from '../world/escalatorRide';
import { surfaceHeightAt } from '../world/surface';
import { padBounce } from '../world/bouncePadRules';
import { freshClimb, stepClimb } from '../world/climb';
import { freshTrap, pitAt, stepTrapdoor } from '../world/ballPit';
import { pitDoors } from '../world/ballPitRuntime';
import { SkillEffects, type SkillFx } from './SkillEffects';
import { exposePlayerTestHooks } from './testHooks';
import {
  addStepRise,
  steepRise,
  bobOffset,
  capsuleHalfHeight,
  clampDt,
  clipToMovement,
  damp,
  eyeHeightFor,
  isSprinting,
  landingDip,
  REST_BOB,
  REST_VERTICAL,
  stepBob,
  stepHorizontal,
  stepVertical,
  targetSpeed,
  wishDirection,
  NO_KEYS,
  type Vec2,
} from './movementMath';

type CharacterController = ReturnType<ReturnType<typeof useRapier>['world']['createCharacterController']>;

/** Practice has no match, so its tumbles (none: nobody paints you out there) share this budget. */
const practiceRagdolls = new RagdollBudget();

/** The simulation state the fixed physics step owns. */
export interface PlayerSim {
  /** Bottom of the capsule after the latest step, and before it (the camera blends between the two). */
  feet: Vector3;
  prevFeet: Vector3;
  vel: Vec2;
  vertical: typeof REST_VERTICAL;
  grounded: boolean;
  crouched: boolean;
  hitCeiling: boolean;
  /** The jump-press count already handled (see useMoveInput). */
  jumpSeen: number;
  /** Downward speed at the latest landing, until the camera has turned it into a dip. */
  landingSpeed: number;
  /** Stair steps climbed since the last frame (m), until the camera has turned them into a smoothing lag. */
  stepRise: number;
  /** The skill-press count already handled, and the skill's full-body move while it lasts. */
  skillSeen: number;
  special: Special;
  /** Belly Slide: the way it goes and how far into it (s). */
  slideYaw: number;
  slideT: number;
  /** Painted out last step (to start the tumble once). */
  wasOut: boolean;
  /** The latest splat's travel direction (the ragdoll is thrown that way). */
  hitDirX: number;
  hitDirZ: number;
  /** Match time of the latest splat, and the shots count and time when the face last saw a shot (expressions). */
  splatAt: number;
  shotSeen: number;
  shotAt: number;
  /** Jumps that left the ground (the test hooks read it; a slow headless browser can miss the moment in the air). */
  takeoffs: number;
}

/**
 * The player's eye in the latest physics step (feet plus the current eye height, without the purely visual bob,
 * dip and stair smoothing). The paint system launches paintballs from here, so a shot leaves from where the
 * player is in the simulation, not from the camera's position blended for the previous frame.
 */
export interface PlayerEye {
  position: Vector3;
  /** False until the player's first physics step. */
  ready: boolean;
  /** Fire-rate multiplier from a skill (Overclock), 1 normally. */
  fireBoost: number;
  /** The player's animated character (drawn in third person; paint leaves its blaster there). */
  rig: CharacterRig | null;
  /** Shots fired (the paint system counts them; the rig kicks on each). */
  shots: number;
  /** The player's capsule collider handle (the third-person aim ray looks past it). */
  collider: number;
  /** Step 2.6: feet after the latest step; walking speed share from heavy gear while firing (set by the paint
   *  system); the Long Drip's charge (0..1: the camera zooms in). */
  feet: Vector3;
  moveScale: number;
  charge: number;
  /** How the body moves after the latest step, for its sounds (audio/Soundscape.tsx), in Practice too. */
  motion: { vx: number; vy: number; grounded: boolean; crouched: boolean; special: Special };
  /** Skill presses refused because Bloop's pad would go down over an elevator or on an escalator, and why the latest was
   *  (the paint system shows it as a toast). */
  refusals: number;
  refusedFor: string;
}

export const newPlayerEye = (): PlayerEye => ({ position: new Vector3(), ready: false, fireBoost: 1, rig: null, shots: 0, collider: -1, feet: new Vector3(), moveScale: 1, charge: 0, motion: { vx: 0, vy: 0, grounded: true, crouched: false, special: 'none' }, refusals: 0, refusedFor: '' });

/** Between the physics step (-1) and default frame callbacks (0): sky, grass and scatter culling read this frame's camera. */
const CAMERA_PRIORITY = -0.5;

/**
 * The player: a Rapier capsule moved by the kinematic character controller (walls, props and cover
 * block it; it climbs steps and ramps), plus the camera at its eyes.
 *
 * Timing: movement runs in the fixed 60 Hz physics step (useBeforePhysicsStep), so it behaves the same at
 * any frame rate and the kinematic body is moved exactly once per step. Each render frame then places the
 * camera between the last two step positions, the same interpolation Rapier applies to meshes, so motion
 * stays smooth on 120/144 Hz screens. Eye height, bob and the landing dip are purely visual and run per frame.
 */
/**
 * In a match round (`match` given) the player is participant 0 of the match: its capsule is registered so paint can hit
 * it, it is frozen while painted out (the view tilts over), and the match puts it back at the team base.
 */
export function Player({ spawn, eye, match = null, map, movers = null }: { spawn: SpawnPoint; eye?: PlayerEye; match?: MatchRuntime | null; map?: GameMap; movers?: MoverRuntime | null }) {
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const look = useMouseLook({ yaw: spawn.yaw, pitch: 0 }, CAMERA_PRIORITY);
  const input = useMoveInput();
  // The character picked on the start screen (the Player is keyed by it, so this never changes while mounted).
  const def = useMemo(() => getCharacter(useGameStore.getState().characterId), []);
  const skillDef = SKILLS[def.skill];
  const dims = useMemo(
    () => ({
      radius: def.radius,
      standHalf: capsuleHalfHeight(def.height, def.radius),
      crouchHalf: capsuleHalfHeight(def.height * (PLAYER.crouchHeight / PLAYER.height), def.radius),
      eyeHeight: def.eyeHeight,
      crouchEyeHeight: def.eyeHeight * (PLAYER.crouchEyeHeight / PLAYER.eyeHeight),
    }),
    [def],
  );
  const STAND_HALF = dims.standHalf;
  const CROUCH_HALF = dims.crouchHalf;
  /** Movement tuning with this character's speed and jump. */
  const move = useMemo(
    () => ({ ...MOVE, walkSpeed: MOVE.walkSpeed * def.speed, sprintSpeed: MOVE.sprintSpeed * def.speed, crouchSpeed: MOVE.crouchSpeed * def.speed, jumpHeight: def.jumpHeight }),
    [def],
  );
  /** The same, wading through a ball pit: slower, and a lower jump. */
  const wading = useMemo(
    () => ({ ...move, walkSpeed: move.walkSpeed * BALL_PIT.speedScale, sprintSpeed: move.sprintSpeed * BALL_PIT.speedScale, crouchSpeed: move.crouchSpeed * BALL_PIT.speedScale, jumpHeight: move.jumpHeight * BALL_PIT.jumpScale }),
    [move],
  );
  // Climbing nets and ladders, and the ball pits' secret trapdoors (world/climb.ts, world/ballPit.ts).
  const climb = useRef(freshClimb());
  const trap = useRef(freshTrap());
  // The escalator under the feet, carrying them along (world/escalatorRide.ts).
  const steps = useRef(freshRide());
  const crowd = useMemo(() => (match ? crowdOf(world, match, match.me, () => ({ radius: dims.radius, height: 2 * (dims.radius + (sim.current.crouched ? dims.crouchHalf : dims.standHalf)) })) : null), [match, world, dims]);
  const notPeople = useMemo(() => (c: RapierCollider) => !crowd?.isPerson(c), [crowd]);
  const kit = useCharacterKit();
  // In a match, this device's place in it (0 on one device; Step 3b: the roster place in a home Wi-Fi game).
  const me = match?.me ?? 0;
  // Its paint colour: the team's, or in Free-for-All this place's own (`paintColorOf`).
  const paint = match?.paintColor(me) ?? PAINT.color;
  // Made in the colour the round starts with; in Hide-and-Seek a found player's colour changes (repainted, not remade).
  const firstPaint = useRef(paint);
  const rig = useMemo(() => makeCharacterRig(kit, def.id, firstPaint.current), [kit, def]);
  const painted = useRef(firstPaint.current);
  useGameStore((s) => s.hide?.serial);
  useEffect(() => {
    if (painted.current === paint) return;
    painted.current = paint;
    rig.repaint(characterLook(kit, def.id, paint), paint);
  }, [rig, kit, def, paint]);
  useDeferredDispose(rig);
  const skill = useRef(freshSkill());
  const pad = useRef<BouncePad | null>(null);
  const fx = useRef<SkillFx>({ stompT: 9, stompX: 0, stompY: 0, stompZ: 0, stompRadius: SKILL_TUNING.stompRadius, pad: null, padSquash: 0 });
  const ragdoll = useRef<Ragdoll | null>(null);
  const budget = match?.ragdolls ?? practiceRagdolls;
  const rigInput = useRef<RigInput>(restInput());
  const hud = useRef({ cooldown: -1, active: false, uses: -1 });
  const tp = useRef({ distance: THIRD_PERSON.distance as number, pivot: new Vector3(), back: new Vector3(), side: new Vector3(), at: new Vector3() });
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const parts = useRef<{ body: RapierRigidBody; collider: RapierCollider; controller: CharacterController } | null>(null);
  const spawnFeet = useMemo(() => new Vector3(...spawn.position).add(new Vector3(0, PLAYER.spawnLift, 0)), [spawn]);
  const sim = useRef<PlayerSim>({
    feet: spawnFeet.clone(),
    prevFeet: spawnFeet.clone(),
    vel: { x: 0, z: 0 },
    vertical: REST_VERTICAL,
    grounded: false,
    crouched: false,
    hitCeiling: false,
    jumpSeen: 0,
    landingSpeed: 0,
    stepRise: 0,
    skillSeen: 0,
    special: 'none',
    slideYaw: 0,
    slideT: 0,
    wasOut: false,
    hitDirX: 0,
    splatAt: -Infinity,
    shotSeen: 0,
    shotAt: -Infinity,
    hitDirZ: -1,
    takeoffs: 0,
  });
  // Per-frame camera state: time since the last physics step and the blend it gives, eye height, bob, landing dip.
  const view = useRef({ lastElapsed: 0, sinceStep: 0, alpha: 0, eye: def.eyeHeight, bob: REST_BOB, dip: 0, dipKick: 0, stepLag: 0, roll: 0, sink: 0 });
  const headroom = useMemo(() => new rapier.Capsule(dims.standHalf, dims.radius - PLAYER.headroomShrink), [rapier, dims]);
  const pos = useMemo(() => new Vector3(), []);

  // Layout effects: on a map switch their clean-ups run before <Physics> frees the world in its own (passive) effect
  // clean-up. Touching `world` after that would silently build a fresh World through the library's lazy proxy.
  useLayoutEffect(() => {
    const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(spawnFeet.x, spawnFeet.y, spawnFeet.z));
    body.userData = { role: 'player', participant: me };
    const collider = world.createCollider(
      rapier.ColliderDesc.capsule(STAND_HALF, dims.radius)
        .setTranslation(0, dims.radius + STAND_HALF, 0)
        .setCollisionGroups(CAPSULE_GROUPS),
      body,
    );
    if (eye) eye.collider = collider.handle;
    const controller = world.createCharacterController(CHARACTER.offset);
    controller.enableAutostep(CHARACTER.stepHeight, CHARACTER.stepMinWidth, false);
    controller.enableSnapToGround(CHARACTER.snapToGround);
    controller.setMaxSlopeClimbAngle(CHARACTER.maxClimbAngle);
    controller.setMinSlopeSlideAngle(CHARACTER.minSlideAngle);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(CHARACTER.mass);
    parts.current = { body, collider, controller };
    const unregister = match?.register(me, collider.handle);
    return () => {
      unregister?.();
      parts.current = null;
      world.removeCharacterController(controller);
      // When the whole map unmounts the world may already be gone (same guard as @react-three/rapier's own bodies).
      if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, rapier, spawnFeet, match, dims]);

  /** Puts the player at rest with its feet at `feet`, facing `yaw`. */
  const placeAt = (feet: Vector3, yaw: number) => {
    const s = sim.current;
    s.feet.copy(feet);
    s.prevFeet.copy(feet);
    s.vel = { x: 0, z: 0 };
    s.vertical = REST_VERTICAL;
    s.grounded = s.hitCeiling = false;
    s.landingSpeed = s.stepRise = 0;
    look.current = { yaw, pitch: 0 };
    // Fresh camera: standing eye height, no stair lag, landing dip or bob carried over from before.
    Object.assign(view.current, { eye: dims.eyeHeight, bob: REST_BOB, dip: 0, dipKick: 0, stepLag: 0 });
    // Back in play: no tumble, no paint on the body, no skill move carrying over.
    endRagdoll();
    endTumble(rig.tumble, budget);
    rig.resetTumble();
    s.wasOut = false;
    s.special = 'none';
    s.slideT = 0;
    endRide(steps.current);
    if (match) {
      match.player.knock.pending = false;
      match.player.stunUntil = -Infinity;
    }
    if (!parts.current) return;
    if (s.crouched) {
      // Stand up (a held C crouches again on the next step).
      s.crouched = false;
      setCapsule(parts.current.collider, false);
    }
    parts.current.body.setTranslation(feet, true);
    parts.current.body.setNextKinematicTranslation(feet);
    world.propagateModifiedBodyPositionsToColliders(); // so the next move starts from here, not the old spot
  };
  const respawn = () => placeAt(spawnFeet, spawn.yaw);
  // The match brings the player back at a team spawn after being painted out.
  const spawnAt = (sp: SpawnPoint) => placeAt(new Vector3(sp.position[0], sp.position[1] + PLAYER.spawnLift, sp.position[2]), sp.yaw);
  useEffect(() => {
    if (!match) return;
    const me = match.player;
    me.respawnAt = spawnAt;
    me.onSplat = (point, _shooter, _result, dirX, dirZ) => {
      const len = Math.hypot(dirX, dirZ) || 1;
      sim.current.hitDirX = dirX / len;
      sim.current.splatAt = match.match.elapsed;
      sim.current.hitDirZ = dirZ / len;
      rig.hit(point, dirX / len, 0, dirZ / len, match.roster[_shooter] ? match.paintColor(_shooter) : '#ffffff', look.current.yaw);
    };
    me.onKnock = (dx, dz) => rig.stagger(dx, dz, look.current.yaw);
    return () => {
      me.respawnAt = null;
      me.onSplat = null;
      me.onKnock = null;
    };
  });

  /** Removes the ragdoll bodies (the get-up, a respawn or unmounting). */
  const endRagdoll = () => {
    if (!ragdoll.current) return;
    ragdoll.current.destroy();
    ragdoll.current = null;
    rig.ragdollSource = null;
  };
  useLayoutEffect(
    () => () => {
      endRagdoll();
      endTumble(rig.tumble, budget);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rig, budget],
  );

  /** Uses the skill: each one's effect starts here; timers and lasting effects run in the physics step. */
  /** Ray filter: walls only, never a player's or bot's capsule. Made once (castRay runs every frame in third person). */
  const notABody = useMemo(() => (c: RapierCollider) => !(match?.byCollider.has(c.handle) ?? false) && c.handle !== eye?.collider, [match, eye]);
  /**
   * Distance from (ox, oy, oz) along the unit direction (dx, dy, dz) to the first wall within `length` (Rapier
   * colliders, then the drawn meshes of models whose colliders are rough), or Infinity when clear.
   */
  const wallAlong = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number): number => {
    ray.origin.x = ox;
    ray.origin.y = oy;
    ray.origin.z = oz;
    ray.dir.x = dx;
    ray.dir.y = dy;
    ray.dir.z = dz;
    const hit = world.castRay(ray, length, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_QUERY_GROUPS, undefined, undefined, notABody);
    const reach = hit ? hit.timeOfImpact : length;
    const drawn = paintSurfaces.raycast(ray.origin, ray.dir, reach);
    return Math.min(hit ? hit.timeOfImpact : Infinity, drawn ? drawn.distance : Infinity);
  };
  /** Ground Stomp's shockwave stops at walls: a clear line between knee heights. */
  const stompClear = (o: { feet: Vector3 }) => {
    const s = sim.current;
    const ax = s.feet.x;
    const ay = s.feet.y + 0.5;
    const az = s.feet.z;
    const dx = o.feet.x - ax;
    const dy = o.feet.y + 0.5 - ay;
    const dz = o.feet.z - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return true;
    return wallAlong(ax, ay, az, dx / len, dy / len, dz / len, len) >= len - 0.05;
  };

  const startSkill = (s: PlayerSim, p: { collider: RapierCollider }) => {
    const yaw = look.current.yaw;
    switch (def.skill) {
      case 'pounce': {
        const v = pounceVelocity(yaw);
        s.vel = { x: v.x, z: v.z };
        s.vertical = { ...s.vertical, vy: v.y, coyote: 0 };
        s.grounded = false;
        s.special = 'pounce';
        break;
      }
      case 'stomp':
        match?.stomp(me, s.feet.x, s.feet.y, s.feet.z, stompKnock, stompClear);
        Object.assign(fx.current, { stompT: 0, stompX: s.feet.x, stompY: s.feet.y, stompZ: s.feet.z });
        s.special = 'stomp';
        break;
      case 'superJump':
        s.vertical = { ...s.vertical, vy: superJumpSpeed(), coyote: 0 };
        s.grounded = false;
        s.special = 'hover';
        break;
      case 'bubbleShield':
        match?.grantShield(me, SKILL_TUNING.shieldTime);
        s.special = 'cast';
        break;
      case 'overclock':
        s.special = 'cast';
        break;
      case 'bouncePad':
        // Dropped right underfoot: you bounce at once, and it stays a while for another go.
        pad.current = { x: s.feet.x, y: s.feet.y, z: s.feet.z, life: skillDef.duration };
        fx.current.pad = pad.current;
        // Step 3b: the others see it too.
        match?.placePad(me, s.feet.x, s.feet.y, s.feet.z, skillDef.duration);
        s.special = 'cast';
        break;
      case 'bellySlide':
        s.slideYaw = yaw;
        s.slideT = 0;
        s.special = 'slide';
        if (!s.crouched) {
          s.crouched = true;
          setCapsule(p.collider, true);
        }
        break;
    }
  };

  /** Whether a standing capsule fits at the current position (nothing above a crouched player's head). */
  const canStand = (collider: RapierCollider, feet: Vector3) => {
    let blocked = false;
    const centre = { x: feet.x, y: feet.y + dims.radius + STAND_HALF + PLAYER.headroomShrink, z: feet.z };
    world.intersectionsWithShape(
      centre,
      { x: 0, y: 0, z: 0, w: 1 },
      headroom,
      () => {
        blocked = true;
        return false; // one hit is enough
      },
      rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      MOVE_QUERY_GROUPS,
      collider,
    );
    return !blocked;
  };

  const setCapsule = (collider: RapierCollider, crouched: boolean) => {
    const half = crouched ? CROUCH_HALF : STAND_HALF;
    collider.setHalfHeight(half);
    collider.setTranslationWrtParent({ x: 0, y: dims.radius + half, z: 0 }); // feet stay put, the head moves
    // The world position normally follows at the next step; set it now so this step's move uses the new shape in place.
    const feet = sim.current.feet;
    collider.setTranslation({ x: feet.x, y: feet.y + dims.radius + half, z: feet.z });
  };

  useBeforePhysicsStep(() => {
    const p = parts.current;
    if (!p) return;
    const s = sim.current;
    if (match && !match.running) {
      // A round paused (Esc) or over: stay exactly where you are, like the bots; presses made meanwhile are dropped.
      s.prevFeet.copy(s.feet);
      s.jumpSeen = input.current.jumpPresses;
      // (A test script holding the match still keeps its press for when it lets the match run.)
      if (!match.frozen) s.skillSeen = input.current.skillPresses;
      return;
    }
    const dt = PHYSICS.timeStep;
    // Painted out: stand still (no walking, jumping or crouching) until the match brings you back. Knocked off
    // balance by a stomp: no steering for a moment either.
    const out = !!match && isOut(match.player.state);
    // Hide-and-Seek: a seeker waits with their eyes covered while the others hide: no walking, no looking round.
    const held = !!match && match.held(me);
    if (held) look.current = { yaw: spawn.yaw, pitch: 0 };
    const stunned = held || (!!match && match.stunned(me));
    // Keyboard keys plus the touch stick's run and crouch toggle (src/input/inputState.ts); the stick's own
    // direction is the analog axis below.
    const keys = out || stunned ? NO_KEYS : mergedMoveKeys(input.current);
    const axis = out || stunned ? null : stickAxis(input.current);
    const jumpPresses = input.current.jumpPresses;
    const jumpPressed = jumpPresses !== s.jumpSeen && !out && !stunned;
    s.jumpSeen = jumpPresses;

    // The tumble when painted out: a ragdoll if a slot is free (thrown the way the paint flew), else the flop.
    if (out && !s.wasOut) {
      s.special = 'none';
      // First person never shows the body, so only third person spends a physics slot on it.
      if (startTumble(rig.tumble, budget, useGameStore.getState().thirdPerson)) {
        const k = RAGDOLL.hitPush;
        ragdoll.current = new Ragdoll(world, rapier, rig, { x: s.hitDirX * k, y: RAGDOLL.hitPop, z: s.hitDirZ * k }, { x: s.vel.x, y: Math.max(0, s.vertical.vy), z: s.vel.z });
        rig.ragdollSource = ragdoll.current.pose;
      }
    }
    s.wasOut = out;
    if (rig.tumble.phase !== 'off' && stepTumble(rig.tumble, dt, budget) === 'getUp') {
      if (ragdoll.current) rig.beginGetUp(ragdoll.current.hipsPosition(tmpHips), s.feet);
      endRagdoll();
    }

    // Skill: E uses it when ready; the effect runs for its duration.
    const sk = skill.current;
    const skillPressed = input.current.skillPresses !== s.skillSeen && !out && !held;
    s.skillSeen = input.current.skillPresses;
    if (tickSkill(sk, dt) && s.special !== 'none') {
      if (s.special === 'slide' && !keys.crouch && canStand(p.collider, s.feet)) {
        s.crouched = false;
        setCapsule(p.collider, false);
      }
      s.special = 'none';
    }
    // Bloop's pad is never put down where the floor moves away under it: over an elevator, on an escalator.
    if (skillPressed) {
      const refusedFor = def.skill === 'bouncePad' && map ? noGearAt(map, s.feet.x, s.feet.y, s.feet.z, SKILL_TUNING.padRadius) : null;
      if (refusedFor) {
        if (eye) {
          eye.refusals++;
          eye.refusedFor = refusedFor;
        }
      } else if (useSkill(sk, skillDef)) startSkill(s, p);
    }
    if (eye) eye.fireBoost = fireRateBoost(sk, def.skill === 'overclock');
    const sliding = s.special === 'slide' && sk.active > 0;

    if (!sliding && keys.crouch !== s.crouched && (keys.crouch || canStand(p.collider, s.feet))) {
      s.crouched = keys.crouch;
      setCapsule(p.collider, s.crouched);
    }

    const wish = wishDirection(keys, look.current.yaw, axis);
    // In a ball pit: wading. (A Pounce or a Belly Slide is a short burst, like everywhere else.)
    const inPit = map?.ballPits ? pitAt(map.ballPits, s.feet.x, s.feet.y, s.feet.z) : -1;
    const tuning = inPit >= 0 ? wading : move;
    if (sliding) {
      s.slideT += dt;
      // A flag carrier slides slower too; a pounce and a bounce pad's launch are not scaled (short bursts, like a
      // jump: they don't carry anyone home faster than walking for long).
      const v = slideSpeed(s.slideT, skillDef.duration) * (match ? match.carrierScale(me) : 1);
      s.vel = { x: -Math.sin(s.slideYaw) * v, z: -Math.cos(s.slideYaw) * v };
    } else s.vel = stepHorizontal(s.vel, wish, targetSpeed(s.crouched, isSprinting(keys, s.crouched), tuning) * (eye?.moveScale ?? 1) * (match ? match.carrierScale(me) : 1), s.grounded, dt, tuning);
    const gravity = PHYSICS.gravity[1] * hoverGravityScale(def.skill === 'superJump' && sk.active > 0, s.vertical.vy);
    const vyBefore = s.vertical.vy;
    s.vertical = stepVertical(s.vertical, { grounded: s.grounded, jumpPressed, hitCeiling: s.hitCeiling }, dt, gravity, tuning);
    if (inPit >= 0 && s.vertical.vy < -BALL_PIT.maxFall) s.vertical = { ...s.vertical, vy: -BALL_PIT.maxFall };
    if (vyBefore <= 0 && s.vertical.vy > 0.5) s.takeoffs++;
    // A stomp from a rival (the other team, or in Free-for-All anyone else) throws you back.
    if (match?.player.knock.pending) {
      const k = match.player.knock;
      k.pending = false;
      s.vel = { x: s.vel.x + k.x, z: s.vel.z + k.z };
      s.vertical = { ...s.vertical, vy: Math.max(s.vertical.vy, k.y) };
    }
    // Bounce pad: land on it (or stand on it) and fly.
    const bp = pad.current;
    if (bp) {
      bp.life -= dt;
      if (bp.life <= 0) pad.current = fx.current.pad = null;
      else if (onPad(bp, s.feet.x, s.feet.y, s.feet.z, s.vertical.vy)) {
        s.vertical = { ...s.vertical, vy: SKILL_TUNING.padLaunch, coyote: 0 };
        fx.current.padSquash = 1;
        // (Its first bounce is part of the skill's own sound.)
        if (bp.life < skillDef.duration - 0.2) playSmallBoing(null);
      }
    }
    // The map's own trampolines (map.bouncePads): land or walk on one and fly; crouch (or being painted out) stays down.
    const padVy = padBounce(map?.bouncePads, s.feet.x, s.feet.y, s.feet.z, s.vertical.vy, s.crouched || out, dt);
    if (padVy !== null) {
      playBoing(null, padVy ** 2 / (2 * Math.abs(PHYSICS.gravity[1])));
      s.vertical = { ...s.vertical, vy: padVy, coyote: 0 };
      s.takeoffs++;
    }
    // Nets and ladders: hanging on one, the climb moves the body instead (up, down, along it, or a hop off or over the top).
    let climbing = false;
    if (map?.climbs) {
      const yaw = look.current.yaw;
      const c = stepClimb(climb.current, map.climbs, {
        x: s.feet.x,
        y: s.feet.y,
        z: s.feet.z,
        radius: dims.radius,
        wishX: wish.x,
        wishZ: wish.z,
        faceX: -Math.sin(yaw),
        faceZ: -Math.cos(yaw),
        vy: s.vertical.vy,
        grounded: s.grounded,
        jump: jumpPressed,
        blocked: out || stunned || sliding || s.special === 'pounce',
        scale: match ? match.carrierScale(me) : 1,
        dt,
      });
      climbing = c.on >= 0;
      if (c.moved) {
        s.vel = { x: c.vx, z: c.vz };
        s.vertical = { vy: c.vy, coyote: 0, buffer: 0 };
      }
    }
    // A secret trapdoor in a ball pit's floor lets this player through (its lid stays shut for everyone else and paint).
    let door = -1;
    if (map?.ballPits) {
      pitDoors.at = -1;
      for (let k = 0; k < map.ballPits.length; k++) {
        const pit = map.ballPits[k];
        if (!pit.trapdoor || s.feet.x < pit.rect[0] || s.feet.x > pit.rect[2] || s.feet.z < pit.rect[1] || s.feet.z > pit.rect[3]) continue;
        const passes = stepTrapdoor(trap.current, pit, s.feet.x, s.feet.y, s.feet.z, dims.radius, s.grounded && !out, s.crouched, Math.hypot(s.vel.x, s.vel.z), dt, climbing || climb.current.moved);
        pitDoors.at = k;
        pitDoors.charge = trap.current.charge;
        pitDoors.open = trap.current.open;
        if (passes) door = pitDoors.handles[k] ?? -1;
        if (trap.current.pullX !== 0 || trap.current.pullZ !== 0) s.vel = { x: trap.current.pullX, z: trap.current.pullZ };
      }
    }
    const desired = { x: s.vel.x * dt, y: s.vertical.vy * dt, z: s.vel.z * dt };

    // A moving platform (glass elevator) under the feet carries them first: the runtime knows where the cabin's floor
    // is this step and where it ends up (its kinematic body moves there by velocity during the step), so the capsule
    // is put where the ride takes it, then the controller walks from there as usual, skipping the cabin floor slab. The carry
    // joins this step's move (prevFeet stays put), so the camera blends it like walking: no jitter.
    let carryX = 0;
    let carryY = 0;
    let carryZ = 0;
    let riding = false;
    if (movers) {
      movers.prepare(world);
      const c = movers.carry(s.feet.x, s.feet.y, s.feet.z, s.vertical.vy, dims.radius);
      movers.lastCarry = c;
      if (c) {
        carryX = c.dx;
        carryY = c.dy;
        carryZ = c.dz;
        // The controller skips the cabin floor (see MOVER_FLOOR_GROUPS): the carry holds the feet up, so this step
        // only walks, never sinks.
        riding = c.riding;
        if (riding && desired.y < 0) desired.y = 0;
        const half = s.crouched ? CROUCH_HALF : STAND_HALF;
        p.collider.setTranslation({ x: s.feet.x + carryX, y: s.feet.y + carryY + dims.radius + half, z: s.feet.z + carryZ });
      }
      // An escalator's steps carry them too, stopped by whatever is in the way; the walk below starts from there. It is no
      // part of `vel`: someone just standing on it stands still, for the animation, the bob and the footsteps.
      if (c || out || held || climbing) endRide(steps.current);
      else {
        const half = s.crouched ? CROUCH_HALF : STAND_HALF;
        const m = carryAlong(steps.current, movers.escalators, p.controller, p.collider, s.feet, dims.radius + half, s.vertical.vy, s.grounded, movers.advanced, rapier.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_MOVE_GROUPS, crowd);
        // Pushing along a rail: only the walk along it counts (scraping past it is slow going against the steps).
        if (steps.current.rail && Math.sign(desired.z) === steps.current.rail) desired.z = 0;
        if (m) {
          carryX = m.x;
          carryY = m.y;
          carryZ = m.z;
        }
      }
    }

    p.controller.computeColliderMovement(p.collider, desired, rapier.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_MOVE_GROUPS, door >= 0 ? (c) => c.handle !== door : steps.current.through ? notPeople : undefined);
    const moved = p.controller.computedMovement();
    // Hide-and-Seek: a hider brushing past must not shove a waiting seeker along either.
    if (held) moved.x = moved.z = 0;
    const wasGrounded = s.grounded;
    // On a net the body counts as standing (it doesn't flail as if falling); a ladder's foot lets go by itself.
    const onFloor = p.controller.computedGrounded();
    // (Held up on an escalator, pressed against somebody, still counts as standing.)
    s.grounded = riding || onFloor || (wasGrounded && steps.current.on && s.vertical.vy <= 0);
    s.hitCeiling = desired.y > 0 && moved.y < desired.y - 1e-4;
    s.vel = clipToMovement(s.vel, desired, moved, dt);
    if (s.grounded && !wasGrounded && s.vertical.vy < 0) s.landingSpeed = -s.vertical.vy;
    if (riding && s.vertical.vy < 0) s.vertical = { ...s.vertical, vy: 0 };

    s.prevFeet.copy(s.feet);
    s.feet.add(moved);
    s.feet.x += carryX;
    s.feet.y += carryY;
    s.feet.z += carryZ;
    const steep = wasGrounded && s.grounded ? steepRise(moved.y, Math.hypot(moved.x, moved.z)) : 0;
    if (steep > 0) {
      // A stair step: the camera smooths this part (see addStepRise), so the blend below must not also lift it.
      s.stepRise += steep;
      s.prevFeet.y += steep;
    }
    if (s.feet.y < PLAYER.killY) {
      // Capture the Flag: a carrier falling out of the map drops the flag (where the match decides; a host also
      // catches a guest's jump in the flag rules).
      if (match) match.leftPlace(me);
      if (match) spawnAt(match.rescueSpawn(me));
      else respawn();
    } else p.body.setNextKinematicTranslation(s.feet);
    if (match) {
      const me = match.player;
      me.feet.copy(s.feet);
      me.vel.x = s.vel.x;
      me.vel.z = s.vel.z;
      me.yaw = look.current.yaw;
      // The hit capsule's full height right now (crouching and sliding shrink it): bots aim at a share of it.
      me.height = 2 * ((s.crouched ? CROUCH_HALF : STAND_HALF) + dims.radius);
      // Step 3b: the rest of the pose other devices draw.
      const l = me.look;
      l.pitch = look.current.pitch;
      l.vy = s.vertical.vy;
      l.grounded = s.grounded || climbing;
      l.crouched = s.crouched && s.special !== 'slide';
      l.special = sk.active > 0 || s.special === 'stomp' ? s.special : 'none';
      l.shots = eye?.shots ?? 0;
      l.aiming = true;
    }
    if (eye) {
      eye.position.set(s.feet.x, s.feet.y + view.current.eye, s.feet.z);
      eye.feet.copy(s.feet);
      eye.motion.vx = s.vel.x;
      eye.motion.vy = s.vertical.vy;
      eye.motion.grounded = s.grounded;
      eye.motion.crouched = s.crouched;
      eye.motion.special = sk.active > 0 || s.special === 'stomp' ? s.special : 'none';
      eye.ready = true;
    }
    // The HUD's skill badge, only when what it shows changes.
    const h = hud.current;
    const cd = Math.ceil(sk.cooldown - 1e-9);
    const active = sk.active > 0;
    if (cd !== h.cooldown || active !== h.active || sk.uses !== h.uses) {
      h.cooldown = cd;
      h.active = active;
      h.uses = sk.uses;
      useGameStore.getState().setSkill({ cooldown: cd, active, uses: sk.uses });
    }
  });

  useLayoutEffect(() => {
    camera.position.set(spawnFeet.x, spawnFeet.y + def.eyeHeight, spawnFeet.z);
  }, [camera, spawnFeet, def]);
  useEffect(() => {
    if (!eye) return;
    eye.rig = rig;
    return () => {
      if (eye.rig === rig) eye.rig = null;
    };
  }, [eye, rig]);
  // Capture the Flag: a carried flag hangs on the drawn character (seen in third person; hidden with it in first).
  useEffect(() => {
    const p = match?.player;
    if (!p || match?.spectator) return;
    p.body = rig.root;
    return () => {
      if (p.body === rig.root) p.body = null;
    };
  }, [match, rig]);
  const groundAt = useMemo(() => (map ? (x: number, z: number, ceiling: number) => surfaceHeightAt(map, x, z, ceiling) : null), [map]);

  useFrame((_, rawDt) => {
    const v = view.current;
    const s = sim.current;
    // <Physics> has already stepped this frame (Game.tsx gives it updatePriority -1). Its accumulator, the time
    // left over after its steps, is the frame time (clamped to 0.5 s) summed modulo the step; mirroring it
    // gives how far we are into the next step, i.e. how far to blend from the previous position to the latest.
    // This mirrors @react-three/rapier 2.2.0's stepping and assumes what Game.tsx sets up: interpolate on, a fixed
    // timeStep (not "vary"), never paused, updateLoop "follow". Change any of those and this blend must change too.
    v.sinceStep = (v.sinceStep + Math.min(Math.max(rawDt, 0), 0.5)) % PHYSICS.timeStep;
    v.alpha = v.sinceStep / PHYSICS.timeStep;
    // The elevator cabins draw with this same blend (MoverCabins.tsx runs later in the frame).
    if (movers) movers.playerAlpha = v.alpha;
    pos.lerpVectors(s.prevFeet, s.feet, v.alpha);

    const dt = clampDt(rawDt);
    v.eye = damp(v.eye, eyeHeightFor(s.crouched, dims), PLAYER.eyeHeightDamping, dt);
    v.bob = stepBob(v.bob, Math.hypot(s.vel.x, s.vel.z), s.grounded, s.crouched, dt);
    if (s.landingSpeed > 0) {
      v.dipKick = Math.max(v.dipKick, landingDip(s.landingSpeed));
      s.landingSpeed = 0;
    }
    // The dip eases down toward the kick while the kick itself recovers, so landing is a soft dip, not a jolt.
    v.dip = damp(v.dip, v.dipKick, BOB.dipDrop, dt);
    v.dipKick = damp(v.dipKick, 0, BOB.dipRecovery, dt);
    v.stepLag = damp(addStepRise(v.stepLag, s.stepRise), 0, CAMERA.stepRecovery, dt);
    s.stepRise = 0;

    // Painted out: the view slowly tips over and sinks a little; it rights itself on the way back in.
    const out = !!match && isOut(match.player.state);
    v.roll = damp(v.roll, out ? 0.38 : 0, out ? 3 : 8, dt);
    v.sink = damp(v.sink, out ? 0.55 : 0, out ? 3 : 8, dt);

    const yaw = look.current.yaw;
    const running = !match || match.running;
    // In a match the character animates by the game time that passed (none while paused).
    let animDt = dt;
    if (match) {
      animDt = Math.min(0.1, Math.max(0, match.match.elapsed - v.lastElapsed));
      v.lastElapsed = match.match.elapsed;
    }
    const third = useGameStore.getState().thirdPerson;

    // The character: animated every frame (its pose feeds the ragdoll and the get-up), drawn in third person.
    const r = rigInput.current;
    r.dt = running || match ? animDt : 0;
    r.feet.copy(pos);
    r.yaw = yaw;
    r.pitch = look.current.pitch;
    r.vx = s.vel.x;
    r.vz = s.vel.z;
    r.vy = s.vertical.vy;
    r.grounded = s.grounded || climb.current.on >= 0;
    r.crouched = s.crouched && s.special !== 'slide';
    r.shots = eye?.shots ?? 0;
    r.aiming = true;
    r.out = out;
    r.shielded = (!!match && isShielded(match.player.state)) || (def.skill === 'bubbleShield' && skill.current.active > 0 && !match);
    r.stunned = !!match && match.stunned(me);
    r.special = skill.current.active > 0 || s.special === 'stomp' ? s.special : 'none';
    // Expressions: dizzy while out or knocked off balance, surprised just after a splat, determined while firing.
    const now = match ? match.match.elapsed : 0;
    if (r.shots !== s.shotSeen) {
      s.shotSeen = r.shots;
      s.shotAt = now;
    }
    r.face = botFace({ out, stunned: r.stunned, sinceSplat: now - s.splatAt, aiming: now - s.shotAt < 1.5 });
    r.lookAt = null;
    r.groundAt = groundAt;
    r.detail = third ? 0 : 1;
    const rd = ragdoll.current;
    rd?.setPaused(!running);
    if (rd && running && !rd.sync()) {
      // Fell out of the world: finish the tumble as the animated flop (slot freed, sunk pose forgotten).
      endRagdoll();
      fallBackToFlop(rig.tumble, budget);
      rig.dropRagdollPose();
    }
    rig.update(r);
    rig.root.visible = third;

    if (third) {
      // Over the shoulder, behind the character; pulled in when a wall is in the way, easing back out after.
      const t = tp.current;
      const size = def.height / PLAYER.height;
      // The eye (or the tumbling body), then the shoulder pivot beside and above it.
      if (ragdoll.current && rig.tumble.physics) ragdoll.current.hipsPosition(t.at).y += 0.4;
      else t.at.set(pos.x, pos.y + v.eye - v.sink * 0.5, pos.z);
      t.side.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(THIRD_PERSON.shoulder * size);
      t.pivot.copy(t.at).add(t.side);
      t.pivot.y += THIRD_PERSON.height * size;
      // Standing against a wall the shoulder could be inside it: cast eye → pivot first and stop short of the wall.
      t.side.subVectors(t.pivot, t.at);
      const reach = t.side.length();
      if (reach > 1e-3) {
        t.side.divideScalar(reach);
        const wall = wallAlong(t.at.x, t.at.y, t.at.z, t.side.x, t.side.y, t.side.z, reach + THIRD_PERSON.margin);
        if (wall < reach + THIRD_PERSON.margin) t.pivot.copy(t.at).addScaledVector(t.side, Math.max(0, wall - THIRD_PERSON.margin));
      }
      // Then backwards from the pivot.
      t.back.set(0, 0, 1).applyQuaternion(camera.quaternion);
      const want = THIRD_PERSON.distance * Math.max(0.8, size);
      const blockedAt = wallAlong(t.pivot.x, t.pivot.y, t.pivot.z, t.back.x, t.back.y, t.back.z, want + THIRD_PERSON.margin);
      const room = Number.isFinite(blockedAt) ? Math.max(THIRD_PERSON.minDistance, blockedAt - THIRD_PERSON.margin) : want;
      t.distance = room < t.distance ? room : damp(t.distance, room, THIRD_PERSON.recover, dt);
      camera.position.copy(t.pivot).addScaledVector(t.back, t.distance);
    } else {
      const bob = bobOffset(v.bob);
      // Sideways bob runs along the camera's right vector (cos yaw, 0, -sin yaw).
      camera.position.set(pos.x + Math.cos(yaw) * bob.x, pos.y + v.eye + bob.y - v.dip + v.stepLag - v.sink, pos.z - Math.sin(yaw) * bob.x);
      if (Math.abs(v.roll) > 1e-4) camera.rotateZ(v.roll);
    }
  }, CAMERA_PRIORITY);

  useEffect(() => {
    // The DEV check is static, so production builds drop the hooks module entirely.
    if (__SPLAT_TESTHOOKS__)
      return exposePlayerTestHooks({
        sim,
        view,
        input,
        look,
        respawn,
        placeAt,
        camera,
        character: () => ({ id: def.id, skill: def.skill, ...skill.current, anim: rig.inspect(), ragdoll: !!ragdoll.current, visible: rig.root.visible }),
        platforms: () => (movers ? { movers: movers.inspect(), carry: movers.lastCarry, steps: { ...steps.current }, time: movers.time } : null),
      });
  });
  useEffect(() => {
    if (!movers) return;
    return () => {
      movers.playerAlpha = null;
    };
  }, [movers]);

  return (
    <>
      <primitive object={rig.root} />
      <SkillEffects fx={fx} running={() => !match || match.running} />
    </>
  );
}

const tmpHips = new Vector3();

/** Camera at the spawn's eyes while the physics world and map models load (the Player takes over after). */
export function SpawnView({ spawn }: { spawn: SpawnPoint }) {
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    const [x, y, z] = spawn.position;
    camera.position.set(x, y + PLAYER.eyeHeight, z);
    camera.rotation.set(0, spawn.yaw, 0, 'YXZ');
  }, [camera, spawn]);
  return null;
}
