import type { RefObject } from 'react';
import { Vector3, type Camera } from 'three';
import type { LookAngles } from '../../hooks/lookMath';
import type { MoveInput } from '../../hooks/useMoveInput';
import { useGameStore } from '../../state/gameStore';
import { NO_KEYS, type MoveKeys } from './movementMath';
import type { PlayerSim } from './Player';
import type { FireInput } from '../../hooks/useFireInput';
import type { PaintRuntime } from '../paint/paintRuntime';

/**
 * `?testhooks` (dev server only) exposes `window.__player` and `window.__paint` so a headless browser, where
 * pointer lock never works, can drive and inspect the player and the paint blaster. Production builds never
 * include it.
 *
 * `__paint`: `fire(n = 1)` queues n shots (they go off at the normal fire rate and use paint from the tank, no
 * mouse needed), `reload()` presses R, `state()` returns counts (shots left, refilling, shots fired, splats
 * placed / drawn, paintballs in flight, target hits, balloons popped, buddies painted out) and what the latest
 * paintball hit and `targets()`
 * lists every target with its position and state. Aim first with `__player.look(yaw, pitch)`.
 */
const enabled = import.meta.env.DEV && new URLSearchParams(window.location.search).has('testhooks');

interface HookSources {
  sim: RefObject<PlayerSim>;
  view: RefObject<{ alpha: number; eye: number; dip: number; bob: { strength: number } }>;
  input: RefObject<MoveInput>;
  look: RefObject<LookAngles>;
  respawn: () => void;
  placeAt: (feet: Vector3, yaw: number) => void;
  camera: Camera;
}

export function exposePlayerTestHooks({ sim, view, input, look, respawn, placeAt, camera }: HookSources): (() => void) | undefined {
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
      };
    },
    /** Holds exactly these keys (the rest are released). */
    keys: (held: Partial<MoveKeys>) => (input.current.keys = { ...NO_KEYS, ...held }),
    jump: () => input.current.jumpPresses++,
    look: (yaw: number, pitch = 0) => (look.current = { yaw, pitch }),
    respawn,
    teleport: (x: number, y: number, z: number, yaw = look.current.yaw) => placeAt(new Vector3(x, y, z), yaw),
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
  };
  (window as unknown as { __paint?: typeof hooks }).__paint = hooks;
  return () => {
    delete (window as unknown as { __paint?: typeof hooks }).__paint;
  };
}
