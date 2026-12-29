import { describe, expect, it } from 'vitest';
import { MINIMAP, TOUCH } from '../config/constants';
import { boxesOverlap, boxOf, buttonInside, buttonsOverlap, isLowScreen, MODE_BUTTONS, touchLayout, withMiniMap, type Insets } from './touchLayout';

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

  // Step 3c: Tilt (the reduced, smaller set) and Thumbs (a smaller Fire).
  for (const s of SCREENS) {
    it(`${s.name}: Tilt shows the reduced set, smaller, on screen, apart, and nothing over the centre`, () => {
      const l = touchLayout(s.w, s.h, s.insets, 'tilt');
      const classic = touchLayout(s.w, s.h, s.insets, 'classic');
      expect(l.buttons.map((b) => b.id).sort()).toEqual([...MODE_BUTTONS.tilt].sort());
      expect(l.buttons.map((b) => b.id).sort()).toEqual(['camera', 'extra', 'fire', 'jump', 'pause', 'recentre', 'skill', 'swap', 'switch']);
      for (const b of l.buttons) {
        expect(buttonInside(b, s.w, s.h, s.insets), `${b.id} inside`).toBe(true);
        // Still a comfortable touch target (Apple's 44 pt).
        expect(b.size).toBeGreaterThanOrEqual(44);
        const same = classic.buttons.find((c) => c.id === b.id);
        if (same && b.id !== 'pause' && b.id !== 'swap') expect(b.size, b.id).toBeLessThanOrEqual(same.size);
      }
      for (let i = 0; i < l.buttons.length; i++)
        for (let j = i + 1; j < l.buttons.length; j++) expect(buttonsOverlap(l.buttons[i], l.buttons[j], 4), `${l.buttons[i].id} / ${l.buttons[j].id}`).toBe(false);
      // The middle of the screen (where the crosshair and the action are) stays clear: a box of 40 % of each side.
      const centre = { left: s.w * 0.3, right: s.w * 0.7, top: s.h * 0.3, bottom: s.h * 0.7 };
      for (const b of l.buttons) expect(boxesOverlap(centre, boxOf(b)), `${b.id} over the centre`).toBe(false);
      // Fire is smaller than in Classic and Thumbs, and the cluster takes less room than Classic's.
      const fire = (m: 'tilt' | 'thumbs' | 'classic') => touchLayout(s.w, s.h, s.insets, m).buttons.find((b) => b.id === 'fire')!.size;
      expect(fire('tilt')).toBeLessThan(fire('thumbs'));
      expect(fire('thumbs')).toBeLessThan(fire('classic'));
      expect(l.clusterTop).toBeGreaterThan(classic.clusterTop);
      // While tilt starts the thumb stick works in this layout too: its home and travel stay clear of every button,
      // and the left part of the screen is left to it.
      const stick = { left: l.stickHome.x - l.stickRadius, right: l.stickHome.x + l.stickRadius, top: l.stickHome.y - l.stickRadius, bottom: l.stickHome.y + l.stickRadius };
      for (const b of l.buttons) expect(boxesOverlap(stick, boxOf(b)), `${b.id} over the stick`).toBe(false);
      expect(l.stickHome.x).toBeLessThan(s.w * TOUCH.moveZone);
      expect(l.clusterLeft).toBeGreaterThan(s.w * 0.35);
    });

    it(`${s.name}: Thumbs keeps the Classic set and stick, with a smaller Fire, all apart`, () => {
      const l = touchLayout(s.w, s.h, s.insets, 'thumbs');
      expect(l.buttons.map((b) => b.id).sort()).toEqual([...MODE_BUTTONS.thumbs].sort());
      for (const b of l.buttons) expect(buttonInside(b, s.w, s.h, s.insets), `${b.id} inside`).toBe(true);
      for (let i = 0; i < l.buttons.length; i++)
        for (let j = i + 1; j < l.buttons.length; j++) expect(buttonsOverlap(l.buttons[i], l.buttons[j], 4), `${l.buttons[i].id} / ${l.buttons[j].id}`).toBe(false);
      const r = l.stickRadius;
      const home = { left: l.stickHome.x - r, right: l.stickHome.x + r, top: l.stickHome.y - r, bottom: l.stickHome.y + r };
      for (const b of l.buttons) expect(boxesOverlap(home, boxOf(b)), b.id).toBe(false);
    });
  }

  it('Classic is exactly the Step 3a layout', () => {
    for (const s of SCREENS) expect(touchLayout(s.w, s.h, s.insets, 'classic')).toEqual(touchLayout(s.w, s.h, s.insets));
  });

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

describe('withMiniMap', () => {
  const MORE = [
    ...SCREENS,
    { name: 'iPhone 13 portrait in Safari', w: 390, h: 664, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
    { name: 'iPhone 13 landscape in Safari', w: 750, h: 342, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
    { name: 'Surface Duo portrait', w: 540, h: 720, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
    { name: 'Surface Duo spanned', w: 1114, h: 720, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
    { name: 'small phone landscape', w: 568, h: 320, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
  ];
  for (const s of MORE)
    for (const mode of ['tilt', 'thumbs', 'classic'] as const)
      it(`${s.name}, ${mode}: in the top right corner, clear of every button, all of them still apart`, () => {
        const plain = touchLayout(s.w, s.h, s.insets, mode);
        const { layout: l, spot: m } = withMiniMap(plain, s.w, s.h, s.insets);
        const box = { left: s.w - m.right - m.size, right: s.w - m.right, top: m.top, bottom: m.top + m.size + MINIMAP.touch.caption };
        // The corner itself: only the paint tank's strip over it on screens held upright, nothing at all sideways.
        expect(m.right).toBe(s.insets.right + 10);
        expect(m.top - s.insets.top).toBeLessThanOrEqual(isLowScreen(s.w, s.h) ? 8 : 46);
        expect(m.size).toBeGreaterThanOrEqual(MINIMAP.touch.min);
        expect(m.size).toBeLessThanOrEqual(MINIMAP.touch.max);
        for (const b of l.buttons) {
          expect(boxesOverlap(box, boxOf(b)), b.id).toBe(false);
          expect(buttonInside(b, s.w, s.h, s.insets), b.id).toBe(true);
          for (const o of l.buttons) if (o !== b) expect(buttonsOverlap(b, o, 4), `${b.id} / ${o.id}`).toBe(false);
          // Only Swap ever moves.
          if (b.id !== 'swap') expect(plain.buttons).toContain(b);
        }
        const swap = l.buttons.find((b) => b.id === 'swap')!;
        expect(swap.x - swap.size / 2).toBeGreaterThan(s.w / 2 + 20);
        // The tank beside it (sideways) stays right of the middle.
        if (isLowScreen(s.w, s.h)) expect(s.w - m.tankRight - m.tankWidth).toBeGreaterThan(s.w / 2 + 90);
      });
});
