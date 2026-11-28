import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { Vector3 } from 'three';
import { BOB, CAMERA, CHARACTER, PHYSICS, PLAYER } from '../../config/constants';
import { useMouseLook } from '../../hooks/useMouseLook';
import { useMoveInput } from '../../hooks/useMoveInput';
import type { MatchRuntime } from '../match/matchRuntime';
import { isOut } from '../match/splatState';
import type { SpawnPoint } from '../world/mapTypes';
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

const STAND_HALF = capsuleHalfHeight(PLAYER.height, PLAYER.radius);
const CROUCH_HALF = capsuleHalfHeight(PLAYER.crouchHeight, PLAYER.radius);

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
}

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
 * In Team Splat (`match` given) the player is participant 0 of the match: its capsule is registered so paint can hit
 * it, it is frozen while painted out (the view tilts over), and the match puts it back at the team base.
 */
export function Player({ spawn, eye, match = null }: { spawn: SpawnPoint; eye?: PlayerEye; match?: MatchRuntime | null }) {
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const look = useMouseLook({ yaw: spawn.yaw, pitch: 0 }, CAMERA_PRIORITY);
  const input = useMoveInput();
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
  });
  // Per-frame camera state: time since the last physics step and the blend it gives, eye height, bob, landing dip.
  const view = useRef({ sinceStep: 0, alpha: 0, eye: PLAYER.eyeHeight as number, bob: REST_BOB, dip: 0, dipKick: 0, stepLag: 0, roll: 0, sink: 0 });
  const headroom = useMemo(() => new rapier.Capsule(STAND_HALF, PLAYER.radius - PLAYER.headroomShrink), [rapier]);
  const pos = useMemo(() => new Vector3(), []);

  useEffect(() => {
    const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(spawnFeet.x, spawnFeet.y, spawnFeet.z));
    body.userData = { role: 'player', participant: 0 };
    const collider = world.createCollider(
      rapier.ColliderDesc.capsule(STAND_HALF, PLAYER.radius).setTranslation(0, PLAYER.radius + STAND_HALF, 0),
      body,
    );
    const controller = world.createCharacterController(CHARACTER.offset);
    controller.enableAutostep(CHARACTER.stepHeight, CHARACTER.stepMinWidth, false);
    controller.enableSnapToGround(CHARACTER.snapToGround);
    controller.setMaxSlopeClimbAngle(CHARACTER.maxClimbAngle);
    controller.setMinSlopeSlideAngle(CHARACTER.minSlideAngle);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(CHARACTER.mass);
    parts.current = { body, collider, controller };
    const unregister = match?.register(0, collider.handle);
    return () => {
      unregister?.();
      parts.current = null;
      world.removeCharacterController(controller);
      // When the whole map unmounts the world may already be gone (same guard as @react-three/rapier's own bodies).
      if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
    };
  }, [world, rapier, spawnFeet, match]);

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
    Object.assign(view.current, { eye: PLAYER.eyeHeight, bob: REST_BOB, dip: 0, dipKick: 0, stepLag: 0 });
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
    match.player.respawnAt = spawnAt;
    return () => {
      match.player.respawnAt = null;
    };
  });

  /** Whether a standing capsule fits at the current position (nothing above a crouched player's head). */
  const canStand = (collider: RapierCollider, feet: Vector3) => {
    let blocked = false;
    const centre = { x: feet.x, y: feet.y + PLAYER.radius + STAND_HALF + PLAYER.headroomShrink, z: feet.z };
    world.intersectionsWithShape(
      centre,
      { x: 0, y: 0, z: 0, w: 1 },
      headroom,
      () => {
        blocked = true;
        return false; // one hit is enough
      },
      rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      collider,
    );
    return !blocked;
  };

  const setCapsule = (collider: RapierCollider, crouched: boolean) => {
    const half = crouched ? CROUCH_HALF : STAND_HALF;
    collider.setHalfHeight(half);
    collider.setTranslationWrtParent({ x: 0, y: PLAYER.radius + half, z: 0 }); // feet stay put, the head moves
    // The world position normally follows at the next step; set it now so this step's move uses the new shape in place.
    const feet = sim.current.feet;
    collider.setTranslation({ x: feet.x, y: feet.y + PLAYER.radius + half, z: feet.z });
  };

  useBeforePhysicsStep(() => {
    const p = parts.current;
    if (!p) return;
    const s = sim.current;
    if (match && !match.running) {
      // Team Splat paused (Esc) or over: stay exactly where you are, like the bots; presses made meanwhile are dropped.
      s.prevFeet.copy(s.feet);
      s.jumpSeen = input.current.jumpPresses;
      return;
    }
    const dt = PHYSICS.timeStep;
    // Painted out: stand still (no walking, jumping or crouching) until the match brings you back.
    const out = !!match && isOut(match.player.state);
    const keys = out ? NO_KEYS : input.current.keys;
    const jumpPresses = input.current.jumpPresses;
    const jumpPressed = jumpPresses !== s.jumpSeen && !out;
    s.jumpSeen = jumpPresses;

    if (keys.crouch !== s.crouched && (keys.crouch || canStand(p.collider, s.feet))) {
      s.crouched = keys.crouch;
      setCapsule(p.collider, s.crouched);
    }

    const wish = wishDirection(keys, look.current.yaw);
    s.vel = stepHorizontal(s.vel, wish, targetSpeed(s.crouched, isSprinting(keys, s.crouched)), s.grounded, dt);
    s.vertical = stepVertical(s.vertical, { grounded: s.grounded, jumpPressed, hitCeiling: s.hitCeiling }, dt);
    const desired = { x: s.vel.x * dt, y: s.vertical.vy * dt, z: s.vel.z * dt };

    p.controller.computeColliderMovement(p.collider, desired, rapier.QueryFilterFlags.EXCLUDE_SENSORS);
    const moved = p.controller.computedMovement();
    const wasGrounded = s.grounded;
    s.grounded = p.controller.computedGrounded();
    s.hitCeiling = desired.y > 0 && moved.y < desired.y - 1e-4;
    s.vel = clipToMovement(s.vel, desired, moved, dt);
    if (s.grounded && !wasGrounded && s.vertical.vy < 0) s.landingSpeed = -s.vertical.vy;

    s.prevFeet.copy(s.feet);
    s.feet.add(moved);
    const steep = wasGrounded && s.grounded ? steepRise(moved.y, Math.hypot(moved.x, moved.z)) : 0;
    if (steep > 0) {
      // A stair step: the camera smooths this part (see addStepRise), so the blend below must not also lift it.
      s.stepRise += steep;
      s.prevFeet.y += steep;
    }
    if (s.feet.y < PLAYER.killY) {
      if (match) spawnAt(match.startSpawn(0));
      else respawn();
    } else p.body.setNextKinematicTranslation(s.feet);
    if (match) {
      const me = match.player;
      me.feet.copy(s.feet);
      me.vel.x = s.vel.x;
      me.vel.z = s.vel.z;
      me.yaw = look.current.yaw;
    }
    if (eye) {
      eye.position.set(s.feet.x, s.feet.y + view.current.eye, s.feet.z);
      eye.ready = true;
    }
  });

  useLayoutEffect(() => {
    camera.position.set(spawnFeet.x, spawnFeet.y + PLAYER.eyeHeight, spawnFeet.z);
  }, [camera, spawnFeet]);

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
    pos.lerpVectors(s.prevFeet, s.feet, v.alpha);

    const dt = clampDt(rawDt);
    v.eye = damp(v.eye, eyeHeightFor(s.crouched), PLAYER.eyeHeightDamping, dt);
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

    const bob = bobOffset(v.bob);
    const yaw = look.current.yaw;
    // Sideways bob runs along the camera's right vector (cos yaw, 0, -sin yaw).
    camera.position.set(pos.x + Math.cos(yaw) * bob.x, pos.y + v.eye + bob.y - v.dip + v.stepLag - v.sink, pos.z - Math.sin(yaw) * bob.x);
    if (Math.abs(v.roll) > 1e-4) camera.rotateZ(v.roll);
  }, CAMERA_PRIORITY);

  useEffect(() => {
    // The DEV check is static, so production builds drop the hooks module entirely.
    if (import.meta.env.DEV) return exposePlayerTestHooks({ sim, view, input, look, respawn, placeAt, camera });
  });

  return null;
}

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
