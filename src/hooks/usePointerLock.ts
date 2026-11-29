import { useCallback, useEffect, type RefObject } from 'react';
import { localControls, releaseHeld } from '../input/inputState';
import { isTouchMode, useGameStore } from '../state/gameStore';

/**
 * Wraps the browser Pointer Lock API. The lock state is mirrored into the game store so
 * any component (overlay, mouse-look, the blaster) can react to it without the
 * caller re-rendering. Browsers only allow `lock()` from a user gesture such as a click.
 *
 * Step 3a touch mode has no pointer to lock: `lock()` (Play, Resume, Tap to start) just marks the game as having the
 * controls, and `releaseCapture()` (the Pause button, the page being hidden, the round ending) gives them back, so
 * the store's `pointerLocked` means "the game has the controls" either way and the rest of the game (pausing the
 * match, the HUD, input gating) works unchanged.
 */
export function usePointerLock(targetRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const { setPointerLocked, setLockRefused } = useGameStore.getState();
    const onChange = () => setPointerLocked(document.pointerLockElement === targetRef.current);
    const onError = () => setLockRefused(true);
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', onError);
    return () => {
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', onError);
    };
  }, [targetRef]);

  const lock = useCallback(() => {
    const { setLockRefused, setPointerLocked } = useGameStore.getState();
    setLockRefused(false);
    if (isTouchMode()) {
      setPointerLocked(true);
      return;
    }
    // Chrome refuses a re-lock for about a second after Esc, and sandboxed iframes may refuse
    // outright; the overlay shows a hint so the click doesn't silently do nothing.
    const result = targetRef.current?.requestPointerLock() as Promise<void> | undefined;
    result?.catch?.(() => setLockRefused(true));
  }, [targetRef]);

  return { lock, unlock: releaseCapture };
}

/** Gives the controls back: exits pointer lock, or in touch mode clears the flag and lets go of every held control. */
export function releaseCapture(): void {
  if (typeof document === 'undefined') return;
  if (document.pointerLockElement) document.exitPointerLock();
  if (isTouchMode() && useGameStore.getState().pointerLocked) {
    releaseHeld(localControls);
    useGameStore.getState().setPointerLocked(false);
  }
}
