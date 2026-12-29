import { botVariant, nameSeed } from '../characters/botVariants';
import { getCharacter } from '../characters/characters';
import type { RosterEntry } from '../match/teams';
import type { Speaker } from './voiceSounds';

/** Who somebody is to the ear: their voice, and how big they are. */
export interface CastMember {
  speaker: Speaker;
  /** Pitch of their voice: each paint-bot's is its own (from its name), a character's is always 1. */
  pitch: number;
  /** Their size against a grown-up (1): longer strides, heavier feet, a slightly deeper blaster. */
  size: number;
}

/** A person's character, or a paint-bot by its name (the same on every device). */
export function castMember(e: Pick<RosterEntry, 'name' | 'isPlayer' | 'character'>): CastMember {
  if (e.isPlayer) {
    const c = getCharacter(e.character);
    return { speaker: c.id, pitch: 1, size: c.height / 1.7 };
  }
  const seed = nameSeed(e.name);
  const v = botVariant(seed);
  // Big bots rumble, small ones squeak, and two of a size still differ.
  return { speaker: 'bot', pitch: (1.12 - 0.35 * (v.scale - 0.85)) * (0.94 + ((seed >>> 3) % 13) / 100), size: v.scale };
}

/** A bigger holder's blaster sounds a little deeper. */
export const shotPitch = (size: number): number => Math.max(0.9, Math.min(1.1, 1 - (size - 1) * 0.35));
