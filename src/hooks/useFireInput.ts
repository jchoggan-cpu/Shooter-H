import { useLayoutEffect, useRef } from 'react';
import { freshFire, localControls, queueGear, type FireInput } from '../input/inputState';
import { isTouchMode, useGameStore } from '../state/gameStore';
import { gearKeyAction, isReloadPress, isShortcut } from './keyBindings';

export type { FireInput } from '../input/inputState';

/**
 * Mouse trigger, reload key and the Step 2.6 gear keys, written into the shared local control state (the touch
 * Fire, Refill and gear buttons write the same object) for the physics step. Like movement keys, they only count
 * while the game has the controls, and the trigger is released on blur or unlock so nothing keeps firing after Esc.
 * In touch mode the mouse buttons and wheel are left alone (in Auto, a mouse click switches back to mouse mode first:
 * App.tsx); the keyboard still works.
 */
export function useFireInput() {
  const input = useRef<FireInput>(localControls.fire);

  useLayoutEffect(() => {
    Object.assign(localControls.fire, freshFire());
    input.current = localControls.fire;
    const fire = () => localControls.fire;
    const locked = () => useGameStore.getState().pointerLocked;
    const onDown = (e: MouseEvent) => {
      if (isTouchMode()) return;
      if (e.button === 2 && locked()) queueGear(fire(), 'extra');
      if (e.button !== 0 || !locked()) return;
      fire().triggerHeld = true;
      fire().triggerPresses++;
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) fire().triggerHeld = false;
    };
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+R (or Cmd+R) reloads the page as usual; only a plain R refills.
      if (locked() && !isShortcut(e) && isReloadPress(e.code, true, e.repeat)) fire().reloadPresses++;
      const g = locked() && !isShortcut(e) ? gearKeyAction(e.code, true, e.repeat) : null;
      if (g) queueGear(fire(), g);
    };
    // The wheel flips between the two blasters (a burst of wheel events from one flick counts once).
    let lastWheel = 0;
    const onWheel = (e: WheelEvent) => {
      if (isTouchMode() || !locked() || Math.abs(e.deltaY) < 1) return;
      const now = performance.now();
      if (now - lastWheel > 180) queueGear(fire(), 'toggle');
      lastWheel = now;
    };
    // Right mouse uses the extra item: no context menu while playing (nor a long-press menu on touch screens).
    const onMenu = (e: MouseEvent) => {
      if (locked()) e.preventDefault();
    };
    const release = () => (fire().triggerHeld = false);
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
