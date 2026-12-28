import { describe, expect, it } from 'vitest';
import { TILT } from '../config/constants';
import { mergedMoveKeys, freshMove } from './inputState';
import { applyTiltFix, checkedScreenAngle, holdingCorrection, gravityFromOrientation, isTap, makeReference, screenAngle, smoothDown, stickFromTilt, suppressCrossTalk, TapWatch, tiltAngles, TiltTracker, toScreen, type Vec3 } from './tiltMath';

const close = (a: Vec3, b: Vec3, d = 6) => {
  expect(a.x).toBeCloseTo(b.x, d);
  expect(a.y).toBeCloseTo(b.y, d);
  expect(a.z).toBeCloseTo(b.z, d);
};

/**
 * A device held in a known pose: the deviceorientation beta / gamma a browser would report for a phone whose screen
 * frame has been tipped `forward` degrees (top edge away) and rolled `right` degrees (right edge down) from a starting
 * pose. Built by rotating the gravity vector itself and converting back, so the tests don't depend on the formula
 * under test: beta = asin(-gy), gamma = atan2(gx, -gz) in the W3C ranges.
 */
function orientationFor(down: Vec3): { beta: number; gamma: number } {
  // From gx = sin g cos b, gy = -sin b, gz = -cos g cos b. Choose cos b >= 0 (beta in [-90, 90]) unless gz > 0 needs
  // gamma outside [-90, 90): then beta goes past 90 as the W3C ranges say.
  let beta = (Math.asin(Math.max(-1, Math.min(1, -down.y))) * 180) / Math.PI;
  let gamma = (Math.atan2(down.x, -down.z) * 180) / Math.PI;
  if (gamma >= 90 || gamma < -90) {
    // Flip: beta' = 180 - beta (sign kept), gamma' = gamma - 180 (into range)
    beta = beta >= 0 ? 180 - beta : -180 - beta;
    gamma = gamma >= 90 ? gamma - 180 : gamma + 180;
  }
  return { beta, gamma };
}

/** Gravity after tipping the screen `forward` degrees round its x axis and `right` degrees round its y axis from `down`. */
function tipped(down: Vec3, forward: number, right: number): Vec3 {
  const ref = makeReference(down)!;
  const f = (forward * Math.PI) / 180;
  const r = (right * Math.PI) / 180;
  // Rotate gravity towards `forward` axis by f, then towards `side` axis by r (small-angle composition is enough:
  // the tracker measures each along its own axis).
  const d = ref.down;
  const v = {
    x: d.x * Math.cos(f) * Math.cos(r) + ref.forward.x * Math.sin(f) * Math.cos(r) + ref.side.x * Math.sin(r),
    y: d.y * Math.cos(f) * Math.cos(r) + ref.forward.y * Math.sin(f) * Math.cos(r) + ref.side.y * Math.sin(r),
    z: d.z * Math.cos(f) * Math.cos(r) + ref.forward.z * Math.sin(f) * Math.cos(r) + ref.side.z * Math.sin(r),
  };
  return v;
}

describe('tilt: gravity from the orientation angles', () => {
  it('flat on a table, upright in portrait, upright upside down, on its side', () => {
    close(gravityFromOrientation(0, 0), { x: 0, y: 0, z: -1 });
    close(gravityFromOrientation(90, 0), { x: 0, y: -1, z: 0 });
    close(gravityFromOrientation(-90, 0), { x: 0, y: 1, z: 0 });
    close(gravityFromOrientation(0, 90), { x: 1, y: 0, z: 0 });
    close(gravityFromOrientation(0, -90), { x: -1, y: 0, z: 0 });
    // Screen facing the floor (lying on the couch, phone above the face).
    close(gravityFromOrientation(180, 0), { x: 0, y: 0, z: 1 }, 5);
  });

  it('is always a unit vector and smooth near upright, where gamma jumps about (no gimbal lock)', () => {
    for (const beta of [89, 89.9, 90, 90.1, 91])
      for (const gamma of [-80, -10, 0, 10, 80]) {
        const g = gravityFromOrientation(beta, gamma);
        expect(Math.hypot(g.x, g.y, g.z)).toBeCloseTo(1, 9);
        // However wild gamma is at beta ~90, gravity stays near "towards the bottom edge".
        expect(g.y).toBeLessThan(-0.99);
      }
  });

  it('round-trips with the test helper in every quadrant', () => {
    for (const [b, g] of [[30, 20], [120, -40], [-150, 60], [-30, -70], [170, 5]]) {
      const back = orientationFor(gravityFromOrientation(b, g));
      close(gravityFromOrientation(back.beta, back.gamma), gravityFromOrientation(b, g), 6);
    }
  });
});

describe('tilt: screen rotation', () => {
  it('reads screen.orientation.angle, else window.orientation (-90 is 270), else 0', () => {
    expect(screenAngle(90)).toBe(90);
    expect(screenAngle(270)).toBe(270);
    expect(screenAngle(undefined, -90)).toBe(270);
    expect(screenAngle(null, 90)).toBe(90);
    expect(screenAngle(undefined, 180)).toBe(180);
    expect(screenAngle(undefined, undefined)).toBe(0);
    expect(screenAngle(360)).toBe(0);
    expect(screenAngle(NaN, 90)).toBe(90);
  });

  it('turns device axes into screen axes for each rotation', () => {
    // Landscape with the device's top to the left (angle 90): the screen's up is the device's right edge.
    close(toScreen({ x: 1, y: 0, z: 0 }, 90), { x: 0, y: 1, z: 0 });
    close(toScreen({ x: 0, y: 1, z: 0 }, 90), { x: -1, y: 0, z: 0 });
    // The other landscape (270): the screen's up is the device's left edge.
    close(toScreen({ x: -1, y: 0, z: 0 }, 270), { x: 0, y: 1, z: 0 });
    // Upside down portrait.
    close(toScreen({ x: 0, y: 1, z: 0 }, 180), { x: 0, y: -1, z: 0 });
    close(toScreen({ x: 0.3, y: -0.2, z: 0.9 }, 0), { x: 0.3, y: -0.2, z: 0.9 });
  });

  it('a phone held upright in any orientation has gravity towards the bottom of the SCREEN', () => {
    // Portrait upright, landscape left (device top to the left: right edge up, gamma -90), landscape right, upside down.
    close(toScreen(gravityFromOrientation(90, 0), 0), { x: 0, y: -1, z: 0 });
    close(toScreen(gravityFromOrientation(0, -90), 90), { x: 0, y: -1, z: 0 });
    close(toScreen(gravityFromOrientation(0, 90), 270), { x: 0, y: -1, z: 0 });
    close(toScreen(gravityFromOrientation(-90, 0), 180), { x: 0, y: -1, z: 0 });
  });
});

describe('tilt: calibration and angles', () => {
  const poses: [string, Vec3][] = [
    ['flat', { x: 0, y: 0, z: -1 }],
    ['held at 45°', { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 }],
    ['upright', { x: 0, y: -1, z: 0 }],
    ['leaning back past upright', { x: 0, y: -0.8, z: 0.6 }],
    ['lying down, screen facing the floor', { x: 0, y: 0, z: 1 }],
    ['held on its side against the content', { x: -1, y: 0, z: 0 }],
  ];
  for (const [name, down] of poses) {
    it(`${name}: the neutral reads zero; tipping forward reads forward and rolling right reads right`, () => {
      const ref = makeReference(down)!;
      const a0 = tiltAngles(ref, down);
      expect(a0.side).toBeCloseTo(0, 6);
      expect(a0.forward).toBeCloseTo(0, 6);
      const f = tiltAngles(ref, tipped(down, 10, 0));
      expect(f.forward).toBeCloseTo(10, 4);
      expect(f.side).toBeCloseTo(0, 4);
      const r = tiltAngles(ref, tipped(down, 0, -12));
      expect(r.side).toBeCloseTo(-12, 4);
      expect(r.forward).toBeCloseTo(0, 4);
    });
  }

  it('the real directions: upright portrait, tipping the top away walks forward, the right edge down goes right', () => {
    const ref = makeReference(gravityFromOrientation(90, 0))!;
    // Top edge away from you: beta drops below 90 (the screen faces up a little more).
    expect(tiltAngles(ref, gravityFromOrientation(75, 0)).forward).toBeCloseTo(15, 4);
    expect(tiltAngles(ref, gravityFromOrientation(105, 0)).forward).toBeCloseTo(-15, 4);
    // Right edge down: gamma > 0 tips gravity towards +x.
    const flat = makeReference(gravityFromOrientation(0, 0))!;
    expect(tiltAngles(flat, gravityFromOrientation(0, 10)).side).toBeCloseTo(10, 4);
    // Flat: top edge down (beta negative tips the top towards the floor) walks forward.
    expect(tiltAngles(flat, gravityFromOrientation(-10, 0)).forward).toBeCloseTo(10, 4);
  });

  it('rejects a zero vector', () => {
    expect(makeReference({ x: 0, y: 0, z: 0 })).toBeNull();
    expect(tiltAngles(makeReference({ x: 0, y: 0, z: -1 })!, { x: 0, y: 0, z: 0 })).toEqual({ side: 0, forward: 0 });
  });
});

describe('tilt: stick reading', () => {
  it('dead zone, rescale, clamp at full tilt, direction kept', () => {
    expect(stickFromTilt(0, 0).magnitude).toBe(0);
    expect(stickFromTilt(TILT.deadZone * 0.6, TILT.deadZone * 0.6).magnitude).toBe(0);
    const half = stickFromTilt(0, (TILT.deadZone + TILT.maxTilt) / 2);
    expect(half.magnitude).toBeCloseTo(0.5, 6);
    expect(half.y).toBeCloseTo(0.5, 6);
    const full = stickFromTilt(0, TILT.maxTilt * 1.2);
    expect(full.magnitude).toBe(1);
    const diag = stickFromTilt(-15, 15);
    expect(diag.x).toBeCloseTo(-diag.y, 9);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(diag.magnitude, 9);
    expect(stickFromTilt(NaN, 3).magnitude).toBe(0);
  });

  it('runs only tipped far forward (the run rule of the stick: mostly forward)', () => {
    const run = stickFromTilt(0, TILT.sprintAt + 1);
    expect(run.sprint).toBe(true);
    expect(mergedMoveKeys({ ...freshMove(), stick: run }).sprint).toBe(true);
    expect(stickFromTilt(0, TILT.sprintAt - 1).sprint).toBe(false);
    const sideways = stickFromTilt(TILT.sprintAt + 1, 0);
    expect(mergedMoveKeys({ ...freshMove(), stick: sideways }).sprint).toBe(false);
    const back = stickFromTilt(0, -(TILT.sprintAt + 1));
    expect(mergedMoveKeys({ ...freshMove(), stick: back }).sprint).toBe(false);
  });
});

describe('tilt: a strafe stays a strafe', () => {
  it('rolling a leaning phone drifts gravity a little backwards; the cross-talk share removes it', () => {
    // Held at 50°, rolled 35° round its long side (gamma): about -5° of "forward" comes with 21° sideways.
    const ref = makeReference(gravityFromOrientation(50, 0))!;
    const raw = tiltAngles(ref, gravityFromOrientation(50, 35));
    expect(raw.side).toBeGreaterThan(20);
    expect(raw.forward).toBeLessThan(-4);
    const fixed = suppressCrossTalk(raw.side, raw.forward);
    expect(fixed.forward).toBe(0);
    expect(fixed.side).toBe(raw.side);
    // Like a steering wheel (round the screen's normal): the drift goes the other way, and is removed too.
    const wheel = tiltAngles(ref, rollAboutNormal(gravityFromOrientation(50, 0), 30));
    expect(wheel.forward).toBeGreaterThan(1);
    expect(suppressCrossTalk(wheel.side, wheel.forward).forward).toBe(0);
  });

  it('a real forward tip comes through; a diagonal stays a diagonal', () => {
    expect(suppressCrossTalk(0, 15)).toEqual({ side: 0, forward: 15 });
    expect(suppressCrossTalk(2, -15).forward).toBeCloseTo(-14.4, 9);
    const d = suppressCrossTalk(15, 15);
    expect(d.forward).toBeGreaterThan(9);
    expect(stickFromTilt(d.side, d.forward).y).toBeGreaterThan(0.5);
  });
});

/** Gravity after turning the phone like a steering wheel by `deg` (round the screen's normal, z). */
function rollAboutNormal(down: Vec3, deg: number): Vec3 {
  const a = (deg * Math.PI) / 180;
  return { x: down.x * Math.cos(a) - down.y * Math.sin(a), y: down.x * Math.sin(a) + down.y * Math.cos(a), z: down.z };
}

describe('tilt: smoothing', () => {
  it('blends at the same rate whatever the event rate, stays a unit vector, restarts after a gap', () => {
    const a = { x: 0, y: 0, z: -1 };
    const b = { x: 0, y: -1, z: 0 };
    let fast = a;
    for (let i = 0; i < 6; i++) fast = smoothDown(fast, b, 1 / 60);
    const slow = smoothDown(smoothDown(a, b, 0.05), b, 0.05);
    expect(fast.y).toBeCloseTo(slow.y, 1);
    expect(Math.hypot(fast.x, fast.y, fast.z)).toBeCloseTo(1, 9);
    expect(fast.y).toBeLessThan(-0.5);
    expect(fast.y).toBeGreaterThan(-1);
    close(smoothDown(a, b, TILT.maxGap + 0.1), b);
    close(smoothDown(null, b, 0.01), b);
    close(smoothDown(a, b, 0.01, 0), b);
  });
});

describe('TiltTracker', () => {
  const feed = (t: TiltTracker, beta: number, gamma: number, angle: number, from: number, secs: number) => {
    let time = from;
    for (; time < from + secs; time += 1 / 60) t.sample(beta, gamma, angle, time);
    return time;
  };

  it('the first reading is neutral; holding still reads nothing; tipping walks; Re-centre takes the new angle', () => {
    const t = new TiltTracker();
    let time = feed(t, 50, 0, 0, 0, 0.3); // held at 50° (couch-ish)
    expect(t.calibrated).toBe(true);
    expect(t.stick.magnitude).toBe(0);
    time = feed(t, 30, 0, 0, time, 0.5); // top tipped away by 20°
    expect(t.stick.y).toBeGreaterThan(0.95);
    expect(Math.abs(t.stick.x)).toBeLessThan(0.05);
    time = feed(t, 62, 0, 0, time, 0.5); // back past neutral by 12°: backs up slowly
    expect(t.stick.y).toBeLessThan(-0.3);
    t.recentre();
    expect(t.stick.magnitude).toBe(0);
    time = feed(t, 62, 0, 0, time, 0.3);
    expect(t.stick.magnitude).toBe(0);
    feed(t, 62, 35, 0, time, 0.5); // right edge down (gamma counts less on a leaning phone): strafe right
    expect(t.stick.x).toBeGreaterThan(0.5);
  });

  it('ignores empty readings (a browser without a sensor) and counts real ones', () => {
    const t = new TiltTracker();
    t.sample(null, null, 0, 0);
    expect(t.samples).toBe(0);
    t.sample(10, 0, 0, 0.1);
    expect(t.samples).toBe(1);
  });

  for (const angle of [0, 90, 180, 270]) {
    it(`screen at ${angle}°: forward and right mean the screen's forward and right`, () => {
      const t = new TiltTracker();
      // Build poses in screen axes and convert back to device angles for this rotation.
      const toDevice = (s: Vec3): Vec3 => toScreen(s, (360 - angle) % 360);
      const start = { x: 0, y: -Math.cos(0.6), z: -Math.sin(0.6) }; // screen tipped back 34° from upright
      const o0 = orientationFor(toDevice(start));
      let time = feed(t, o0.beta, o0.gamma, angle, 0, 0.3);
      const fwd = orientationFor(toDevice(tipped(start, 15, 0)));
      time = feed(t, fwd.beta, fwd.gamma, angle, time, 0.5);
      expect(t.stick.y).toBeGreaterThan(0.5);
      expect(Math.abs(t.stick.x)).toBeLessThan(0.05);
      const right = orientationFor(toDevice(tipped(start, 0, 15)));
      feed(t, right.beta, right.gamma, angle, time, 0.5);
      expect(t.stick.x).toBeGreaterThan(0.5);
      expect(Math.abs(t.stick.y)).toBeLessThan(0.05);
    });
  }

  it('after the screen rotates it rests, then the new holding angle is neutral', () => {
    const t = new TiltTracker();
    let time = feed(t, 60, 0, 0, 0, 0.3);
    // Turned to landscape (device top to the left, held at the same lean): a huge change in device axes.
    const t0 = time;
    time = feed(t, 0, -60, 90, time, TILT.rotateSettle * 0.8);
    expect(t.stick.magnitude).toBe(0);
    time = feed(t, 0, -60, 90, time, TILT.rotateSettle);
    expect(time - t0).toBeGreaterThan(TILT.rotateSettle);
    expect(t.calibrated).toBe(true);
    expect(t.stick.magnitude).toBe(0);
    // Now tipping the (landscape) top away walks forward.
    feed(t, 0, -40, 90, time, 0.5);
    expect(t.stick.y).toBeGreaterThan(0.5);
  });
});

describe('double tap (re-centre)', () => {
  it('two quick taps close together count once; slow or far ones do not', () => {
    const w = new TapWatch(0.3, 40);
    expect(w.tap(100, 100, 1)).toBe(false);
    expect(w.tap(110, 105, 1.2)).toBe(true);
    expect(w.tap(110, 105, 1.3)).toBe(false); // starts over
    expect(w.tap(300, 105, 1.4)).toBe(false); // too far
    expect(w.tap(300, 105, 2)).toBe(false); // too slow
    expect(w.tap(302, 100, 2.2)).toBe(true);
  });

  it('a tap is short and still', () => {
    expect(isTap(0.1, 5)).toBe(true);
    expect(isTap(0.6, 5)).toBe(false);
    expect(isTap(0.1, 80)).toBe(false);
  });
});

describe('checkedScreenAngle (a browser reporting the wrong screen angle)', () => {
  it('keeps an angle that matches the page shape', () => {
    expect(checkedScreenAngle(0, false, 0, 60, 0)).toBe(0);
    expect(checkedScreenAngle(90, true, 90, 0, -80)).toBe(90);
    expect(checkedScreenAngle(270, true, -90, 0, 80)).toBe(270);
    expect(checkedScreenAngle(90, null, undefined, 60, 0)).toBe(90);
  });
  it('uses window.orientation when only that matches', () => {
    expect(checkedScreenAngle(0, true, -90, 0, -80)).toBe(270);
    expect(checkedScreenAngle(0, true, 90, 0, 80)).toBe(90);
  });
  it('otherwise picks the side gravity points to', () => {
    expect(checkedScreenAngle(0, true, undefined, 0, -80)).toBe(90); // left edge down: top to the left
    expect(checkedScreenAngle(0, true, 0, 0, 80)).toBe(270);
    expect(checkedScreenAngle(90, false, undefined, 60, 0)).toBe(0);
    expect(checkedScreenAngle(90, false, 90, -60, 0)).toBe(180);
  });
  it('sideways phone reported as 0: tipping the top edge away walks forward, not sideways', () => {
    const t = new TiltTracker();
    const at = (beta: number, gamma: number) => checkedScreenAngle(0, true, undefined, beta, gamma);
    t.sample(0, -88, at(0, -88), 0);
    let s = t.stick;
    for (let i = 1; i <= 40; i++) s = t.sample(0, -60, at(0, -60), i * 0.05);
    expect(s.y).toBeGreaterThan(0.9);
    expect(Math.abs(s.x)).toBeLessThan(0.1);
  });
});

describe('holdingCorrection (a device reporting tilt a quarter turn off, like the Surface Duo)', () => {
  it('is 0 for a phone held normally, or too flat to tell', () => {
    expect(holdingCorrection(toScreen(gravityFromOrientation(60, 0), 0))).toBe(0);
    expect(holdingCorrection(toScreen(gravityFromOrientation(10, 5), 0))).toBe(0);
    expect(holdingCorrection({ x: 0, y: 0, z: 1 })).toBe(0);
  });
  for (const off of [90, 180, 270]) {
    it(`a reading turned ${off}°: tipping the top away walks forward and the right edge down strafes right`, () => {
      const run = (beta: number, gamma: number) => {
        const t = new TiltTracker();
        t.sample(60, 0, off, 0);
        let s = t.stick;
        for (let i = 1; i <= 40; i++) s = t.sample(beta, gamma, off, i * 0.05);
        expect(t.turn).not.toBe(0);
        return s;
      };
      const fwd = run(35, 0);
      expect(fwd.y).toBeGreaterThan(0.9);
      expect(Math.abs(fwd.x)).toBeLessThan(0.15);
      const right = run(60, 50);
      expect(right.x).toBeGreaterThan(0.9);
      expect(Math.abs(right.y)).toBeLessThan(0.15);
    });
  }
});

describe('applyTiltFix (the player\'s own fix)', () => {
  const st = (x: number, y: number) => ({ x, y, magnitude: Math.hypot(x, y), sprint: false });
  it('turns where forward went back to forward, keeping a pure rotation', () => {
    expect(applyTiltFix(st(1, 0), 'right')).toMatchObject({ x: -0, y: 1 });
    expect(applyTiltFix(st(-1, 0), 'right')).toMatchObject({ x: -0, y: -1 });
    expect(applyTiltFix(st(0, 1), 'right')).toMatchObject({ x: -1, y: 0 }); // what was forward (tilting left) is left
    expect(applyTiltFix(st(-1, 0), 'left')).toMatchObject({ x: 0, y: 1 });
    expect(applyTiltFix(st(0, -1), 'back')).toMatchObject({ x: -0, y: 1 });
    expect(applyTiltFix(st(0.3, 0.4), 'auto')).toMatchObject({ x: 0.3, y: 0.4 });
  });
  it('a tracker with its automatic check off applies no turn', () => {
    const t = new TiltTracker();
    t.autoCorrect = false;
    t.sample(60, 0, 90, 0);
    t.sample(60, 0, 90, 0.05);
    expect(t.turn).toBe(0);
  });
});
