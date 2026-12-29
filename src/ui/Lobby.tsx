import { useEffect, useMemo, useState } from 'react';
import { encode } from 'uqr';
import { askTiltPermission } from '../input/tiltInput';
import { BOT_LEVELS, FFA, MATCH, NET, TEAM_COLORS, type BotLevelId } from '../config/constants';
import { getCharacter } from '../game/characters/characters';
import { ffaColor, ffaColorName, TEAM_NAMES, TEAMS } from '../game/match/teams';
import { MAPS } from '../game/world/maps';
import type { LobbyPlayerMsg } from '../net/protocol';
import { inviteLink, showRoomCode } from '../net/roomCode';
import { session, useNetUi } from '../net/session';
import { isTouchMode, modeRules, useGameStore, type MatchMode } from '../state/gameStore';
import { CharacterPicker } from './CharacterPicker';
import { Choice, HANDICAP_LABEL, ModeHelp, MODES } from './StartScreen';
import { RoundChoices } from './RoundChoices';
import { MiniMapChoices } from './MiniMap';
import { miniMapLine } from '../game/minimap/miniMapOptions';
import { settingsLine } from '../game/match/roundSettings';

/**
 * Step 3b, the play-together screens before a round (online, an invite link and a room code take the address's place): the host's lobby (the address to type on the phones, with a QR
 * code for the iPhone / iPad Camera app, who joined, teams, handicaps, game mode, map and bots, Play), the join
 * form, and a guest's view of the lobby while it waits for Play.
 */
export function Lobby() {
  const mode = useNetUi((s) => s.mode);
  const lobby = useNetUi((s) => s.lobby);
  const status = useNetUi((s) => s.status);
  const known = useNetUi((s) => s.known);
  if (mode === 'hosting') return <HostLobby />;
  if (lobby && status !== 'idle') return <GuestLobby />;
  // Keyed: the form's first value depends on whether this is the internet version.
  return <JoinForm key={String(known)} />;
}

/** A QR code drawn as an SVG (made here, no network). */
function QrCode({ text }: { text: string }) {
  const qr = useMemo(() => encode(text, { ecc: 'M', border: 2 }), [text]);
  const n = qr.size;
  let d = '';
  qr.data.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) d += `M${x} ${y}h1v1h-1z`;
    }),
  );
  return (
    <svg className="qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR code with the game's address" shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#ffffff" />
      <path d={d} fill="#1b1030" />
    </svg>
  );
}

/** Your name, remembered on this device. */
function NameField({ onDone, shown }: { onDone?: () => void; shown?: string }) {
  const online = useNetUi((s) => s.online);
  const name = useGameStore((s) => s.playerName);
  return (
    <label className="name-field">
      <span className="choice-label">{online ? 'Your nickname (not your full name)' : 'Your name'}</span>
      <input
        type="text"
        value={name}
        maxLength={NET.maxName}
        autoComplete="nickname"
        placeholder={online ? 'A nickname' : 'Type your name'}
        onChange={(e) => useGameStore.getState().setPlayerName(e.target.value)}
        onBlur={onDone}
      />
      {online && shown?.startsWith('Player') && !!name.trim() && !name.trim().toLowerCase().startsWith('player') && (
        <span className="hint" data-testid="name-swapped">
          Your friends see you as {shown}. Try another nickname if that isn't what you want.
        </span>
      )}
    </label>
  );
}

function PlayerChip({ p, me, onTap, children, round, color, colorName }: { p: LobbyPlayerMsg; me: boolean; onTap?: () => void; children?: React.ReactNode; round: boolean; color?: string; colorName?: string }) {
  const c = getCharacter(p.character);
  const note = p.host ? 'host' : !p.connected ? 'gone' : p.away ? 'away' : round && p.slot < 0 ? 'next round' : null;
  return (
    <li className={`lobby-player${me ? ' me' : ''}`} style={{ borderColor: color ?? TEAM_COLORS[p.team] }}>
      <button type="button" className="lobby-player-name" onClick={onTap} disabled={!onTap} title={onTap ? 'Tap to switch team' : undefined}>
        <strong>{p.name}</strong>
        <span>
          {c.name}
          {colorName ? ` · ${colorName}` : ''}
          {note ? ` · ${note}` : ''}
        </span>
      </button>
      {children}
    </li>
  );
}

/** The host's handicap chips for one person. */
function HandicapChips({ p }: { p: LobbyPlayerMsg }) {
  return (
    <div className="handicap-chips" role="radiogroup" aria-label={`Splats to paint ${p.name} out`}>
      {MATCH.handicaps.map((n) => (
        <button key={n} type="button" role="radio" aria-checked={p.handicap === n} className={p.handicap === n ? 'chip selected' : 'chip'} onClick={() => session.setHandicap(p.id, n)}>
          {HANDICAP_LABEL[n] ?? n}
        </button>
      ))}
    </div>
  );
}

/**
 * Free-for-All: no team columns, one list of everyone, each edged in the colour they will paint with (places go in
 * this order, `startRound`; during a round, their place's colour).
 */
function Everyone({ players, myId, host, round, hide }: { players: LobbyPlayerMsg[]; myId: number; host: boolean; round: boolean; hide: boolean }) {
  const playing = players.filter((p) => !p.host || p.plays !== false);
  // Numbered like startRound: only people who play and are still connected take a place, in this order.
  const order = playing.filter((p) => p.connected).map((p) => p.id);
  const placeOf = (p: LobbyPlayerMsg) => (round ? p.slot : order.indexOf(p.id));
  return (
    <div className="lobby-team lobby-ffa" data-testid="lobby-ffa">
      <h3>{hide ? 'Everyone takes turns seeking' : 'Everyone for themselves'}</h3>
      <ul>
        {playing.map((p) => (
          <PlayerChip key={p.id} p={p} me={p.id === myId} round={round} color={hide ? TEAM_COLORS.teal : placeOf(p) >= 0 ? ffaColor(placeOf(p)) : '#8a8496'} colorName={!hide && placeOf(p) >= 0 ? ffaColorName(placeOf(p)) : undefined}>
            {host && !hide && <HandicapChips p={p} />}
          </PlayerChip>
        ))}
      </ul>
    </div>
  );
}

/** Modes without fixed teams list everyone together: Free-for-All in their own colours, Hide-and-Seek plainly. */
const soloMode = (mode?: MatchMode) => (mode === 'ffa' || mode === 'hide' ? mode : undefined);

function Teams({ players, myId, host, round, solo }: { players: LobbyPlayerMsg[]; myId: number; host: boolean; round: boolean; solo?: 'ffa' | 'hide' }) {
  if (solo) return <Everyone players={players} myId={myId} host={host} round={round} hide={solo === 'hide'} />;
  return (
    <div className="lobby-teams">
      {TEAMS.map((team) => (
        <div key={team} className="lobby-team">
          <h3 style={{ color: TEAM_COLORS[team] }}>{TEAM_NAMES[team]}</h3>
          <ul>
            {players
              .filter((p) => p.team === team && (!p.host || p.plays !== false))
              .map((p) => (
                <PlayerChip
                  key={p.id}
                  p={p}
                  me={p.id === myId}
                  round={round}
                  onTap={host ? () => session.moveTeam(p.id) : p.id === myId ? () => session.askTeam(team === 'pink' ? 'teal' : 'pink') : undefined}
                >
                  {host && <HandicapChips p={p} />}
                </PlayerChip>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function HostLobby() {
  const lobby = useNetUi((s) => s.lobby);
  const plain = useNetUi((s) => s.addresses);
  const secure = useNetUi((s) => s.secureAddresses);
  // Step 3c: phones should use the secure (https) address when there is one: tilt to move needs it.
  const addresses = secure.length ? secure : plain;
  const status = useNetUi((s) => s.status);
  const error = useNetUi((s) => s.error);
  const characterId = useGameStore((s) => s.characterId);
  // The host's own pick shows in its lobby too.
  useEffect(() => session.hostProfile(), [characterId]);
  const best = addresses[0];
  const bare = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const shown = best ? (secure.length ? best.url.replace(/\/$/, '') : bare(best.url)) : null;
  const online = useNetUi((s) => s.online);
  const o = lobby?.options;
  const hostPlays = lobby?.players.find((p) => p.host)?.plays !== false;
  return (
    <div className="overlay start lobby">
      <div className="start-scroll">
        <h1 className="title">
          Play <span>together</span>
        </h1>
        {status !== 'open' && !error && <p className="hint">Getting the game ready…</p>}
        {error && <p className="warn">{error}</p>}
        <div className="join-card">
          {online ? (
            <Invite />
          ) : best ? (
            <>
              <p className="join-how">On each phone or tablet (same Wi-Fi), open Safari and type:</p>
              <p className="join-address" data-testid="join-address">
                {shown}
              </p>
              <QrCode text={`${best.url}?join`} />
              <p className="hint">Or point the Camera app at the code.</p>
              {secure.length > 0 && (
                <p className="hint" data-testid="secure-hint">
                  The first time, the phone warns that the connection is not private: that is expected (this computer made its own certificate). iPhone: Show Details, then "visit this website". Android: Advanced, then Proceed.
                </p>
              )}
              {addresses.length > 1 && <p className="hint">Not working? Try {addresses.slice(1, 3).map((a) => (secure.length ? a.url.replace(/\/$/, '') : bare(a.url))).join(' or ')}</p>}
            </>
          ) : (
            <p className="hint">Couldn't find this computer's Wi-Fi address. Is it on Wi-Fi? (The window where you typed "npm run host" shows it too.)</p>
          )}
        </div>
        <label className="host-plays">
          <input type="checkbox" data-net="host-plays" checked={hostPlays} onChange={(e) => session.setHostPlays(e.target.checked)} />
          {online ? 'Play on this device too' : 'Play on this computer too'}
        </label>
        {!hostPlays && <p className="hint">{online ? 'This device' : 'This computer'} only runs the game and shows it (you can play on your phone: join with your own name).</p>}
        {hostPlays && (
          <>
            <NameField onDone={() => session.hostProfile()} shown={lobby?.players.find((p) => p.host)?.name} />
            <CharacterPicker />
          </>
        )}
        {lobby && <Teams players={lobby.players} myId={0} host round={lobby.phase === 'round'} solo={soloMode(o?.mode)} />}
        <p className="hint">
          {lobby?.players.filter((p) => !p.host || p.plays !== false).length ?? 1} of {NET.maxPlayers} players.{' '}
          {soloMode(o?.mode) ? 'Paint-bots fill up to the number of players.' : 'Tap a name to move them to the other team; paint-bots fill the empty places.'}
        </p>
        {o && (
          <>
            <div className="mode-picker lobby-modes" role="radiogroup" aria-label="Game mode">
              {MODES.filter((m) => m.matchMode).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  data-lobby-mode={m.matchMode}
                  aria-checked={m.matchMode === o.mode}
                  className={m.matchMode === o.mode ? 'mode-card selected' : 'mode-card'}
                  onClick={() => session.setOptions({ mode: m.matchMode })}
                >
                  <strong>{m.name}</strong>
                  <span>{m.blurb}</span>
                </button>
              ))}
            </div>
            <RoundChoices mode={o.mode} settings={o.settings} players={o.ffaSize} online={online} onChange={(settings) => session.setOptions({ settings })} />
            <MiniMapChoices mode={o.mode} value={o.miniMap} onChange={(miniMap) => session.setOptions({ miniMap })} />
            <ModeHelp mode={o.mode} />
            <div className="map-picker" role="radiogroup" aria-label="Map">
              {MAPS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={m.id === o.mapId} className={m.id === o.mapId ? 'map-card selected' : 'map-card'} onClick={() => session.setOptions({ mapId: m.id })}>
                  <strong>{m.name}</strong>
                  <span>{m.description}</span>
                </button>
              ))}
            </div>
            <div className="team-options">
              {soloMode(o.mode) ? (
                <Choice label="Players (people and paint-bots)" options={FFA.sizes.map((n) => ({ id: n, name: `${n} players` }))} value={o.ffaSize} onPick={(n) => session.setOptions({ ffaSize: n })} />
              ) : (
                <Choice label="Teams" options={MATCH.teamSizes.map((n) => ({ id: n, name: `${n} vs ${n}` }))} value={o.teamSize} onPick={(n) => session.setOptions({ teamSize: n })} />
              )}
              <Choice
                label="Paint-bots"
                options={(Object.keys(BOT_LEVELS) as BotLevelId[]).map((id) => ({ id, name: BOT_LEVELS[id].label }))}
                value={o.level as BotLevelId}
                onPick={(id) => session.setOptions({ level: id })}
              />
            </div>
          </>
        )}
      </div>
      <div className="start-footer">
        <button type="button" className="play" onClick={() => session.play()} disabled={!lobby || status !== 'open'}>
          Play
        </button>
        <div className="lobby-buttons">
          {!soloMode(o?.mode) && (
            <button type="button" className="secondary" onClick={() => session.balance()} disabled={!lobby}>
              Balance teams
            </button>
          )}
          <button type="button" className="secondary" onClick={() => session.leave()}>
            Stop hosting
          </button>
        </div>
      </div>
    </div>
  );
}

/** Online: how friends get in. The link opens the join form with the code already filled in. */
function Invite() {
  const room = useNetUi((s) => s.room);
  const status = useNetUi((s) => s.status);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const link = inviteLink(globalThis.location.origin, room);
  if (status === 'reconnecting') return <p className="warn">Your internet connection dropped. Getting back in…</p>;
  if (!room || status !== 'open') return <p className="hint">Opening your private room…</p>;
  const canShare = typeof navigator.share === 'function' && isTouchMode();
  const send = async () => {
    if (canShare) {
      try {
        await navigator.share({ title: 'Splat Squad', text: `Play Splat Squad with me! Room code: ${showRoomCode(room)}`, url: link });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };
  return (
    <>
      <p className="join-how">Send this to the friends you want to play with:</p>
      <button type="button" className="secondary invite-button" data-testid="invite" onClick={() => void send()}>
        {canShare ? 'Send invite link' : copied === 'yes' ? 'Link copied!' : 'Copy invite link'}
      </button>
      {copied === 'failed' && (
        <p className="invite-link" data-testid="invite-link">
          {link}
        </p>
      )}
      <p className="join-how">Or they open {globalThis.location.host}, tap Join a game and type:</p>
      <p className="join-address" data-testid="room-code">
        {showRoomCode(room)}
      </p>
      <QrCode text={link} />
      <p className="hint">Next to you? They can point their camera at the square.</p>
      <p className="hint">Only people with the link or code can join. The game runs on this device, so keep this page open while everyone plays.</p>
    </>
  );
}

function JoinForm() {
  const status = useNetUi((s) => s.status);
  const error = useNetUi((s) => s.error);
  const online = useNetUi((s) => s.online);
  const room = useNetUi((s) => s.room);
  const [address, setAddress] = useState(() => (online ? (room ? showRoomCode(room) : '') : (globalThis.location?.host ?? '')));
  const busy = status === 'connecting' || status === 'reconnecting';
  return (
    <div className="overlay start lobby">
      <div className="start-scroll">
        <h1 className="title">
          Join <span>a game</span>
        </h1>
        <label className="name-field">
          <span className="choice-label">{online ? 'Room code' : "The address on the host's screen"}</span>
          {online ? (
            <input type="text" className="room-code-input" data-testid="room-code-input" value={address} autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} placeholder="CFH 479" onChange={(e) => setAddress(e.target.value)} />
          ) : (
            <input type="text" value={address} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="192.168.1.23:4173" onChange={(e) => setAddress(e.target.value)} />
          )}
        </label>
        <NameField />
        <CharacterPicker />
        {error && <p className="warn">{error}</p>}
        {busy && <p className="hint">Connecting…</p>}
      </div>
      <div className="start-footer">
        <button type="button" className="play" disabled={busy} onClick={() => {
            askTiltPermission(); // Step 3c: a tap, so iOS may ask for the motion permission now (Tilt controls)
            session.join(address);
          }}>
          Join
        </button>
        <div className="lobby-buttons">
          <button type="button" className="secondary" onClick={() => session.leave()}>
            Back
          </button>
        </div>
      </div>
    </div>
  );
}

function GuestLobby() {
  const lobby = useNetUi((s) => s.lobby)!;
  const myId = useNetUi((s) => s.myId);
  const hostLost = useNetUi((s) => s.hostLost);
  const status = useNetUi((s) => s.status);
  const error = useNetUi((s) => s.error);
  const characterId = useGameStore((s) => s.characterId);
  useEffect(() => session.guestProfile(), [characterId]);
  const host = lobby.players.find((p) => p.host);
  const mine = lobby.players.find((p) => p.id === myId);
  const map = MAPS.find((m) => m.id === lobby.options.mapId);
  return (
    <div className="overlay start lobby">
      <div className="start-scroll">
        <h1 className="title">
          You're <span>in!</span>
        </h1>
        {hostLost ? <p className="warn">The host's connection dropped for a moment. Waiting for them…</p> : status === 'reconnecting' && <p className="warn">Lost the connection for a moment: trying again…</p>}
        {error && <p className="warn">{error}</p>}
        <p className="join-how" data-testid="guest-waiting">
          {lobby.phase === 'round' && mine && mine.slot < 0
            ? `A round is on right now: you'll play in the next one.`
            : `Waiting for ${host?.name ?? 'the host'} to press Play.`}
        </p>
        <p className="hint" data-testid="guest-options">
          <b className="lobby-mode">{modeRules(lobby.options.mode ?? 'splat').name}</b> · {map?.name ?? 'Map'} ·{' '}
          {soloMode(lobby.options.mode) ? `${lobby.options.ffaSize ?? FFA.defaultSize} players` : `${lobby.options.teamSize} vs ${lobby.options.teamSize}`} ·{' '}
          {BOT_LEVELS[lobby.options.level as BotLevelId]?.label ?? ''} paint-bots
        </p>
        <p className="round-line" data-testid="guest-settings">{settingsLine(lobby.options.mode, lobby.options.settings)}</p>
        <p className="round-line" data-testid="guest-mini-map">{miniMapLine(lobby.options.mode, lobby.options.miniMap)}</p>
        <ModeHelp mode={lobby.options.mode} />
        <Teams players={lobby.players} myId={myId} host={false} round={lobby.phase === 'round'} solo={soloMode(lobby.options.mode)} />
        {!soloMode(lobby.options.mode) && <p className="hint">Tap your own name to switch team.</p>}
        <NameField onDone={() => session.guestProfile()} shown={mine?.name} />
        <CharacterPicker />
      </div>
      <div className="start-footer">
        <div className="lobby-buttons">
          <button type="button" className="secondary" onClick={() => session.leave()}>
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}
