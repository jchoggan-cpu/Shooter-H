import { TOUCH } from '../config/constants';
import { clampBase, lookFromDrag, stickFromOffset, stickKnob, STICK_REST, type StickReading } from './touchMath';

/** What a touch does for its whole life, decided where it landed. */
export type TouchRole = 'stick' | 'look' | 'button';

interface Tracked {
  role: TouchRole;
  button: string | null;
  x: number;
  y: number;
}

export interface TrackerTuning {
  moveZone: number;
  radius: number;
  deadZone: number;
  sprintAt: number;
  follow: boolean;
  yawSens: number;
  pitchSens: number;
  maxStep: number;
  /** Share of the look sensitivity a drag on the Fire button turns the view by (0: Fire never looks). */
  fireDragLook: number;
}

export const TRACKER_TUNING: TrackerTuning = {
  moveZone: TOUCH.moveZone,
  radius: TOUCH.stickRadius.min,
  deadZone: TOUCH.deadZone,
  sprintAt: TOUCH.sprintAt,
  follow: TOUCH.followBase,
  yawSens: TOUCH.yawSensitivity,
  pitchSens: TOUCH.pitchSensitivity,
  maxStep: TOUCH.maxStep,
  fireDragLook: TOUCH.fireDragLook,
};

/** The floating stick as drawn: where its base and knob are (screen px), and whether a thumb holds it. */
export interface StickView {
  active: boolean;
  baseX: number;
  baseY: number;
  knobX: number;
  knobY: number;
}

/**
 * Step 3a multi-touch tracking, pure (TouchControls.tsx feeds it the browser's touch events). Every touch is
 * tracked by its identifier from start to end, so moving, looking and firing work at the same time:
 *
 * - a touch that lands on a button belongs to that button (it never looks or moves), and the button stays held
 *   until that touch ends, wherever it slides; a drag on Fire also aims (`fireDragLook`);
 * - a touch in the left `moveZone` grabs the floating joystick, whose base appears where the thumb landed (one
 *   thumb at a time: a second touch there looks instead);
 * - any other touch looks: its drag steps turn the view.
 *
 * `cancelAll` (touchcancel, the page losing focus or being hidden) lets go of everything.
 */
export class TouchTracker {
  private touches = new Map<number, Tracked>();
  private stickId: number | null = null;
  private base = { x: 0, y: 0 };
  private knob = { x: 0, y: 0 };
  private reading: StickReading = STICK_REST;
  private lookYaw = 0;
  private lookPitch = 0;
  private radius: number;

  constructor(
    private width: number,
    private height: number,
    private t: TrackerTuning = TRACKER_TUNING,
  ) {
    this.radius = t.radius;
  }

  /**
   * Step 3c: change the stick zone in place (Tilt's first reading takes the stick away), so touches already down,
   * a held Fire for one, carry on. A thumb already on the stick keeps it until it lifts.
   */
  setMoveZone(zone: number): void {
    if (zone !== this.t.moveZone) this.t = { ...this.t, moveZone: zone };
  }

  /** The screen changed size (rotation, a resized window); `radius` is the stick travel for that size. */
  resize(width: number, height: number, radius?: number): void {
    this.width = width;
    this.height = height;
    if (radius && radius > 0) this.radius = radius;
  }

  /** A touch landed at (x, y) px, on `button` (its id) or on nothing. Returns what it will do. */
  begin(id: number, x: number, y: number, button: string | null): TouchRole {
    if (this.touches.has(id)) this.end(id); // a reused identifier: the old touch is over
    let role: TouchRole;
    if (button) role = 'button';
    else if (this.stickId === null && x < this.width * this.t.moveZone) role = 'stick';
    else role = 'look';
    this.touches.set(id, { role, button, x, y });
    if (role === 'stick') {
      this.stickId = id;
      // Nudged inward from a screen edge so there is room to push that way, but never beyond the dead zone: the
      // landing itself must not count as a push.
      const b = clampBase(x, y, this.radius, this.width, this.height);
      const dx = b.x - x;
      const dy = b.y - y;
      const d = Math.hypot(dx, dy);
      const most = this.radius * this.t.deadZone * 0.9;
      const k = d > most ? most / d : 1;
      this.base = { x: x + dx * k, y: y + dy * k };
      this.knob = { x, y };
      this.updateStick(x, y);
    }
    return role;
  }

  /** A touch moved to (x, y). */
  move(id: number, x: number, y: number): void {
    const tr = this.touches.get(id);
    if (!tr) return;
    const dx = x - tr.x;
    const dy = y - tr.y;
    tr.x = x;
    tr.y = y;
    if (tr.role === 'stick') this.updateStick(x, y);
    else if (tr.role === 'look') this.addLook(dx, dy, 1);
    else if (tr.button === 'fire' && this.t.fireDragLook > 0) this.addLook(dx, dy, this.t.fireDragLook);
  }

  /** A touch ended (lifted or cancelled). Returns the button it held, if any. */
  end(id: number): string | null {
    const tr = this.touches.get(id);
    if (!tr) return null;
    this.touches.delete(id);
    if (id === this.stickId) {
      this.stickId = null;
      this.reading = STICK_REST;
    }
    return tr.button;
  }

  /** Lets go of every touch; returns the buttons that were held. */
  cancelAll(): string[] {
    const buttons = [...this.touches.values()].map((t) => t.button).filter((b): b is string => !!b);
    this.touches.clear();
    this.stickId = null;
    this.reading = STICK_REST;
    this.lookYaw = this.lookPitch = 0;
    return buttons;
  }

  /** Whether any touch holds this button. */
  held(button: string): boolean {
    for (const t of this.touches.values()) if (t.button === button) return true;
    return false;
  }

  /** How many touches are down. */
  get count(): number {
    return this.touches.size;
  }

  get stickRadius(): number {
    return this.radius;
  }

  get stick(): StickReading {
    return this.reading;
  }

  get stickView(): StickView {
    return { active: this.stickId !== null, baseX: this.base.x, baseY: this.base.y, knobX: this.knob.x, knobY: this.knob.y };
  }

  /** The look turn (radians) gathered since the last call. */
  takeLook(): { yaw: number; pitch: number } {
    const out = { yaw: this.lookYaw, pitch: this.lookPitch };
    this.lookYaw = this.lookPitch = 0;
    return out;
  }

  private addLook(dx: number, dy: number, share: number): void {
    const d = lookFromDrag(dx, dy, this.t.yawSens * share, this.t.pitchSens * share, this.t.maxStep);
    this.lookYaw += d.yaw;
    this.lookPitch += d.pitch;
  }

  private updateStick(x: number, y: number): void {
    const k = stickKnob(this.base.x, this.base.y, x, y, this.radius, this.t.follow);
    this.base = { x: k.bx, y: k.by };
    this.knob = { x: k.kx, y: k.ky };
    this.reading = stickFromOffset(x - this.base.x, y - this.base.y, { radius: this.radius, deadZone: this.t.deadZone, sprintAt: this.t.sprintAt });
  }
}
