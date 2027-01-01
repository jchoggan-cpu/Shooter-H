import { BOT_SIZES, BOTS, NAV } from '../../config/constants';

/**
 * The paint-bot body family (pure): one friendly robot design on the shared rig, varied per bot by a seed. Same seed,
 * same bot. Size changes the capsule (and so the hit area) and the walking speed a little: bigger bots are easier to
 * hit and slower, smaller ones the other way round, so no size is simply better.
 */
export type BotSize = keyof typeof BOT_SIZES;
export type BotHat = 'none' | 'propeller' | 'bucket' | 'beanie' | 'party' | 'crown';
export type BotAntenna = 'none' | 'single' | 'double';
export type BotBackpack = 'none' | 'tank' | 'jetpack';
export type BotFace = 'happy' | 'quirk' | 'determined' | 'cheer' | 'surprised' | 'dizzy';

export interface BotVariant {
  seed: number;
  size: BotSize;
  scale: number;
  /** Capsule (the hit area) and eye height, scaled with the body. */
  radius: number;
  height: number;
  eyeHeight: number;
  /** Multiplies the level's walking speed. */
  speed: number;
  hat: BotHat;
  antenna: BotAntenna;
  backpack: BotBackpack;
  goggles: boolean;
  /** Index into the visor colours (botLooks). */
  visor: number;
  /** Shell colour shade: -1 darker .. 1 lighter. */
  shade: number;
}

const HATS: readonly BotHat[] = ['none', 'propeller', 'bucket', 'beanie', 'party', 'crown'];
const ANTENNAS: readonly BotAntenna[] = ['none', 'single', 'double'];
const BACKPACKS: readonly BotBackpack[] = ['none', 'tank', 'jetpack'];
const SIZES: readonly BotSize[] = ['small', 'medium', 'large'];
export const VISOR_COLORS = 4;

/** A small deterministic random generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/**
 * The bot for `seed`. Hats and antennas never both crowd the head (a big hat drops the antenna to none or single),
 * and the capsule never grows taller than the nav grid's headroom so bots fit everywhere the grid says they do.
 */
export function botVariant(seed: number): BotVariant {
  const r = seededRandom(seed * 7919 + 17);
  const size = pick(SIZES, r());
  const { scale, speed } = BOT_SIZES[size];
  let hat = pick(HATS, r());
  let antenna = pick(ANTENNAS, r());
  if ((hat === 'bucket' || hat === 'beanie') && antenna === 'double') antenna = 'single';
  if (hat === 'none' && antenna === 'none') hat = 'propeller';
  const backpack = pick(BACKPACKS, r());
  const goggles = r() < 0.45;
  const visor = Math.floor(r() * VISOR_COLORS);
  const shade = r() * 2 - 1;
  if (hat === 'crown' && antenna !== 'none') antenna = 'none';
  return {
    seed,
    size,
    scale,
    radius: BOTS.radius * scale,
    height: Math.min(BOTS.height * scale, NAV.headroom),
    eyeHeight: BOTS.eyeHeight * Math.min(scale, NAV.headroom / BOTS.height),
    speed,
    hat,
    antenna,
    backpack,
    goggles,
    visor,
    shade,
  };
}

/** A name's own number, so a bot called "Wobbles" always gets the same body (on every device). */
export const nameSeed = (name: string) => {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
};

/**
 * Step 3b: a person's character as the bots' code sizes it (another device's player, moved by its poses or by a
 * paint-bot while that device is gone): the character's own capsule, eyes and speed, no bot extras.
 */
export function characterVariant(c: { height: number; radius: number; eyeHeight: number; speed: number }): BotVariant {
  return {
    seed: 0,
    size: 'medium',
    scale: c.height / BOTS.height,
    radius: c.radius,
    height: c.height,
    eyeHeight: c.eyeHeight,
    speed: c.speed,
    hat: 'none',
    antenna: 'none',
    backpack: 'none',
    goggles: false,
    visor: 0,
    shade: 0,
  };
}

/**
 * The face a bot shows: dizzy while painted out or knocked off balance, surprised right after a splat, determined
 * while it has someone to aim at, otherwise happy.
 */
export function botFace(s: { out: boolean; stunned: boolean; sinceSplat: number; aiming: boolean }): BotFace {
  if (s.out || s.stunned) return 'dizzy';
  if (s.sinceSplat < 0.6) return 'surprised';
  return s.aiming ? 'determined' : 'happy';
}
