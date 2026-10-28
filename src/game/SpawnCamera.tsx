import { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { PLAYER } from '../config/constants';
import { useMouseLook } from '../hooks/useMouseLook';
import type { SpawnPoint } from './world/arenaLayout';

/**
 * Phase 1 stand-in for the player: a camera fixed at the spawn point's eye height with
 * mouse-look. Phase 2 replaces this with a physics-driven Player that owns the camera.
 */
export function SpawnCamera({ spawn }: { spawn: SpawnPoint }) {
  const camera = useThree((s) => s.camera);
  useMouseLook({ yaw: spawn.yaw, pitch: 0 });

  useLayoutEffect(() => {
    const [x, y, z] = spawn.position;
    camera.position.set(x, y + PLAYER.eyeHeight, z);
  }, [camera, spawn]);

  return null;
}
