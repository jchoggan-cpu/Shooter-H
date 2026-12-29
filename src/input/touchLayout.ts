import { MINIMAP, TOUCH } from '../config/constants';
import type { ControlsMode } from './controlsMode';

/** The touch buttons (TouchControls.tsx). `swap` is only shown while standing on an item, but its spot is kept. */
export type TouchButtonId = 'fire' | 'jump' | 'skill' | 'extra' | 'crouch' | 'switch' | 'refill' | 'camera' | 'swap' | 'pause' | 'recentre';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** A round button: centre and diameter, CSS px from the top left of the screen. */
export interface ButtonSpot {
  id: TouchButtonId;
  x: number;
  y: number;
  size: number;
}

export interface TouchLayout {
  buttons: ButtonSpot[];
  /** Where the joystick hint rests when no thumb holds it (centre), and the stick's travel (px). */
  stickHome: { x: number; y: number };
  stickRadius: number;
  /** The top edge of the button cluster (px): HUD cards must stay above it on the right side. */
  clusterTop: number;
  /** The left edge of the button cluster (px). */
  clusterLeft: number;
}

type Sized = { share: number; min: number; max: number };
const sized = (s: number, k: Sized) => Math.min(k.max, Math.max(k.min, s * k.share));

/** First ring round Fire, from its left going up: the three most used after Fire itself. */
const RING_ONE: TouchButtonId[] = ['jump', 'skill', 'extra'];
/** Second ring, smaller buttons, ending straight above Fire; Swap (only while standing on an item) goes on top. */
const RING_TWO: TouchButtonId[] = ['crouch', 'switch', 'refill', 'camera'];
/**
 * Step 3c Tilt: the reduced set's second ring: Switch, View (so nobody is stuck in the camera behind) and Re-centre;
 * no Crouch or Refill (the tank refills itself when empty; Thumbs has both).
 */
const TILT_RING_TWO: TouchButtonId[] = ['switch', 'camera', 'recentre'];

/** The buttons each controls mode shows (Swap only while standing on an item). */
export const MODE_BUTTONS: Record<ControlsMode, readonly TouchButtonId[]> = {
  classic: ['fire', ...RING_ONE, ...RING_TWO, 'swap', 'pause'],
  thumbs: ['fire', ...RING_ONE, ...RING_TWO, 'swap', 'pause'],
  tilt: ['fire', ...RING_ONE, ...TILT_RING_TWO, 'swap', 'pause'],
};

/**
 * Step 3a: where each touch button goes for a screen of `width` x `height` CSS px with the given safe-area insets
 * (the iPhone notch and home bar). Fire sits in the bottom-right corner under the right thumb; the other buttons
 * sit on two arcs round it (from left of Fire up to straight above it), spaced so neighbours never touch, with Swap
 * above them; Pause sits in the top-left corner. The left side stays free for the floating joystick. Step 3c: `mode`
 * 'thumbs' has a smaller Fire, 'tilt' smaller buttons and the reduced set (MODE_BUTTONS) with Re-centre in the
 * second ring; nothing ever sits over the screen's centre. Sizes scale with the short side of the screen (TOUCH in
 * constants), so the same layout works in portrait and landscape, phone and tablet.
 */
export function touchLayout(width: number, height: number, insets: Insets = NO_INSETS, mode: ControlsMode = 'classic'): TouchLayout {
  const s = Math.min(width, height);
  const tilt = mode === 'tilt';
  const fire = sized(s, tilt ? TOUCH.tiltFireSize : mode === 'thumbs' ? TOUCH.thumbsFireSize : TOUCH.fireSize);
  const big = sized(s, tilt ? TOUCH.tiltButtonSize : TOUCH.buttonSize);
  const small = sized(s, tilt ? TOUCH.tiltSmallSize : TOUCH.smallSize);
  const gap = sized(s, TOUCH.gap);
  const margin = sized(s, TOUCH.margin);
  const fx = width - insets.right - margin - fire / 2;
  const fy = height - insets.bottom - margin - fire / 2;
  const buttons: ButtonSpot[] = [{ id: 'fire', x: fx, y: fy, size: fire }];

  const ring = (ids: TouchButtonId[], radius: number, size: number, start: number) => {
    // The angle between neighbours whose centres are (size + gap) apart on this circle.
    const step = 2 * Math.asin(Math.min(1, (size + gap) / (2 * radius)));
    ids.forEach((id, i) => {
      const a = start + i * step; // screen angles: π is left of Fire, 3π/2 straight above it
      buttons.push({ id, x: fx + Math.cos(a) * radius, y: fy + Math.sin(a) * radius, size });
    });
    return step;
  };
  const r1 = fire / 2 + gap + big / 2;
  ring(RING_ONE, r1, big, Math.PI);
  const r2 = r1 + big / 2 + gap + small / 2;
  const step2 = 2 * Math.asin(Math.min(1, (small + gap) / (2 * r2)));
  const two = tilt ? TILT_RING_TWO : RING_TWO;
  ring(two, r2, small, (3 * Math.PI) / 2 - (two.length - 1) * step2);
  buttons.push({ id: 'swap', x: fx, y: fy - r2 - small - gap, size: small });

  buttons.push({ id: 'pause', x: insets.left + margin + small / 2, y: insets.top + margin + small / 2, size: small });

  const cluster = buttons.filter((b) => b.id !== 'pause');
  const clusterTop = Math.min(...cluster.map((b) => b.y - b.size / 2));
  const clusterLeft = Math.min(...cluster.map((b) => b.x - b.size / 2));
  const travel = sized(s, TOUCH.stickRadius);
  const stickHome = {
    x: insets.left + margin + travel + gap,
    y: height - insets.bottom - margin - travel - gap,
  };
  return { buttons, stickHome, stickRadius: travel, clusterTop, clusterLeft };
}

/** The paint tank's strip in the top right corner of touch screens, which the mini-map hangs under (px). */
const TANK_STRIP = 46;
/** Phones on their side (the same rule as styles.css): no height to spare, so the tank sits left of the mini-map instead. */
export const isLowScreen = (width: number, height: number) => height <= 500 && width > height;

/** Where the mini-map goes (CSS px from the screen's top and right edges), and the paint tank beside or over it. */
export interface MiniMapSpot {
  size: number;
  top: number;
  right: number;
  tankRight: number;
  tankWidth: number;
}

/**
 * The touch layout with a mini-map: a square in the top right corner (with the level's name under it), under the paint tank,
 * as big as the buttons and the cards on the left allow. Phones held sideways have the tank to its left. Swap (only there
 * while standing on an item) gives way: when the map needs its place it goes to the first free spot round the outside of the
 * other buttons.
 */
export function withMiniMap(layout: TouchLayout, width: number, height: number, insets: Insets = NO_INSETS): { layout: TouchLayout; spot: MiniMapSpot } {
  const { share, lowShare, min, max, gap, caption, cards, board } = MINIMAP.touch;
  const low = isLowScreen(width, height);
  const tankWidth = Math.round(Math.min(150, Math.max(72, width * 0.11)));
  const top = insets.top + (low ? gap : TANK_STRIP);
  const edge = width - insets.right - 10;
  const others = layout.buttons.filter((b) => b.id !== 'swap');
  let room = Math.min(max, Math.min(width, height) * (low ? lowShare : share));
  // Beside it: the scoreboard and the tank (sideways), or the cards on the left (upright phones).
  if (low) room = Math.min(room, edge - tankWidth - 2 * gap - (width / 2 + (width > 780 ? board.wide : board.narrow)));
  else if (width <= 600) room = Math.min(room, edge - gap - insets.left - cards);
  // Under it: the buttons whose column it stands in.
  for (const b of others) if (b.x + b.size / 2 > edge - room - gap && b.y > top) room = Math.min(room, b.y - b.size / 2 - top - caption - gap);
  const size = Math.floor(Math.max(min, room));
  const spot: MiniMapSpot = { size, top, right: width - edge, tankRight: low ? width - edge + size + gap : width - edge, tankWidth };
  const map: Box = { left: edge - size - gap, top, right: width, bottom: top + size + caption + gap };
  const swap = layout.buttons.find((b) => b.id === 'swap');
  const fire = layout.buttons.find((b) => b.id === 'fire');
  if (!swap || !fire || !boxesOverlap(map, boxOf(swap))) return { layout, spot };

  // What it must not cover: the map, the tank, the gear card under the score, and the middle of the screen.
  const keep: Box[] = [
    map,
    { left: edge - size - 2 * gap - tankWidth, top: 0, right: width, bottom: insets.top + TANK_STRIP },
    { left: 0, top: 0, right: width / 2 + 122, bottom: insets.top + 112 },
    { left: 0, top: 0, right: width / 2 + 28, bottom: height },
  ];
  const step = swap.size / 4;
  for (let r = Math.hypot(swap.x - fire.x, swap.y - fire.y) * 0.6; r < width; r += step)
    for (let a = 1.5 * Math.PI; a >= Math.PI; a -= 0.05) {
      const at: ButtonSpot = { ...swap, x: fire.x + Math.cos(a) * r, y: fire.y + Math.sin(a) * r };
      if (buttonInside(at, width, height, insets) && !others.some((b) => buttonsOverlap(at, b, 5)) && !keep.some((k) => boxesOverlap(k, boxOf(at))))
        return { layout: { ...layout, buttons: layout.buttons.map((b) => (b === swap ? at : b)) }, spot };
    }
  return { layout, spot };
}

/** Whether two round buttons overlap (touching counts as overlapping when `gap` > 0 is asked for). */
export function buttonsOverlap(a: ButtonSpot, b: ButtonSpot, gap = 0): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < (a.size + b.size) / 2 + gap - 1e-6;
}

/** Whether a button lies wholly inside the screen less its safe-area insets. */
export function buttonInside(b: ButtonSpot, width: number, height: number, insets: Insets = NO_INSETS): boolean {
  const r = b.size / 2;
  return b.x - r >= insets.left - 1e-6 && b.x + r <= width - insets.right + 1e-6 && b.y - r >= insets.top - 1e-6 && b.y + r <= height - insets.bottom + 1e-6;
}

/** Axis-aligned rectangles (DOM rects): overlap test, shared with the smoke script's idea of "nothing overlaps". */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export const boxOf = (b: ButtonSpot): Box => ({ left: b.x - b.size / 2, top: b.y - b.size / 2, right: b.x + b.size / 2, bottom: b.y + b.size / 2 });
