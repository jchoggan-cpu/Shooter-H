import { useCallback, useEffect, type RefObject } from 'react';
import { useGameStore } from '../state/gameStore';

/**
 * Wraps the browser Pointer Lock API. The lock state is mirrored into the game store so
 * any component (overlay, mouse-look, later the weapon) can react to it without the
 * caller re-rendering. Browsers only allow `lock()` from a user gesture such as a click.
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
    const { setLockRefused } = useGameStore.getState();
    setLockRefused(false);
    // Chrome refuses a re-lock for about a second after Esc, and sandboxed iframes may refuse
    // outright; the overlay shows a hint so the click doesn't silently do nothing.
    const result = targetRef.current?.requestPointerLock() as Promise<void> | undefined;
    result?.catch?.(() => setLockRefused(true));
  }, [targetRef]);

  const unlock = useCallback(() => document.exitPointerLock(), []);

  return { lock, unlock };
}
