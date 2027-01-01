import type { CharacterId } from './characters';
import type { FaceMood, FaceMoods } from './faceStyle';

/**
 * Who each character is, in one place: a couple of words for the picker, and how its face shows every expression.
 * Each follows from what the character does in the game: the pouncer is sly, the giant gentle until he stomps, the
 * fast one can't sit still, the shield-bearer is a proud captain, and so on. (Zappy's face is a screen: its
 * expressions are drawn in characterMaterials.ts.)
 */
const dizzy: FaceMood = { eyes: { kind: 'spiral' }, brows: { lift: 0.9, slant: -0.4 }, mouth: { kind: 'wobble' } };
const oh: FaceMood = { eyes: { open: 1, iris: 0.62, size: 1.12 }, brows: { lift: 1.45, arch: 1.4 }, mouth: { kind: 'oh' } };

/** Sly and cool: half-shut eyes, one brow up, a lopsided smirk with a fang. Narrows to slits before a pounce. */
const whiskers: FaceMoods = {
  happy: { eyes: { open: 0.62, slant: 0.1, cheek: 0.1 }, right: { open: 0.78, slant: 0.05, cheek: 0.1 }, brows: { lift: 0.72, slant: 0.35, arch: 0.5 }, rightBrow: { lift: 1.25, slant: -0.1, arch: 1.2 }, mouth: { kind: 'cat', side: 1, fang: true } },
  quirk: { eyes: { open: 0.5, slant: 0.1, look: [0.8, 0], cheek: 0.15 }, brows: { lift: 0.8, slant: 0.3, arch: 0.5 }, rightBrow: { lift: 1.3, arch: 1.2 }, mouth: { kind: 'smirk', side: 1, fang: true } },
  determined: { eyes: { open: 0.48, slant: 0.5, cheek: 0.2, iris: 0.9 }, brows: { lift: 0.5, slant: 0.95, arch: 0.1 }, mouth: { kind: 'smirk', side: 1, fang: true } },
  cheer: { eyes: { open: 0.8, slant: 0.5, cheek: 0.2, iris: 1.1 }, brows: { lift: 0.75, slant: 0.9, arch: 0.2 }, mouth: { kind: 'laugh', fang: true, size: 1.1 } },
  surprised: { ...oh, eyes: { open: 1, iris: 0.5, size: 1.12 } },
  dizzy,
  blink: { eyes: { kind: 'rest' }, brows: { lift: 0.8, slant: 0.2, arch: 0.6 }, mouth: { kind: 'cat', side: 1, fang: true } },
};

/** A gentle, sleepy giant: droopy lids, kind tilted brows, a small shy smile; then the biggest roar on the field. */
const bigBonk: FaceMoods = {
  happy: { eyes: { open: 0.6, slant: -0.28, look: [0, 0.15] }, brows: { lift: 1.0, slant: -0.6, arch: 0.7 }, mouth: { kind: 'smile', size: 0.7 } },
  quirk: { eyes: { kind: 'rest' }, brows: { lift: 1.3, slant: -0.4, arch: 1.1 }, mouth: { kind: 'yawn', size: 0.85 } },
  determined: { eyes: { open: 0.58, slant: 0.35, cheek: 0.2 }, brows: { lift: 0.4, slant: 0.8, arch: 0.1 }, mouth: { kind: 'grit', size: 0.85 } },
  cheer: { eyes: { open: 0.75, slant: 0.5, iris: 0.8 }, brows: { lift: 0.55, slant: 1.05, arch: 0.1 }, mouth: { kind: 'roar', size: 1.2 } },
  surprised: { ...oh, brows: { lift: 1.5, slant: -0.6, arch: 1.2 } },
  dizzy,
  blink: { eyes: { kind: 'rest' }, brows: { lift: 0.95, slant: -0.6, arch: 0.7 }, mouth: { kind: 'smile', size: 0.7 } },
};

/** All energy: brows up, a huge gap-toothed grin; sticks his tongue out to concentrate. */
const pip: FaceMoods = {
  happy: { eyes: { open: 0.92, cheek: 0.22, iris: 1.12, look: [0, -0.15] }, brows: { lift: 1.3, arch: 1.2, slant: -0.1 }, mouth: { kind: 'grin', size: 1.25, gap: true } },
  quirk: { eyes: { open: 0.95, cheek: 0.15, iris: 1.1 }, right: { kind: 'arc' }, brows: { lift: 1.35, arch: 1.2 }, rightBrow: { lift: 0.85, arch: 0.6 }, mouth: { kind: 'tongue', side: -1, size: 1.1 } },
  determined: { eyes: { open: 0.72, slant: 0.32, cheek: 0.2, iris: 1.05 }, brows: { lift: 0.7, slant: 0.7, arch: 0.2 }, mouth: { kind: 'tongue', side: 1, size: 0.9 } },
  cheer: { eyes: { kind: 'arc' }, brows: { lift: 1.5, arch: 1.4 }, mouth: { kind: 'laugh', size: 1.4, gap: true } },
  surprised: oh,
  dizzy,
  blink: { eyes: { kind: 'rest' }, brows: { lift: 1.25, arch: 1.1 }, mouth: { kind: 'grin', size: 1.25, gap: true } },
};

/** A proud captain: one commanding eyebrow, chin up, a tidy little mouth; puffs his cheeks; bellows orders. */
const glub: FaceMoods = {
  happy: { eyes: { open: 0.66, slant: 0.16, iris: 0.85 }, right: { open: 0.95, iris: 0.85 }, brows: { lift: 0.62, slant: 0.5, arch: 0.3 }, rightBrow: { lift: 1.5, arch: 1.3, slant: -0.1 }, mouth: { kind: 'smirk', side: 1, size: 0.85 } },
  quirk: { eyes: { open: 0.95, iris: 0.75, look: [-0.7, -0.2] }, right: { open: 0.95, iris: 0.75, look: [0.7, -0.2] }, brows: { lift: 1.3, arch: 1.1 }, mouth: { kind: 'puff' } },
  determined: { eyes: { open: 0.6, slant: 0.42, iris: 0.85 }, brows: { lift: 0.5, slant: 0.9, arch: 0.1 }, mouth: { kind: 'hmph', size: 0.9 } },
  cheer: { eyes: { open: 0.85, slant: 0.35, iris: 0.8 }, brows: { lift: 0.8, slant: 0.7, arch: 0.3 }, mouth: { kind: 'laugh', size: 1.35 } },
  surprised: { ...oh, eyes: { open: 1, iris: 0.5, size: 1.1 } },
  dizzy,
  blink: { eyes: { kind: 'rest' }, brows: { lift: 0.7, slant: 0.4, arch: 0.3 }, rightBrow: { lift: 1.4, arch: 1.2 }, mouth: { kind: 'smirk', side: 1, size: 0.85 } },
};

/** Royal and very silly: looks down at you with a grand smile, winks, and laughs at his own jokes. */
const bloop: FaceMoods = {
  happy: { eyes: { open: 0.66, cheek: 0.2, look: [0, 0.2] }, brows: { lift: 1.35, arch: 1.5, slant: -0.15 }, mouth: { kind: 'grin', size: 1.05 } },
  quirk: { eyes: { kind: 'arc' }, right: { open: 0.85, cheek: 0.15, look: [-0.4, 0] }, brows: { lift: 0.9, arch: 0.8 }, rightBrow: { lift: 1.55, arch: 1.5 }, mouth: { kind: 'tongue', side: 1 } },
  determined: { eyes: { open: 0.5, slant: 0.2, look: [0, 0.1] }, brows: { lift: 0.9, slant: 0.65, arch: 0.6 }, mouth: { kind: 'smirk', side: -1 } },
  cheer: { eyes: { kind: 'tight' }, brows: { lift: 1.3, arch: 1.2, slant: -0.2 }, mouth: { kind: 'laugh', size: 1.35 } },
  surprised: oh,
  dizzy,
  blink: { eyes: { kind: 'rest' }, brows: { lift: 1.25, arch: 1.4, slant: -0.1 }, mouth: { kind: 'grin', size: 1.05 } },
};

/** Too cool to hurry: flat, unbothered eyes. On his tummy at full speed he is a different penguin. */
const waddles: FaceMoods = {
  happy: { eyes: { open: 0.46, slant: -0.04, look: [0, 0.1] }, brows: { lift: 0.8, slant: 0.0, arch: 0.1 }, mouth: { kind: 'none' } },
  quirk: { eyes: { open: 0.46, look: [-0.9, 0.05] }, brows: { lift: 0.75, arch: 0.1 }, rightBrow: { lift: 1.35, arch: 0.9 }, mouth: { kind: 'none' } },
  determined: { eyes: { open: 0.56, slant: 0.55 }, brows: { lift: 0.45, slant: 1.05, arch: 0 }, mouth: { kind: 'none' } },
  cheer: { eyes: { kind: 'arc', size: 1.1 }, brows: { lift: 1.5, arch: 1.3 }, mouth: { kind: 'laugh', size: 0.85 } },
  surprised: { ...oh, mouth: { kind: 'oh', size: 0.8 } },
  dizzy: { ...dizzy, mouth: { kind: 'none' } },
  blink: { eyes: { kind: 'rest' }, brows: { lift: 0.75, arch: 0.1 }, mouth: { kind: 'none' } },
};

export const MOODS = { whiskers, bigBonk, pip, glub, bloop, waddles } as const;

/** Two or three words on the picker's card. */
export const TRAITS: Record<CharacterId, string> = {
  whiskers: 'Sly and cool',
  bigBonk: 'Gentle giant',
  pip: 'Can’t sit still',
  glub: 'Proud captain',
  zappy: 'Overexcited',
  bloop: 'Royally silly',
  waddles: 'Too cool to hurry',
};

/** Each character's own colours on the character page: the backdrop, its shade, and paint that stands out on it. */
export const THEMES: Record<CharacterId, { main: string; deep: string; paint: string }> = {
  whiskers: { main: '#8f6bff', deep: '#4a22c9', paint: '#ffb02e' },
  bigBonk: { main: '#4cb8ff', deep: '#1560c4', paint: '#ffe14d' },
  pip: { main: '#ffcb2e', deep: '#f07a00', paint: '#ff3b5c' },
  glub: { main: '#2fd3b5', deep: '#0b7f86', paint: '#ff7b29' },
  zappy: { main: '#ff6fa8', deep: '#c91f6b', paint: '#5cf0ff' },
  bloop: { main: '#ff8f4d', deep: '#d63a2f', paint: '#3fa7ff' },
  waddles: { main: '#7fd858', deep: '#1f8f4e', paint: '#ff2d95' },
};
