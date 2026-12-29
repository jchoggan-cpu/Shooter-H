import { describe, expect, it } from 'vitest';
import { FFA, MATCH, NET } from '../config/constants';
import { getCharacter, playerHitsToOut } from '../game/characters/characters';
import { BOT_NAMES } from '../game/match/teams';
import { defaultSettings } from '../game/match/roundSettings';
import {
  autoBalance,
  backToLobby,
  cleanName,
  cleanToken,
  createLobby,
  fitFfaSize,
  joinLobby,
  leaveLobby,
  lobbyMessage,
  moveTeam,
  pauseRule,
  rosterEntries,
  setAway,
  setHandicap,
  setHostPlays,
  setOptions,
  startRound,
  teamCount,
  updateProfile,
} from './lobby';

const fresh = () => createLobby({ name: 'Casey', character: 'bigBonk' }, { mapId: 'village', teamSize: 2, level: 'rookie', mode: 'splat' });

describe('names', () => {
  it('are tidied, kept short, and never empty', () => {
    expect(cleanName('  Sunny  ')).toBe('Sunny');
    expect(cleanName('Cam\u0007 \n ryn')).toBe('Cam ryn');
    expect(cleanName('')).toBe('Player');
    expect(cleanName(42)).toBe('Player');
    expect(cleanName('x'.repeat(40)).length).toBe(NET.maxName);
  });
  it('a second person with a taken name (or a bot name) gets a number', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    const r = joinLobby(l, 2, 'sunny', 'glub');
    expect(r.ok && r.player.name).toBe('sunny 2');
    const b = joinLobby(l, 3, BOT_NAMES[0], 'glub');
    expect(b.ok && b.player.name).toBe(`${BOT_NAMES[0]} 2`.slice(0, NET.maxName));
  });
});

describe('joining and leaving', () => {
  it('the host is first, on Pink; newcomers even the teams and the team size grows to fit', () => {
    const l = fresh();
    expect(l.players[0]).toMatchObject({ id: 0, host: true, team: 'pink', name: 'Casey' });
    joinLobby(l, 1, 'Sunny', 'pip');
    joinLobby(l, 2, 'Robin', 'zappy');
    joinLobby(l, 3, 'Casey phone', 'whiskers');
    expect([teamCount(l, 'pink'), teamCount(l, 'teal')]).toEqual([2, 2]);
    joinLobby(l, 4, 'Guest', 'glub');
    expect(l.options.teamSize).toBe(3);
  });
  it(`refuses the ${NET.maxPlayers + 1}th person`, () => {
    const l = fresh();
    for (let i = 1; i < NET.maxPlayers; i++) expect(joinLobby(l, i, `P${i}`, 'pip').ok).toBe(true);
    expect(joinLobby(l, 99, 'One too many', 'pip')).toEqual({ ok: false, reason: 'full' });
  });
  it('a bad character falls back to the default', () => {
    const l = fresh();
    const r = joinLobby(l, 1, 'Sunny', 'dragon' as never);
    expect(r.ok && r.player.character).toBe('whiskers');
  });
  it('leaving the lobby frees the place; leaving mid-round keeps it for that device to come back to', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip', 'sunny-ipad-token');
    joinLobby(l, 2, 'Robin', 'zappy', 'robin-phone-token');
    leaveLobby(l, 2);
    expect(l.players.map((p) => p.name)).toEqual(['Casey', 'Sunny']);
    startRound(l);
    const gone = leaveLobby(l, 1)!;
    expect(gone.connected).toBe(false);
    expect(l.players.length).toBe(2);
    // The same device (its token) on a new connection: its own place, whatever name it types.
    const back = joinLobby(l, 7, 'Pip', 'glub', 'sunny-ipad-token');
    expect(back).toMatchObject({ ok: true, rejoined: true });
    expect(back.ok && back.player).toMatchObject({ id: 7, connected: true, name: 'Sunny', character: 'pip', slot: gone.slot });
    expect(leaveLobby(l, 0)).toBeNull(); // the host never "leaves" its own lobby
  });
  it('a new person never inherits a dropped place by typing the same name', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip', 'sunny-ipad-token');
    startRound(l);
    leaveLobby(l, 1);
    const other = joinLobby(l, 2, 'Sunny', 'glub', 'someone-else-token');
    expect(other).toMatchObject({ ok: true, rejoined: false });
    expect(other.ok && other.player).toMatchObject({ name: 'Sunny 2', slot: -1 });
    // Without a token only the same connection counts.
    const noToken = joinLobby(l, 3, 'Sunny', 'glub');
    expect(noToken.ok && noToken.player.name).toBe('Sunny 3');
    expect(joinLobby(l, 3, 'Sunny', 'glub')).toMatchObject({ ok: true, rejoined: true });
    // A made-up token that isn't one is ignored.
    expect(cleanToken('x')).toBe('');
    expect(cleanToken('abc-DEF_123456')).toBe('abc-DEF_123456');
  });
  it('tokens never go out in the lobby message', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip', 'sunny-ipad-token');
    expect(JSON.stringify(lobbyMessage(l))).not.toContain('sunny-ipad-token');
  });
  it('a host that only runs the game takes no place, and its name is free (Casey on his iPhone)', () => {
    const l = fresh();
    setHostPlays(l, false);
    const phone = joinLobby(l, 1, 'Casey', 'pip', 'casey-iphone-token');
    expect(phone.ok && phone.player.name).toBe('Casey');
    joinLobby(l, 2, 'Sunny', 'zappy', 'sunny-ipad-token');
    expect([teamCount(l, 'pink'), teamCount(l, 'teal')]).toEqual([1, 1]);
    const roster = startRound(l);
    expect(roster.filter((r) => r.human).map((r) => r.name).sort()).toEqual(['Casey', 'Sunny']);
    expect(l.players.find((p) => p.host)!.slot).toBe(-1);
    // Playing again: back on a team, with a number if its name was taken meanwhile.
    backToLobby(l);
    setHostPlays(l, true);
    expect(l.players[0]).toMatchObject({ plays: true, name: 'Casey 2' });
    expect(teamCount(l, 'pink') + teamCount(l, 'teal')).toBe(3);
  });
  it('unticking "Play on this computer too" gives a guest numbered because of the host its own name back', () => {
    const l = fresh();
    const phone = joinLobby(l, 1, 'Casey', 'pip', 'casey-iphone-token');
    expect(phone.ok && phone.player.name).toBe('Casey 2');
    joinLobby(l, 2, 'Sunny', 'zappy', 'sunny-ipad-token');
    setHostPlays(l, false);
    expect(l.players.map((p) => p.name)).toEqual(['Casey', 'Casey', 'Sunny']);
    expect(lobbyMessage(l).players.find((p) => p.id === 1)!.name).toBe('Casey');
    expect(JSON.stringify(lobbyMessage(l))).not.toContain('asked');
    // On again: the host gets the number now.
    setHostPlays(l, true);
    expect(l.players.map((p) => p.name)).toEqual(['Casey 2', 'Casey', 'Sunny']);
  });
  it('a guest whose asked-for name is still taken by another guest keeps its number', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip', 'sunny-ipad-token');
    joinLobby(l, 2, 'Sunny', 'zappy', 'other-sunny-token');
    setHostPlays(l, false);
    expect(l.players.map((p) => p.name)).toEqual(['Casey', 'Sunny', 'Sunny 2']);
    // A name picked in the guest lobby is the one asked for from then on.
    updateProfile(l, 2, 'Robin', 'zappy');
    setHostPlays(l, true);
    setHostPlays(l, false);
    expect(l.players.map((p) => p.name)).toEqual(['Casey', 'Sunny', 'Robin']);
  });
  it('a late joiner waits for the next round; backToLobby drops places nobody came back to', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    joinLobby(l, 2, 'Robin', 'zappy');
    startRound(l);
    const late = joinLobby(l, 3, 'Late', 'glub');
    expect(late.ok && late.player.slot).toBe(-1);
    leaveLobby(l, 2);
    setAway(l, 1, true);
    backToLobby(l);
    expect(l.phase).toBe('lobby');
    expect(l.players.map((p) => p.name)).toEqual(['Casey', 'Sunny', 'Late']);
    expect(l.players.every((p) => p.slot === -1 && !p.away)).toBe(true);
  });
});

describe('teams and options', () => {
  it('tap to move, only while there is room and only in the lobby', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    expect(moveTeam(l, 1)).toBe(true);
    expect(l.players[1].team).toBe('pink');
    expect(moveTeam(l, 1, 'pink')).toBe(false);
    for (let i = 2; i <= 3; i++) joinLobby(l, i, `P${i}`, 'pip');
    l.players.forEach((p) => (p.team = 'pink'));
    l.players.push({ ...l.players[1], id: 9, name: 'Nine' });
    expect(teamCount(l, 'pink')).toBe(5);
    expect(moveTeam(l, 9, 'pink')).toBe(false);
    startRound(l);
    expect(moveTeam(l, 1)).toBe(false);
  });
  it('balance alternates people over the two teams', () => {
    const l = fresh();
    for (let i = 1; i <= 4; i++) joinLobby(l, i, `P${i}`, 'pip');
    l.players.forEach((p) => (p.team = 'teal'));
    autoBalance(l);
    expect([teamCount(l, 'pink'), teamCount(l, 'teal')]).toEqual([3, 2]);
    expect(l.options.teamSize).toBe(3);
  });
  it('handicaps take only offered values; the team size never drops below the people', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    setHandicap(l, 1, 4);
    setHandicap(l, 1, 9);
    expect(l.players[1].handicap).toBe(4);
    for (let i = 2; i <= 5; i++) joinLobby(l, i, `P${i}`, 'pip');
    setOptions(l, { teamSize: 2, mapId: 'yard', level: 'tricky' });
    expect(l.options).toEqual({ mapId: 'yard', teamSize: 3, level: 'tricky', mode: 'splat', ffaSize: FFA.defaultSize, settings: defaultSettings('splat'), miniMap: { on: true, mates: true, foes: false } });
  });
  it('the game mode: Team Splat by default, Capture the Flag when the host picks it, sent to everyone, only in the lobby', () => {
    const l = fresh();
    expect(l.options.mode).toBe('splat');
    setOptions(l, { mode: 'flag' });
    expect(l.options.mode).toBe('flag');
    expect(lobbyMessage(l).options.mode).toBe('flag');
    // Something that is not a mode (an old or garbled message) changes nothing; nor does leaving it out.
    setOptions(l, { mode: 'hide-and-seek' as never });
    setOptions(l, { mapId: 'yard' });
    expect(l.options.mode).toBe('flag');
    startRound(l);
    setOptions(l, { mode: 'splat' });
    expect(l.options.mode).toBe('flag');
    backToLobby(l);
    expect(l.options.mode).toBe('flag');
    setOptions(l, { mode: 'splat' });
    expect(l.options.mode).toBe('splat');
  });
  it('a lobby made with an unknown mode starts as Team Splat', () => {
    const l = createLobby({ name: 'Casey', character: 'bigBonk' }, { mapId: 'village', teamSize: 2, level: 'rookie', mode: 'tag' as never });
    expect(l.options.mode).toBe('splat');
  });
  it('profile changes in the lobby, not for someone playing a round', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    updateProfile(l, 1, 'Pip Pip', 'glub');
    expect(l.players[1]).toMatchObject({ name: 'Pip Pip', character: 'glub' });
    startRound(l);
    updateProfile(l, 1, 'Other', 'zappy');
    expect(l.players[1]).toMatchObject({ name: 'Pip Pip', character: 'glub' });
  });
});

describe('starting a round', () => {
  it('people first on each team, paint-bots fill to the team size, slots point into the roster', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    joinLobby(l, 2, 'Robin', 'zappy');
    setHandicap(l, 1, 4);
    const roster = startRound(l, () => 0.5);
    expect(roster.length).toBe(4);
    expect(roster.map((r) => [r.team, r.human])).toEqual([
      ['pink', true],
      ['pink', true],
      ['teal', true],
      ['teal', false],
    ]);
    for (const p of l.players) expect(roster[p.slot].client).toBe(p.id);
    expect(roster[l.players[1].slot].hitsToOut).toBe(playerHitsToOut(getCharacter('pip'), 4));
    expect(roster[3]).toMatchObject({ human: false, hitsToOut: MATCH.hitsToOut, character: null, client: -1 });
    expect(new Set(roster.map((r) => r.name)).size).toBe(roster.length);
    expect(l.phase).toBe('round');
  });
  it('a bot never takes a person\'s name; someone gone is left out', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    l.players[1].name = BOT_NAMES[0];
    l.players[1].connected = false;
    const roster = startRound(l, () => 0);
    expect(roster.filter((r) => r.human).length).toBe(1);
    expect(roster.some((r) => r.name === BOT_NAMES[0])).toBe(false);
    expect(l.players[1].slot).toBe(-1);
  });
  it('rosterEntries marks people as players and carries characters and clients', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip');
    const e = rosterEntries(startRound(l));
    expect(e[0]).toMatchObject({ index: 0, isPlayer: true, character: 'bigBonk', client: 0 });
    expect(e.find((x) => !x.isPlayer)?.character).toBeUndefined();
    expect(e.map((x) => x.index)).toEqual(e.map((_, i) => i));
  });
  it('the lobby message is a copy', () => {
    const l = fresh();
    const m = lobbyMessage(l);
    m.players[0].name = 'changed';
    expect(l.players[0].name).toBe('Casey');
  });
});

describe('pause by anyone', () => {
  it('anyone pauses, anyone resumes, the first name stays', () => {
    let s = pauseRule({ by: null }, { kind: 'pause', who: 'Sunny', playing: true });
    expect(s.by).toBe('Sunny');
    s = pauseRule(s, { kind: 'pause', who: 'Robin', playing: true });
    expect(s.by).toBe('Sunny');
    s = pauseRule(s, { kind: 'resume', who: 'Robin', playing: true });
    expect(s.by).toBeNull();
    expect(pauseRule(s, { kind: 'resume', who: 'Casey', playing: true })).toBe(s);
  });
  it('outside play nothing pauses (and a stale pause clears)', () => {
    expect(pauseRule({ by: null }, { kind: 'pause', who: 'Sunny', playing: false }).by).toBeNull();
    expect(pauseRule({ by: 'Sunny' }, { kind: 'pause', who: 'Casey', playing: false }).by).toBeNull();
  });
});

describe('lobby: Free-for-All', () => {
  it('starts with the default player count, picks one, and never goes below the people in the room', () => {
    const l = fresh();
    expect(l.options.ffaSize).toBe(FFA.defaultSize);
    setOptions(l, { mode: 'ffa', ffaSize: 4 });
    expect(l.options).toMatchObject({ mode: 'ffa', ffaSize: 4 });
    setOptions(l, { ffaSize: 5 });
    expect(l.options.ffaSize).toBe(4);
    for (let id = 1; id <= 4; id++) joinLobby(l, id, `Kid ${id}`, 'pip', `token-kid-${id}`);
    // Five people: the next offered count that fits.
    expect(l.options.ffaSize).toBe(6);
    setOptions(l, { ffaSize: 4 });
    expect(l.options.ffaSize).toBe(6);
    expect(fitFfaSize(l, 8)).toBe(8);
  });

  it('gives every person a place in joining order (host first) and fills up with paint-bots to the count', () => {
    const l = fresh();
    setOptions(l, { mode: 'ffa', ffaSize: 6 });
    joinLobby(l, 1, 'Ana', 'pip', 'token-ana-123');
    joinLobby(l, 2, 'Pip', 'whiskers', 'token-pip-123');
    // Teams don't matter in Free-for-All: both guests on one team still get places.
    moveTeam(l, 1, 'teal');
    moveTeam(l, 2, 'teal');
    const roster = startRound(l, () => 0.5);
    expect(roster).toHaveLength(6);
    expect(roster.slice(0, 3).map((r) => [r.name, r.human])).toEqual([
      ['Casey', true],
      ['Ana', true],
      ['Pip', true],
    ]);
    expect(roster.slice(3).every((r) => !r.human && r.client === -1)).toBe(true);
    expect(new Set(roster.map((r) => r.name)).size).toBe(6);
    expect(l.players.map((p) => p.slot)).toEqual([0, 1, 2]);
  });

  it('a host that only runs the game takes no place; eight people fill the round with no bots', () => {
    const l = fresh();
    setOptions(l, { mode: 'ffa', ffaSize: 4 });
    setHostPlays(l, false);
    for (let id = 1; id <= 8; id++) joinLobby(l, id, `Kid ${id}`, 'pip', `token-kid-${id}`);
    expect(l.options.ffaSize).toBe(8);
    const roster = startRound(l, () => 0.5);
    expect(roster).toHaveLength(8);
    expect(roster.every((r) => r.human)).toBe(true);
    expect(roster.some((r) => r.name === 'Casey')).toBe(false);
  });

  it('a late joiner or a paint-bot taking over keeps the place, and so its score and colour (same index)', () => {
    const l = fresh();
    setOptions(l, { mode: 'ffa', ffaSize: 4 });
    joinLobby(l, 1, 'Ana', 'pip', 'token-ana-123');
    startRound(l, () => 0.5);
    const slot = l.players.find((p) => p.name === 'Ana')!.slot;
    leaveLobby(l, 1);
    const back = joinLobby(l, 7, 'Ana', 'pip', 'token-ana-123');
    expect(back.ok && back.player.slot).toBe(slot);
  });
});

describe('round settings and Hide-and-Seek', () => {
  it('go with the options, checked, start over with a new mode, and stay after a round', () => {
    const l = fresh();
    expect(l.options.settings).toEqual(defaultSettings('splat'));
    setOptions(l, { settings: { time: 600, score: 0 } });
    expect(lobbyMessage(l).options.settings).toMatchObject({ time: 600, score: 0 });
    setOptions(l, { settings: { time: 0 } });
    expect(l.options.settings).toMatchObject({ time: 0, score: 25 });
    setOptions(l, { mode: 'splat' });
    expect(l.options.settings.time).toBe(0);
    startRound(l);
    setOptions(l, { settings: { time: 120 } });
    expect(l.options.settings.time).toBe(0);
    backToLobby(l);
    expect(l.options.settings.time).toBe(0);
    setOptions(l, { mode: 'flag', settings: { score: 7 } });
    expect(l.options.settings).toEqual({ ...defaultSettings('flag'), score: 7 });
    // What the message carries is a copy.
    lobbyMessage(l).options.settings.score = 1;
    expect(l.options.settings.score).toBe(7);
  });

  it('puts everyone in joining order with paint-bots, and takes turns seeking, by device', () => {
    const l = fresh();
    joinLobby(l, 1, 'Sunny', 'pip', 'token-sunny');
    setOptions(l, { mode: 'hide', ffaSize: 4, settings: { seekers: 1 } });
    const seekersOf = () => {
      const r = startRound(l, () => 0);
      expect(r.map((x) => x.human)).toEqual([true, true, false, false]);
      backToLobby(l);
      return r.flatMap((x, i) => (x.team === 'pink' ? [i] : []));
    };
    expect(seekersOf()).toEqual([0]);
    expect(seekersOf()).toEqual([1]);
    expect(seekersOf()).toEqual([2]);
    expect(seekersOf()).toEqual([0]);
    // Sunny on a new connection (and with another name) is still Sunny.
    leaveLobby(l, 1);
    joinLobby(l, 5, 'P', 'pip', 'token-sunny');
    expect(seekersOf()).toEqual([1]);
    expect(JSON.stringify(lobbyMessage(l))).not.toContain('token');
  });
});

describe('the mini-map choice', () => {
  it('starts as given or on its default, changes one part at a time, goes out with the lobby and survives a round', () => {
    const l = fresh();
    expect(l.options.miniMap).toEqual({ on: true, mates: true, foes: false });
    setOptions(l, { miniMap: { foes: true } });
    setOptions(l, { miniMap: { mates: false }, mode: 'flag' });
    expect(lobbyMessage(l).options.miniMap).toEqual({ on: true, mates: false, foes: true });
    startRound(l);
    setOptions(l, { miniMap: { on: false } });
    backToLobby(l);
    expect(l.options.miniMap).toEqual({ on: true, mates: false, foes: true });
    setOptions(l, { miniMap: { on: 'no' as never } });
    expect(l.options.miniMap.on).toBe(true);
  });
});
