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
/** Refills the paint tank. */
export const RELOAD_CODE = 'KeyR';
/** Uses the character's skill. */
export const SKILL_CODE = 'KeyE';
/** Toggles the third-person camera. */
export const CAMERA_CODE = 'KeyV';

/**
 * Step 2.6 gear keys: 1 the Paint Popper, 2 the pickup blaster, Q back to the last one used, G uses the extra item
 * (water balloon, mine, shield; the right mouse button does too), F swaps for the item underfoot. The mouse wheel
 * flips between the two blasters.
 */
export type GearAction = 'starter' | 'main' | 'last' | 'extra' | 'swap';
export const GEAR_BINDINGS: Record<string, GearAction> = {
  Digit1: 'starter',
  Numpad1: 'starter',
  Digit2: 'main',
  Numpad2: 'main',
  KeyQ: 'last',
  KeyG: 'extra',
  KeyF: 'swap',
};

/** The gear action of a fresh key press (key repeat and releases never count), or null. */
export function gearKeyAction(code: string, down: boolean, repeat: boolean): GearAction | null {
  if (!down || repeat) return null;
  return GEAR_BINDINGS[code] ?? null;
}

/** Whether the game uses this key (so the browser's default action, such as scrolling, is suppressed). */
export function isGameKey(code: string): boolean {
  return code in MOVE_BINDINGS || code in GEAR_BINDINGS || code === JUMP_CODE || code === RELOAD_CODE || code === SKILL_CODE || code === CAMERA_CODE;
}

/**
 * Whether a key press is a browser shortcut rather than a game key: Ctrl+R must reload the page, Ctrl+W close the
 * tab, Alt+D focus the address bar and so on. Shift is not one of them (it is sprint).
 */
export function isShortcut(e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return e.ctrlKey || e.metaKey || e.altKey;
}

/** Whether a key event is a new press of `wanted` (key repeat and releases never count). */
export function isPress(code: string, wanted: string, down: boolean, repeat: boolean): boolean {
  return code === wanted && down && !repeat;
}

/** Whether a key event is a new reload press (holding R does not keep re-triggering). */
export function isReloadPress(code: string, down: boolean, repeat: boolean): boolean {
  return code === RELOAD_CODE && down && !repeat;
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
