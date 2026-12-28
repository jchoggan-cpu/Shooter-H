import { create } from 'zustand';
import { TILT } from '../config/constants';
import { useGameStore } from '../state/gameStore';
import { localControls } from './inputState';
import { applyTiltFix, checkedScreenAngle, isTiltFix, screenAngle, TiltTracker, type TiltFix } from './tiltMath';
import { tiltFailed, tiltNext, tiltNote, tiltStart, type Permission, type TiltEnv, type TiltEvent, type TiltStatus } from './tiltStatus';
import { STICK_REST } from './touchMath';

/**
 * Step 3c tilt to move, the browser glue (the maths is tiltMath.ts, the status machine tiltStatus.ts).
 *
 * - `askTiltPermission()` must run inside a tap (iOS 13+ only shows its "Allow access to Motion & Orientation" prompt
 *   from a user gesture): the pointer-lock `lock()` calls it (Play, Resume, Tap to start / get ready, Jump back in).
 *   A "no" falls back to Thumbs for this visit with a friendly note (the saved Controls choice is kept; iOS only asks
 *   again after Safari is closed completely and the game opened again).
 * - `startTilt()` (TouchControls while playing with Tilt) listens to `deviceorientation`, feeds the readings and the
 *   screen's rotation to a `TiltTracker`, and writes its stick into the shared control state only while readings
 *   are coming (status 'on') and the game has the controls; before that, or after a fallback, the thumb stick owns it. The first reading is the neutral angle; `recentreTilt()` takes a new one.
 * - Status and notes live in `useTiltUi` for the screens (rare changes only; readings never go through React).
 */
export interface TiltUi {
  status: TiltStatus;
  /** The note to show (why tilt is not moving you), kept until the Controls choice changes. */
  note: string | null;
  /** `npm run host`'s secure address for this computer, when known (from /net-info). */
  secureUrl: string | null;
  /** The player's own direction fix, remembered on this device. */
  fix: TiltFix;
}

const FIX_KEY = 'splat-squad:tilt-fix';
function loadFix(): TiltFix {
  try {
    const v = globalThis.localStorage?.getItem(FIX_KEY);
    return isTiltFix(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export const useTiltUi = create<TiltUi>(() => ({ status: 'idle', note: null, secureUrl: null, fix: loadFix() }));

let permission: Permission = 'unknown';
const tracker = new TiltTracker();
tracker.autoCorrect = useTiltUi.getState().fix === 'auto';

/** The "Tilt fix" choice: saved on this device; the next reading becomes the neutral. */
export function setTiltFix(fix: TiltFix): void {
  try {
    globalThis.localStorage?.setItem(FIX_KEY, fix);
  } catch {
    // Not saved; it still holds for this visit.
  }
  tracker.autoCorrect = fix === 'auto';
  tracker.recentre();
  useTiltUi.setState({ fix });
}

type OrientationCtor = { requestPermission?: () => Promise<string> };

export function readTiltEnv(): TiltEnv {
  const w = globalThis as unknown as { isSecureContext?: boolean; DeviceOrientationEvent?: OrientationCtor };
  return {
    secure: w.isSecureContext === true,
    hasEvent: typeof w.DeviceOrientationEvent !== 'undefined',
    needsPermission: typeof w.DeviceOrientationEvent?.requestPermission === 'function',
  };
}

function dispatch(e: TiltEvent): void {
  const status = tiltNext(useTiltUi.getState().status, e);
  const ui = useTiltUi.getState();
  if (status === ui.status) return;
  // A failure's note (no secure page, a "no", no sensor) stays true on the pause card, so it is kept after 'stop';
  // the waiting notes ("tap Tilt on", "tap Allow") are dropped as soon as they no longer fit.
  const note =
    tiltFailed(status) || status === 'needs-permission' || status === 'asking' ? tiltNote(status, ui.secureUrl) : tiltFailed(ui.status) ? ui.note : null;
  useTiltUi.setState({ status, note });
  if (status === 'insecure') findSecureUrl();
}

/**
 * Asks /net-info (served by `npm run host`) for the secure port, to show the right address in the note. Asks once
 * per visit once it has an answer; after a failed request the next call asks again.
 */
let asked = false;
export function findSecureUrl(): void {
  if (asked || typeof fetch !== 'function' || !globalThis.location) return;
  asked = true;
  fetch('/net-info', { cache: 'no-store' })
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((info: { secure?: { port?: number } } | null) => {
      const port = info?.secure?.port;
      if (!port) return;
      const secureUrl = `https://${globalThis.location.hostname}:${port}/`;
      const s = useTiltUi.getState();
      useTiltUi.setState({ secureUrl, note: s.status === 'insecure' ? tiltNote('insecure', secureUrl) : s.note });
    })
    .catch(() => {
      asked = false; // try again next time
    });
}

/**
 * The game chose Tilt (again): forget an earlier "no" for this visit, so the next tap calls requestPermission()
 * again. On iOS that call keeps answering "denied" by itself until Safari is closed completely (the denied note says
 * so); browsers that do show the prompt again get their chance.
 */
export function tiltChosen(): void {
  if (permission === 'denied') permission = 'unknown';
  useTiltUi.setState({ note: null });
}

/**
 * Inside a tap: asks iOS for the motion permission if tilt is the controls choice and it is needed. Safe to call on
 * every tap (it asks at most once per visit unless the player picks Tilt again after a "no").
 */
export function askTiltPermission(): void {
  const s = useGameStore.getState();
  if (!s.touchMode || s.controls !== 'tilt') return;
  const env = readTiltEnv();
  const ctor = (globalThis as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
  if (!env.secure || !env.needsPermission || permission !== 'unknown' || !ctor?.requestPermission) return;
  // The prompt is already up (a second tap meanwhile): don't ask twice.
  if (asking || useTiltUi.getState().status === 'asking') return;
  asking = true;
  if (useTiltUi.getState().status === 'idle') dispatch({ t: 'start', env, permission });
  dispatch({ t: 'ask' });
  let answer: Promise<string>;
  try {
    answer = ctor.requestPermission();
  } catch {
    answer = Promise.reject(new Error('refused'));
  }
  answer
    .then((r) => {
      asking = false;
      if (r === 'granted') {
        permission = 'granted';
        dispatch({ t: 'granted' });
        armTimeout();
      } else denied();
    })
    .catch(() => {
      asking = false;
      // Not from a gesture (or the browser refused to ask): try again at the next tap.
      const status = listening > 0 ? tiltStart(readTiltEnv(), permission) : 'idle';
      useTiltUi.setState({ status, note: tiltNote(status, useTiltUi.getState().secureUrl) });
    });
}
let asking = false;

function denied(): void {
  permission = 'denied';
  dispatch({ t: 'denied' });
  // Thumbs for this visit (the 'denied' status falls back); the saved Controls choice stays as it was. iOS asks again
  // only after Safari is closed completely and the game opened again.
  useTiltUi.setState({ note: tiltNote('denied') });
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** The "no readings" timer: only while listening (startTilt arms it itself when it starts listening later). */
function armTimeout(): void {
  if (listening === 0) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (tracker.samples === 0) dispatch({ t: 'timeout' });
  }, TILT.noDataAfter * 1000);
}

/** The screen's rotation now (degrees), checked against the page's shape (`checkedScreenAngle`). */
const angleNow = (beta: number, gamma: number) => {
  const legacy = (globalThis as unknown as { orientation?: number }).orientation;
  const reported = screenAngle(globalThis.screen?.orientation?.angle, legacy);
  const w = globalThis.innerWidth;
  const h = globalThis.innerHeight;
  const landscape = w > 0 && h > 0 && Math.abs(w - h) > 0.1 * Math.min(w, h) ? w > h : null;
  const used = checkedScreenAngle(reported, landscape, legacy, beta, gamma);
  if (debugBox) debugBox.textContent = `beta ${beta.toFixed(0)} gamma ${gamma.toFixed(0)} | screen ${globalThis.screen?.orientation?.angle ?? '-'} window ${legacy ?? '-'} | ${w}x${h} | used ${used} turn ${tracker.turn} fix ${useTiltUi.getState().fix}`;
  return used;
};

/** `?tiltdebug`: a small line at the top of the screen with the raw readings and the angle used. */
let debugBox: HTMLDivElement | null = null;
function showDebug(): void {
  if (debugBox || typeof document === 'undefined' || !new URLSearchParams(globalThis.location?.search ?? '').has('tiltdebug')) return;
  debugBox = document.createElement('div');
  debugBox.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;font:12px monospace;color:#fff;background:rgba(0,0,0,.6);padding:2px 6px;pointer-events:none';
  document.body.appendChild(debugBox);
}

let listening = 0;
const onOrientation = (e: DeviceOrientationEvent) => {
  if (e.beta === null || e.gamma === null) return; // a browser without a sensor sends one empty event
  const before = tracker.samples;
  const stick = applyTiltFix(tracker.sample(e.beta, e.gamma, angleNow(e.beta, e.gamma), performance.now() / 1000), useTiltUi.getState().fix);
  if (tracker.samples > before && useTiltUi.getState().status !== 'on') dispatch({ t: 'sample' });
  // Only once tilt is on: while it starts or after a fallback (a browser that sends readings to a plain http page,
  // say) the thumb stick owns the stick.
  if (useTiltUi.getState().status !== 'on') return;
  localControls.move.stick = useGameStore.getState().pointerLocked ? stick : STICK_REST;
};

/** Starts listening (TouchControls with Tilt). Returns the stop function. The next reading becomes neutral. */
export function startTilt(): () => void {
  const env = readTiltEnv();
  tracker.recentre();
  tracker.samples = 0;
  dispatch({ t: 'start', env, permission });
  // The prompt from the tap that started the round is still up.
  if (asking) dispatch({ t: 'ask' });
  showDebug();
  if (listening++ === 0) globalThis.addEventListener?.('deviceorientation', onOrientation);
  if (useTiltUi.getState().status === 'waiting') armTimeout();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--listening === 0) {
      globalThis.removeEventListener?.('deviceorientation', onOrientation);
      if (timer) clearTimeout(timer);
      timer = null;
      dispatch({ t: 'stop' });
    }
    localControls.move.stick = STICK_REST;
  };
}

/** The current holding angle becomes neutral (the Re-centre button, a double tap on an empty spot). */
export function recentreTilt(): void {
  tracker.recentre();
  localControls.move.stick = STICK_REST;
}

/** Whether tilt has its neutral angle (for the indicator). */
export const tiltCalibrated = (): boolean => tracker.calibrated;
