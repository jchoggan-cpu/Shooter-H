import { MATCH, MOVE, PAINT, PLAYER } from '../../config/constants';

/**
 * The playable roster (Step 2.5): original chunky, big-headed toy characters. Every one shares the same CC0 rig and
 * animations (Quaternius' Universal Animation Library) with its own proportions, palette and accessories
 * (characterLooks.ts), and differs in size, speed, jump, sturdiness, paint tank and one skill on E.
 *
 * Fairness for a family: big = sturdier but slower and easier to hit; small = fragile but quick. The rules are
 * checked by characters.test.ts (`balanceScore` within a band, hit area against splats, speed against size).
 */

export type CharacterId = 'whiskers' | 'bigBonk' | 'pip' | 'glub' | 'zappy' | 'bloop' | 'waddles';
export type SkillId = 'pounce' | 'stomp' | 'superJump' | 'bubbleShield' | 'overclock' | 'bouncePad' | 'bellySlide';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  /** One line of personality for the picker. */
  tagline: string;
  /** Overall model scale: the drawn figure (hats, ears and antennas included) is `height` tall (looks.test.ts). */
  scale: number;
  /** Physics capsule: total height and radius (m). This is also the paint hit area. */
  height: number;
  radius: number;
  /** Camera height above the feet when standing (m): the drawn eyes (looks.test.ts). */
  eyeHeight: number;
  /** Multiplies the walk, sprint and crouch speeds. */
  speed: number;
  /** Peak jump height (m). */
  jumpHeight: number;
  /** Splats that paint this character out before the handicap (2 to 4). */
  splats: number;
  /** Paint tank size (shots) and fire rate (shots per second). */
  tankSize: number;
  fireRate: number;
  skill: SkillId;
}

export interface SkillDef {
  id: SkillId;
  name: string;
  /** What it does, for the picker and the HUD. */
  blurb: string;
  /** Seconds before it can be used again (counted from the press). */
  cooldown: number;
  /** How long its effect lasts (s); 0 for instant ones. */
  duration: number;
}

export const SKILLS: Record<SkillId, SkillDef> = {
  pounce: { id: 'pounce', name: 'Pounce', blurb: 'A big cat leap forward.', cooldown: 6, duration: 0.6 },
  stomp: { id: 'stomp', name: 'Ground Stomp', blurb: 'A snowy shockwave that knocks everyone nearby off balance.', cooldown: 10, duration: 0.4 },
  superJump: { id: 'superJump', name: 'Super Jump', blurb: 'Propeller power: jump high and float down.', cooldown: 7, duration: 1.8 },
  bubbleShield: { id: 'bubbleShield', name: 'Bubble Shield', blurb: 'A bubble that bounces paint for 3 s (firing pops it).', cooldown: 14, duration: 3 },
  overclock: { id: 'overclock', name: 'Overclock', blurb: 'Fires much faster for 4 s.', cooldown: 12, duration: 4 },
  bouncePad: { id: 'bouncePad', name: 'Bounce Pad', blurb: 'Drops a springy pad that bounces you sky high.', cooldown: 10, duration: 8 },
  bellySlide: { id: 'bellySlide', name: 'Belly Slide', blurb: 'Whoosh along on your tummy, low and fast.', cooldown: 6, duration: 1.1 },
};

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 'whiskers',
    name: 'Whiskers',
    tagline: 'A curious cat in a comfy hoodie who always lands on her feet.',
    scale: 0.81,
    height: 1.5,
    radius: 0.36,
    eyeHeight: 1.2,
    speed: 1.08,
    jumpHeight: 1.45,
    splats: 3,
    tankSize: 24,
    fireRate: 5.5,
    skill: 'pounce',
  },
  {
    id: 'bigBonk',
    name: 'Big Bonk',
    tagline: 'A gentle snow giant: slow, huge and very hard to paint out.',
    scale: 1.07,
    height: 2.0,
    radius: 0.52,
    eyeHeight: 1.52,
    speed: 0.82,
    jumpHeight: 1.0,
    splats: 4,
    tankSize: 40,
    fireRate: 5,
    skill: 'stomp',
  },
  {
    id: 'pip',
    name: 'Pip',
    tagline: 'Tiny, speedy and full of beans. Propeller cap included.',
    scale: 0.65,
    height: 1.25,
    radius: 0.3,
    eyeHeight: 0.95,
    speed: 1.2,
    jumpHeight: 1.3,
    splats: 2,
    tankSize: 22,
    fireRate: 7,
    skill: 'superJump',
  },
  {
    id: 'glub',
    name: 'Captain Glub',
    tagline: 'A goldfish explorer in a diving suit. Blub blub, splat!',
    scale: 0.99,
    height: 1.85,
    radius: 0.44,
    eyeHeight: 1.47,
    speed: 0.94,
    jumpHeight: 1.1,
    splats: 3,
    tankSize: 36,
    fireRate: 6,
    skill: 'bubbleShield',
  },
  {
    id: 'zappy',
    name: 'Zappy',
    tagline: 'A cheerful robot with a screen for a face and a buzzing antenna.',
    scale: 0.9,
    height: 1.8,
    radius: 0.4,
    eyeHeight: 1.37,
    speed: 1.0,
    jumpHeight: 1.2,
    splats: 3,
    tankSize: 30,
    fireRate: 6,
    skill: 'overclock',
  },
  {
    id: 'bloop',
    name: 'Bloop',
    tagline: 'A royal mascot with a giant smiley head and a wobbly crown.',
    scale: 0.88,
    height: 1.8,
    radius: 0.42,
    eyeHeight: 1.36,
    speed: 0.98,
    jumpHeight: 1.35,
    splats: 3,
    tankSize: 30,
    fireRate: 6,
    skill: 'bouncePad',
  },
  {
    id: 'waddles',
    name: 'Waddles',
    tagline: 'A round little penguin who would rather slide than walk.',
    scale: 0.81,
    height: 1.4,
    radius: 0.42,
    eyeHeight: 1.03,
    speed: 0.95,
    jumpHeight: 1.0,
    splats: 3,
    tankSize: 30,
    fireRate: 6,
    skill: 'bellySlide',
  },
];

export const DEFAULT_CHARACTER: CharacterId = 'whiskers';

const BY_ID = new Map(CHARACTERS.map((c) => [c.id, c]));

/** The character with this id (the default one for an unknown id). */
export function getCharacter(id: string | null | undefined): CharacterDef {
  return BY_ID.get(id as CharacterId) ?? BY_ID.get(DEFAULT_CHARACTER)!;
}

export const isCharacterId = (id: string): id is CharacterId => BY_ID.has(id as CharacterId);

/** Splats that paint the player out: the character's number moved by the start-screen handicap (3 = no change), kept in [2, 5]. */
export function playerHitsToOut(character: CharacterDef, handicap: number): number {
  return Math.max(2, Math.min(5, character.splats + (handicap - MATCH.defaultHandicap)));
}

/** Side-on area the capsule shows to paint (m²): a rectangle plus the two caps. */
export const hitArea = (c: Pick<CharacterDef, 'height' | 'radius'>) => (c.height - 2 * c.radius) * 2 * c.radius + Math.PI * c.radius * c.radius;

/** The standard player's numbers (Step 2), the yardstick the balance score compares against. */
export const BASELINE = {
  height: PLAYER.height,
  radius: PLAYER.radius,
  speed: 1,
  jumpHeight: MOVE.jumpHeight,
  splats: MATCH.hitsToOut,
  tankSize: PAINT.tankSize,
  fireRate: PAINT.fireRate,
} as const;

/**
 * One number for how strong a character is, 1 for the Step 2 player: sturdiness (splats taken per square metre of
 * hit area, square-rooted), mobility (speed, and a little jump) and paint (fire rate and tank). The skills are kept comparable by
 * their cooldowns rather than scored here. Balance tests keep every character within a band around 1.
 */
export function balanceScore(c: CharacterDef): number {
  // Paint hits a bigger body more often, but not in proportion to its area (aim is often good enough to hit a
  // small one too), so sturdiness uses the square root of the area.
  const sturdy = c.splats / Math.sqrt(hitArea(c)) / (BASELINE.splats / Math.sqrt(hitArea(BASELINE)));
  const mobile = 0.8 * c.speed + 0.2 * (c.jumpHeight / BASELINE.jumpHeight);
  const paint = 0.7 * (c.fireRate / BASELINE.fireRate) + 0.3 * (c.tankSize / BASELINE.tankSize);
  return 0.4 * sturdy + 0.4 * mobile + 0.2 * paint;
}

/** Shots-per-second, tank and refill time for a character's paint tank. */
export const tankConfig = (c: CharacterDef, fireRateBoost = 1) => ({ tankSize: c.tankSize, fireRate: c.fireRate * fireRateBoost, reloadTime: PAINT.reloadTime });
