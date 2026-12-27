import { describe, expect, it } from 'vitest';
import { NO_KEYS } from '../game/player/movementMath';
import { createControlState, MAX_GEAR_QUEUE, mergedMoveKeys, queueGear, releaseHeld, stickAxis, triggerDown } from './inputState';

const stick = (x: number, y: number, sprint = false) => ({ x, y, magnitude: Math.hypot(x, y), sprint });

describe('control state (every input source writes the same shape)', () => {
  it('starts with nothing held or pressed', () => {
    const c = createControlState();
    expect(c.move.keys).toEqual(NO_KEYS);
    expect(stickAxis(c.move)).toBeNull();
    expect(c.fire).toEqual({ triggerHeld: false, triggerPresses: 0, autoHeld: false, reloadPresses: 0, pulses: 0, gear: [] });
  });

  it('a stick pushed to the rim mostly forward runs; sideways or gentle does not', () => {
    const c = createControlState();
    c.move.stick = stick(0.1, 0.99, true);
    expect(mergedMoveKeys(c.move)).toMatchObject({ forward: true, sprint: true });
    c.move.stick = stick(0.99, 0.1, true);
    expect(mergedMoveKeys(c.move)).toMatchObject({ forward: false, sprint: false });
    c.move.stick = stick(0, 0.5);
    expect(mergedMoveKeys(c.move)).toMatchObject({ forward: true, sprint: false });
    expect(stickAxis(c.move)).toEqual({ x: 0, y: 0.5 });
  });

  it('adds the crouch toggle to the keys and keeps the keyboard keys', () => {
    const c = createControlState();
    c.move.keys = { ...NO_KEYS, left: true, sprint: true };
    c.move.crouchToggle = true;
    expect(mergedMoveKeys(c.move)).toEqual({ ...NO_KEYS, left: true, sprint: true, crouch: true });
    c.move.crouchToggle = false;
    expect(mergedMoveKeys(c.move)).toBe(c.move.keys); // nothing touch-side: the keys as they are
  });

  it('releaseHeld lets go of everything held but keeps press counts', () => {
    const c = createControlState();
    c.move.keys = { ...NO_KEYS, forward: true };
    c.move.stick = stick(0, 1, true);
    c.move.crouchToggle = true;
    c.move.jumpPresses = 3;
    c.fire.triggerHeld = true;
    c.fire.autoHeld = true;
    c.fire.triggerPresses = 2;
    c.look.yaw = 0.4;
    releaseHeld(c);
    expect(c.fire.autoHeld).toBe(false);
    expect(c.move.keys).toEqual(NO_KEYS);
    expect(stickAxis(c.move)).toBeNull();
    expect(c.move.crouchToggle).toBe(false);
    expect(c.fire.triggerHeld).toBe(false);
    expect(c.look).toEqual({ yaw: 0, pitch: 0 });
    expect(c.move.jumpPresses).toBe(3);
    expect(c.fire.triggerPresses).toBe(2);
  });

  it('Step 3c: the trigger is down when the player holds it or auto-splat does, and neither lets go of the other', () => {
    const c = createControlState();
    expect(triggerDown(c.fire)).toBe(false);
    c.fire.autoHeld = true;
    expect(triggerDown(c.fire)).toBe(true);
    c.fire.triggerHeld = true;
    c.fire.autoHeld = false;
    expect(triggerDown(c.fire)).toBe(true);
    c.fire.triggerHeld = false;
    expect(triggerDown(c.fire)).toBe(false);
  });

  it('caps the gear queue', () => {
    const c = createControlState();
    for (let i = 0; i < 20; i++) queueGear(c.fire, 'extra');
    expect(c.fire.gear).toHaveLength(MAX_GEAR_QUEUE);
  });
});
