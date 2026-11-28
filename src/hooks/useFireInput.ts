import { useEffect, useRef } from 'react';
import { useGameStore } from '../state/gameStore';
import { gearKeyAction, isReloadPress, isShortcut, type GearAction } from './keyBindings';

export interface FireInput {
  /** Left mouse button held while the mouse is captured. */
  triggerHeld: boolean;
  /** Counts trigger presses, so a click shorter than one physics step still fires once. */
  triggerPresses: number;
  /** Counts R presses; the paint system compares it with the count it last saw. */
  reloadPresses: number;
  /** Single shots requested without the mouse (test hooks); the tank uses them up. */
  pulses: number;
  /** Step 2.6 gear presses not yet handled (1 / 2 / Q / G or right mouse / F, and the wheel as 'toggle'), in order. */
  gear: (GearAction | 'toggle')[];
}

/**
 * Mouse trigger, reload key and the Step 2.6 gear keys, kept in a ref for the physics step. Like movement keys, they only count while
 * the pointer is locked, and the trigger is released on blur or unlock so nothing keeps firing after Esc.
 */
export function useFireInput() {
  const input = useRef<FireInput>({ triggerHeld: false, triggerPresses: 0, reloadPresses: 0, pulses: 0, gear: [] });

  useEffect(() => {
    const locked = () => useGameStore.getState().pointerLocked;
    const queue = (a: GearAction | 'toggle') => {
      // A handful at most between two physics steps; anything beyond is a stuck key or a script.
      if (input.current.gear.length < 8) input.current.gear.push(a);
    };
    const onDown = (e: MouseEvent) => {
      if (e.button === 2 && locked()) queue('extra');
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
      const g = locked() && !isShortcut(e) ? gearKeyAction(e.code, true, e.repeat) : null;
      if (g) queue(g);
    };
    // The wheel flips between the two blasters (a burst of wheel events from one flick counts once).
    let lastWheel = 0;
    const onWheel = (e: WheelEvent) => {
      if (!locked() || Math.abs(e.deltaY) < 1) return;
      const now = performance.now();
      if (now - lastWheel > 180) queue('toggle');
      lastWheel = now;
    };
    // Right mouse uses the extra item: no context menu while playing.
    const onMenu = (e: MouseEvent) => {
      if (locked()) e.preventDefault();
    };
    const release = () => (input.current.triggerHeld = false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('contextmenu', onMenu);
    window.addEventListener('blur', release);
    const unsubscribe = useGameStore.subscribe((s, prev) => {
      if (prev.pointerLocked && !s.pointerLocked) release();
    });
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('contextmenu', onMenu);
      window.removeEventListener('blur', release);
      unsubscribe();
    };
  }, []);

  return input;
}
