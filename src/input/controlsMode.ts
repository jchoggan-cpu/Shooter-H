/**
 * Step 3c: how a touch player plays (the start screen's and pause screen's "Controls" choice, remembered on the
 * device; `?controls=tilt|thumbs|classic` for one visit). Only used while touch mode is on.
 *
 * - `tilt`: tilting the phone moves (no stick once readings come; until then the thumb stick works too), dragging
 *   anywhere that isn't a button looks, auto-splat fires in every match round (not Practice), and a smaller, reduced button set
 *   (Jump, Skill, Extra, Switch, View, Re-centre, a small Fire, Pause; Swap on an item; no Crouch or Refill).
 * - `thumbs`: the Step 3a stick and drag-to-look, auto-splat on, a smaller Fire.
 * - `classic`: exactly the Step 3a layout, auto-splat off.
 *
 * Tilt falls back to Thumbs by itself when it can't work (no secure page, no permission, no sensor): see
 * `tiltStatus.ts`. Everything here is pure apart from the try/catch storage helpers.
 */
export type ControlsMode = 'tilt' | 'thumbs' | 'classic';

export const CONTROLS_MODES: readonly ControlsMode[] = ['tilt', 'thumbs', 'classic'];

export const CONTROLS_LABEL: Record<ControlsMode, string> = { tilt: 'Tilt', thumbs: 'Thumbs', classic: 'Classic' };

export const DEFAULT_CONTROLS: ControlsMode = 'tilt';

export const isControlsMode = (v: unknown): v is ControlsMode => v === 'tilt' || v === 'thumbs' || v === 'classic';

/** What a controls mode turns on. */
export interface ControlsFeatures {
  /** Which button layout (touchLayout.ts). */
  layout: ControlsMode;
  /** The floating move stick on the left. */
  stick: boolean;
  /** Tilt moves. */
  tilt: boolean;
  /** Auto-splat holds the trigger while the crosshair is on someone. */
  autoSplat: boolean;
}

/**
 * How far tilt has got (`tiltReadiness` in tiltStatus.ts): 'on' readings are coming; 'starting' not yet (waiting for
 * the first reading, the permission prompt, or a tap that asks for it); 'off' it can't work (fell back).
 */
export type TiltReadiness = 'on' | 'starting' | 'off';

/**
 * The features of the mode actually in use. `autoSplatPref` is the player's Auto-splat choice (Classic never has
 * it). `tilt` 'off' turns Tilt into Thumbs; 'starting' keeps the Tilt buttons (with Turn on tilt) but gives the
 * thumb stick too, so nobody stands stuck while tilt starts; only 'on' moves by tilting.
 */
export function controlsFeatures(mode: ControlsMode, autoSplatPref = true, tilt: TiltReadiness = 'on'): ControlsFeatures {
  const m: ControlsMode = mode === 'tilt' && tilt === 'off' ? 'thumbs' : mode;
  const tilting = m === 'tilt' && tilt === 'on';
  return { layout: m, stick: !tilting, tilt: tilting, autoSplat: m !== 'classic' && autoSplatPref };
}

/** `?controls=tilt|thumbs|classic` for this visit, else no say. */
export function urlControls(search: string): ControlsMode | null {
  const v = new URLSearchParams(search).get('controls');
  return isControlsMode(v) ? v : null;
}

const KEY = 'splat-squad:controls';
const AUTO_KEY = 'splat-squad:auto-splat';

export function loadControls(): ControlsMode {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return isControlsMode(v) ? v : DEFAULT_CONTROLS;
  } catch {
    return DEFAULT_CONTROLS; // storage blocked (private mode)
  }
}

export function saveControls(mode: ControlsMode): void {
  try {
    globalThis.localStorage?.setItem(KEY, mode);
  } catch {
    // Not saved; the choice still holds for this visit.
  }
}

/** The Auto-splat choice (on unless turned off). */
export function loadAutoSplat(): boolean {
  try {
    return globalThis.localStorage?.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveAutoSplat(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(AUTO_KEY, on ? 'on' : 'off');
  } catch {
    // Not saved.
  }
}
