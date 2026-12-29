import type { Rand } from './dsp';

/** How much a sound matters when too many play at once (the least important, quietest one makes room). */
export const PRIORITY = { step: 0, detail: 1, shot: 2, voice: 3, big: 4 } as const;

export interface SoundDef {
  /** How many different takes are rendered; each play picks one that wasn't just heard. */
  takes: number;
  /** Loudness 0..1 on top of the rendered take (every take is levelled to the same peak). */
  gain: number;
  priority: number;
  /** Full loudness within this distance (m), silent from `far` m on. */
  near: number;
  far: number;
  /** Random pitch change per play (share of the speed, either way). */
  vary: number;
  /** Plays round and round while it is kept going (`SoundEngine.sustain`). */
  loop?: boolean;
  make: (rand: Rand, take: number) => Float32Array;
}
