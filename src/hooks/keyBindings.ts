import { NO_KEYS, type MoveKeys } from '../game/player/movementMath';

/**
 * Physical key positions (`KeyboardEvent.code`), so WASD sits in the same place on AZERTY or Dvorak.
 * Crouch is C only: Ctrl is a bad game key in browsers (Ctrl+W closes the tab and the page cannot stop it,
 * and Ctrl+click is a right-click on macOS).
 */
export const MOVE_BINDINGS: Record<string, keyof MoveKeys> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  KeyC: 'crouch',
};

export const JUMP_CODE = 'Space';

/** Whether the game uses this key (so the browser's default action, such as scrolling, is suppressed). */
export function isGameKey(code: string): boolean {
  return code in MOVE_BINDINGS || code === JUMP_CODE;
}

/**
 * The actions held, derived from the set of physical keys held down. Deriving (rather than toggling an
 * action per event) means releasing one Shift does not stop sprinting while the other is still held.
 */
export function keysFromHeld(held: ReadonlySet<string>): MoveKeys {
  const keys = { ...NO_KEYS };
  for (const code of held) {
    const action = MOVE_BINDINGS[code];
    if (action) keys[action] = true;
  }
  return keys;
}

/** Whether a key event is a new jump press; the OS key repeat while Space is held never jumps again. */
export function isJumpPress(code: string, down: boolean, repeat: boolean): boolean {
  return code === JUMP_CODE && down && !repeat;
}
