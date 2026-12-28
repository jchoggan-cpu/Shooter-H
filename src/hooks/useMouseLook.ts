import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { AUTO_SPLAT } from '../config/constants';
import { autoAim } from '../input/autoAim';
import { localControls } from '../input/inputState';
import { takeLook } from '../input/touchMath';
import { isTouchMode, useGameStore } from '../state/gameStore';
import { applyLookDelta, applyLookTurn, type LookAngles } from './lookMath';

/**
 * Turns raw mouse movement into camera yaw/pitch while the pointer is locked, and applies the turns other sources
 * left in the shared control state (Step 3a touch drags, lightly smoothed per frame).
 * Must be used inside the R3F <Canvas>. This hook only owns rotation; the Player sets the camera's
 * position, and passes its frame priority so both are applied together.
 */
export function useMouseLook(initial: LookAngles = { yaw: 0, pitch: 0 }, priority = 0) {
  const camera = useThree((s) => s.camera);
  const angles = useRef<LookAngles>(initial);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      // In touch mode nothing is locked: a mouse pointer moving over the screen must not spin the view.
      if (!useGameStore.getState().pointerLocked || isTouchMode()) return;
      angles.current = applyLookDelta(angles.current, e.movementX, e.movementY);
    };
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
  }, []);

  useFrame((_, dt) => {
    const pending = localControls.look;
    if (pending.yaw !== 0 || pending.pitch !== 0) {
      const turn = takeLook(pending, Math.min(dt, 0.1));
      // Step 3c: touch look turns a little slower while auto-splat has the crosshair on someone (aim magnetism).
      const k = autoAim.onTarget && isTouchMode() ? AUTO_SPLAT.magnetSlow : 1;
      angles.current = applyLookTurn(angles.current, turn.yaw * k, turn.pitch * k);
    }
    // 'YXZ' order = yaw around world up, then pitch around the camera's own right axis.
    camera.rotation.set(angles.current.pitch, angles.current.yaw, 0, 'YXZ');
  }, priority);

  return angles;
}
