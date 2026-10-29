import type { RefObject } from 'react';
import { Vector3, type Camera } from 'three';
import type { LookAngles } from '../../hooks/lookMath';
import type { MoveInput } from '../../hooks/useMoveInput';
import { useGameStore } from '../../state/gameStore';
import { NO_KEYS, type MoveKeys } from './movementMath';
import type { PlayerSim } from './Player';

/**
 * `?testhooks` (dev server only) exposes `window.__player` so a headless browser, where pointer lock never
 * works, can drive and inspect the player. Production builds never include it.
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
