import { useCallback, useEffect, type RefObject } from 'react';
import { localControls, releaseHeld } from '../input/inputState';
import { askTiltPermission } from '../input/tiltInput';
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
      // Step 3c: this is a tap, the only moment iOS lets the game ask for the motion permission (Tilt controls).
      askTiltPermission();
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

/**
 * Step 3b: until when (performance.now() ms) a lost capture was the game's own doing (the round ended, someone else
 * paused, the page was hidden), not the player pausing: in a home Wi-Fi game a player's own pause pauses everyone.
 */
let quietUntil = 0;
export const releaseWasQuiet = (): boolean => typeof performance !== 'undefined' && performance.now() < quietUntil;

/**
 * Gives the controls back: exits pointer lock, or in touch mode clears the flag and lets go of every held control.
 * `quiet`: the game itself let go (not the player pausing), so a home Wi-Fi game does not pause everyone for it.
 */
export function releaseCapture(opts: { quiet?: boolean } = {}): void {
  if (typeof document === 'undefined') return;
  // The browser tells us about an exited pointer lock a moment later: the mark lasts a second.
  if (opts.quiet) quietUntil = performance.now() + 1000;
  if (document.pointerLockElement) document.exitPointerLock();
  if (isTouchMode() && useGameStore.getState().pointerLocked) {
    releaseHeld(localControls);
    useGameStore.getState().setPointerLocked(false);
  }
}
