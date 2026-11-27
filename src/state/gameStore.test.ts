import { describe, expect, it } from 'vitest';
import { PAINT } from '../config/constants';
import { useGameStore } from './gameStore';

describe('game store', () => {
  it('keeps the HUD numbers when the map already loaded is picked again', () => {
    const s = useGameStore.getState();
    s.setTank(12, false);
    s.addBalloonPop();
    s.setMapId(useGameStore.getState().mapId);
    expect(useGameStore.getState().paintShots).toBe(12);
    expect(useGameStore.getState().balloonsPopped).toBe(1);
  });

  it('starts a different map with a full tank and no balloons popped', () => {
    const other = useGameStore.getState().mapId === 'training' ? 'village' : 'training';
    useGameStore.getState().setMapId(other);
    const s = useGameStore.getState();
    expect(s.mapId).toBe(other);
    expect(s.paintShots).toBe(PAINT.tankSize);
    expect(s.balloonsPopped).toBe(0);
  });

  it('takes the paint system values pushed on mount', () => {
    useGameStore.getState().syncPaintHud(7, true, 3);
    expect(useGameStore.getState()).toMatchObject({ paintShots: 7, refilling: true, balloonsPopped: 3 });
  });
});
