import { useEffect, useRef } from 'react';
import { useGameStore } from '../state/gameStore';
import { isReloadPress, isShortcut } from './keyBindings';

export interface FireInput {
  /** Left mouse button held while the mouse is captured. */
  triggerHeld: boolean;
  /** Counts trigger presses, so a click shorter than one physics step still fires once. */
  triggerPresses: number;
  /** Counts R presses; the paint system compares it with the count it last saw. */
  reloadPresses: number;
  /** Single shots requested without the mouse (test hooks); the tank uses them up. */
  pulses: number;
}

/**
 * Mouse trigger and reload key, kept in a ref for the physics step. Like movement keys, they only count while
 * the pointer is locked, and the trigger is released on blur or unlock so nothing keeps firing after Esc.
 */
export function useFireInput() {
  const input = useRef<FireInput>({ triggerHeld: false, triggerPresses: 0, reloadPresses: 0, pulses: 0 });

  useEffect(() => {
    const locked = () => useGameStore.getState().pointerLocked;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || !locked()) return;
      input.current.triggerHeld = true;
      input.current.triggerPresses++;
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) input.current.triggerHeld = false;
    };
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+R (or Cmd+R) reloads the page as usual; only a plain R refills.
      if (locked() && !isShortcut(e) && isReloadPress(e.code, true, e.repeat)) input.current.reloadPresses++;
    };
    const release = () => (input.current.triggerHeld = false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', release);
    const unsubscribe = useGameStore.subscribe((s, prev) => {
      if (prev.pointerLocked && !s.pointerLocked) release();
    });
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', release);
      unsubscribe();
    };
  }, []);

  return input;
}
