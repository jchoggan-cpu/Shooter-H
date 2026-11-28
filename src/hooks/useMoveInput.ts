import { useEffect, useRef } from 'react';
import { NO_KEYS, type MoveKeys } from '../game/player/movementMath';
import { useGameStore } from '../state/gameStore';
import { CAMERA_CODE, isGameKey, isJumpPress, isPress, isShortcut, JUMP_CODE, keysFromHeld, SKILL_CODE } from './keyBindings';

export interface MoveInput {
  keys: MoveKeys;
  /** Counts Space presses; the player compares it with the count it last saw to catch every press once. */
  jumpPresses: number;
  /** Counts E presses (the character's skill), the same way. */
  skillPresses: number;
}

/**
 * Keyboard state for the player, kept in a ref so the game loop reads it without React re-renders.
 * Keys only count while the pointer is locked; everything is released on blur or unlock so the player
 * never keeps walking after Alt+Tab or Esc.
 */
export function useMoveInput() {
  const input = useRef<MoveInput>({ keys: NO_KEYS, jumpPresses: 0, skillPresses: 0 });

  useEffect(() => {
    // Physical keys held down; the actions are derived from them so keys sharing an action (both Shifts) work.
    const held = new Set<string>();
    const release = () => {
      held.clear();
      input.current.keys = NO_KEYS;
    };
    const onKey = (e: KeyboardEvent) => {
      const down = e.type === 'keydown';
      if (down && !useGameStore.getState().pointerLocked) return;
      // Ctrl/Cmd/Alt combinations belong to the browser (Ctrl+R reloads, Ctrl+W closes the tab). Releases still
      // count, so a key held before the modifier is let go normally.
      if (down && isShortcut(e)) return;
      if (!isGameKey(e.code)) return;
      if (down) e.preventDefault(); // stops Space scrolling the page
      if (isJumpPress(e.code, down, e.repeat)) input.current.jumpPresses++;
      if (isPress(e.code, SKILL_CODE, down, e.repeat)) input.current.skillPresses++;
      if (isPress(e.code, CAMERA_CODE, down, e.repeat)) useGameStore.getState().toggleThirdPerson();
      if (e.code === JUMP_CODE || e.code === SKILL_CODE || e.code === CAMERA_CODE) return;
      if (down) held.add(e.code);
      else held.delete(e.code);
      input.current.keys = keysFromHeld(held);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', release);
    const unsubscribe = useGameStore.subscribe((s, prev) => {
      if (prev.pointerLocked && !s.pointerLocked) release();
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', release);
      unsubscribe();
    };
  }, []);

  return input;
}
