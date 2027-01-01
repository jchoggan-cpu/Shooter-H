import type { BotFace } from './botVariants';

/**
 * How a painted face looks (pure data; the canvas drawing is in faceDecals.ts). Every face has the same expression
 * cells, but each character plays them its own way (`moods`, in personalities.ts): happy is its everyday face, quirk
 * a habit it shows now and then while nothing happens, determined aiming, cheer its special move or a win, surprised
 * just splatted, dizzy painted out or knocked off balance, and blink. Positions are fractions of the face patch: x
 * from the middle, y from the top.
 */
export type FaceCell = BotFace | 'blink';
export const FACE_CELLS: readonly FaceCell[] = ['happy', 'quirk', 'determined', 'cheer', 'surprised', 'dizzy', 'blink'];

/** One eye's part in an expression. */
export interface EyeMood {
  /** open: as the numbers below say; arc: shut and smiling (an upside-down U); tight: squeezed shut (> or <);
   *  rest: shut, asleep; spiral: dizzy. */
  kind?: 'open' | 'arc' | 'tight' | 'rest' | 'spiral';
  /** How far the upper lid is up: 1 wide open, 0.5 half shut. */
  open?: number;
  /** The upper lid's slope: above 0 down towards the nose (fierce), below 0 down towards the ears (gentle, sad). */
  slant?: number;
  /** How far a smiling cheek pushes the lower lid up (0 to 0.5). */
  cheek?: number;
  /** Where it looks (-1 to 1; x: the viewer's right, y: down), the iris and the whole eye's size (1 = as the style says). */
  look?: readonly [number, number];
  iris?: number;
  size?: number;
}

/** One eyebrow: how high (1 = normal), sloping (above 0: down towards the nose) and how arched. */
export interface BrowMood {
  lift?: number;
  slant?: number;
  arch?: number;
}

export type MouthKind = 'smile' | 'smirk' | 'cat' | 'grin' | 'laugh' | 'roar' | 'grit' | 'hmph' | 'tongue' | 'oh' | 'yawn' | 'puff' | 'wobble' | 'none';
export interface MouthMood {
  kind: MouthKind;
  /** Times the style's mouth width. */
  size?: number;
  /** Which corner goes up, or which side the tongue is on: -1 the viewer's left, 1 the right. */
  side?: number;
  /** A little fang at that corner; a gap between the front teeth. */
  fang?: boolean;
  gap?: boolean;
}

/** A whole expression: both eyes alike unless `right` (the viewer's right) says otherwise. */
export interface FaceMood {
  eyes: EyeMood;
  right?: EyeMood;
  brows: BrowMood;
  rightBrow?: BrowMood;
  mouth: MouthMood;
}
export type FaceMoods = Record<FaceCell, FaceMood>;

export interface FaceStyle {
  /** round: cartoon eyes with a coloured iris; cat: slit pupils; bead: big glossy dark eyes. */
  eyes: 'round' | 'cat' | 'bead';
  iris: string;
  /** Half the distance between the eyes, the eyes' height and their radius (fractions of the patch). */
  gap?: number;
  y?: number;
  size?: number;
  /** Eyebrow colour (null: none), how thick, and the eyelid colour. */
  brow?: string | null;
  browThick?: number;
  lid: string;
  mouthY?: number;
  /** Mouth width (fraction of the patch). */
  mouthW?: number;
  /** Rosy cheeks (null: none). */
  blush?: string | null;
  /** A pale muzzle behind the mouth (a cat's), and freckles (colour or null). */
  muzzle?: string | null;
  freckles?: string | null;
  /** Outline colour for eyes and mouth (dark, so the face reads from far away). */
  ink?: string;
  /** The character's own way of showing every expression. */
  moods: FaceMoods;
}

/** Which cell to show: a blink (eyes shut a moment) over any face with its eyes open. */
export function faceCell(face: BotFace, blinking: boolean): FaceCell {
  return blinking && (face === 'happy' || face === 'determined' || face === 'surprised') ? 'blink' : face;
}

/** How often a character at ease shows its habit, and for how long (s). */
const QUIRK_EVERY = 6.5;
const QUIRK_FOR = 1.5;

/**
 * The face a figure shows: what the game says, except that it beams (or roars) through its own special move, and a
 * happy one that isn't busy shows its habit every few seconds. `offset` (s) keeps two of a kind out of step.
 */
export function shownFace(face: BotFace, special: boolean, clock: number, offset = 0): BotFace {
  if (face === 'dizzy' || face === 'surprised' || face === 'cheer' || face === 'quirk') return face;
  if (special) return 'cheer';
  if (face === 'happy' && (clock + offset) % QUIRK_EVERY > QUIRK_EVERY - QUIRK_FOR) return 'quirk';
  return face;
}
