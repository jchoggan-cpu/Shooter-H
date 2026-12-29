import { GearLineup } from './GearLineup';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BOT_LEVELS, CTF, FFA, MATCH, type BotLevelId } from '../config/constants';
import { boardPills, placeLine } from '../game/match/ffaText';
import { formatClock } from '../game/match/matchState';
import { MAPS } from '../game/world/maps';
import { modeRules, useGameStore, type GameMode, type MatchMode } from '../state/gameStore';
import { CharacterPicker } from './CharacterPicker';
import { MiniMapChoices } from './MiniMap';
import { EndRoundButton, HideHelp, RoundChoices, RoundLine } from './RoundChoices';
import type { TouchPref } from '../input/touchMode';
import { CONTROLS_LABEL, CONTROLS_MODES, type ControlsMode } from '../input/controlsMode';
import { findSecureUrl, readTiltEnv, setTiltFix, tiltChosen, useTiltUi } from '../input/tiltInput';
import type { TiltFix } from '../input/tiltMath';
import { tiltNote, tiltStart } from '../input/tiltStatus';
import { session, useNetUi } from '../net/session';
import { sounds } from '../game/audio/engine';
import type { SoundReport } from '../game/audio/soundHealth';
import { playSwitch } from '../game/audio/gameSounds';
import { SOUND_LEVELS, type SoundLevel } from '../game/audio/mixing';

const CharacterLineup = lazy(() => import('./CharacterPreview').then((m) => ({ default: m.CharacterLineup })));
/** `?lineup` shows the whole roster side by side on the start screen (screenshots, comparing sizes);
 *  `?lineup=bots` shows a row of paint-bots instead, `?lineup=gear` every Step 2.6 gear toy. */
const lineupParam = new URLSearchParams(globalThis.location?.search ?? '').get('lineup');
const showLineup = lineupParam !== null;

/** The mode cards: a round in one of its match modes (Team Splat, Capture the Flag, Free-for-All, Hide-and-Seek), or Practice. */
export const MODES: { id: string; mode: GameMode; matchMode?: MatchMode; name: string; blurb: string }[] = [
  { id: 'splat', mode: 'team', matchMode: 'splat', name: 'Team Splat', blurb: 'Pink vs Teal with paint-bots. Paint out the other team to score!' },
  { id: 'flag', mode: 'team', matchMode: 'flag', name: 'Capture the Flag', blurb: "Grab the other team's flag and bring it home." },
  { id: 'ffa', mode: 'team', matchMode: 'ffa', name: 'Free-for-All', blurb: 'Everyone for themselves! Every paint-out is a point.' },
  { id: 'hide', mode: 'team', matchMode: 'hide', name: 'Hide-and-Seek', blurb: 'Find a good spot before the seekers look! Found? Now you seek too.' },
  { id: 'practice', mode: 'practice', name: 'Practice', blurb: 'Pop balloons and paint the practice buddies at your own pace.' },
];

/** How to play Capture the Flag, in a few friendly lines (start screen, get-ready screen, docs). */
export function FlagHelp({ short = false }: { short?: boolean }) {
  if (short)
    return (
      <p className="hint flag-help">
        Walk into the other team's flag to grab it, then bring it to your own base. Your own flag must be at home to
        capture!
      </p>
    );
  return (
    <ul className="hint flag-help">
      <li>
        <b>Grab:</b> walk into the other team's flag. No button needed!
      </li>
      <li>
        <b>Capture:</b> carry it to your own base pad while your own flag is at home.
      </li>
      <li>
        <b>Painted out?</b> You drop the flag. Walk into your own dropped flag to send it home, or it goes home by
        itself after {CTF.returnTime} seconds.
      </li>
      <li>
        <b>Carrying</b> makes you a little slower, so watch out! The arrow on screen shows where to go.
      </li>
    </ul>
  );
}

/** How to play Free-for-All, in a few friendly lines (start screen, get-ready screen, lobby, docs). */
export function FfaHelp({ short = false }: { short?: boolean }) {
  if (short)
    return (
      <p className="hint flag-help ffa-help">
        No teams: everyone is on their own, each with their own paint colour. Paint someone out to score a point.
      </p>
    );
  return (
    <ul className="hint flag-help ffa-help">
      <li>
        <b>No teams:</b> everyone is on their own, and everyone has their own paint colour.
      </li>
      <li>
        <b>Score:</b> paint someone out to get a point.
      </li>
      <li>
        <b>Painted out?</b> You come back somewhere far from everyone, with a moment of shield.
      </li>
      <li>
        <b>Watch out:</b> mines, balloons and stomps get everyone but you!
      </li>
    </ul>
  );
}

/** The picked mode in a line or two, where it needs one (lobbies, get-ready cards). */
export function ModeHelp({ mode }: { mode: MatchMode }) {
  if (mode === 'flag') return <FlagHelp short />;
  if (mode === 'ffa') return <FfaHelp short />;
  return mode === 'hide' ? <HideHelp short /> : null;
}

export const HANDICAP_LABEL: Record<number, string> = { 2: '2 (Dad mode)', 3: '3', 4: '4 (Kid mode)' };

/** A row of toggle buttons (one picked). */
export function Choice<T extends string | number>({ label, options, value, onPick }: { label: string; options: { id: T; name: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      <span className="choice-label">{label}</span>
      <div className="choice-options">
        {options.map((o) => (
          <button key={String(o.id)} type="button" role="radio" aria-checked={o.id === value} className={o.id === value ? 'chip selected' : 'chip'} onClick={() => onPick(o.id)}>
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Start screen: game mode, map, and for Team Splat the team size, bot level and the player's handicap. */
export function StartScreen({ onStart }: { onStart: () => void }) {
  const online = useNetUi((s) => s.online);
  const known = useNetUi((s) => s.known);
  const refused = useGameStore((s) => s.lockRefused);
  const mapId = useGameStore((s) => s.mapId);
  const mode = useGameStore((s) => s.mode);
  const matchMode = useGameStore((s) => s.matchMode);
  const settings = useGameStore((s) => s.settings[s.matchMode]);
  const miniMap = useGameStore((s) => s.miniMap);
  const teamSize = useGameStore((s) => s.teamSize);
  const ffaSize = useGameStore((s) => s.ffaSize);
  const botLevel = useGameStore((s) => s.botLevel);
  const handicap = useGameStore((s) => s.handicap);
  const touch = useGameStore((s) => s.touchMode);
  const touchPref = useGameStore((s) => s.touchPref);
  const store = useGameStore.getState;

  const play = () => {
    if (store().mode === 'team') store().startMatch();
    onStart();
  };

  // The options scroll; Play sits in a footer below them, so it never covers a choice on a short screen.
  return (
    <div className="overlay start">
      <div className="start-scroll">
        <h1 className="title">
          Splat <span>Squad</span>
        </h1>
        {/* Step 3b: everyone in one game: on the same Wi-Fi ("npm run host" on the computer), or online with a room code. */}
        <div className="together" role="group" aria-label="Play together">
          <button type="button" className="together-card" data-net="host" disabled={!known} onClick={() => session.host()}>
            <strong>Host a game</strong>
            <span>{online ? 'Play with friends anywhere: send them an invite link.' : 'Play together on home Wi-Fi: phones and tablets join this computer.'}</span>
          </button>
          <button type="button" className="together-card" data-net="join" disabled={!known} onClick={() => useNetUi.setState({ mode: 'joining', status: 'idle', error: null, left: null })}>
            <strong>Join a game</strong>
            <span>{online ? 'Got a code from a friend? Type it here.' : 'Someone is hosting? Type the address from their screen.'}</span>
          </button>
        </div>
        <div className="mode-picker" role="radiogroup" aria-label="Game mode">
          {MODES.map((m) => {
            const picked = m.mode === mode && (m.mode !== 'team' || m.matchMode === matchMode);
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                data-mode={m.id}
                aria-checked={picked}
                className={picked ? 'mode-card selected' : 'mode-card'}
                onClick={() => {
                  store().setMode(m.mode);
                  if (m.matchMode) store().setMatchMode(m.matchMode);
                }}
              >
                <strong>{m.name}</strong>
                <span>{m.blurb}</span>
              </button>
            );
          })}
        </div>
        {mode === 'team' && <RoundChoices mode={matchMode} settings={settings} players={ffaSize} onChange={(c) => store().setSettings(matchMode, c)} />}
        <MiniMapChoices mode={matchMode} practice={mode === 'practice'} value={miniMap} onChange={(c) => store().setMiniMap(c)} />
        {showLineup && (
          <div className="lineup-stage">
            <Suspense fallback={null}>
              {lineupParam === 'gear' ? <GearLineup /> : <CharacterLineup bots={lineupParam === 'bots'} />}
            </Suspense>
          </div>
        )}
        <CharacterPicker />
        <div className="map-picker" role="radiogroup" aria-label="Map">
          {MAPS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={m.id === mapId}
              className={m.id === mapId ? 'map-card selected' : 'map-card'}
              onClick={() => store().setMapId(m.id)}
            >
              <strong>{m.name}</strong>
              <span>{m.description}</span>
            </button>
          ))}
        </div>
        {mode === 'team' && (
          <div className="team-options">
            {matchMode === 'ffa' || matchMode === 'hide' ? (
              <Choice label="Players (you and paint-bots)" options={FFA.sizes.map((n) => ({ id: n, name: `${n} players` }))} value={ffaSize} onPick={(n) => store().setFfaSize(n)} />
            ) : (
              <Choice label="Teams" options={MATCH.teamSizes.map((n) => ({ id: n, name: `${n} vs ${n}` }))} value={teamSize} onPick={(n) => store().setTeamSize(n)} />
            )}
            <Choice
              label="Paint-bots"
              options={(Object.keys(BOT_LEVELS) as BotLevelId[]).map((id) => ({ id, name: BOT_LEVELS[id].label }))}
              value={botLevel}
              onPick={(id) => store().setBotLevel(id)}
            />
            {matchMode !== 'hide' && <Choice
              label="Splats to paint you out"
              options={MATCH.handicaps.map((n) => ({ id: n, name: HANDICAP_LABEL[n] ?? String(n) }))}
              value={handicap}
              onPick={(n) => store().setHandicap(n)}
            />}
          </div>
        )}
        <Choice<TouchPref>
          label="Touch controls"
          options={[
            { id: 'auto', name: 'Auto' },
            { id: 'on', name: 'On' },
            { id: 'off', name: 'Off' },
          ]}
          value={touchPref}
          onPick={(p) => store().setTouchPref(p)}
        />
        <SoundChoice />
        {mode === 'team' && matchMode === 'flag' && <FlagHelp />}
        {mode === 'team' && matchMode === 'ffa' && <FfaHelp />}
        {mode === 'team' && matchMode === 'hide' && <HideHelp />}
        {touch && <ControlsChoice />}
        {touch ? <TouchHelp /> : <KeyboardHelp />}
      </div>
      <div className="start-footer">
        <SoundOffNote />
        <button type="button" className="play" onClick={play}>
          Play on this device
        </button>
        {refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>}
      </div>
    </div>
  );
}

function KeyboardHelp() {
  return (
    <>
      <p className="hint">
        WASD to move · Mouse to look · Click to shoot paint · R to refill · Space to jump · Shift while moving forward
        to sprint · C to crouch · E for your skill · V to switch camera · Esc to pause
      </p>
      <p className="hint gear-hint">
        Gear: walk over the glowing pads to pick up toys · 1 / 2 or the mouse wheel to switch blaster · Q for the last
        one · G or right-click to throw a balloon, drop a mine or open a shield · F to swap for what you're standing on
      </p>
    </>
  );
}

/**
 * Step 3c: the touch Controls choice (Tilt / Thumbs / Classic) and Auto-splat (On / Off; Classic never has it), with
 * a note when tilt can't work here (a plain http page, no sensor, permission refused). On the start screen and the
 * pause screens (touch mode only). Picking any choice clears an old note (and an earlier "no" to tilt, so picking
 * Tilt again asks again at the next tap).
 */
/** Where tipping forward went: picking it turns tilt back the right way (for a phone that reports tilt turned). */
const TILT_FIX_LABELS: { id: TiltFix; name: string }[] = [
  { id: 'auto', name: 'None' },
  { id: 'right', name: 'Went right' },
  { id: 'left', name: 'Went left' },
  { id: 'back', name: 'Went back' },
];

export function ControlsChoice() {
  const controls = useGameStore((s) => s.controls);
  const autoSplat = useGameStore((s) => s.autoSplat);
  const note = useTiltUi((s) => s.note);
  const fix = useTiltUi((s) => s.fix);
  const secureUrl = useTiltUi((s) => s.secureUrl);
  const store = useGameStore.getState;
  // Before tilt has even started: say now if it can't work on this page.
  const env = readTiltEnv();
  const preview = controls === 'tilt' ? tiltStart(env, 'unknown') : 'idle';
  const early = preview === 'insecure' || preview === 'unsupported' ? tiltNote(preview, secureUrl) : null;
  const shown = note ?? early;
  // A plain http page: find out the secure address to name in the note.
  useEffect(() => {
    if (preview === 'insecure') findSecureUrl();
  }, [preview]);
  return (
    <div className="controls-choice">
      <Choice<ControlsMode>
        label="Controls"
        options={CONTROLS_MODES.map((id) => ({ id, name: CONTROLS_LABEL[id] }))}
        value={controls}
        onPick={(m) => {
          tiltChosen();
          store().setControls(m);
        }}
      />
      {controls !== 'classic' && (
        <Choice<'on' | 'off'>
          label="Auto-splat"
          options={[
            { id: 'on', name: 'On' },
            { id: 'off', name: 'Off' },
          ]}
          value={autoSplat ? 'on' : 'off'}
          onPick={(v) => store().setAutoSplat(v === 'on')}
        />
      )}
      {controls === 'tilt' && (
        <Choice<TiltFix>
          label="Tilt fix (if forward went the wrong way)"
          options={TILT_FIX_LABELS}
          value={fix}
          onPick={(f) => setTiltFix(f)}
        />
      )}
      {shown && (
        <p className="controls-note" role="status">
          {shown}
        </p>
      )}
    </div>
  );
}

function pickSound(l: SoundLevel) {
  useGameStore.getState().setSound(l);
  // At once (not after the next render), so the blaster cocking right after says how loud it is.
  sounds.setLevel(l);
  playSwitch('splatShot');
}

/** How loud the game is (start screen and every pause card; remembered on the device), and a button to try it out. */
export function SoundChoice() {
  const sound = useGameStore((s) => s.sound);
  const [report, setReport] = useState<SoundReport | 'listening' | null>(null);
  const alive = useRef(true);
  // On a short screen the answer would come up below the edge.
  const line = useRef<HTMLParagraphElement>(null);
  // (In braces: newer browsers' scrollIntoView returns a promise, which React would take for a clean-up function.)
  useEffect(() => {
    line.current?.scrollIntoView({ block: 'nearest' });
  }, [report]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const test = async () => {
    if (report === 'listening') return;
    setReport('listening');
    const r = await sounds.test();
    if (alive.current) setReport(r);
  };
  return (
    <div className="sound-choice">
      <Choice<SoundLevel>
        label="Sound"
        options={[...SOUND_LEVELS]}
        value={sound}
        onPick={(l) => {
          setReport(null);
          pickSound(l);
        }}
      />
      <button type="button" className="chip sound-test" onClick={() => void test()}>
        Test sound
      </button>
      {report && (
        <p className="sound-report" role="status" ref={line}>
          {report === 'listening' ? 'Listen: a beep, then three paint shots…' : report.text}
          <small>{report === 'listening' ? '\u00a0' : report.code}</small>
        </p>
      )}
    </div>
  );
}

/** Beside Play while the sound is Off (easily tapped by accident, and remembered): says so, and turns it on. */
export function SoundOffNote() {
  const off = useGameStore((s) => s.sound === 'off');
  if (!off) return null;
  return (
    <button type="button" className="chip sound-off" onClick={() => pickSound('full')}>
      Sound is Off: tap to turn it on
    </button>
  );
}

/** Step 3a: the touch controls explained in a few friendly lines (phones and tablets); Step 3c per Controls choice. */
function TouchHelp() {
  const controls = useGameStore((s) => s.controls);
  const autoSplat = useGameStore((s) => s.autoSplat);
  if (controls === 'tilt')
    return (
      <ul className="hint touch-help">
        <li>
          <b>Move:</b> tilt the phone: tip the top away to walk forward, towards you to back up, sideways to step sideways.
          Tip further to run. Hold it however is comfy: the angle when the round starts (or you come back from Pause) counts as standing still. Until tilt
          is working (or if it can't), your left thumb moves you, like Thumbs.
        </li>
        <li>
          <b>Look:</b> drag anywhere that isn't a button. <b>Centre</b> (or a quick double tap) makes the way you hold it now
          count as standing still.
        </li>
        <li>
          {autoSplat ? (
            <>
              <b>Auto-splat:</b> in rounds with paint-bots, paint shoots by itself while the crosshair is on someone from the other team (in Free-for-All, anyone else; never in Hide-and-Seek). The small{' '}
              <b>Splat!</b> button shoots too.
            </>
          ) : (
            <>
              <b>Splat!</b> hold the button to shoot paint.
            </>
          )}{' '}
          <b>Jump</b>, the <b>star</b> (your skill), <b>Extra</b>, <b>Switch</b> and the camera button sit round it; <b>II</b>{' '}
          pauses. No Crouch or Refill button with tilt (your tank refills by itself when it runs dry): pick Thumbs for those.
        </li>
      </ul>
    );
  return (
    <ul className="hint touch-help">
      <li>
        <b>Move:</b> put your left thumb down anywhere on the left and slide it. Push all the way to run.
      </li>
      <li>
        <b>Look:</b> drag your right thumb anywhere on the right.
      </li>
      <li>
        {controls === 'thumbs' && autoSplat ? (
          <>
            <b>Auto-splat:</b> in rounds with paint-bots, paint shoots by itself while the crosshair is on someone from the other team (in Free-for-All, anyone else; never in Hide-and-Seek). <b>Splat!</b> shoots too (slide it to aim).
          </>
        ) : (
          <>
            <b>Splat!</b> hold the big button to shoot paint (slide it to aim too).
          </>
        )}{' '}
        <b>Jump</b> is next to it.
      </li>
      <li>
        <b>Star:</b> your skill · <b>Extra:</b> balloon, mine or shield · <b>Switch:</b> change blaster · <b>Crouch</b> ·{' '}
        <b>Refill</b> · <b>Behind:</b> camera behind you · <b>Swap</b> shows up when you stand on gear · <b>II</b> pauses. With a mouse? Just click: the game switches to
        mouse controls (Touch controls: Auto).
      </li>
    </ul>
  );
}

/** A round paused (Esc, or the touch Pause button): the score so far, back in, or back to the menu. Bots and the clock wait. */
export function PauseScreen({ onResume }: { onResume: () => void }) {
  const refused = useGameStore((s) => s.lockRefused);
  const touch = useGameStore((s) => s.touchMode);
  const roundMode = useGameStore((s) => s.roundMode);
  return (
    <div className="overlay pause">
      <h1>Paused</h1>
      <p className="round-mode">{modeRules(roundMode).name}</p>
      <PauseScore />
      <button type="button" className="play" onClick={onResume}>
        Resume
      </button>
      <EndRoundButton />
      <button type="button" className="secondary" onClick={() => useGameStore.getState().backToMenu()}>
        Back to menu
      </button>
      <SoundChoice />
      {touch && <ControlsChoice />}
      {refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>}
    </div>
  );
}

/** Team Splat chosen but the mouse not captured yet (the browser is still granting it, or refused): click to start. */
export function ReadyScreen({ onStart }: { onStart: () => void }) {
  const refused = useGameStore((s) => s.lockRefused);
  const touch = useGameStore((s) => s.touchMode);
  const roundMode = useGameStore((s) => s.roundMode);
  return (
    <div className="overlay pause">
      <h1>Get ready!</h1>
      <p className="round-mode">{modeRules(roundMode).name}</p>
      <RoundLine />
      <ModeHelp mode={roundMode} />
      <button type="button" className="play" onClick={onStart}>
        {touch ? 'Tap to start' : 'Click to start'}
      </button>
      <button type="button" className="secondary" onClick={() => useGameStore.getState().backToMenu()}>
        Back to menu
      </button>
      {refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>}
    </div>
  );
}

/**
 * The score on every pause card (this one, and the home Wi-Fi cards in NetScreens.tsx): Pink against Teal with the
 * clock, or in Free-for-All your place and the leader (or whoever is next to you), and what the round is played to
 * (a phone held upright has no room for that while playing).
 */
export function PauseScore() {
  return (
    <>
      <PauseNumbers />
      <RoundLine />
    </>
  );
}

function PauseNumbers() {
  const scores = useGameStore((s) => s.scores);
  const clock = useGameStore((s) => s.clock);
  const roundMode = useGameStore((s) => s.roundMode);
  const hide = useGameStore((s) => s.hide);
  if (roundMode === 'ffa') return <FfaPauseScore clock={clock} />;
  if (hide)
    return (
      <div className="pause-score">
        <span className="team-pink">Seekers {hide.seekers}</span>
        <span className="pause-clock">{formatClock(clock)}</span>
        <span className="team-teal">{hide.hidden} Hidden</span>
      </div>
    );
  return (
    <div className="pause-score">
      <span className="team-pink">Pink {scores.pink}</span>
      <span className="pause-clock">{formatClock(clock)}</span>
      <span className="team-teal">{scores.teal} Teal</span>
    </div>
  );
}

function FfaPauseScore({ clock }: { clock: number }) {
  const board = useGameStore((s) => s.board);
  const myIndex = useGameStore((s) => s.myIndex);
  const watching = useGameStore((s) => s.net.role === 'host') && myIndex < 0;
  const { mine, other } = boardPills(board, watching ? -1 : myIndex);
  return (
    <div className="pause-score ffa-pause" data-testid="ffa-pause">
      <span style={{ color: mine?.color }}>{mine ? (watching ? `${mine.name} ${mine.points}` : `You: ${placeLine(mine)}`) : ''}</span>
      <span className="pause-clock">{formatClock(clock)}</span>
      <span style={{ color: other?.color }}>{other ? `${other.name} ${other.points}` : ''}</span>
    </div>
  );
}
