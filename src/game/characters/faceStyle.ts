/**
 * How a painted face looks (pure data; the canvas drawing is in faceDecals.ts). Every face has the same expression
 * cells: happy (the default), determined (aiming), dizzy (painted out or knocked off balance), surprised (just
 * splatted) and blink. Positions are fractions of the face patch: x from the middle, y from the top.
 */
export type FaceCell = 'happy' | 'determined' | 'dizzy' | 'surprised' | 'blink';
export const FACE_CELLS: readonly FaceCell[] = ['happy', 'determined', 'dizzy', 'surprised', 'blink'];

export interface FaceStyle {
  /** round: big cartoon eyes with a coloured iris; cat: green eyes with slit pupils; emoji: tall glossy black ovals
   *  on white; bead: big glossy dark eyes with sparkles. */
  eyes: 'round' | 'cat' | 'emoji' | 'bead';
  iris: string;
  /** Half the distance between the eyes, the eyes' height and their radius (fractions of the patch). */
  gap?: number;
  y?: number;
  size?: number;
  /** Eyebrow colour (null: none) and the eyelid colour used for blinking and the determined squint. */
  brow?: string | null;
  lid: string;
  /** grin: a wide open smile with a tongue; smile: a closed smile; cat: a little "w"; none: drawn in 3D instead. */
  mouth?: 'grin' | 'smile' | 'cat' | 'none';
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
}

/** Which cell to show: dizzy wins, then a blink (eyes shut a moment), else the game's face. */
export function faceCell(face: 'happy' | 'determined' | 'dizzy' | 'surprised', blinking: boolean): FaceCell {
  if (face === 'dizzy') return 'dizzy';
  return blinking ? 'blink' : face;
}
