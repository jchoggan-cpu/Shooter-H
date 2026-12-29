import { HIDE } from '../../config/constants';
import { bestOf, type Award } from './matchState';

/**
 * Hide-and-Seek rules (pure). First everyone hides while the seekers wait with their eyes covered; then the seekers
 * look. Anyone a seeker splats is found and plays on as a seeker. The seekers win once nobody is hidden any more, the
 * hiders if anyone still is when the time runs out.
 *
 * The match clock (`timeLeft`) is the current phase's, so every device knows it from the snapshots; a guest gets the
 * phase and the roles with them too (`mirrorHide`), and works the hiders' noises out by itself (`stepNoises`), which costs
 * no messages.
 *
 * Someone away (page hidden, connection dropped) keeps their place and role: a hider can still be found meanwhile, so
 * nobody holds the round up or stays safe by leaving; a paint-bot that takes the place over takes the role over.
 */
export type HidePhase = 'hide' | 'seek';

export interface HideRules {
  hideTime: number;
  seekTime: number;
}

export interface HideState {
  phase: HidePhase;
  rules: HideRules;
  /** Per place: seeking now, and whether they started as a seeker. */
  seeker: boolean[];
  starter: boolean[];
  /** Seconds into the seeking when found (-1: not), by whom, and how many each one found. */
  foundAt: number[];
  finds: number[];
  /** Close calls (a seeker came near and left again), and whether one is near now. */
  closeCalls: number[];
  near: boolean[];
  /** Seconds into the seeking (never goes back), and up to when the noises have been worked out. */
  sought: number;
  heardTo: number;
  /** Per place: noises made so far, and when the next one is due (`sought` seconds). */
  noise: number[];
  nextNoise: number[];
  /** Per place: seconds down in the tunnels (in one go), and seconds out of them since. */
  below: number[];
  above: number[];
}

export function createHide(places: number, seekers: readonly number[], rules: HideRules): HideState {
  const list = <T>(v: T) => Array.from({ length: places }, () => v);
  const seeker = Array.from({ length: places }, (_, i) => seekers.includes(i));
  return { phase: 'hide', rules, seeker, starter: [...seeker], foundAt: list(-1), finds: list(0), closeCalls: list(0), near: list(false), sought: 0, heardTo: 0, noise: list(0), nextNoise: seeker.map((_, i) => firstNoise(i)), below: list(0), above: list(0) };
}

export const hiddenLeft = (s: HideState): number => s.seeker.reduce((n, x) => n + (x ? 0 : 1), 0);
export const seekerCount = (s: HideState): number => s.seeker.length - hiddenLeft(s);
/** Waiting with their eyes covered: a seeker while the others hide. */
export const isHeld = (s: HideState, i: number): boolean => s.phase === 'hide' && s.seeker[i] === true;
/** Only seekers shoot paint, and only once the seeking has begun. */
export const maySplat = (s: HideState, i: number): boolean => s.phase === 'seek' && s.seeker[i] === true;

/** Whether place `i` is the only seeker around (`here`: played by someone who isn't away). */
export function loneSeeker(mask: number, i: number, here: (place: number) => boolean): boolean {
  if (!(mask & (1 << i))) return false;
  for (let k = 0; k < 32; k++) if (k !== i && mask & (1 << k) && here(k)) return false;
  return true;
}

/** `by` splatted `victim`: found, and a seeker from now on. False when it doesn't count. */
export function markFound(s: HideState, victim: number, by: number): boolean {
  if (s.seeker[victim] !== false || !maySplat(s, by)) return false;
  s.seeker[victim] = true;
  s.foundAt[victim] = s.sought;
  s.finds[by]++;
  return true;
}

/**
 * Advances the phase clock in `m` by `dt`. 'seek': the seeking begins; 'time': it ran out; 'found': nobody is hidden.
 */
export function stepHide(s: HideState, m: { timeLeft: number; elapsed: number }, dt: number): 'seek' | 'time' | 'found' | null {
  m.elapsed += dt;
  if (s.phase === 'seek' && hiddenLeft(s) === 0) return 'found';
  m.timeLeft = Math.max(0, m.timeLeft - dt);
  if (s.phase === 'seek') s.sought = Math.max(s.sought, s.rules.seekTime - m.timeLeft);
  if (m.timeLeft > 1e-9) return null;
  if (s.phase === 'seek') return 'time';
  s.phase = 'seek';
  m.timeLeft = s.rules.seekTime;
  return 'seek';
}

/** Counts close calls from everyone's feet (seeking only). `inPlay`: not in their "Found!" moment. */
export function stepCloseCalls(s: HideState, people: readonly { x: number; y: number; z: number }[], inPlay: (i: number) => boolean): void {
  if (s.phase !== 'seek') return;
  for (let h = 0; h < s.seeker.length; h++) {
    if (s.seeker[h]) continue;
    let d = Infinity;
    for (let k = 0; k < s.seeker.length; k++) {
      if (!s.seeker[k] || !inPlay(k)) continue;
      d = Math.min(d, Math.hypot(people[k].x - people[h].x, people[k].y - people[h].y, people[k].z - people[h].z));
    }
    if (d <= HIDE.closeIn) s.near[h] = true;
    else if (s.near[h] && d >= HIDE.closeOut) {
      s.near[h] = false;
      s.closeCalls[h]++;
    }
  }
}

/** Someone gives themselves away (too long down in the tunnels): found, by nobody. */
export function giveAway(s: HideState, i: number): boolean {
  if (s.seeker[i] !== false || s.phase !== 'seek') return false;
  s.seeker[i] = true;
  s.foundAt[i] = s.sought;
  return true;
}

/** When (s into the seeking) place `i` makes its first noise, and how long after one at `t` its next (`k`-th) comes: more
 *  often as the time runs down. The same on every device. */
export const firstNoise = (i: number): number => HIDE.noiseFirst + ((i * 7) % HIDE.noiseEvery);
export function noiseGap(i: number, k: number, t: number, seekTime: number): number {
  const h = Math.imul((i + 1) * 73856093, (k + 1) * 19349663) >>> 0;
  const late = Math.min(1, t / seekTime);
  return HIDE.noiseEvery + (HIDE.noiseLate - HIDE.noiseEvery) * late + ((h % 1000) / 999 - 0.5) * 2 * HIDE.noiseJitter;
}
/** From when on (s into the seeking) noises also show the seekers where they came from. */
export const pingsFrom = (seekTime: number): number => seekTime - Math.max(HIDE.pingLast, seekTime * HIDE.pingShare);

const passNoises = (s: HideState, i: number): void => {
  while (s.sought >= s.nextNoise[i]) s.nextNoise[i] += noiseGap(i, ++s.noise[i], s.nextNoise[i], s.rules.seekTime);
};

/**
 * Tells each hidden place's noise when it is due (`ping`: seekers see where it came from too). `isBelow`: whether
 * somebody is down in the map's tunnels, where noises carry through the ground: one every `belowEvery` s, always with
 * a ping. Returns the bits of those who have been down there for `belowTime` s (the match's referee gives them away).
 */
export function stepNoises(s: HideState, isBelow: (place: number) => boolean, emit: (place: number, ping: boolean) => void): number {
  if (s.phase !== 'seek') return 0;
  const dt = s.sought - s.heardTo;
  s.heardTo = s.sought;
  let given = 0;
  for (let i = 0; i < s.seeker.length; i++) {
    let noise = s.sought >= s.nextNoise[i];
    let ping = s.sought >= pingsFrom(s.rules.seekTime);
    // A page that stood still for a while makes up for it with one noise, not all of them.
    if (noise) passNoises(s, i);
    if (s.seeker[i]) continue;
    if (isBelow(i)) {
      const was = s.below[i];
      s.below[i] += dt;
      s.above[i] = 0;
      ping = true;
      if (Math.floor(was / HIDE.belowEvery) !== Math.floor(s.below[i] / HIDE.belowEvery)) noise = true;
      if (s.below[i] >= HIDE.belowTime) given |= 1 << i;
    } else if (s.below[i] > 0) {
      s.above[i] += dt;
      if (s.above[i] >= HIDE.belowGrace) s.below[i] = 0;
    }
    if (noise) emit(i, ping);
  }
  return given;
}

/** The seekers as one bit per place, for the snapshots. */
export const seekerMask = (s: HideState): number => s.seeker.reduce((m, x, i) => (x ? m | (1 << i) : m), 0);

/** Guest: the host's word on the phase, the roles and the clock. Returns whether a role or the phase changed. */
export function mirrorHide(s: HideState, phase: HidePhase, mask: number, timeLeft: number): boolean {
  let changed = s.phase !== phase;
  // While seeking, roles only ever go one way: a snapshot from just before a find must not undo it (a second "found!").
  const oneWay = s.phase === 'seek' && phase === 'seek';
  s.phase = phase;
  if (phase === 'seek') s.sought = Math.max(s.sought, s.rules.seekTime - timeLeft);
  // A page that joins in the middle: the noises made before it came are not its to play.
  if (changed && s.sought > 1) {
    s.heardTo = s.sought;
    for (let i = 0; i < s.noise.length; i++) passNoises(s, i);
  }
  for (let i = 0; i < s.seeker.length; i++) {
    const on = (mask & (1 << i)) !== 0;
    if (s.seeker[i] === on || (oneWay && !on)) continue;
    s.seeker[i] = on;
    changed = true;
  }
  return changed;
}

/** How long place `i` stayed hidden (s; 0 for a starting seeker). */
export const hiddenFor = (s: HideState, i: number): number => (s.starter[i] ? 0 : s.foundAt[i] >= 0 ? s.foundAt[i] : s.sought);

/** Best Hider (hidden the longest), Best Seeker (found the most) and Sneakiest (the most close calls). */
export function hideAwards(s: HideState): Award[] {
  const n = s.seeker.length;
  const hider = bestOf(n, (i) => [s.starter[i] ? 0 : 1, Math.round(hiddenFor(s, i)), s.closeCalls[i]]);
  const seeker = bestOf(n, (i) => [s.finds[i]]);
  const sneaky = bestOf(n, (i) => [s.closeCalls[i], hiddenFor(s, i)]);
  const long = Math.round(hiddenFor(s, hider));
  return [
    { title: 'Best Hider', detail: long === 1 ? 'second hidden' : 'seconds hidden', winner: long > 0 ? hider : -1, value: long },
    { title: 'Best Seeker', detail: 'found', winner: s.finds[seeker] > 0 ? seeker : -1, value: s.finds[seeker] },
    { title: 'Sneakiest', detail: s.closeCalls[sneaky] === 1 ? 'close call' : 'close calls', winner: s.closeCalls[sneaky] > 0 ? sneaky : -1, value: s.closeCalls[sneaky] },
  ];
}
