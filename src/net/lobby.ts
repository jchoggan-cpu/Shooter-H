import { isRude } from './rudeNames';
import { FFA, MATCH, NET, type BotLevelId } from '../config/constants';
import { getCharacter, isCharacterId, playerHitsToOut, DEFAULT_CHARACTER, type CharacterId } from '../game/characters/characters';
import { BOT_NAMES, type RosterEntry, type TeamId } from '../game/match/teams';
import { isMatchMode } from '../state/gameStore';
import { freshTurns, pickSeekers, type TurnBook } from '../game/match/hideTurns';
import { hideTeam } from '../game/match/teams';
import { changeSettings, cleanSettings, defaultSettings, playedSettings, type RoundSettings } from '../game/match/roundSettings';
import { cleanMiniMap, type MiniMapOptions } from '../game/minimap/miniMapOptions';
import type { LobbyMsg, LobbyOptionsMsg, LobbyPlayerMsg, RosterMsg } from './protocol';

/**
 * Step 3b (pure): the room the host's browser keeps. Who is in the game (the host is id 0, guests have the relay's
 * client ids), their names, characters, teams and handicaps; the host's options; who is connected or away. It
 * builds each round's roster (people first on each team, paint-bots filling the empty places) and decides the
 * pause-by-anyone rule.
 *
 * - Who is who: each device has its own random reconnect token (kept in its browser). Joining with the token of
 *   someone already in takes that place again (same team and, in a round, the same character in the match), even
 *   from a new connection; a name alone never does (a new person with the same name gets a number added). A new
 *   player goes to the team with fewer people (Pink on a tie). At most `NET.maxPlayers` people.
 * - The host may only run the game (`plays` false: Casey hosts on the PC and plays on his iPhone): then it takes no
 *   team place, no roster place, and its name is free for someone else.
 * - Leaving: in the lobby a guest's place goes; during a round it stays (still and shielded while "away", then a
 *   paint-bot plays it) so they can come back. Back in the lobby after the round, places nobody came back to are
 *   cleared.
 * - Teams: tapping someone moves them to the other team if it has room; team size grows to fit the people.
 */

/**
 * A player as the host keeps them: what everyone sees, plus their device's reconnect token and the name they asked
 * for (shown with a number while someone else has it; never sent out).
 */
export type LobbyPlayer = LobbyPlayerMsg & { token: string; asked: string };

export interface Lobby {
  phase: 'lobby' | 'round';
  options: LobbyOptionsMsg;
  players: LobbyPlayer[];
  /** Online play: rude names are swapped out. */
  online: boolean;
  /** Hide-and-Seek: whose turn it is to seek (kept from round to round, never sent). */
  turns: TurnBook;
}

export const HOST_ID = 0;
export const MAX_TEAM = Math.max(...MATCH.teamSizes);

/** A tidy name: trimmed, single spaces, no control characters, at most `NET.maxName` characters ("Player" if empty, and online
 *  if rude). */
export function cleanName(raw: unknown, online = false): string {
  const s = typeof raw === 'string' ? raw : '';
  const tidy = s
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NET.maxName)
    .trim();
  return !tidy || (online && isRude(tidy)) ? 'Player' : tidy;
}

const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
/** Whether someone takes part in the rounds (everyone but a host that only runs the game). */
export const plays = (p: LobbyPlayerMsg) => !p.host || p.plays !== false;
const taken = (lobby: Lobby, name: string) => lobby.players.some((p) => plays(p) && sameName(p.name, name)) || BOT_NAMES.some((b) => sameName(b, name));

/** `name`, or `name 2`, `name 3`... whichever nobody (and no bot) has. */
export function uniqueName(lobby: Lobby, name: string): string {
  if (!taken(lobby, name)) return name;
  for (let n = 2; n < 100; n++) {
    const suffix = ` ${n}`;
    const candidate = name.slice(0, NET.maxName - suffix.length).trimEnd() + suffix;
    if (!taken(lobby, candidate)) return candidate;
  }
  return name;
}

export const teamCount = (lobby: Lobby, team: TeamId) => lobby.players.filter((p) => plays(p) && p.team === team).length;

/** The team a newcomer joins: the one with fewer people (Pink on a tie). */
export const autoTeam = (lobby: Lobby): TeamId => (teamCount(lobby, 'teal') < teamCount(lobby, 'pink') ? 'teal' : 'pink');

/** The smallest offered team size that fits everyone and is at least `wanted`. */
export function fitTeamSize(lobby: Lobby, wanted: number = lobby.options.teamSize): number {
  const need = Math.max(teamCount(lobby, 'pink'), teamCount(lobby, 'teal'), wanted);
  return MATCH.teamSizes.find((n) => n >= need) ?? MAX_TEAM;
}

/** People taking part in the rounds (connected or keeping a place). */
const peopleCount = (lobby: Lobby) => lobby.players.filter(plays).length;

/** Free-for-All: the smallest offered player count that fits everyone and is at least `wanted` (at most FFA.maxSize). */
export function fitFfaSize(lobby: Lobby, wanted: number = lobby.options.ffaSize): number {
  const need = Math.max(peopleCount(lobby), FFA.sizes.includes(wanted) ? wanted : FFA.defaultSize);
  return FFA.sizes.find((n) => n >= need) ?? Math.min(FFA.maxSize, Math.max(need, ...FFA.sizes));
}

export function createLobby(host: { name: string; character: CharacterId }, options: Omit<LobbyOptionsMsg, 'ffaSize' | 'settings' | 'miniMap'> & { ffaSize?: number; settings?: RoundSettings; miniMap?: MiniMapOptions }, online = false): Lobby {
  const mode = isMatchMode(options.mode) ? options.mode : 'splat';
  const lobby: Lobby = {
    phase: 'lobby',
    options: { ...options, mode, settings: cleanSettings(mode, options.settings), miniMap: cleanMiniMap(options.miniMap), ffaSize: FFA.sizes.includes(options.ffaSize ?? -1) ? options.ffaSize! : FFA.defaultSize },
    players: [],
    online,
    turns: freshTurns(),
  };
  lobby.players.push({
    id: HOST_ID,
    name: cleanName(host.name, online),
    character: isCharacterId(host.character) ? host.character : DEFAULT_CHARACTER,
    team: 'pink',
    handicap: MATCH.defaultHandicap,
    connected: true,
    away: false,
    host: true,
    plays: true,
    slot: -1,
    token: '',
    asked: cleanName(host.name, online),
  });
  return lobby;
}

/**
 * "Play on this computer too" on or off. Off: the host takes no place (its name is free for a guest, e.g. Casey on
 * his iPhone). On again: back on the team with fewer people, with a number added if its name was taken meanwhile.
 */
export function setHostPlays(lobby: Lobby, on: boolean): void {
  const host = lobby.players.find((p) => p.host);
  if (!host || lobby.phase !== 'lobby' || plays(host) === on) return;
  if (on) {
    const others = { ...lobby, players: lobby.players.filter((p) => p !== host) };
    host.name = uniqueName(others, host.name);
    host.team = autoTeam(others);
  }
  host.plays = on;
  // Off: a guest given a number because of the host's name ("Casey 2") gets the name it asked for back.
  if (!on) for (const p of lobby.players) if (!p.host) giveAskedName(lobby, p);
  lobby.options.teamSize = fitTeamSize(lobby);
  lobby.options.ffaSize = fitFfaSize(lobby);
}

/** `p` takes the name it asked for if nobody else has it now (it had a number added while someone did). */
function giveAskedName(lobby: Lobby, p: LobbyPlayer): void {
  if (!p.asked || sameName(p.asked, p.name)) return;
  const others = { ...lobby, players: lobby.players.filter((x) => x !== p) };
  if (!taken(others, p.asked)) p.name = p.asked;
}

export type JoinResult = { ok: true; player: LobbyPlayer; rejoined: boolean } | { ok: false; reason: 'full' };

/** A valid reconnect token (letters, digits, - and _, 8 to 64 long), or '' for none. */
export const cleanToken = (raw: unknown): string => (typeof raw === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(raw) ? raw : '');

/**
 * A guest (relay client `id`) asks to join as `name` with `character`; `token` is its device's reconnect token
 * (none: only this connection is it).
 */
export function joinLobby(lobby: Lobby, id: number, name: string, character: CharacterId, token = ''): JoinResult {
  const clean = cleanName(name, lobby.online);
  const char = isCharacterId(character) ? character : DEFAULT_CHARACTER;
  const key = cleanToken(token) || `conn-${id}`;
  // The same device again (a second join on this connection, or a new connection after a drop): its own place.
  const back = lobby.players.find((p) => !p.host && p.token === key);
  if (back) {
    back.id = id;
    back.connected = true;
    back.away = false;
    // Mid-round the match already has their character; in the lobby they may pick again.
    if (lobby.phase === 'lobby' || back.slot < 0) back.character = char;
    return { ok: true, player: back, rejoined: true };
  }
  // The same connection with a different token (should not happen): it is still that player.
  const same = lobby.players.find((p) => p.id === id && !p.host && p.connected);
  if (same) return { ok: true, player: same, rejoined: true };
  if (lobby.players.filter(plays).length >= NET.maxPlayers) return { ok: false, reason: 'full' };
  const player: LobbyPlayer = {
    id,
    name: uniqueName(lobby, clean),
    character: char,
    team: autoTeam(lobby),
    handicap: MATCH.defaultHandicap,
    connected: true,
    away: false,
    host: false,
    slot: -1,
    token: key,
    asked: clean,
  };
  lobby.players.push(player);
  lobby.options.teamSize = fitTeamSize(lobby);
  lobby.options.ffaSize = fitFfaSize(lobby);
  return { ok: true, player, rejoined: false };
}

/** A guest's connection went. Returns the player (or null). In the lobby their place goes; in a round it stays. */
export function leaveLobby(lobby: Lobby, id: number): LobbyPlayer | null {
  const p = lobby.players.find((x) => x.id === id && !x.host);
  if (!p) return null;
  if (lobby.phase === 'lobby' || p.slot < 0) lobby.players.splice(lobby.players.indexOf(p), 1);
  else {
    p.connected = false;
    p.away = false;
  }
  return p;
}

export function setAway(lobby: Lobby, id: number, away: boolean): LobbyPlayer | null {
  const p = lobby.players.find((x) => x.id === id);
  if (p) p.away = away;
  return p ?? null;
}

/** Changes a guest's name or character in the lobby (not mid-round). */
export function updateProfile(lobby: Lobby, id: number, name: string, character: CharacterId): LobbyPlayer | null {
  const p = lobby.players.find((x) => x.id === id);
  if (!p) return null;
  if (lobby.phase === 'round' && p.slot >= 0) return p;
  const clean = cleanName(name, lobby.online);
  if (!sameName(clean, p.name)) {
    const others = { ...lobby, players: lobby.players.filter((x) => x !== p) };
    p.name = uniqueName(others, clean);
  }
  p.asked = clean;
  if (isCharacterId(character)) p.character = character;
  return p;
}

/** Moves someone to `team` (or the other team) if it has room. Returns whether they moved. */
export function moveTeam(lobby: Lobby, id: number, team?: TeamId): boolean {
  const p = lobby.players.find((x) => x.id === id);
  if (!p || !plays(p) || lobby.phase !== 'lobby') return false;
  const to = team ?? (p.team === 'pink' ? 'teal' : 'pink');
  if (to === p.team || teamCount(lobby, to) >= MAX_TEAM) return false;
  p.team = to;
  lobby.options.teamSize = fitTeamSize(lobby);
  return true;
}

/** Splits everyone evenly again (host first, then in joining order, alternating). */
export function autoBalance(lobby: Lobby): void {
  if (lobby.phase !== 'lobby') return;
  lobby.players.filter(plays).forEach((p, i) => (p.team = i % 2 === 0 ? 'pink' : 'teal'));
  lobby.options.teamSize = fitTeamSize(lobby);
}

export function setHandicap(lobby: Lobby, id: number, handicap: number): void {
  const p = lobby.players.find((x) => x.id === id);
  if (p && MATCH.handicaps.includes(handicap)) p.handicap = handicap;
}

/** What the host changes at once: any of the options, or a part of the settings or the mini-map choice. */
export type LobbyChange = Partial<Omit<LobbyOptionsMsg, 'settings' | 'miniMap'>> & { settings?: Partial<RoundSettings>; miniMap?: Partial<MiniMapOptions> };

/**
 * Map, team size and Free-for-All player count (never smaller than the people need), bot level and game mode (an
 * unknown mode is ignored), and that mode's length and target (a new mode without any starts from its defaults).
 */
export function setOptions(lobby: Lobby, o: LobbyChange): void {
  if (lobby.phase !== 'lobby') return;
  if (o.mapId) lobby.options.mapId = o.mapId;
  if (o.level) lobby.options.level = o.level;
  if (isMatchMode(o.mode) && o.mode !== lobby.options.mode) {
    lobby.options.mode = o.mode;
    lobby.options.settings = defaultSettings(o.mode);
  }
  if (o.settings) lobby.options.settings = changeSettings(lobby.options.mode, lobby.options.settings, o.settings);
  if (o.miniMap) lobby.options.miniMap = cleanMiniMap({ ...lobby.options.miniMap, ...o.miniMap });
  if (o.teamSize !== undefined) lobby.options.teamSize = fitTeamSize(lobby, MATCH.teamSizes.includes(o.teamSize) ? o.teamSize : lobby.options.teamSize);
  if (o.ffaSize !== undefined) lobby.options.ffaSize = fitFfaSize(lobby, FFA.sizes.includes(o.ffaSize) ? o.ffaSize : lobby.options.ffaSize);
}

/**
 * Starts a round: everyone connected gets a roster place (people first on each team, then paint-bots up to the team
 * size; in Free-for-All and Hide-and-Seek everyone in joining order, host first, then paint-bots up to the player count,
 * and in Hide-and-Seek Pink are the seekers whose turn it is); players'
 * `slot` is their roster index. Bot names never repeat or match a person's name.
 */
export function startRound(lobby: Lobby, rand: () => number = Math.random): RosterMsg[] {
  const size = fitTeamSize(lobby);
  lobby.options.teamSize = size;
  lobby.options.ffaSize = fitFfaSize(lobby);
  const level = lobby.options.level;
  const pool = BOT_NAMES.filter((b) => !lobby.players.some((p) => sameName(p.name, b)));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const roster: RosterMsg[] = [];
  for (const p of lobby.players) p.slot = -1;
  if (lobby.options.mode === 'ffa' || lobby.options.mode === 'hide') {
    // Nobody shares a side (`sideOf`); the team field only alternates, it is never compared.
    const teamAt = (k: number): TeamId => (k % 2 ? 'teal' : 'pink');
    for (const p of lobby.players.filter((x) => plays(x) && x.connected)) {
      p.slot = roster.length;
      roster.push({ name: p.name, team: teamAt(roster.length), human: true, hitsToOut: playerHitsToOut(getCharacter(p.character), p.handicap), level, character: p.character, client: p.id });
    }
    while (roster.length < lobby.options.ffaSize) roster.push({ name: pool.shift() ?? `Bot ${roster.length}`, team: teamAt(roster.length), human: false, hitsToOut: MATCH.hitsToOut, level, character: null, client: -1 });
    if (lobby.options.mode === 'hide') {
      // Who someone is between rounds is their device, not the connection or the name.
      const keyOf = (client: number) => lobby.players.find((p) => p.id === client)?.token || `host-${client}`;
      const seekers = pickSeekers(lobby.turns, roster.map((r) => (r.human ? keyOf(r.client) : null)), lobby.options.settings.seekers, rand);
      roster.forEach((r, i) => (r.team = hideTeam(seekers.includes(i))));
    }
    lobby.phase = 'round';
    return roster;
  }
  for (const team of ['pink', 'teal'] as TeamId[]) {
    const people = lobby.players.filter((p) => plays(p) && p.team === team && p.connected);
    for (const p of people) {
      p.slot = roster.length;
      roster.push({ name: p.name, team, human: true, hitsToOut: playerHitsToOut(getCharacter(p.character), p.handicap), level, character: p.character, client: p.id });
    }
    for (let k = people.length; k < size; k++) roster.push({ name: pool.shift() ?? `Bot ${roster.length}`, team, human: false, hitsToOut: MATCH.hitsToOut, level, character: null, client: -1 });
  }
  lobby.phase = 'round';
  return roster;
}

/** The round is over and everyone is back in the lobby: places nobody came back to are cleared. */
export function backToLobby(lobby: Lobby): void {
  lobby.phase = 'lobby';
  lobby.players = lobby.players.filter((p) => p.host || p.connected);
  for (const p of lobby.players) {
    p.slot = -1;
    p.away = false;
  }
  lobby.options.teamSize = fitTeamSize(lobby);
  lobby.options.ffaSize = fitFfaSize(lobby);
}

/** The roster as the match runtime wants it. */
export function rosterEntries(roster: readonly RosterMsg[]): RosterEntry[] {
  return roster.map((r, index) => ({
    index,
    name: r.name,
    team: r.team,
    isPlayer: r.human,
    hitsToOut: r.hitsToOut,
    level: r.level as BotLevelId,
    character: r.character ?? undefined,
    client: r.client,
  }));
}

export function lobbyMessage(lobby: Lobby): LobbyMsg {
  // Never the tokens: another device could take someone's place with one.
  return { phase: lobby.phase, options: { ...lobby.options, settings: playedSettings(lobby.options.mode, lobby.options.settings, lobby.options.ffaSize, lobby.online) }, players: lobby.players.map(({ token: _token, asked: _asked, ...p }) => ({ ...p })) };
}

// ---------------------------------------------------------------------------------------------------------------
// Pause by anyone
// ---------------------------------------------------------------------------------------------------------------

export interface PauseState {
  /** Who paused (shown as "Paused by Sunny"), or null while playing. */
  by: string | null;
}

/**
 * Anyone may pause and anyone may resume (kid-friendly: nobody is stuck waiting for one person). A second pause while
 * already paused keeps the first name. Pausing only means something while a round is being played (not in the lobby,
 * the countdown or the results).
 */
export function pauseRule(state: PauseState, ask: { kind: 'pause' | 'resume'; who: string; playing: boolean }): PauseState {
  if (!ask.playing) return state.by === null ? state : { by: null };
  if (ask.kind === 'resume') return state.by === null ? state : { by: null };
  return state.by === null ? { by: ask.who } : state;
}
