import { create } from 'zustand';
import { MATCH, PAINT, type BotLevelId } from '../config/constants';
import type { MatchWinner } from '../game/match/matchState';
import type { TeamId } from '../game/world/mapTypes';
import { DEFAULT_MAP_ID, getMap } from '../game/world/maps';

/** `?map=<id>` in the URL picks the starting map (handy for sharing and screenshots). */
const initialMapId = getMap(new URLSearchParams(globalThis.location?.search ?? '').get('map') ?? DEFAULT_MAP_ID).id;

export type GameMode = 'team' | 'practice';
/** Team Splat flow: the start screen, a match in progress (paused whenever the mouse is free), the results screen. */
export type MatchPhase = 'setup' | 'playing' | 'over';

/** One line of the splat feed, ready to show. */
export interface FeedLine {
  id: number;
  by: string;
  byTeam: TeamId;
  victim: string;
  victimTeam: TeamId;
}

export interface AwardLine {
  title: string;
  detail: string;
  /** Null when nobody has earned it yet. */
  name: string | null;
  team: TeamId | null;
  value: number;
}

export interface MatchResult {
  winner: MatchWinner;
  endReason: 'score' | 'time';
  scores: Record<TeamId, number>;
  awards: AwardLine[];
  /** The player's own numbers. */
  mine: { paintOuts: number; timesOut: number; splatsPlaced: number };
}

/** The player's own Team Splat status, as the HUD shows it. */
export interface MyStatus {
  /** Splats taken since the last respawn, and how many paint you out. */
  splats: number;
  hitsToOut: number;
  /** Painted out: by whom, and whole seconds until back in (null while in play). */
  out: { by: string; byTeam: TeamId; respawnIn: number } | null;
  shielded: boolean;
  paintOuts: number;
}

/**
 * Single source of truth for game state that the DOM overlay and the 3D scene both read.
 * Only what the HUD and menus show lives here (start-screen options, paint left, scores, the timer to the second,
 * the splat feed); per-frame state (paintballs, bots, splats) lives in refs. The game loop writes here only when a
 * shown value changes, never every frame.
 */
export interface GameState {
  pointerLocked: boolean;
  /** Set when the browser refused to capture the mouse, so the overlay can explain why. */
  lockRefused: boolean;
  mapId: string;

  // Start-screen options.
  mode: GameMode;
  teamSize: number;
  botLevel: BotLevelId;
  /** Splats that paint the player out (2 = Dad mode, 4 = Kid mode). */
  handicap: number;

  // Team Splat match.
  phase: MatchPhase;
  /** Whether the mouse has been captured since this match started: until then the round has not begun, so the
   *  overlay says "Get ready" instead of "Paused". */
  matchLocked: boolean;
  /** Bumped by every new match, so the scene builds a fresh one. */
  matchId: number;
  scores: Record<TeamId, number>;
  /** Whole seconds left on the match clock. */
  clock: number;
  feed: FeedLine[];
  me: MyStatus;
  /** Bumped each time the player is splatted, with the hit's direction relative to the view (radians, 0 = ahead,
   *  positive = to the right) and the paint colour, for the screen-edge splotch. */
  splatFlash: { n: number; angle: number; color: string };
  result: MatchResult | null;

  /** Paint shots left in the tank, and whether it is refilling. */
  paintShots: number;
  refilling: boolean;
  balloonsPopped: number;
  /** Counts hits on targets and enemies; the crosshair flashes a hit marker each time it changes. */
  hitCount: number;

  setPointerLocked: (locked: boolean) => void;
  setLockRefused: (refused: boolean) => void;
  setMapId: (id: string) => void;
  setMode: (mode: GameMode) => void;
  setTeamSize: (n: number) => void;
  setBotLevel: (level: BotLevelId) => void;
  setHandicap: (n: number) => void;
  /** Starts a fresh Team Splat match with the chosen options. */
  startMatch: () => void;
  endMatch: (result: MatchResult) => void;
  backToMenu: () => void;
  setScores: (scores: Record<TeamId, number>) => void;
  setClock: (clock: number) => void;
  setFeed: (feed: FeedLine[]) => void;
  setMe: (me: Partial<MyStatus>) => void;
  flashSplat: (angle: number, color: string) => void;
  setTank: (paintShots: number, refilling: boolean) => void;
  /** The paint system's own values, pushed when it mounts. */
  syncPaintHud: (paintShots: number, refilling: boolean, balloonsPopped: number) => void;
  addBalloonPop: () => void;
  addHit: () => void;
}

const freshMe = (handicap: number): MyStatus => ({ splats: 0, hitsToOut: handicap, out: null, shielded: false, paintOuts: 0 });

const pick = <T>(options: readonly T[], value: T, fallback: T) => (options.includes(value) ? value : fallback);

export const useGameStore = create<GameState>()((set) => ({
  pointerLocked: false,
  lockRefused: false,
  mapId: initialMapId,
  mode: 'team',
  teamSize: MATCH.defaultTeamSize,
  botLevel: 'rookie',
  handicap: MATCH.defaultHandicap,
  phase: 'setup',
  matchLocked: false,
  matchId: 0,
  scores: { pink: 0, teal: 0 },
  clock: MATCH.duration,
  feed: [],
  me: freshMe(MATCH.defaultHandicap),
  splatFlash: { n: 0, angle: 0, color: PAINT.color },
  result: null,
  paintShots: PAINT.tankSize,
  refilling: false,
  balloonsPopped: 0,
  hitCount: 0,
  setPointerLocked: (pointerLocked) => set(pointerLocked ? { pointerLocked, lockRefused: false, matchLocked: true } : { pointerLocked }),
  setLockRefused: (lockRefused) => set({ lockRefused }),
  // A new map starts with a full tank and a fresh balloon count; picking the map already loaded changes nothing
  // (the game keeps running, so the HUD must keep its numbers too).
  setMapId: (id) =>
    set((s) => {
      const mapId = getMap(id).id;
      return mapId === s.mapId ? s : { mapId, paintShots: PAINT.tankSize, refilling: false, balloonsPopped: 0 };
    }),
  setMode: (mode) => set((s) => (mode === s.mode ? s : { mode, phase: 'setup', result: null })),
  setTeamSize: (n) => set({ teamSize: pick(MATCH.teamSizes, n, MATCH.defaultTeamSize) }),
  setBotLevel: (botLevel) => set({ botLevel }),
  setHandicap: (n) => set({ handicap: pick(MATCH.handicaps, n, MATCH.defaultHandicap) }),
  startMatch: () =>
    set((s) => ({
      mode: 'team',
      phase: 'playing',
      matchLocked: s.pointerLocked,
      matchId: s.matchId + 1,
      scores: { pink: 0, teal: 0 },
      clock: MATCH.duration,
      feed: [],
      me: freshMe(s.handicap),
      result: null,
      paintShots: PAINT.tankSize,
      refilling: false,
    })),
  endMatch: (result) => set({ phase: 'over', result }),
  backToMenu: () => set({ phase: 'setup', result: null }),
  setScores: (scores) => set({ scores }),
  setClock: (clock) => set({ clock }),
  setFeed: (feed) => set({ feed }),
  setMe: (me) => set((s) => ({ me: { ...s.me, ...me } })),
  flashSplat: (angle, color) => set((s) => ({ splatFlash: { n: s.splatFlash.n + 1, angle, color } })),
  syncPaintHud: (paintShots, refilling, balloonsPopped) => set({ paintShots, refilling, balloonsPopped }),
  setTank: (paintShots, refilling) => set({ paintShots, refilling }),
  addBalloonPop: () => set((s) => ({ balloonsPopped: s.balloonsPopped + 1 })),
  addHit: () => set((s) => ({ hitCount: s.hitCount + 1 })),
}));

/** Whether a Team Splat match should be running right now: playing, and the mouse is captured (Esc pauses it). */
export function matchRunning(s: Pick<GameState, 'mode' | 'phase' | 'pointerLocked'> = useGameStore.getState()): boolean {
  return s.mode === 'team' && s.phase === 'playing' && s.pointerLocked;
}
