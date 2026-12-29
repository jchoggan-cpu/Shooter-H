import { describe, expect, it, vi } from 'vitest';
import { getCharacter, playerHitsToOut } from '../game/characters/characters';
import { CTF, FFA, MATCH } from '../config/constants';
import { freshFlagHud, isMatchMode, MATCH_MODES, matchRunning, modeRules, useGameStore } from './gameStore';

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
    expect(s.paintShots).toBe(getCharacter(s.characterId).tankSize);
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

describe('game store: characters', () => {
  it('picking a character fills that character\'s tank and resets the skill', () => {
    const s = useGameStore.getState();
    s.setSkill({ cooldown: 4, active: true, uses: 2 });
    s.setCharacter('bigBonk');
    let now = useGameStore.getState();
    expect(now.characterId).toBe('bigBonk');
    expect(now.paintShots).toBe(getCharacter('bigBonk').tankSize);
    expect(now.skill).toEqual({ cooldown: 0, active: false, uses: 0 });
    now.setCharacter('pip');
    now = useGameStore.getState();
    expect(now.paintShots).toBe(getCharacter('pip').tankSize);
  });

  it('a match uses the character\'s splats plus the handicap', () => {
    const s = useGameStore.getState();
    s.setHandicap(3);
    s.setCharacter('bigBonk');
    useGameStore.getState().startMatch();
    expect(useGameStore.getState().me.hitsToOut).toBe(playerHitsToOut(getCharacter('bigBonk'), 3));
    useGameStore.getState().setCharacter('pip');
    useGameStore.getState().startMatch();
    expect(useGameStore.getState().me.hitsToOut).toBe(2);
    useGameStore.getState().backToMenu();
    useGameStore.getState().setCharacter('whiskers');
  });

  it('V toggles the third-person camera', () => {
    const before = useGameStore.getState().thirdPerson;
    useGameStore.getState().toggleThirdPerson();
    expect(useGameStore.getState().thirdPerson).toBe(!before);
    useGameStore.getState().toggleThirdPerson();
    expect(useGameStore.getState().thirdPerson).toBe(before);
  });
});

describe('game store: gear (Step 2.6)', () => {
  it('updates the gear card and clears it for a new match or map', () => {
    const s = useGameStore.getState();
    s.setGear({ active: 'main', main: 'bloopPump', mainPaint: 5, mainMax: 8, toast: { n: 1, text: 'Got the Bloop Pump!' } });
    expect(useGameStore.getState().gear).toMatchObject({ active: 'main', main: 'bloopPump', mainPaint: 5, extra: null });
    s.startMatch();
    expect(useGameStore.getState().gear.main).toBeNull();
    s.setGear({ extra: 'splatMine', extraCount: 2 });
    const other = useGameStore.getState().mapId === 'training' ? 'village' : 'training';
    useGameStore.getState().setMapId(other);
    expect(useGameStore.getState().gear.extra).toBeNull();
    useGameStore.getState().backToMenu();
  });
});

describe('game store: match modes', () => {
  it('defaults to Team Splat and remembers a picked mode on the device (read back by a fresh start)', async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) });
    try {
      vi.resetModules();
      const first = (await import('./gameStore')).useGameStore;
      expect(first.getState().matchMode).toBe('splat');
      first.getState().setMatchMode('flag');
      expect(first.getState().matchMode).toBe('flag');
      expect(saved.get('splat-squad:matchMode')).toBe('flag');
      first.getState().setMatchMode('nonsense' as never);
      expect(first.getState().matchMode).toBe('flag');
      expect(saved.get('splat-squad:matchMode')).toBe('flag');
      // The page loads again: the store starts with the saved mode.
      vi.resetModules();
      expect((await import('./gameStore')).useGameStore.getState().matchMode).toBe('flag');
      // Something unknown saved: the default.
      saved.set('splat-squad:matchMode', 'tag');
      vi.resetModules();
      expect((await import('./gameStore')).useGameStore.getState().matchMode).toBe('splat');
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
    useGameStore.getState().setMatchMode('flag');
  });

  it('a home Wi-Fi round takes the round\'s mode, never this device\'s own pick', () => {
    const s = useGameStore.getState();
    s.setMatchMode('splat');
    s.startMatch('flag');
    expect(useGameStore.getState()).toMatchObject({ roundMode: 'flag', clock: CTF.duration });
    s.setMatchMode('flag');
    s.startMatch('splat');
    expect(useGameStore.getState()).toMatchObject({ roundMode: 'splat', clock: MATCH.duration });
    useGameStore.getState().backToMenu();
  });

  it('starts a Capture the Flag round with its own clock and fresh flags, and Team Splat with its own', () => {
    const s = useGameStore.getState();
    s.setMatchMode('flag');
    s.setFlags({ ...freshFlagHud(), carrying: true });
    s.startMatch();
    expect(useGameStore.getState()).toMatchObject({ phase: 'playing', clock: CTF.duration, matchMode: 'flag', roundMode: 'flag' });
    expect(useGameStore.getState().flags).toEqual(freshFlagHud());
    s.setMatchMode('splat');
    s.startMatch();
    expect(useGameStore.getState().clock).toBe(MATCH.duration);
    useGameStore.getState().backToMenu();
  });

  it('gives each mode its score to win, length and name', () => {
    expect(modeRules('splat')).toEqual({ scoreToWin: MATCH.scoreToWin, duration: MATCH.duration, name: 'Team Splat', paintOutsScore: true, perPlace: false });
    expect(modeRules('flag')).toEqual({ scoreToWin: CTF.capturesToWin, duration: CTF.duration, name: 'Capture the Flag', paintOutsScore: false, perPlace: false });
    expect(modeRules('ffa')).toEqual({ scoreToWin: FFA.scoreToWin, duration: FFA.duration, name: 'Free-for-All', paintOutsScore: true, perPlace: true });
    expect(MATCH_MODES).toEqual(['splat', 'flag', 'ffa', 'hide']);
    expect(isMatchMode('flag')).toBe(true);
    expect(isMatchMode('ffa')).toBe(true);
  });

  it('starts a Free-for-All round with its clock, an empty leaderboard, and a player count from FFA.sizes', () => {
    const s = useGameStore.getState();
    expect(s.ffaSize).toBe(FFA.defaultSize);
    s.setFfaSize(8);
    expect(useGameStore.getState().ffaSize).toBe(8);
    s.setFfaSize(5);
    expect(useGameStore.getState().ffaSize).toBe(FFA.defaultSize);
    useGameStore.getState().setBoard([{ index: 0, place: 1, name: 'You', color: FFA.colors[0], points: 2 }], 0);
    useGameStore.getState().startMatch('ffa');
    const t = useGameStore.getState();
    expect(t.roundMode).toBe('ffa');
    expect(t.clock).toBe(FFA.duration);
    expect(t.board).toEqual([]);
    expect(isMatchMode('team')).toBe(false);
  });
});
