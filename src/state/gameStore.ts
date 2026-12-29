import { create } from 'zustand';
import { FFA, HIDE, MATCH, PAINT, type BotLevelId, type QualityTier } from '../config/constants';
import { DEFAULT_CHARACTER, getCharacter, isCharacterId, playerHitsToOut, type CharacterId } from '../game/characters/characters';
import type { MatchWinner } from '../game/match/matchState';
import { changeSettings, cleanSettings, defaultSettings, playedSettings, settingsLimits, type RoundSettings } from '../game/match/roundSettings';
import { cleanMiniMap, defaultMiniMap, type MiniMapOptions } from '../game/minimap/miniMapOptions';
import { freshTurns, pickSeekers } from '../game/match/hideTurns';
import type { TeamId } from '../game/world/mapTypes';
import { DEFAULT_MAP_ID, getMap } from '../game/world/maps';
import { onceReady, sceneReady } from '../game/world/sceneGate';
import { pickQuality } from '../input/quality';
import { loadSoundLevel, saveSoundLevel, type SoundLevel } from '../game/audio/mixing';
import { loadAutoSplat, loadControls, saveAutoSplat, saveControls, urlControls, type ControlsMode } from '../input/controlsMode';
import { detectTouchMode, loadTouchPref, readDeviceHints, saveTouchPref, urlTouchPref, type TouchPref } from '../input/touchMode';

/** `?map=<id>` in the URL picks the starting map (handy for sharing and screenshots). */
const urlParams = new URLSearchParams(globalThis.location?.search ?? '');
const initialMapId = getMap(urlParams.get('map') ?? DEFAULT_MAP_ID).id;
/** Step 3a touch controls: `?touch` / `?touch=0` for this visit, else the start screen's choice saved on the device. */
const urlTouch = urlTouchPref(globalThis.location?.search ?? '');
const initialTouchPref: TouchPref = urlTouch ?? loadTouchPref();
const initialTouch = detectTouchMode(initialTouchPref, readDeviceHints());
/** Step 3c: `?controls=tilt|thumbs|classic` for this visit, else the Controls choice saved on the device. */
const urlControlsMode = urlControls(globalThis.location?.search ?? '');
/** Step 3a: `?quality=` / `?lowfx`, else the device (touch: the phone tier, adapting; computers: high). */
const initialQuality = pickQuality(globalThis.location?.search ?? '', { touch: initialTouch });
/** `?character=<id>` picks the starting character (screenshots); otherwise the last one picked on this device. */
function initialCharacter(): CharacterId {
  const fromUrl = urlParams.get('character');
  if (fromUrl && isCharacterId(fromUrl)) return fromUrl;
  try {
    const saved = globalThis.localStorage?.getItem('splat-squad:character');
    if (saved && isCharacterId(saved)) return saved;
  } catch {
    // Storage blocked (private mode): fall back to the default.
  }
  return DEFAULT_CHARACTER;
}

/** Step 3b: the remembered player name for home Wi-Fi games (localStorage, read in try/catch). */
function initialName(): string {
  try {
    return globalThis.localStorage?.getItem('splat-squad:name') ?? '';
  } catch {
    return '';
  }
}

export type GameMode = 'team' | 'practice';
/**
 * The rules a round is played by: `'splat'` Team Splat (paint-outs score for the team, the default), `'flag'` Capture
 * the Flag (captures score), `'ffa'` Free-for-All (no teams: each paint-out scores for the shooter) or `'hide'`
 * Hide-and-Seek (seekers against hiders; whoever is found becomes a seeker). Picked on the start screen and remembered
 * on the device; more modes can be added here.
 */
export type MatchMode = 'splat' | 'flag' | 'ffa' | 'hide';
export const MATCH_MODES: readonly MatchMode[] = ['splat', 'flag', 'ffa', 'hide'];
export const isMatchMode = (v: unknown): v is MatchMode => MATCH_MODES.includes(v as MatchMode);
/**
 * A mode's rules: the score to win and the round length (its defaults, or with the round's settings; Infinity: no
 * target, no limit), its name, whether a paint-out scores (`paintOutsScore`) and whether points go to each place instead
 * of a team (`perPlace`). MatchRuntime copies these into its match rules, so a new mode is one more entry here (plus its
 * own rules file).
 */
export interface ModeRules {
  scoreToWin: number;
  duration: number;
  name: string;
  paintOutsScore: boolean;
  perPlace: boolean;
}
const MODE_RULES: Record<MatchMode, Pick<ModeRules, 'name' | 'paintOutsScore' | 'perPlace'>> = {
  splat: { name: 'Team Splat', paintOutsScore: true, perPlace: false },
  flag: { name: 'Capture the Flag', paintOutsScore: false, perPlace: false },
  ffa: { name: 'Free-for-All', paintOutsScore: true, perPlace: true },
  hide: { name: 'Hide-and-Seek', paintOutsScore: false, perPlace: false },
};
export function modeRules(mode: MatchMode, settings?: RoundSettings): ModeRules {
  const m = MODE_RULES[mode] ? mode : 'splat';
  return { ...MODE_RULES[m], ...settingsLimits(settings ?? defaultSettings(m)) };
}

const SETTINGS_KEY = 'splat-squad:roundSettings';
/** Each mode's length and target, as last picked on this device. */
function initialSettings(): Record<MatchMode, RoundSettings> {
  let saved: Partial<Record<MatchMode, unknown>> = {};
  try {
    saved = (JSON.parse(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? '{}') as typeof saved | null) ?? {};
  } catch {
    // Storage blocked or garbled: the defaults.
  }
  return { splat: cleanSettings('splat', saved.splat), flag: cleanSettings('flag', saved.flag), ffa: cleanSettings('ffa', saved.ffa), hide: cleanSettings('hide', saved.hide) };
}

const MINI_MAP_KEY = 'splat-squad:miniMap';
/** The mini-map choice, as last picked on this device. */
function initialMiniMap(): MiniMapOptions {
  try {
    return cleanMiniMap(JSON.parse(globalThis.localStorage?.getItem(MINI_MAP_KEY) ?? 'null'));
  } catch {
    // Storage blocked or garbled: the default.
    return defaultMiniMap();
  }
}

/** Hide-and-Seek on one device: whose turn it is to seek, for as long as the page is open. */
const soloTurns = freshTurns();

/** The match mode saved on this device (`splat-squad:matchMode`), or `?matchMode=` for one visit. */
function initialMatchMode(): MatchMode {
  const fromUrl = urlParams.get('matchMode');
  if (isMatchMode(fromUrl)) return fromUrl;
  try {
    const saved = globalThis.localStorage?.getItem('splat-squad:matchMode');
    if (isMatchMode(saved)) return saved;
  } catch {
    // Storage blocked: the default.
  }
  return 'splat';
}
/**
 * Step 3b home Wi-Fi game state the game loop needs (the lobby and connection live in net/netStore.ts): this device's
 * role ('solo' = one device), whether the round has begun (after the synced countdown), who paused it (anyone may),
 * and the countdown's seconds left (null when none).
 */
export interface NetState {
  role: 'solo' | 'host' | 'guest';
  started: boolean;
  pausedBy: string | null;
  countdown: number | null;
  /** The host's game window is hidden (its browser stopped running the game): "Waiting for the host's screen". */
  hostAway: boolean;
}
/** Team Splat flow: the start screen, a match in progress (paused whenever the mouse is free), the results screen. */
export type MatchPhase = 'setup' | 'playing' | 'over';

/** One line of the splat feed, ready to show. */
export interface FeedLine {
  id: number;
  /** Who did it ('' for a flag that went home by itself). */
  by: string;
  byTeam: TeamId;
  /** Painted out ('' on flag lines). */
  victim: string;
  victimTeam: TeamId;
  /** Capture the Flag lines: what happened to the `flag` team's flag (absent: a paint-out). */
  kind?: 'grab' | 'capture' | 'return' | 'home';
  flag?: TeamId;
  /** Each name's paint colour (their team's, or in Free-for-All their own). */
  byColor: string;
  victimColor: string;
}

export interface AwardLine {
  title: string;
  detail: string;
  /** Null when nobody has earned it yet. */
  name: string | null;
  team: TeamId | null;
  /** The winner's paint colour (null when nobody has earned it). */
  color: string | null;
  value: number;
}

/** Free-for-All: one place in the ranking (best first; equal points share a place number). */
export interface RankLine {
  /** 1 for first place; places sharing points share the number. */
  place: number;
  index: number;
  name: string;
  color: string;
  points: number;
  paintOuts: number;
  timesOut: number;
}

/** Free-for-All HUD: one leaderboard row (written when the scores change). */
export interface BoardRow {
  index: number;
  place: number;
  name: string;
  color: string;
  points: number;
}

export interface MatchResult {
  winner: MatchWinner;
  endReason: 'score' | 'time' | 'host';
  scores: Record<TeamId, number>;
  awards: AwardLine[];
  /** The player's own numbers. */
  mine: { paintOuts: number; timesOut: number; splatsPlaced: number };
  /** The mode the round was played in (absent: Team Splat), and in Capture the Flag the player's flag numbers. */
  mode?: MatchMode;
  flagMine?: { grabs: number; captures: number; returns: number };
  /** Free-for-All: everyone ranked (best first), and this device's place index in it (-1: only watching). */
  ranking?: RankLine[];
  myIndex?: number;
  /** Hide-and-Seek: who was still hidden at the end, and this player's own round. */
  stillHidden?: string[];
  hideMine?: HideMine;
}

/** Hide-and-Seek, one player's round: how many they found, how long they stayed hidden (s; -1: started as a seeker). */
export interface HideMine {
  finds: number;
  hiddenFor: number;
}

/** The Hide-and-Seek HUD (null in other modes): the phase, this player's part, and how many are still hidden. */
export interface HideHud {
  phase: 'hide' | 'seek';
  /** 'watcher': a host that only runs the game. */
  role: 'hider' | 'seeker' | 'watcher';
  hidden: number;
  seekers: number;
  /** Bumped when anyone's role changes, so names and colours are drawn again; and who seeks, one bit per place. */
  serial: number;
  mask: number;
  /** This hider has been down in the tunnels so long that they had better come up (hideState.ts). */
  heard: boolean;
}

/** One flag as the Capture the Flag HUD shows it: at home, carried (by whom), or dropped (whole seconds left). */
export interface FlagChip {
  status: 'home' | 'carried' | 'dropped';
  by: string | null;
  returnIn: number;
}

/** The Capture the Flag HUD: both flags, whether the player carries one, and whether their own flag is away. */
export interface FlagHud {
  pink: FlagChip;
  teal: FlagChip;
  /** This device's player's team. */
  team: TeamId;
  carrying: boolean;
  ownHome: boolean;
}

export const freshFlagHud = (): FlagHud => ({
  pink: { status: 'home', by: null, returnIn: 0 },
  teal: { status: 'home', by: null, returnIn: 0 },
  team: 'pink',
  carrying: false,
  ownHome: true,
});

/** The player's skill (E), as the HUD shows it: ready, or the whole seconds of cooldown left; and whether it is on. */
export interface SkillHud {
  cooldown: number;
  active: boolean;
  /** Bumped on every use, so the HUD restarts its cooldown sweep. */
  uses: number;
}

/** Step 2.6: the player's gear as the HUD shows it (gearRuntime.ts GearHud), and the latest pickup toast. */
export interface GearHudState {
  active: 'starter' | 'main';
  main: string | null;
  mainPaint: number;
  mainMax: number;
  extra: string | null;
  extraCount: number;
  /** An item underfoot that F would swap in. */
  swap: string | null;
  toast: { n: number; text: string };
}

export const freshGearHud = (): GearHudState => ({ active: 'starter', main: null, mainPaint: 0, mainMax: 0, extra: null, extraCount: 0, swap: null, toast: { n: 0, text: '' } });

/** The player's own Team Splat status, as the HUD shows it. */
export interface MyStatus {
  /** Splats taken since the last respawn, and how many paint you out. */
  splats: number;
  hitsToOut: number;
  /** Painted out: by whom, and whole seconds until back in (null while in play). */
  out: { by: string; byTeam: TeamId; byColor: string; respawnIn: number } | null;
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
  /** The map whose detailed props stand (MapDetail.tsx); a round on a map that has some waits for it (sceneReady). */
  builtMap: string | null;

  // Start-screen options.
  mode: GameMode;
  /** Team rounds: Team Splat or Capture the Flag (remembered on the device). */
  matchMode: MatchMode;
  teamSize: number;
  /** Free-for-All on one device: players in all (the player plus bots, FFA.sizes). */
  ffaSize: number;
  botLevel: BotLevelId;
  /** Splats that paint the player out (2 = Dad mode, 4 = Kid mode), applied on top of the character's own number. */
  handicap: number;
  /** The playable character (start-screen picker). */
  characterId: CharacterId;
  /** Third-person camera (V); first person is the default. */
  thirdPerson: boolean;
  skill: SkillHud;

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
  /** The mode of the round being played (set by startMatch from `matchMode`, then by the match itself; a home Wi-Fi
   *  round takes the host's lobby pick). The HUD, get-ready, pause and results screens read this, not `matchMode`. */
  roundMode: MatchMode;
  /** The round's length and target (the host's in a round together), and this device's own picks per mode. */
  roundSettings: RoundSettings;
  settings: Record<MatchMode, RoundSettings>;
  /** The mini-map in the round being played (the host's choice in a round together), and this device's own pick. */
  roundMiniMap: MiniMapOptions;
  miniMap: MiniMapOptions;
  /** Hide-and-Seek: the places that start as seekers on one device, and what the HUD shows. */
  startSeekers: number[];
  hide: HideHud | null;
  /** Capture the Flag only: both flags and the player's part (written on changes). */
  flags: FlagHud;
  /** Free-for-All only: everyone's points, best first (written when they change), and this device's place index. */
  board: BoardRow[];
  myIndex: number;
  /** This device's own paint colour in the round (the team's, or in Free-for-All its place's): the paint tank. */
  myPaint: string;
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
  gear: GearHudState;
  /** Step 3a graphics quality tier, and whether the game may step it down by itself (picked from the device). */
  quality: QualityTier;
  qualityAuto: boolean;
  /** `?lowfx`: its own old profile instead of a tier (QUALITY.lowfx). */
  lowFx: boolean;
  /** Step 3a: touch controls on now, and the setting (auto switches with the input used; on / off stay). */
  touchMode: boolean;
  touchPref: TouchPref;
  /** Step 3c: the touch Controls choice (Tilt / Thumbs / Classic) and the Auto-splat choice, both remembered. */
  controls: ControlsMode;
  autoSplat: boolean;
  /** How loud the game is (remembered on the device). */
  sound: SoundLevel;
  /** Step 3b: the name shown to other players in a home Wi-Fi game (remembered on the device). */
  playerName: string;
  net: NetState;

  setPointerLocked: (locked: boolean) => void;
  setLockRefused: (refused: boolean) => void;
  setMapId: (id: string) => void;
  setBuiltMap: (id: string | null) => void;
  setMode: (mode: GameMode) => void;
  setMatchMode: (mode: MatchMode) => void;
  setTeamSize: (n: number) => void;
  setFfaSize: (n: number) => void;
  setBotLevel: (level: BotLevelId) => void;
  setHandicap: (n: number) => void;
  setCharacter: (id: CharacterId) => void;
  toggleThirdPerson: () => void;
  setSkill: (skill: Partial<SkillHud>) => void;
  /** Starts a fresh Team Splat match with the chosen options. */
  /** Starts a team round; `mode`: a home Wi-Fi round's mode (the host's), else this device's `matchMode` on one device. */
  startMatch: (mode?: MatchMode, settings?: RoundSettings, miniMap?: MiniMapOptions) => void;
  /** Changes one mode's length or target (remembered on the device). */
  setSettings: (mode: MatchMode, change: Partial<RoundSettings>) => void;
  /** Changes the mini-map choice (remembered on the device). */
  setMiniMap: (change: Partial<MiniMapOptions>) => void;
  setHide: (hide: HideHud | null) => void;
  endMatch: (result: MatchResult) => void;
  backToMenu: () => void;
  setScores: (scores: Record<TeamId, number>) => void;
  setClock: (clock: number) => void;
  setFeed: (feed: FeedLine[]) => void;
  setFlags: (flags: FlagHud) => void;
  setBoard: (board: BoardRow[], myIndex: number) => void;
  setMyPaint: (color: string) => void;
  setRoundMode: (mode: MatchMode) => void;
  setMe: (me: Partial<MyStatus>) => void;
  flashSplat: (angle: number, color: string) => void;
  setTank: (paintShots: number, refilling: boolean) => void;
  /** The paint system's own values, pushed when it mounts. */
  syncPaintHud: (paintShots: number, refilling: boolean, balloonsPopped: number) => void;
  addBalloonPop: () => void;
  addHit: () => void;
  /** The gear card: what changed (the toast keeps its own counter). */
  setGear: (gear: Partial<GearHudState>) => void;
  /** A new tier: `auto` false stops any further automatic steps. */
  setQuality: (quality: QualityTier, auto?: boolean) => void;
  /** The start screen's "Touch controls" choice (saved on the device), which also sets the mode now. */
  setTouchPref: (pref: TouchPref) => void;
  setTouchMode: (on: boolean) => void;
  /** Step 3c: the Controls choice (saved unless `save` is false) and the Auto-splat choice (saved). */
  setControls: (mode: ControlsMode, save?: boolean) => void;
  setAutoSplat: (on: boolean) => void;
  setSound: (level: SoundLevel) => void;
  setPlayerName: (name: string) => void;
  setNet: (net: Partial<NetState>) => void;
}

const freshMe = (hitsToOut: number): MyStatus => ({ splats: 0, hitsToOut, out: null, shielded: false, paintOuts: 0 });
const startCharacter = initialCharacter();

const pick = <T>(options: readonly T[], value: T, fallback: T) => (options.includes(value) ? value : fallback);

export const useGameStore = create<GameState>()((set) => ({
  pointerLocked: false,
  lockRefused: false,
  mapId: initialMapId,
  builtMap: null,
  mode: 'team',
  matchMode: initialMatchMode(),
  teamSize: MATCH.defaultTeamSize,
  ffaSize: FFA.defaultSize,
  botLevel: 'rookie',
  handicap: MATCH.defaultHandicap,
  phase: 'setup',
  matchLocked: false,
  matchId: 0,
  scores: { pink: 0, teal: 0 },
  clock: MATCH.duration,
  feed: [],
  flags: freshFlagHud(),
  board: [],
  myIndex: 0,
  myPaint: PAINT.color,
  roundMode: 'splat',
  roundSettings: defaultSettings('splat'),
  settings: initialSettings(),
  roundMiniMap: defaultMiniMap(),
  miniMap: initialMiniMap(),
  startSeekers: [],
  hide: null,
  characterId: startCharacter,
  thirdPerson: false,
  skill: { cooldown: 0, active: false, uses: 0 },
  me: freshMe(playerHitsToOut(getCharacter(startCharacter), MATCH.defaultHandicap)),
  splatFlash: { n: 0, angle: 0, color: PAINT.color },
  result: null,
  paintShots: getCharacter(startCharacter).tankSize,
  refilling: false,
  balloonsPopped: 0,
  hitCount: 0,
  gear: freshGearHud(),
  quality: initialQuality.tier,
  qualityAuto: initialQuality.auto,
  lowFx: initialQuality.lowfx,
  touchMode: initialTouch,
  touchPref: initialTouchPref,
  controls: urlControlsMode ?? loadControls(),
  autoSplat: loadAutoSplat(),
  sound: loadSoundLevel(),
  playerName: initialName(),
  net: { role: 'solo', started: false, pausedBy: null, countdown: null, hostAway: false },
  setBuiltMap: (builtMap) => set({ builtMap }),
  setPointerLocked: (pointerLocked) => set(pointerLocked ? { pointerLocked, lockRefused: false, matchLocked: true } : { pointerLocked }),
  setLockRefused: (lockRefused) => set({ lockRefused }),
  // A new map starts with a full tank and a fresh balloon count; picking the map already loaded changes nothing
  // (the game keeps running, so the HUD must keep its numbers too).
  setMapId: (id) =>
    set((s) => {
      const mapId = getMap(id).id;
      return mapId === s.mapId ? s : { mapId, paintShots: getCharacter(s.characterId).tankSize, refilling: false, balloonsPopped: 0, gear: freshGearHud() };
    }),
  setMode: (mode) => set((s) => (mode === s.mode ? s : { mode, phase: 'setup', result: null })),
  setMatchMode: (matchMode) => {
    if (!isMatchMode(matchMode)) return;
    try {
      globalThis.localStorage?.setItem('splat-squad:matchMode', matchMode);
    } catch {
      // Not saved; the pick still holds for this visit.
    }
    set({ matchMode });
  },
  setTeamSize: (n) => set({ teamSize: pick(MATCH.teamSizes, n, MATCH.defaultTeamSize) }),
  setFfaSize: (n) => set({ ffaSize: pick(FFA.sizes, n, FFA.defaultSize) }),
  setBotLevel: (botLevel) => set({ botLevel }),
  setHandicap: (n) => set({ handicap: pick(MATCH.handicaps, n, MATCH.defaultHandicap) }),
  setCharacter: (id) => {
    if (!isCharacterId(id)) return;
    try {
      globalThis.localStorage?.setItem('splat-squad:character', id);
    } catch {
      // Not saved; the pick still holds for this visit.
    }
    set((s) => (s.characterId === id ? s : { characterId: id, paintShots: getCharacter(id).tankSize, refilling: false, skill: { cooldown: 0, active: false, uses: 0 } }));
  },
  toggleThirdPerson: () => set((s) => ({ thirdPerson: !s.thirdPerson })),
  setSkill: (skill) => set((s) => ({ skill: { ...s.skill, ...skill } })),
  setSettings: (mode, change) =>
    set((s) => {
      const settings = { ...s.settings, [mode]: changeSettings(mode, s.settings[mode], change) };
      try {
        globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch {
        // Not saved; it still holds for this visit.
      }
      return { settings };
    }),
  setMiniMap: (change) =>
    set((s) => {
      const miniMap = cleanMiniMap({ ...s.miniMap, ...change });
      try {
        globalThis.localStorage?.setItem(MINI_MAP_KEY, JSON.stringify(miniMap));
      } catch {
        // Not saved; it still holds for this visit.
      }
      return { miniMap };
    }),
  setHide: (hide) => set({ hide }),
  startMatch: (round, given, miniMap) => {
    const now = useGameStore.getState();
    // Hide-and-Seek on one device: the next seekers (worked out once per round, never while rendering).
    const solo = now.net.role === 'solo' && (round ?? now.matchMode) === 'hide';
    const startSeekers = solo ? pickSeekers(soloTurns, ['me', ...Array.from({ length: now.ffaSize - 1 }, () => null)], now.settings.hide.seekers) : [];
    set((s) => {
      // The round's mode: given (a home Wi-Fi round's, from the host), this device's pick on one device, else the
      // round's mode so far (never this device's own pick on a guest).
      const mode = round ?? (s.net.role === 'solo' ? s.matchMode : s.roundMode);
      const settings = cleanSettings(mode, given ?? (s.net.role === 'solo' ? playedSettings(mode, s.settings[mode], s.ffaSize) : s.roundSettings));
      return {
      mode: 'team',
      phase: 'playing',
      matchLocked: s.pointerLocked,
      matchId: s.matchId + 1,
      scores: { pink: 0, teal: 0 },
      clock: mode === 'hide' ? settings.hide : modeRules(mode, settings).duration,
      feed: [],
      flags: freshFlagHud(),
      board: [],
      roundMode: mode,
      roundSettings: settings,
      roundMiniMap: cleanMiniMap(miniMap ?? (s.net.role === 'solo' ? s.miniMap : s.roundMiniMap)),
      startSeekers,
      hide: null,
      me: freshMe(playerHitsToOut(getCharacter(s.characterId), s.handicap)),
      result: null,
      paintShots: mode === 'hide' ? HIDE.tankSize : getCharacter(s.characterId).tankSize,
      refilling: false,
      skill: { cooldown: 0, active: false, uses: s.skill.uses },
      gear: freshGearHud(),
      };
    });
  },
  endMatch: (result) => set({ phase: 'over', result }),
  backToMenu: () => set({ phase: 'setup', result: null, hide: null }),
  setScores: (scores) => set({ scores }),
  setClock: (clock) => set({ clock }),
  setFeed: (feed) => set({ feed }),
  setFlags: (flags) => set({ flags }),
  setBoard: (board, myIndex) => set({ board, myIndex }),
  setMyPaint: (myPaint) => set({ myPaint }),
  setRoundMode: (roundMode) => set({ roundMode }),
  setMe: (me) => set((s) => ({ me: { ...s.me, ...me } })),
  flashSplat: (angle, color) => set((s) => ({ splatFlash: { n: s.splatFlash.n + 1, angle, color } })),
  syncPaintHud: (paintShots, refilling, balloonsPopped) => set({ paintShots, refilling, balloonsPopped }),
  setTank: (paintShots, refilling) => set({ paintShots, refilling }),
  addBalloonPop: () => set((s) => ({ balloonsPopped: s.balloonsPopped + 1 })),
  addHit: () => set((s) => ({ hitCount: s.hitCount + 1 })),
  setGear: (gear) => set((s) => ({ gear: { ...s.gear, ...gear } })),
  setQuality: (quality, auto) => set((s) => ({ quality, qualityAuto: auto ?? s.qualityAuto })),
  setTouchPref: (touchPref) => {
    saveTouchPref(touchPref);
    set({ touchPref, touchMode: detectTouchMode(touchPref, readDeviceHints()) });
  },
  setTouchMode: (touchMode) => set((s) => (s.touchMode === touchMode ? s : { touchMode })),
  setControls: (controls, save = true) => {
    if (save) saveControls(controls);
    set({ controls });
  },
  setAutoSplat: (autoSplat) => {
    saveAutoSplat(autoSplat);
    set({ autoSplat });
  },
  setSound: (sound) => {
    saveSoundLevel(sound);
    set({ sound });
  },
  setPlayerName: (playerName) => {
    try {
      globalThis.localStorage?.setItem('splat-squad:name', playerName);
    } catch {
      // Not saved; it still holds for this visit.
    }
    set({ playerName });
  },
  setNet: (net) => set((s) => ({ net: { ...s.net, ...net } })),
}));

/** Step 3a: whether touch controls are on right now (read at event time; components subscribe to `touchMode`). */
export const isTouchMode = (): boolean => useGameStore.getState().touchMode;

/**
 * Whether a Team Splat match should be running right now. On one device: playing, and the mouse is captured (Esc
 * pauses it; in touch mode the Pause button or hiding the page does). In a Step 3b home Wi-Fi game the round is
 * shared, so it runs for everyone once the countdown is done until somebody pauses it, whether or not this device
 * has the controls right now (without them this player just stands still).
 */
export function matchRunning(s: Pick<GameState, 'mode' | 'phase' | 'pointerLocked' | 'net' | 'mapId' | 'builtMap'> = useGameStore.getState()): boolean {
  if (s.mode !== 'team' || s.phase !== 'playing') return false;
  return s.net.role === 'solo' ? s.pointerLocked && sceneReady(s) : s.net.started && s.net.pausedBy === null;
}

/** Step 3b: whether this device is in a home Wi-Fi game (hosting or joined). */
export const isNetGame = (s: Pick<GameState, 'net'> = useGameStore.getState()): boolean => s.net.role !== 'solo';

/** Calls `then` once the map in use is ready for a round (see sceneReady); returns how to call it off. */
export const whenSceneReady = (then: () => void) => onceReady(() => sceneReady(useGameStore.getState()), (f) => useGameStore.subscribe(f), then);
