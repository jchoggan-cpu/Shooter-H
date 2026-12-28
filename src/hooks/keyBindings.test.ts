import { describe, expect, it } from 'vitest';
import { NO_KEYS } from '../game/player/movementMath';
import { CAMERA_CODE, GEAR_BINDINGS, gearKeyAction, isGameKey, isJumpPress, isPress, isReloadPress, isShortcut, JUMP_CODE, keysFromHeld, MOVE_BINDINGS, RELOAD_CODE, SKILL_CODE } from './keyBindings';

describe('keysFromHeld', () => {
  it('maps WASD by physical position', () => {
    expect(keysFromHeld(new Set(['KeyW', 'KeyD']))).toEqual({ ...NO_KEYS, forward: true, right: true });
    expect(keysFromHeld(new Set())).toEqual(NO_KEYS);
  });

  it('crouches with C only, sprints with either Shift', () => {
    expect(keysFromHeld(new Set(['KeyC'])).crouch).toBe(true);
    expect(keysFromHeld(new Set(['ControlLeft'])).crouch).toBe(false);
    expect(keysFromHeld(new Set(['ShiftLeft'])).sprint).toBe(true);
    expect(keysFromHeld(new Set(['ShiftRight'])).sprint).toBe(true);
  });

  it('keeps sprinting when one Shift is released while the other is held', () => {
    const held = new Set(['KeyW', 'ShiftLeft', 'ShiftRight']);
    held.delete('ShiftLeft');
    expect(keysFromHeld(held).sprint).toBe(true);
    held.delete('ShiftRight');
    expect(keysFromHeld(held).sprint).toBe(false);
  });

  it('ignores unbound keys', () => {
    expect(keysFromHeld(new Set(['KeyZ', 'Space']))).toEqual(NO_KEYS);
  });
});

describe('isJumpPress', () => {
  it('counts a fresh Space press but not key repeat or release', () => {
    expect(isJumpPress('Space', true, false)).toBe(true);
    expect(isJumpPress('Space', true, true)).toBe(false);
    expect(isJumpPress('Space', false, false)).toBe(false);
    expect(isJumpPress('KeyW', true, false)).toBe(false);
  });

  it('a held Space with repeats jumps once', () => {
    const events = [
      { down: true, repeat: false },
      { down: true, repeat: true },
      { down: true, repeat: true },
      { down: false, repeat: false },
    ];
    expect(events.filter((e) => isJumpPress('Space', e.down, e.repeat))).toHaveLength(1);
  });
});

describe('isGameKey', () => {
  it('knows which keys belong to the game', () => {
    expect(isGameKey('Space')).toBe(true);
    expect(isGameKey('KeyC')).toBe(true);
    expect(isGameKey('KeyR')).toBe(true);
    expect(isGameKey('KeyE')).toBe(true);
    expect(isGameKey('KeyV')).toBe(true);
    expect(isGameKey('ControlLeft')).toBe(false);
    expect(isGameKey('Escape')).toBe(false);
  });
});

describe('isReloadPress', () => {
  it('counts a fresh R press, not key repeat or release', () => {
    expect(isReloadPress('KeyR', true, false)).toBe(true);
    expect(isReloadPress('KeyR', true, true)).toBe(false);
    expect(isReloadPress('KeyR', false, false)).toBe(false);
    expect(isReloadPress('KeyT', true, false)).toBe(false);
  });
});

describe('isShortcut', () => {
  const none = { ctrlKey: false, metaKey: false, altKey: false };
  it('treats Ctrl, Cmd and Alt combinations as browser shortcuts, but not plain keys or Shift', () => {
    expect(isShortcut(none)).toBe(false);
    expect(isShortcut({ ...none, ctrlKey: true })).toBe(true);
    expect(isShortcut({ ...none, metaKey: true })).toBe(true);
    expect(isShortcut({ ...none, altKey: true })).toBe(true);
  });
});

describe('isPress (E skill, V camera)', () => {
  it('counts a fresh press of that key only', () => {
    expect(isPress('KeyE', 'KeyE', true, false)).toBe(true);
    expect(isPress('KeyE', 'KeyE', true, true)).toBe(false);
    expect(isPress('KeyE', 'KeyE', false, false)).toBe(false);
    expect(isPress('KeyV', 'KeyE', true, false)).toBe(false);
  });
});

describe('gear keys (Step 2.6)', () => {
  it('maps 1, 2, Q, G and F to the gear actions on a fresh press only', () => {
    expect(gearKeyAction('Digit1', true, false)).toBe('starter');
    expect(gearKeyAction('Digit2', true, false)).toBe('main');
    expect(gearKeyAction('KeyQ', true, false)).toBe('last');
    expect(gearKeyAction('KeyG', true, false)).toBe('extra');
    expect(gearKeyAction('KeyF', true, false)).toBe('swap');
    expect(gearKeyAction('KeyG', true, true)).toBeNull();
    expect(gearKeyAction('KeyG', false, false)).toBeNull();
    expect(gearKeyAction('KeyW', true, false)).toBeNull();
  });

  it('counts the gear keys as game keys, and none of them clash with movement or the other keys', () => {
    for (const code of Object.keys(GEAR_BINDINGS)) {
      expect(isGameKey(code)).toBe(true);
      expect(code in MOVE_BINDINGS).toBe(false);
      expect([JUMP_CODE, RELOAD_CODE, SKILL_CODE, CAMERA_CODE]).not.toContain(code);
    }
  });
});
