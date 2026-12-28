import { TILT, TOUCH } from '../config/constants';
import { STICK_REST, type StickReading } from './touchMath';

/**
 * Step 3c tilt to move, pure maths (tiltInput.ts feeds it the browser's `deviceorientation` events).
 *
 * Gimbal-safe: the orientation angles are turned into the direction of gravity (a unit vector) instead of being used
 * as angles, so holding the phone near upright (beta near 90°, where gamma jumps about) is smooth. The vector is
 * expressed in SCREEN axes (x right, y up the screen, z out of the screen towards the player), using the screen's
 * rotation (`screen.orientation.angle`, or the older `window.orientation`), so portrait, both landscapes and upside
 * down all steer the same way. Calibration keeps the gravity direction at the moment tilt started (or Re-centre) as
 * "neutral"; the tilt is how far gravity has turned from it, measured round the screen's own sideways and up axes:
 *
 * - tipping the top edge away / down (like pushing a stick forward) walks forward, the other way backs up;
 * - tipping the right edge down strafes right, the left edge down strafes left.
 *
 * Any comfortable holding angle works (flat, upright, lying on the couch with the screen facing down).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const DEG = Math.PI / 180;

/**
 * The direction of gravity ("down") in the DEVICE's axes from a deviceorientation's beta and gamma (degrees): the
 * W3C frame (x to the right of the screen in its natural portrait, y to its top, z out of the screen), rotated by
 * Z(alpha) · X(beta) · Y(gamma). Alpha (compass heading) turns round gravity and doesn't change it.
 * Flat on a table it is (0, 0, -1); upright in portrait (0, -1, 0).
 */
export function gravityFromOrientation(beta: number, gamma: number): Vec3 {
  const b = beta * DEG;
  const g = gamma * DEG;
  return { x: Math.sin(g) * Math.cos(b), y: -Math.sin(b), z: -Math.cos(g) * Math.cos(b) };
}

/** The screen's rotation in degrees (0, 90, 180, 270) from `screen.orientation.angle` or `window.orientation`. */
export function screenAngle(orientationAngle: number | null | undefined, windowOrientation?: number | null): number {
  const raw = typeof orientationAngle === 'number' && Number.isFinite(orientationAngle) ? orientationAngle : typeof windowOrientation === 'number' && Number.isFinite(windowOrientation) ? windowOrientation : 0;
  const a = ((Math.round(raw / 90) * 90) % 360 + 360) % 360;
  return a;
}

/**
 * The screen angle, checked against the page's own shape. Some browsers report 0 for a phone held sideways (or a
 * landscape angle for an upright one); then every tilt comes out 90° off (forward walks sideways). When the angle
 * disagrees with the viewport (`landscape`: wider than tall; null when unknown) this picks the angle that matches:
 * `window.orientation` if that matches, else the one gravity points to (sideways at 90 the device's left edge is
 * down, at 270 its right edge; upright at 0 its bottom edge, at 180 its top edge).
 */
export function checkedScreenAngle(angle: number, landscape: boolean | null, windowOrientation: number | null | undefined, beta: number, gamma: number): number {
  if (landscape === null) return angle;
  const sideways = angle % 180 === 90;
  if (sideways === landscape) return angle;
  const legacy = typeof windowOrientation === 'number' && Number.isFinite(windowOrientation) ? screenAngle(undefined, windowOrientation) : null;
  if (legacy !== null && legacy % 180 === 90 === landscape) return legacy;
  const g = gravityFromOrientation(beta, gamma);
  if (landscape) return g.x > 0 ? 270 : 90;
  return g.y > 0.2 ? 180 : 0;
}

/**
 * A device-axes vector in screen axes for a screen rotated by `angle` degrees (the content turned the other way to
 * stay upright: at 90, landscape with the device's top to the left, the screen's up is the device's +x).
 */
export function toScreen(v: Vec3, angle: number): Vec3 {
  const a = angle * DEG;
  const c = Math.round(Math.cos(a) * 1e9) / 1e9;
  const s = Math.round(Math.sin(a) * 1e9) / 1e9;
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z };
}

/**
 * Some devices (the Surface Duo, seen 2026-12-27) report the tilt turned a quarter turn from the screen in every
 * orientation, so forward came out sideways. People hold a phone with the screen's bottom edge lower than its top
 * (or flat), so at the neutral moment gravity should point towards the screen's bottom. This returns the quarter
 * turn (0, 90, 180 or 270, applied with `toScreen`) that makes it so, or 0 when the phone is held too flat to tell
 * (gravity's part in the screen's plane under `minLean`).
 */
export function holdingCorrection(down: Vec3, minLean: number = TILT.correctionLean): number {
  if (!(Math.hypot(down.x, down.y) >= minLean)) return 0;
  let best = 0;
  let bestY = Infinity;
  for (const a of [0, 90, 180, 270]) {
    const y = toScreen(down, a).y;
    if (y < bestY - 1e-9) {
      bestY = y;
      best = a;
    }
  }
  return best;
}

/**
 * The player's own fix for a device that tilts the wrong way (the start / pause screens' "Tilt fix"):
 * 'auto' trusts `holdingCorrection`; the others name where tipping forward went, and turn the stick back so it goes
 * forward (and switch the automatic check off, so the two never stack).
 */
export type TiltFix = 'auto' | 'right' | 'left' | 'back';
export const TILT_FIXES: readonly TiltFix[] = ['auto', 'right', 'left', 'back'];
export const isTiltFix = (v: unknown): v is TiltFix => typeof v === 'string' && (TILT_FIXES as readonly string[]).includes(v);

/** The stick turned back for a fix: forward that went right / left / back comes out forward. */
export function applyTiltFix(stick: StickReading, fix: TiltFix): StickReading {
  if (fix === 'auto' || stick.magnitude === 0) return stick;
  const { x, y } = stick;
  if (fix === 'right') return { ...stick, x: -y, y: x };
  if (fix === 'left') return { ...stick, x: y, y: -x };
  return { ...stick, x: -x, y: -y };
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
function normalise(v: Vec3): Vec3 | null {
  const l = Math.hypot(v.x, v.y, v.z);
  if (!(l > 1e-9) || !Number.isFinite(l)) return null;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** A calibrated neutral: gravity then (screen axes), and the two axes tilt is measured along. */
export interface TiltReference {
  down: Vec3;
  /** Sideways: the screen's x axis made perpendicular to `down` (y if the screen's x was nearly vertical). */
  side: Vec3;
  /** Forward: perpendicular to both, pointing the way gravity moves when the top edge tips away. */
  forward: Vec3;
}

/** The neutral for gravity `down` (screen axes), or null if it isn't a usable direction. */
export function makeReference(down: Vec3): TiltReference | null {
  const d = normalise(down);
  if (!d) return null;
  // The screen's sideways axis stays near horizontal however a screen is held the right way up; if it is nearly
  // vertical (the phone held on its side against the content), measure round the screen's up axis instead.
  const axis: Vec3 = Math.abs(d.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const along = dot(axis, d);
  const side = normalise({ x: axis.x - along * d.x, y: axis.y - along * d.y, z: axis.z - along * d.z });
  if (!side) return null;
  let forward = cross(side, d);
  if (axis.x === 0) {
    // Measuring round the up axis: `side` is the up axis, so swap roles to keep x sideways and y forward.
    forward = side;
    const s = cross(d, forward);
    return { down: d, side: s, forward };
  }
  forward = normalise(forward) ?? forward;
  return { down: d, side, forward };
}

/** How far gravity has turned from the neutral, in degrees: (sideways, forward). */
export function tiltAngles(ref: TiltReference, down: Vec3): { side: number; forward: number } {
  const d = normalise(down);
  if (!d) return { side: 0, forward: 0 };
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return { side: Math.asin(clamp(dot(d, ref.side))) / DEG, forward: Math.asin(clamp(dot(d, ref.forward))) / DEG };
}

/**
 * Keeps a strafe a strafe: rolling a leaning phone sideways (round its long side, or like a steering wheel) also
 * moves gravity a little along the forward axis, by (1 - cos roll) times how far it leans: a second-order drift of
 * a few degrees. The forward tilt is reduced by `k` times the sideways tilt (never past zero); a deliberate forward
 * tip is far bigger and comes through, and a diagonal still moves diagonally (a little more sideways).
 */
export function suppressCrossTalk(side: number, forward: number, k: number = TILT.crossTalk): { side: number; forward: number } {
  const f = Math.max(0, Math.abs(forward) - k * Math.abs(side));
  return { side, forward: f === 0 ? 0 : Math.sign(forward) * f };
}

export interface TiltTuning {
  deadZone: number;
  maxTilt: number;
  sprintAt: number;
  crossTalk: number;
}

const TUNING: TiltTuning = { deadZone: TILT.deadZone, maxTilt: TILT.maxTilt, sprintAt: TILT.sprintAt, crossTalk: TILT.crossTalk };

/**
 * The stick reading for a tilt (degrees sideways and forward): the dead zone is taken off and the rest rescaled so
 * the speed starts at zero just past it and is full at `maxTilt`; the direction is kept; tipped `sprintAt` or more
 * it runs (Player only runs when mostly forward, `mergedMoveKeys`).
 */
export function stickFromTilt(side: number, forward: number, t: TiltTuning = TUNING): StickReading {
  const len = Math.hypot(side, forward);
  if (!(len > t.deadZone) || !Number.isFinite(len)) return STICK_REST;
  const span = t.maxTilt - t.deadZone;
  const magnitude = span > 0 ? Math.min(1, (len - t.deadZone) / span) : 1;
  return { x: (side / len) * magnitude, y: (forward / len) * magnitude, magnitude, sprint: len >= t.sprintAt };
}

/**
 * Low-pass for the gravity direction: blends `prev` towards `next` by 1 - e^(-dt/tau) (the same at any event rate)
 * and keeps it a unit vector. No previous value, a gap over `maxGap` s or tau 0 take `next` as it is.
 */
export function smoothDown(prev: Vec3 | null, next: Vec3, dt: number, tau: number = TILT.smoothing, maxGap: number = TILT.maxGap): Vec3 {
  const n = normalise(next) ?? next;
  if (!prev || !(tau > 0) || !(dt >= 0) || dt > maxGap) return n;
  const k = 1 - Math.exp(-dt / tau);
  return normalise({ x: prev.x + (n.x - prev.x) * k, y: prev.y + (n.y - prev.y) * k, z: prev.z + (n.z - prev.z) * k }) ?? n;
}

/**
 * Tilt to move from start to finish, pure: feed it each orientation reading with the time (s) and the screen angle,
 * read `stick`. The first reading after `recentre()` (tilt starting, the Re-centre button, a double tap) becomes
 * neutral. When the screen rotates, the stick rests for `rotateSettle` s and then the new holding angle becomes
 * neutral (the phone can't be held at the same angle once turned).
 */
export class TiltTracker {
  private down: Vec3 | null = null;
  private last = -Infinity;
  private ref: TiltReference | null = null;
  private angle: number | null = null;
  private settleUntil = -Infinity;
  private wantCentre = true;
  /** The quarter turn from `holdingCorrection`, taken with each neutral. */
  private correction = 0;
  /** Off while the player has picked their own fix (`TiltFix`). */
  autoCorrect = true;
  private reading: StickReading = STICK_REST;
  /** Readings taken (for "no data" detection). */
  samples = 0;

  constructor(
    private readonly t: TiltTuning & { smoothing: number; rotateSettle: number; maxGap: number } = { ...TUNING, smoothing: TILT.smoothing, rotateSettle: TILT.rotateSettle, maxGap: TILT.maxGap },
  ) {}

  /** The next reading becomes neutral. */
  recentre(): void {
    this.wantCentre = true;
    this.reading = STICK_REST;
  }

  /** One orientation reading (degrees; null beta / gamma: the browser has no sensor). Returns the stick. */
  sample(beta: number | null, gamma: number | null, angle: number, time: number): StickReading {
    if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return this.reading;
    this.samples++;
    const raw = toScreen(gravityFromOrientation(beta, gamma), angle);
    if (this.angle !== null && angle !== this.angle) {
      // Rotated: forget the old smoothing (it was in the old screen axes) and re-centre once settled.
      this.down = null;
      this.settleUntil = time + this.t.rotateSettle;
      this.wantCentre = true;
    }
    this.angle = angle;
    this.down = smoothDown(this.down, raw, time - this.last, this.t.smoothing, this.t.maxGap);
    this.last = time;
    if (time < this.settleUntil) return (this.reading = STICK_REST);
    if (this.wantCentre || !this.ref) {
      this.correction = this.autoCorrect ? holdingCorrection(this.down) : 0;
      this.ref = makeReference(toScreen(this.down, this.correction));
      this.wantCentre = false;
      return (this.reading = STICK_REST);
    }
    const turned = tiltAngles(this.ref, toScreen(this.down, this.correction));
    const a = suppressCrossTalk(turned.side, turned.forward, this.t.crossTalk);
    return (this.reading = stickFromTilt(a.side, a.forward, this.t));
  }

  get stick(): StickReading {
    return this.reading;
  }

  /** The current tilt in degrees from neutral (for the indicator and tests). */
  get angles(): { side: number; forward: number } {
    return this.ref && this.down ? tiltAngles(this.ref, toScreen(this.down, this.correction)) : { side: 0, forward: 0 };
  }

  /** The quarter turn applied since the last neutral (0 on a device that reports tilt the right way round). */
  get turn(): number {
    return this.correction;
  }

  get calibrated(): boolean {
    return !!this.ref && !this.wantCentre;
  }
}

/**
 * Double tap on an empty spot (re-centres the tilt): two short taps within `time` s and `distance` px of each other.
 * `tap()` returns true on the second tap (and then needs two new taps).
 */
export class TapWatch {
  private lastAt = -Infinity;
  private lastX = 0;
  private lastY = 0;

  constructor(
    private readonly time: number = TOUCH.doubleTapTime,
    private readonly distance: number = TOUCH.doubleTapDistance,
  ) {}

  tap(x: number, y: number, at: number): boolean {
    const near = Math.hypot(x - this.lastX, y - this.lastY) <= this.distance;
    if (at - this.lastAt <= this.time && near) {
      this.lastAt = -Infinity;
      return true;
    }
    this.lastAt = at;
    this.lastX = x;
    this.lastY = y;
    return false;
  }
}

/** Whether a touch that lasted `duration` s and moved `moved` px counts as a tap. */
export const isTap = (duration: number, moved: number, maxTime: number = TOUCH.tapTime, maxMove: number = TOUCH.doubleTapDistance) => duration <= maxTime && moved <= maxMove;
