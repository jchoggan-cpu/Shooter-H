import { playedSettings } from './roundSettings';
import { describe, expect, it } from 'vitest';
import { CTF, FFA, MATCH, ROUND_OPTIONS } from '../../config/constants';
import { MATCH_MODES, modeRules } from '../../state/gameStore';
import { captureScored, createMatch, formatClock, recordPaintOut, tickMatch } from './matchState';
import { changeSettings, cleanSettings, defaultSettings, settingsLimits, settingsLine, targetLine } from './roundSettings';
import { buildRoster } from './teams';

describe('round settings', () => {
  it("default to today's numbers in every mode", () => {
    expect(defaultSettings('splat')).toMatchObject({ time: MATCH.duration, score: MATCH.scoreToWin });
    expect(defaultSettings('flag')).toMatchObject({ time: CTF.duration, score: CTF.capturesToWin });
    expect(defaultSettings('ffa')).toMatchObject({ time: FFA.duration, score: FFA.scoreToWin });
    expect(modeRules('splat')).toMatchObject({ scoreToWin: 25, duration: 300 });
    for (const m of MATCH_MODES) expect(cleanSettings(m, defaultSettings(m))).toEqual(defaultSettings(m));
  });

  it('are made safe: garbage falls back, numbers stay in range', () => {
    for (const raw of [null, undefined, 7, 'x', [], { time: '9', score: NaN }, { time: -4, score: -1 }, { time: Infinity }]) expect(cleanSettings('splat', raw)).toEqual(defaultSettings('splat'));
    expect(cleanSettings('ffa', { time: 1e9, score: 1e9, hide: 1e9, seekers: 99 })).toEqual({ time: ROUND_OPTIONS.maxTime, score: ROUND_OPTIONS.maxScore, hide: ROUND_OPTIONS.maxHide, seekers: 3 });
    expect(cleanSettings('flag', { time: 1, score: 2.4 })).toMatchObject({ time: ROUND_OPTIONS.minTime, score: 2 });
  });

  it('never leave a round without an end', () => {
    expect(cleanSettings('splat', { time: 0, score: 0 }).time).toBe(300);
    // Hide-and-Seek always has its time.
    expect(cleanSettings('hide', { time: 0, score: 5 })).toMatchObject({ time: 180, score: 0 });
    const noTime = changeSettings('flag', defaultSettings('flag'), { time: 0 });
    expect(noTime).toMatchObject({ time: 0, score: 3 });
    expect(changeSettings('flag', noTime, { score: 0 })).toMatchObject({ time: 300, score: 0 });
    const noTarget = changeSettings('ffa', defaultSettings('ffa'), { score: 0 });
    expect(changeSettings('ffa', noTarget, { time: 0 })).toMatchObject({ time: 0, score: 10 });
  });

  it('every offered value survives the check', () => {
    for (const time of ROUND_OPTIONS.times) expect(cleanSettings('splat', { time, score: 5 }).time).toBe(time);
    for (const score of ROUND_OPTIONS.paintOuts) expect(cleanSettings('splat', { time: 300, score }).score).toBe(score);
    for (const hide of ROUND_OPTIONS.hideTimes) expect(cleanSettings('hide', { hide }).hide).toBe(hide);
  });

  it('decide when a round ends', () => {
    const roster = buildRoster(2, { level: 'rookie', playerHits: 3, botHits: 3 });
    const rules = { ...settingsLimits({ ...defaultSettings('splat'), time: 0, score: 2 }), feedSize: 5 };
    const m = createMatch(4, rules);
    for (let i = 0; i < 5000; i++) expect(tickMatch(m, 1)).toBe(false);
    expect(m.timeLeft).toBe(Infinity);
    expect(formatClock(m.timeLeft)).toBe('∞');
    expect(recordPaintOut(m, 0, 2, roster, rules)).toBe(false);
    expect(recordPaintOut(m, 0, 2, roster, rules)).toBe(true);

    const timed = { ...settingsLimits({ ...defaultSettings('splat'), time: 120, score: 0 }), feedSize: 5 };
    const t = createMatch(4, timed);
    for (let i = 0; i < 60; i++) expect(recordPaintOut(t, 0, 2, roster, timed)).toBe(false);
    t.scores.pink = 99;
    expect(captureScored(t, 'pink', timed)).toBe(false);
    expect(tickMatch(t, 121)).toBe(true);
    expect(t).toMatchObject({ winner: 'pink', endReason: 'time' });
  });

  it('say it in friendly words', () => {
    expect(settingsLine('splat', defaultSettings('splat'))).toBe('First to 25 paint-outs wins · 5 min');
    expect(settingsLine('flag', { ...defaultSettings('flag'), score: 1, time: 0 })).toBe('First to 1 capture wins · no time limit');
    expect(settingsLine('ffa', { ...defaultSettings('ffa'), score: 0, time: 120 })).toBe('Most paint-outs after 2 min wins');
    expect(settingsLine('hide', defaultSettings('hide'))).toBe('30 s to hide · 3 min to seek · 1 seeker');
    expect(targetLine({ ...defaultSettings('ffa'), score: 0 })).toBe('most wins');
  });
});

describe('the settings as they are played', () => {
  it('online there is always an end; at home "No limit" stays', () => {
    const s = cleanSettings('splat', { time: 0, score: 25 });
    expect(playedSettings('splat', s, 8, true)).toMatchObject({ time: 1800, score: 25 });
    expect(playedSettings('splat', s, 8)).toMatchObject({ time: 0 });
    expect(playedSettings('flag', cleanSettings('flag', { time: 300 }), 8, true).time).toBe(300);
  });
  it('at most half the players seek', () => {
    const s = cleanSettings('hide', { seekers: 3 });
    expect([2, 4, 6, 8].map((n) => playedSettings('hide', s, n).seekers)).toEqual([1, 2, 3, 3]);
  });
});
