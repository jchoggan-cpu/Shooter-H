import { describe, expect, it } from 'vitest';
import { TOUCH } from '../config/constants';
import { boxesOverlap, boxOf, buttonInside, buttonsOverlap, touchLayout, type Insets } from './touchLayout';

/** Phones and tablets in both orientations, with the iPhone's notch and home bar where they fall. */
const SCREENS: { name: string; w: number; h: number; insets: Insets }[] = [
  { name: 'iPhone 13 portrait', w: 390, h: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 } },
  { name: 'iPhone 13 landscape', w: 844, h: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
  { name: 'iPhone SE portrait', w: 375, h: 667, insets: { top: 20, right: 0, bottom: 0, left: 0 } },
  { name: 'iPhone SE landscape', w: 667, h: 375, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
  { name: 'small phone', w: 320, h: 568, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
  { name: 'iPad portrait', w: 820, h: 1180, insets: { top: 24, right: 0, bottom: 20, left: 0 } },
  { name: 'iPad landscape', w: 1180, h: 820, insets: { top: 24, right: 0, bottom: 20, left: 0 } },
];

describe('touchLayout', () => {
  for (const s of SCREENS) {
    it(`${s.name}: every button is on screen, clear of the notch, and no two touch`, () => {
      const l = touchLayout(s.w, s.h, s.insets);
      expect(l.buttons.map((b) => b.id).sort()).toEqual(['camera', 'crouch', 'extra', 'fire', 'jump', 'pause', 'refill', 'skill', 'swap', 'switch']);
      for (const b of l.buttons) expect(buttonInside(b, s.w, s.h, s.insets), `${b.id} inside`).toBe(true);
      for (let i = 0; i < l.buttons.length; i++)
        for (let j = i + 1; j < l.buttons.length; j++) {
          const a = l.buttons[i];
          const b = l.buttons[j];
          expect(buttonsOverlap(a, b, 4), `${a.id} / ${b.id}`).toBe(false);
        }
    });

    it(`${s.name}: buttons are thumb-sized, Fire the biggest, and the joystick's home is clear of them`, () => {
      const l = touchLayout(s.w, s.h, s.insets);
      const fire = l.buttons.find((b) => b.id === 'fire')!;
      for (const b of l.buttons) {
        expect(b.size).toBeGreaterThanOrEqual(TOUCH.smallSize.min);
        expect(fire.size).toBeGreaterThanOrEqual(b.size);
      }
      const r = l.stickRadius;
      const home = { left: l.stickHome.x - r, right: l.stickHome.x + r, top: l.stickHome.y - r, bottom: l.stickHome.y + r };
      for (const b of l.buttons) expect(boxesOverlap(home, boxOf(b)), b.id).toBe(false);
      expect(home.left).toBeGreaterThanOrEqual(s.insets.left);
      // The home sits inside the move zone, where a thumb landing grabs the stick.
      expect(l.stickHome.x).toBeLessThan(s.w * TOUCH.moveZone);
      // The cluster leaves the left part of the screen to the stick.
      expect(l.clusterLeft).toBeGreaterThan(s.w * 0.35);
    });
  }

  it('puts Fire in the bottom-right corner and Jump straight to its left', () => {
    const l = touchLayout(844, 390);
    const fire = l.buttons.find((b) => b.id === 'fire')!;
    const jump = l.buttons.find((b) => b.id === 'jump')!;
    expect(fire.x).toBeGreaterThan(700);
    expect(fire.y).toBeGreaterThan(280);
    expect(jump.y).toBeCloseTo(fire.y);
    expect(jump.x).toBeLessThan(fire.x);
  });

  it('boxesOverlap: touching edges do not overlap', () => {
    expect(boxesOverlap({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 10, top: 0, right: 20, bottom: 10 })).toBe(false);
    expect(boxesOverlap({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 9, top: 9, right: 20, bottom: 20 })).toBe(true);
  });
});
