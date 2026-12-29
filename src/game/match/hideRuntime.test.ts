import { Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { HIDE } from '../../config/constants';
import { useGameStore } from '../../state/gameStore';
import { getMap } from '../world/maps';
import { seekerMask } from './hideState';
import { MatchRuntime } from './matchRuntime';
import { cleanSettings } from './roundSettings';

/** MatchRuntime in Hide-and-Seek without a scene: roles, sides and colours as everything else asks for them. */
const settings = cleanSettings('hide', { hide: 10, time: 60, seekers: 1 });
const make = (over: Partial<ConstructorParameters<typeof MatchRuntime>[1]> = {}) => new MatchRuntime(getMap('training'), { teamSize: 2, ffaSize: 4, level: 'buddy', playerHits: 3, mode: 'hide', settings, seekers: [1], ...over }, () => 0.3);
const run = (m: MatchRuntime, s: number) => {
  for (let t = 0; t < s - 1e-6; t += 0.1) m.step(0.1);
};
const hit = (m: MatchRuntime, victim: number, by: number) => m.splat(victim, by, new Vector3(), 1, 0);
const clearShields = (m: MatchRuntime) => m.participants.forEach((p) => (p.state.shield = 0));

describe('a Hide-and-Seek round', () => {
  beforeEach(() => {
    const s = useGameStore.getState();
    s.startMatch('hide', settings);
    s.setPointerLocked(true);
  });

  it('starts with the clock on hiding, the seeker held away from the hiders', () => {
    expect(useGameStore.getState().clock).toBe(10);
    const m = make();
    expect(m.match.timeLeft).toBe(10);
    expect([m.held(0), m.held(1), m.mayFire(1)]).toEqual([false, true, false]);
    const at = m.participants.map((p) => p.feet);
    for (const i of [0, 2, 3]) expect(at[i].distanceTo(at[1])).toBeGreaterThan(8);
    expect(new Set(at.map((f) => `${f.x},${f.z}`)).size).toBe(4);
    clearShields(m);
    expect(hit(m, 0, 1)).toBe('ignored');
  });

  it('the hiding countdown waits until the map\'s detailed props stand (sceneGate.ts)', () => {
    const s = useGameStore.getState();
    const before = s.mapId;
    s.setMapId('mall');
    s.setBuiltMap(null);
    s.startMatch('hide', settings);
    s.setPointerLocked(true);
    const m = make();
    expect(m.running).toBe(false);
    s.setBuiltMap('mall');
    expect(m.running).toBe(true);
    s.setBuiltMap(null);
    s.setMapId(before);
  });

  it('finding someone moves them to the seekers for every question, and they play on nearby', () => {
    const m = make();
    run(m, 10);
    clearShields(m);
    expect([m.held(1), m.mayFire(1), m.mayFire(0)]).toEqual([false, true, false]);
    expect([m.rivals(1, 0), m.rivals(0, 2), m.showsTag(0), m.showsTag(1)]).toEqual([true, false, false, true]);
    expect(hit(m, 1, 0)).toBe('ignored');
    m.participants[0].feet.set(3.4, 0, 2.6);
    let back: number[] | null = null;
    m.participants[0].respawnAt = (sp) => (back = [...sp.position]);
    expect(hit(m, 0, 1)).toBe('out');
    expect([m.rivals(1, 0), m.rivals(0, 2), m.showsTag(0), m.roster[0].team]).toEqual([false, true, true, 'pink']);
    expect(m.sides[0]).toBe(m.sides[1]);
    expect(m.paintColor(0)).toBe(m.paintColor(1));
    expect(useGameStore.getState().hide).toMatchObject({ role: 'seeker', hidden: 2, seekers: 2 });
    expect(useGameStore.getState().feed.at(-1)).toMatchObject({ victim: 'You' });
    run(m, HIDE.foundTime + 0.1);
    expect(Math.hypot(back![0] - 3.4, back![2] - 2.6)).toBeLessThan(3);
    expect(m.match.over).toBe(false);
  });

  it('ends with the seekers winning when all are found, the hiders when the time is up', () => {
    const m = make();
    run(m, 10);
    clearShields(m);
    for (const i of [0, 2, 3]) hit(m, i, 1);
    m.step(0.1);
    expect(m.match).toMatchObject({ over: true, winner: 'pink', endReason: 'score' });
    expect(useGameStore.getState().result).toMatchObject({ mode: 'hide', winner: 'pink', stillHidden: [], hideMine: { finds: 0 } });

    useGameStore.getState().startMatch('hide', settings);
    const n = make();
    run(n, 71);
    expect(n.match).toMatchObject({ over: true, winner: 'teal', endReason: 'time' });
    const r = useGameStore.getState().result!;
    expect(r.stillHidden).toHaveLength(3);
    expect(r.stillHidden).toContain('You');
    expect(r.hideMine!.hiddenFor).toBe(60);
  });

  it('a guest follows from the snapshots alone, coming in late too', () => {
    const host = make();
    const guest = make({ authority: false, me: 2, roster: host.roster.map((e) => ({ ...e })) });
    run(host, 10);
    clearShields(host);
    hit(host, 2, 1);
    run(host, 15);
    guest.match.timeLeft = host.match.timeLeft;
    guest.mirrorHide(host.hide!.phase, seekerMask(host.hide!));
    expect(guest.sides).toEqual(host.sides);
    expect(guest.match.scores).toEqual(host.match.scores);
    expect([guest.mayFire(2), guest.held(1)]).toEqual([true, false]);
    expect(useGameStore.getState().hide).toMatchObject({ role: 'seeker', phase: 'seek' });
  });

  it('another device\'s seeker starts seeking exactly where they waited, with a new spawn epoch', () => {
    const host = make({ me: 0, roster: make().roster.map((e) => ({ ...e, isPlayer: e.index < 3 })) });
    const told: { index: number; at: number[] }[] = [];
    host.netHooks = { hit() {}, score() {}, finished() {}, skill() {}, respawned: (index, sp) => told.push({ index, at: [...sp.position] }) } as MatchRuntime['netHooks'];
    const start = host.participants[1].feet.toArray();
    const epoch = host.participants[1].epoch;
    run(host, 9.5);
    expect([host.held(1), told]).toEqual([true, []]);
    run(host, 0.6);
    expect(told).toEqual([{ index: 1, at: start }]);
    expect(host.participants[1].epoch).toBe(epoch + 1);
  });

  it('the host can end it early: whoever is still hidden wins', () => {
    const m = make();
    run(m, 12);
    m.endNow();
    m.endNow();
    expect(m.match).toMatchObject({ over: true, winner: 'teal', endReason: 'host' });
    expect(useGameStore.getState()).toMatchObject({ phase: 'over', result: { endReason: 'host' } });
    const guest = make({ authority: false });
    guest.endNow();
    expect(guest.match.over).toBe(false);
  });

  it('keeps other modes out of it', () => {
    const m = make({ mode: 'splat', settings: cleanSettings('splat', { time: 120, score: 5 }) });
    expect([m.hide, m.held(0), m.mayFire(0), m.showsTag(3), m.match.timeLeft, m.rules.scoreToWin]).toEqual([null, false, true, true, 120, 5]);
  });
});
