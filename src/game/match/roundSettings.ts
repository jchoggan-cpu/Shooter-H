import { CTF, FFA, HIDE, MATCH, ROUND_OPTIONS } from '../../config/constants';
import type { MatchMode } from '../../state/gameStore';
import { seekersFor } from './hideTurns';

/**
 * A round's settings (pure): how long it lasts and the score that wins it, picked per game mode by the host (or on the
 * start screen), remembered on the device, and sent to guests with the lobby and the round start. 0 means "no limit" or
 * "no target"; at least one of the two is always on, so every round can end. Hide-and-Seek has no score: `time` is
 * the seeking time and always on, with `hide` seconds to hide first and `seekers` starting seekers.
 */
export interface RoundSettings {
  time: number;
  score: number;
  hide: number;
  seekers: number;
}

export const defaultSettings = (mode: MatchMode): RoundSettings => {
  const more = { hide: HIDE.hideTime, seekers: HIDE.seekers };
  if (mode === 'flag') return { time: CTF.duration, score: CTF.capturesToWin, ...more };
  if (mode === 'ffa') return { time: FFA.duration, score: FFA.scoreToWin, ...more };
  if (mode === 'hide') return { time: HIDE.seekTime, score: 0, ...more };
  return { time: MATCH.duration, score: MATCH.scoreToWin, ...more };
};

/** A whole number in range, 0 when `zero` allows it, else `fallback` (anything that isn't a number too). */
function whole(v: unknown, lo: number, hi: number, fallback: number, zero = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  if (zero && v === 0) return 0;
  return v > 0 ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback;
}

/** Settings from storage or another device, made safe for `mode`: numbers in range, never without any way to end. */
export function cleanSettings(mode: MatchMode, raw: unknown): RoundSettings {
  const d = defaultSettings(mode);
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof RoundSettings, unknown>>;
  const o = ROUND_OPTIONS;
  const hiding = mode === 'hide';
  const out: RoundSettings = {
    time: whole(r.time, o.minTime, o.maxTime, d.time, !hiding),
    score: hiding ? 0 : whole(r.score, 1, o.maxScore, d.score, true),
    hide: whole(r.hide, o.minHide, o.maxHide, d.hide),
    seekers: whole(r.seekers, 1, Math.max(...o.seekers), d.seekers),
  };
  if (!out.time && !out.score) out.time = d.time;
  return out;
}

/** Changes some settings; switching one limit off while the other is off too switches that one back on. */
export function changeSettings(mode: MatchMode, now: RoundSettings, change: Partial<RoundSettings>): RoundSettings {
  const next = { ...now, ...change };
  if (mode !== 'hide' && !next.time && !next.score) {
    const d = defaultSettings(mode);
    if (change.time === 0) next.score = d.score;
    else next.time = d.time;
  }
  return cleanSettings(mode, next);
}

/**
 * The settings as a round of `players` really plays them: at most half of them seek, and online a round never lasts
 * longer than `ROUND_OPTIONS.maxTime` (a game nobody ends must not run on for ever on the server).
 */
export function playedSettings(mode: MatchMode, s: RoundSettings, players: number, online = false): RoundSettings {
  return { ...s, time: online && !s.time ? ROUND_OPTIONS.maxTime : s.time, seekers: mode === 'hide' ? seekersFor(s.seekers, players) : s.seekers };
}

/** The match rules' numbers: "no limit" and "no target" are Infinity there. */
export const settingsLimits = (s: RoundSettings) => ({ duration: s.time || Infinity, scoreToWin: s.score || Infinity });

export const scoreOptions = (mode: MatchMode): readonly number[] => (mode === 'flag' ? ROUND_OPTIONS.captures : ROUND_OPTIONS.paintOuts);
const things = (mode: MatchMode, n: number) => (mode === 'flag' ? (n === 1 ? 'capture' : 'captures') : n === 1 ? 'paint-out' : 'paint-outs');

/** "3 min", "90 s", "No limit". */
export const timeName = (s: number): string => (!s ? 'No limit' : s % 60 ? `${s} s` : `${s / 60} min`);

/** The small line under the HUD clock: "first to 25", or "most wins" with no target. */
export const targetLine = (s: RoundSettings): string => (s.score ? `first to ${s.score}` : 'most wins');

/** The settings in one line (guests' lobby, get-ready card): "First to 25 paint-outs · 5 min". */
export function settingsLine(mode: MatchMode, s: RoundSettings): string {
  if (mode === 'hide') return `${timeName(s.hide)} to hide · ${timeName(s.time)} to seek · ${s.seekers} ${s.seekers === 1 ? 'seeker' : 'seekers'}`;
  if (!s.score) return `Most ${things(mode, 2)} after ${timeName(s.time)} wins`;
  return `First to ${s.score} ${things(mode, s.score)} wins · ${s.time ? timeName(s.time) : 'no time limit'}`;
}

/** Why a round ended, on the results screen. */
export const reachedLine = (mode: MatchMode, s: RoundSettings): string => `First to ${s.score} ${things(mode, s.score)}!`;
