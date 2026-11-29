import { useLayoutEffect, useRef } from 'react';
import { NO_KEYS } from '../game/player/movementMath';
import { freshMove, localControls, type MoveInput } from '../input/inputState';
import { useGameStore } from '../state/gameStore';
import { CAMERA_CODE, isGameKey, isJumpPress, isPress, isShortcut, JUMP_CODE, keysFromHeld, SKILL_CODE } from './keyBindings';

export type { MoveInput } from '../input/inputState';

/**
 * Keyboard state for the player, written into the shared local control state (src/input/inputState.ts; the touch
 * controls write the same object), so the game loop reads it without React re-renders. Keys only count while the
 * game has the controls (the pointer is locked, or touch play is on); everything is released on blur or unlock so
 * the player never keeps walking after Alt+Tab or Esc. Mounting starts the counts afresh for the new player.
 */
export function useMoveInput() {
  const input = useRef<MoveInput>(localControls.move);

  useLayoutEffect(() => {
    Object.assign(localControls.move, freshMove());
    input.current = localControls.move;
    // Physical keys held down; the actions are derived from them so keys sharing an action (both Shifts) work.
    const held = new Set<string>();
    const release = () => {
      held.clear();
      const m = localControls.move;
      m.keys = NO_KEYS;
      m.stick = freshMove().stick;
      m.crouchToggle = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const down = e.type === 'keydown';
      if (down && !useGameStore.getState().pointerLocked) return;
      // Ctrl/Cmd/Alt combinations belong to the browser (Ctrl+R reloads, Ctrl+W closes the tab). Releases still
      // count, so a key held before the modifier is let go normally.
      if (down && isShortcut(e)) return;
      if (!isGameKey(e.code)) return;
      if (down) e.preventDefault(); // stops Space scrolling the page
      const m = localControls.move;
      if (isJumpPress(e.code, down, e.repeat)) m.jumpPresses++;
      if (isPress(e.code, SKILL_CODE, down, e.repeat)) m.skillPresses++;
      if (isPress(e.code, CAMERA_CODE, down, e.repeat)) useGameStore.getState().toggleThirdPerson();
      if (e.code === JUMP_CODE || e.code === SKILL_CODE || e.code === CAMERA_CODE) return;
      if (down) held.add(e.code);
      else held.delete(e.code);
      m.keys = keysFromHeld(held);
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
