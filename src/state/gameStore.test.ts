import { describe, expect, it } from 'vitest';
import { PAINT } from '../config/constants';
import { matchRunning, useGameStore } from './gameStore';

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

describe('game store: Team Splat', () => {
  it('starts in Team Splat with 4 vs 4, Rookie bots and 3 splats to paint you out', () => {
    const s = useGameStore.getState();
    expect(s.mode).toBe('team');
    expect(s.teamSize).toBe(4);
    expect(s.botLevel).toBe('rookie');
    expect(s.handicap).toBe(3);
  });

  it('only takes offered team sizes and handicaps', () => {
    const s = useGameStore.getState();
    s.setTeamSize(7);
    expect(useGameStore.getState().teamSize).toBe(4);
    s.setTeamSize(2);
    expect(useGameStore.getState().teamSize).toBe(2);
    s.setHandicap(9);
    expect(useGameStore.getState().handicap).toBe(3);
    s.setHandicap(4);
    expect(useGameStore.getState().handicap).toBe(4);
  });

  it('starts every match fresh, ends it, and goes back to the menu', () => {
    const s = useGameStore.getState();
    s.setScores({ pink: 4, teal: 9 });
    s.setMe({ splats: 2, paintOuts: 5 });
    const id = useGameStore.getState().matchId;
    s.startMatch();
    let now = useGameStore.getState();
    expect(now.phase).toBe('playing');
    expect(now.matchId).toBe(id + 1);
    expect(now.scores).toEqual({ pink: 0, teal: 0 });
    expect(now.me).toMatchObject({ splats: 0, paintOuts: 0, out: null, hitsToOut: 4 });
    expect(matchRunning({ ...now, pointerLocked: false })).toBe(false);
    expect(matchRunning({ ...now, pointerLocked: true })).toBe(true);
    now.endMatch({ winner: 'tie', endReason: 'time', scores: { pink: 1, teal: 1 }, awards: [], mine: { paintOuts: 0, timesOut: 0, splatsPlaced: 0 } });
    now = useGameStore.getState();
    expect(now.phase).toBe('over');
    expect(matchRunning({ ...now, pointerLocked: true })).toBe(false);
    now.backToMenu();
    expect(useGameStore.getState()).toMatchObject({ phase: 'setup', result: null });
  });

  it('a new match has not begun until the mouse is captured (so the overlay says get ready, not paused)', () => {
    const s = useGameStore.getState();
    s.setPointerLocked(false);
    s.startMatch();
    expect(useGameStore.getState().matchLocked).toBe(false);
    useGameStore.getState().setPointerLocked(true);
    expect(useGameStore.getState().matchLocked).toBe(true);
    useGameStore.getState().setPointerLocked(false);
    expect(useGameStore.getState().matchLocked).toBe(true);
    useGameStore.getState().startMatch();
    expect(useGameStore.getState().matchLocked).toBe(false);
  });

  it('switching to Practice leaves any match', () => {
    useGameStore.getState().startMatch();
    useGameStore.getState().setMode('practice');
    expect(useGameStore.getState()).toMatchObject({ mode: 'practice', phase: 'setup' });
    expect(matchRunning({ ...useGameStore.getState(), pointerLocked: true })).toBe(false);
    useGameStore.getState().setMode('team');
  });
});
