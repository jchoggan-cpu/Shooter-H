import { SOUND } from '../../config/constants';
import type { SoundDef } from './soundDef';

/** Where a sound is heard from, as numbers for the audio nodes (pure; the engine reuses one object). */
export interface Placed {
  /** Loudness 0..1 (0: not worth playing). */
  gain: number;
  /** Left -1 .. right 1. */
  pan: number;
  /** Everything above this is lost on the way (Hz); `Infinity`: nothing. */
  lowpass: number;
}

export interface Listener {
  x: number;
  y: number;
  z: number;
  /** Facing, as the player's yaw: 0 looks down -z. */
  yaw: number;
}

/** Loudness at `d` m: full within `near`, falling off like sound in the open, and gently to nothing at `far`. */
export function falloff(d: number, near: number, far: number): number {
  if (d >= far) return 0;
  if (d <= near) return 1;
  const edge = Math.min(1, ((far - d) / far) * 4);
  return (near / (near + SOUND.rolloff * (d - near))) * edge;
}

/** How a sound at (x, y, z) reaches the listener: quieter, duller and to the side; a little duller still from behind. */
export function placeSound(out: Placed, l: Listener, x: number, y: number, z: number, def: Pick<SoundDef, 'near' | 'far' | 'gain'>): Placed {
  const dx = x - l.x;
  const dy = y - l.y;
  const dz = z - l.z;
  const d = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(d + l.yaw)) {
    // A place that isn't one (a camera or a body in between two scenes): heard, just from nowhere in particular.
    out.gain = def.gain;
    out.pan = 0;
    out.lowpass = Infinity;
    return out;
  }
  out.gain = def.gain * falloff(d, def.near, def.far);
  const flat = Math.hypot(dx, dz);
  if (flat < 0.05) {
    out.pan = 0;
    out.lowpass = Infinity;
    return out;
  }
  // The listener's right is (cos yaw, -sin yaw); their front (-sin yaw, -cos yaw).
  const side = (dx * Math.cos(l.yaw) - dz * Math.sin(l.yaw)) / flat;
  const front = (-dx * Math.sin(l.yaw) - dz * Math.cos(l.yaw)) / flat;
  // Right on top of you a sound is all round you, not in one ear.
  out.pan = side * SOUND.maxPan * Math.min(1, flat / 2.5);
  const behind = front < 0 ? 1 + front * SOUND.behindDull : 1;
  const cut = SOUND.airCut * Math.exp(-d / SOUND.airDistance) * behind;
  out.lowpass = cut > SOUND.airOpen ? Infinity : Math.max(SOUND.airFloor, cut);
  return out;
}

/** One sound playing now, as the voice limit sees it. */
export interface Playing {
  active: boolean;
  priority: number;
  /** Its loudness when it started, and when that was (s). */
  gain: number;
  started: number;
}

/**
 * Which slot a new sound may have: a free one, else the least important one playing (the lower priority, then the
 * quieter and older) as long as it matters no more than the new one; -1: the new sound is left out.
 */
export function pickSlot(slots: readonly Playing[], priority: number, gain: number, now: number): number {
  let worst = -1;
  let worstScore = Infinity;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s.active) return i;
    const score = slotScore(s.priority, s.gain, now - s.started);
    if (score < worstScore) {
      worstScore = score;
      worst = i;
    }
  }
  return slotScore(priority, gain, 0) > worstScore ? worst : -1;
}
/** Priority first; within it, loud and fresh beats quiet and fading. */
const slotScore = (priority: number, gain: number, age: number) => priority * 2 + Math.min(1, gain) * Math.exp(-age * 2.5);

/** A take of a sound other than the last one played (`r` random 0..1). */
export function pickTake(takes: number, last: number, r: number): number {
  if (takes <= 1) return 0;
  if (last < 0 || last >= takes) return Math.min(takes - 1, Math.floor(r * takes));
  const k = Math.min(takes - 2, Math.floor(r * (takes - 1)));
  return k >= last ? k + 1 : k;
}

/** How loud the player wants the game (start and pause screens, remembered on the device). */
export type SoundLevel = 'off' | 'low' | 'full';
export const SOUND_LEVELS: readonly { id: SoundLevel; name: string }[] = [
  { id: 'off', name: 'Off' },
  { id: 'low', name: 'Low' },
  { id: 'full', name: 'Full' },
];
export const isSoundLevel = (v: unknown): v is SoundLevel => v === 'off' || v === 'low' || v === 'full';
export const levelGain = (l: SoundLevel): number => (l === 'off' ? 0 : l === 'low' ? SOUND.lowVolume : SOUND.volume);

const KEY = 'splat-squad:sound';
export function loadSoundLevel(): SoundLevel {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return isSoundLevel(v) ? v : 'full';
  } catch {
    return 'full'; // storage blocked (private mode)
  }
}
export function saveSoundLevel(l: SoundLevel): void {
  try {
    globalThis.localStorage?.setItem(KEY, l);
  } catch {
    // Not saved; it still holds for this visit.
  }
}
