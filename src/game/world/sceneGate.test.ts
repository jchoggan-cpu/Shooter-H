import { afterEach, describe, expect, it } from 'vitest';
import { DETAIL, NET } from '../../config/constants';
import { matchRunning, useGameStore } from '../../state/gameStore';
import { MAPS } from './maps';
import { buildBudget, onceReady, sceneReady } from './sceneGate';

const store = useGameStore.getState;
afterEach(() => {
  store().setBuiltMap(null);
  store().setPointerLocked(false);
  store().backToMenu();
});

describe('no round before the map stands', () => {
  it('waits only on maps with detailed props, for that very map', () => {
    for (const m of MAPS) {
      expect(sceneReady({ mapId: m.id, builtMap: null }), m.id).toBe(!m.detail);
      expect(sceneReady({ mapId: m.id, builtMap: m.id })).toBe(true);
    }
    expect(sceneReady({ mapId: 'mall', builtMap: 'park' })).toBe(false);
  });

  it('holds a round on one device until then, and never one elsewhere', () => {
    store().setMapId('mall');
    store().startMatch();
    store().setPointerLocked(true);
    expect(matchRunning()).toBe(false);
    store().setBuiltMap('mall');
    expect(matchRunning()).toBe(true);
    store().setBuiltMap(null);
    store().setMapId('village');
    expect(matchRunning()).toBe(true);
  });

  it('tells the network once, now or later, unless called off', () => {
    let ready = false;
    const subs = new Set<() => void>();
    const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
    const tell = () => [...subs].forEach((f) => f());
    let n = 0;
    onceReady(() => ready, subscribe, () => n++);
    const off = onceReady(() => ready, subscribe, () => (n += 100));
    tell();
    expect(n).toBe(0);
    off();
    ready = true;
    tell();
    tell();
    expect(n).toBe(1);
    expect(subs.size).toBe(0);
    onceReady(() => ready, subscribe, () => n++);
    expect(n).toBe(2);
  });

  it('builds fast while a round waits, gently in play, and gives up before the host does', () => {
    const ms = DETAIL.buildMs;
    expect(buildBudget({ ready: false, round: true, running: false }, ms)).toBe(ms.wait);
    expect(buildBudget({ ready: true, round: true, running: true }, ms)).toBe(ms.play);
    expect(buildBudget({ ready: false, round: false, running: false }, ms)).toBe(ms.menu);
    expect(buildBudget({ ready: true, round: true, running: false }, ms)).toBe(ms.menu);
    expect(DETAIL.readyTimeout).toBeLessThan(NET.loadTimeout);
  });
});
