import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGameStore } from '../state/gameStore';
import { applyLookDelta, type LookAngles } from './lookMath';

/**
 * Turns raw mouse movement into camera yaw/pitch while the pointer is locked.
 * Must be used inside the R3F <Canvas>. The Player controller (Phase 2) will take over
 * camera position; this hook only owns rotation.
 */
export function useMouseLook(initial: LookAngles = { yaw: 0, pitch: 0 }) {
  const camera = useThree((s) => s.camera);
  const angles = useRef<LookAngles>(initial);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!useGameStore.getState().pointerLocked) return;
      angles.current = applyLookDelta(angles.current, e.movementX, e.movementY);
    };
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
  }, []);

  useFrame(() => {
    // 'YXZ' order = yaw around world up, then pitch around the camera's own right axis.
    camera.rotation.set(angles.current.pitch, angles.current.yaw, 0, 'YXZ');
  });

  return angles;
}
