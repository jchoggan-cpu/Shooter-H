import { describe, expect, it } from 'vitest';
import { TouchTracker, TRACKER_TUNING, type TrackerTuning } from './touchTracker';

const T: TrackerTuning = { ...TRACKER_TUNING, moveZone: 0.5, radius: 50, deadZone: 0.2, sprintAt: 0.9, follow: true, yawSens: 0.01, pitchSens: 0.01, maxStep: 100, fireDragLook: 0.5 };
const make = () => new TouchTracker(800, 400, T);

describe('TouchTracker (multi-touch zones)', () => {
  it('gives the left zone to the stick, the right to looking and a button its own touch', () => {
    const t = make();
    expect(t.begin(1, 100, 300, null)).toBe('stick');
    expect(t.begin(2, 600, 200, null)).toBe('look');
    expect(t.begin(3, 700, 350, 'fire')).toBe('button');
    expect(t.count).toBe(3);
  });

  it('moves, looks and fires at the same time, each touch by its identifier', () => {
    const t = make();
    t.begin(1, 100, 300, null);
    t.begin(2, 600, 200, null);
    t.begin(3, 700, 350, 'fire');
    t.move(1, 100, 260); // push forward 40 px
    t.move(2, 580, 200); // drag left 20 px
    expect(t.stick.y).toBeGreaterThan(0.6);
    expect(t.takeLook().yaw).toBeCloseTo(0.2);
    expect(t.held('fire')).toBe(true);
    expect(t.takeLook()).toEqual({ yaw: 0, pitch: 0 }); // taken once
  });

  it('a drag that starts on a button never looks or moves, except Fire, which aims at its own share', () => {
    const t = make();
    t.begin(5, 650, 300, 'jump');
    t.move(5, 600, 250);
    expect(t.takeLook()).toEqual({ yaw: 0, pitch: 0 });
    expect(t.stick.magnitude).toBe(0);
    t.begin(6, 700, 350, 'fire');
    t.move(6, 680, 350);
    expect(t.takeLook().yaw).toBeCloseTo(0.1);
    // A button touch that slides into the stick zone is still the button.
    t.move(5, 100, 300);
    expect(t.stick.magnitude).toBe(0);
    expect(t.held('jump')).toBe(true);
  });

  it('places the floating stick where the thumb lands, and lets go when it lifts', () => {
    const t = make();
    t.begin(1, 200, 250, null);
    expect(t.stickView).toMatchObject({ active: true, baseX: 200, baseY: 250 });
    expect(t.stick.magnitude).toBe(0);
    t.move(1, 260, 250);
    expect(t.stick.sprint).toBe(true);
    expect(t.stickView.baseX).toBeCloseTo(210); // dragged along behind the thumb
    expect(t.end(1)).toBeNull();
    expect(t.stick.magnitude).toBe(0);
    expect(t.stickView.active).toBe(false);
  });

  it('a thumb landing at the screen edge starts at rest (the base moves inward only within the dead zone)', () => {
    const t = make();
    t.begin(1, 2, 398, null);
    expect(t.stick.magnitude).toBe(0);
    expect(t.stickView.baseX).toBeGreaterThan(2);
  });

  it('only one thumb holds the stick: a second touch in the left zone looks', () => {
    const t = make();
    expect(t.begin(1, 100, 300, null)).toBe('stick');
    expect(t.begin(2, 150, 100, null)).toBe('look');
    t.end(1);
    expect(t.begin(3, 100, 300, null)).toBe('stick');
  });

  it('end returns the button let go; held stays true while another touch holds the same button', () => {
    const t = make();
    t.begin(1, 700, 350, 'fire');
    t.begin(2, 710, 340, 'fire');
    expect(t.end(1)).toBe('fire');
    expect(t.held('fire')).toBe(true);
    expect(t.end(2)).toBe('fire');
    expect(t.held('fire')).toBe(false);
    expect(t.end(99)).toBeNull(); // unknown touches are ignored
    t.move(99, 1, 1);
  });

  it('cancelAll lets go of everything (touchcancel, blur, hidden page)', () => {
    const t = make();
    t.begin(1, 100, 300, null);
    t.move(1, 100, 250);
    t.begin(2, 600, 200, null);
    t.move(2, 590, 200);
    t.begin(3, 700, 350, 'fire');
    expect(t.cancelAll()).toEqual(['fire']);
    expect(t.count).toBe(0);
    expect(t.stick.magnitude).toBe(0);
    expect(t.takeLook()).toEqual({ yaw: 0, pitch: 0 });
    expect(t.held('fire')).toBe(false);
  });

  it('a reused identifier starts a fresh touch', () => {
    const t = make();
    t.begin(1, 100, 300, null);
    expect(t.begin(1, 700, 300, 'jump')).toBe('button');
    expect(t.stickView.active).toBe(false);
    expect(t.count).toBe(1);
  });

  it('follows a resize (rotation) for new touches', () => {
    const t = make();
    t.resize(400, 800);
    expect(t.begin(1, 300, 700, null)).toBe('look'); // 300 is past half of 400
    expect(t.begin(2, 150, 700, null)).toBe('stick');
  });

  it('Step 3c: changing the stick zone keeps touches already down (a held Fire keeps firing)', () => {
    const t = make();
    t.begin(1, 700, 350, 'fire');
    t.begin(2, 100, 300, null); // the stick
    t.setMoveZone(0); // tilt's first reading: no stick zone any more
    expect(t.held('fire')).toBe(true);
    expect(t.begin(3, 100, 100, null)).toBe('look'); // a new touch on the left now looks
    t.end(2);
    expect(t.begin(4, 120, 300, null)).toBe('look');
    t.setMoveZone(0.5);
    t.end(4);
    expect(t.begin(5, 120, 300, null)).toBe('stick');
    expect(t.held('fire')).toBe(true);
  });
});
