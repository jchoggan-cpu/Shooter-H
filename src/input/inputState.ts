import { TOUCH } from '../config/constants';
import { NO_KEYS, type MoveKeys } from '../game/player/movementMath';
import type { GearAction } from '../hooks/keyBindings';
import { STICK_REST, type StickReading } from './touchMath';

/**
 * Step 3a: one input-state shape for the local player that every input source writes into: the keyboard and mouse
 * (useMoveInput / useFireInput / useMouseLook), the touch controls (TouchControls.tsx) and the test hooks; a network
 * source (Step 3b) can fill the same shape for a remote player. The game reads it in the physics step and the
 * frame loop (Player.tsx, PaintSystem.tsx, useMouseLook), never through React state.
 *
 * Presses are counters (the reader compares with the count it last saw), so a tap shorter than one physics step
 * still counts once; held things are booleans and are all let go together by `releaseHeld`.
 */
export interface MoveInput {
  /** Keyboard (or test hook) movement keys. */
  keys: MoveKeys;
  /** The touch joystick (or a gamepad later): analog, x right, y forward, length 0..1. */
  stick: StickReading;
  /** Touch crouch is a toggle (holding a button while steering is awkward); the keyboard holds C. */
  crouchToggle: boolean;
  /** Counts jump presses (Space or the Jump button). */
  jumpPresses: number;
  /** Counts skill presses (E or the Skill button). */
  skillPresses: number;
}

export type GearPress = GearAction | 'toggle';

export interface FireInput {
  /** The trigger is held (left mouse button or the Fire button). */
  triggerHeld: boolean;
  /** Counts trigger presses, so a click or tap shorter than one physics step still fires once. */
  triggerPresses: number;
  /** Step 3c auto-splat (touch only): the trigger held for the player while the crosshair is on someone. Kept apart
   *  from `triggerHeld` so the Fire button and auto-splat never let go of each other's hold. */
  autoHeld: boolean;
  /** Counts refill presses (R or the Refill button). */
  reloadPresses: number;
  /** Single shots requested without a trigger (test hooks); the tank uses them up. */
  pulses: number;
  /** Gear presses not yet handled (1 / 2 / Q / G / F, the wheel and the touch buttons as 'toggle'), in order. */
  gear: GearPress[];
}

/** Look turns (radians) a source asked for that the camera has not applied yet (touch drags; the mouse applies its own at once). */
export interface LookInput {
  yaw: number;
  pitch: number;
}

export interface ControlState {
  move: MoveInput;
  fire: FireInput;
  look: LookInput;
}

export const freshMove = (): MoveInput => ({ keys: NO_KEYS, stick: STICK_REST, crouchToggle: false, jumpPresses: 0, skillPresses: 0 });
export const freshFire = (): FireInput => ({ triggerHeld: false, triggerPresses: 0, autoHeld: false, reloadPresses: 0, pulses: 0, gear: [] });
export const createControlState = (): ControlState => ({ move: freshMove(), fire: freshFire(), look: { yaw: 0, pitch: 0 } });

/** The local player's controls (one player per browser). */
export const localControls: ControlState = createControlState();

/** A handful of gear presses at most between two physics steps; anything beyond is a stuck key or a script. */
export const MAX_GEAR_QUEUE = 8;

export function queueGear(fire: FireInput, a: GearPress): void {
  if (fire.gear.length < MAX_GEAR_QUEUE) fire.gear.push(a);
}

/** Lets go of everything held (keys, stick, trigger, crouch toggle, an unfinished look turn); press counts stay. */
export function releaseHeld(c: ControlState): void {
  c.move.keys = NO_KEYS;
  c.move.stick = STICK_REST;
  c.move.crouchToggle = false;
  c.fire.triggerHeld = false;
  c.fire.autoHeld = false;
  c.look.yaw = 0;
  c.look.pitch = 0;
}

/** Whether the trigger is held this step: by the player (mouse, Fire button) or by auto-splat. */
export const triggerDown = (f: FireInput): boolean => f.triggerHeld || f.autoHeld;

/**
 * The movement keys the player steps with: the keyboard's, plus the stick's run and the crouch toggle. The stick's
 * direction itself goes to `wishDirection` as an analog axis; here it only adds "forward" when pushed mostly forward,
 * so a stick pushed to the rim runs like Shift + W, and a sideways push never runs.
 */
export function mergedMoveKeys(m: MoveInput, sprintForward: number = TOUCH.sprintForward): MoveKeys {
  const s = m.stick;
  const stickForward = s.magnitude > 0 && s.y >= sprintForward;
  if (!m.crouchToggle && !stickForward && !s.sprint) return m.keys;
  return {
    ...m.keys,
    forward: m.keys.forward || stickForward,
    sprint: m.keys.sprint || (s.sprint && stickForward),
    crouch: m.keys.crouch || m.crouchToggle,
  };
}

/** The stick as an analog move axis, or null when it rests (the keys decide then). */
export function stickAxis(m: MoveInput): { x: number; y: number } | null {
  return m.stick.magnitude > 0 ? { x: m.stick.x, y: m.stick.y } : null;
}
