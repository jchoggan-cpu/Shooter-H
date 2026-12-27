import type { ReactElement } from 'react';
import { formatClock } from '../game/match/matchState';
import { net } from '../net/link';
import { session, useNetUi } from '../net/session';
import { modeRules, useGameStore } from '../state/gameStore';
import { FlagHelp } from './StartScreen';
import { TeamHud } from './TeamHud';
import { ControlsChoice } from './StartScreen';

/**
 * Step 3b, the cards of a home Wi-Fi round: the synced get-ready countdown, "Paused by Piper" (anyone can resume),
 * "Waiting for the host's screen" (its window was hidden), "Jump back in" when this device let go of the controls
 * while the round goes on, "The host left", and the watch bar of a host that only runs the game.
 */
export function NetPlaying({ onStart, hud }: { onStart: () => void; hud: ReactElement }) {
  const watching = useNetUi((s) => s.watching);
  const locked = useGameStore((s) => s.pointerLocked);
  const net = useGameStore((s) => s.net);
  const touch = useGameStore((s) => s.touchMode);
  const refused = useGameStore((s) => s.lockRefused);
  const scores = useGameStore((s) => s.scores);
  const clock = useGameStore((s) => s.clock);
  const roundMode = useGameStore((s) => s.roundMode);
  const leaveLabel = net.role === 'host' ? 'Stop hosting' : 'Leave';
  const warn = refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>;
  const score = (
    <div className="pause-score">
      <span className="team-pink">Pink {scores.pink}</span>
      <span className="pause-clock">{formatClock(clock)}</span>
      <span className="team-teal">{scores.teal} Teal</span>
    </div>
  );

  if (net.hostAway)
    return (
      <div className="overlay pause" data-net="host-hidden">
        <h1>Paused</h1>
        <p className="paused-by">Waiting for the host's screen…</p>
        <p>The game window on the computer is hidden or the computer went to sleep. It carries on when the window is back.</p>
        {score}
        <button type="button" className="secondary" onClick={() => session.leave()}>
          {leaveLabel}
        </button>
      </div>
    );

  if (net.pausedBy)
    return (
      <div className="overlay pause" data-net="paused">
        <h1>Paused</h1>
        <p className="round-mode">{modeRules(roundMode).name}</p>
        <p className="paused-by">Paused by {net.pausedBy}</p>
        {score}
        <button
          type="button"
          className="play"
          onClick={() => {
            session.resume();
            onStart();
          }}
        >
          Resume for everyone
        </button>
        <button type="button" className="secondary" onClick={() => session.leave()}>
          {leaveLabel}
        </button>
        {touch && <ControlsChoice />}
        {warn}
      </div>
    );

  // A host that only runs the game: the round on the big screen, with the watch bar.
  if (watching && net.started) return <WatchBar />;

  if (!net.started) {
    // Waiting for everyone's map to load, then 3, 2, 1. Capturing the controls now means being ready at "Go!".
    if (locked || watching)
      return (
        <>
          {watching ? <TeamHud watching /> : hud}
          <div className="countdown" aria-live="assertive">
            {net.countdown ?? '…'}
          </div>
        </>
      );
    return (
      <div className="overlay pause" data-net="ready">
        <h1>Get ready!</h1>
        <p className="round-mode">{modeRules(roundMode).name}</p>
        {roundMode === 'flag' && <FlagHelp short />}
        <p className="countdown-inline" aria-live="assertive">
          {net.countdown !== null ? `Starting in ${net.countdown}…` : 'Waiting for everyone to load the map…'}
        </p>
        <button type="button" className="play" onClick={onStart}>
          {touch ? 'Tap to get ready' : 'Click to get ready'}
        </button>
        <button type="button" className="secondary" onClick={() => session.leave()}>
          {leaveLabel}
        </button>
        {warn}
      </div>
    );
  }

  if (locked) return hud;
  // The round goes on without this device's controls (the game took them back for a moment).
  return (
    <div className="overlay pause" data-net="away">
      <h1>The game is on!</h1>
      {score}
      <button type="button" className="play" onClick={onStart}>
        Jump back in
      </button>
      <button type="button" className="secondary" onClick={() => session.pause()}>
        Pause for everyone
      </button>
      <button type="button" className="secondary" onClick={() => session.leave()}>
        {leaveLabel}
      </button>
      {touch && <ControlsChoice />}
      {warn}
    </div>
  );
}

/** The watching host's bar: who the camera follows (or the whole map), pause for everyone, stop hosting. */
function WatchBar() {
  const watch = useNetUi((s) => s.watch);
  const roster = net.setup?.roster ?? [];
  const n = roster.length;
  const step = (d: number) => useNetUi.setState({ watch: ((watch + 1 + d + (n + 1)) % (n + 1)) - 1 });
  const who = watch >= 0 ? roster[watch] : null;
  return (
    <>
      <TeamHud watching />
      <div className="watch-bar" data-net="watching">
        <button type="button" className="secondary" onClick={() => step(-1)} aria-label="Previous player">
          ◀
        </button>
        <span className={`watch-who ${who ? `team-${who.team}` : ''}`}>{who ? `Watching ${who.name}` : 'Watching the whole map'}</span>
        <button type="button" className="secondary" onClick={() => step(1)} aria-label="Next player">
          ▶
        </button>
        <button type="button" className="secondary" onClick={() => session.pause()}>
          Pause for everyone
        </button>
        <button type="button" className="secondary" onClick={() => session.leave()}>
          Stop hosting
        </button>
      </div>
    </>
  );
}

/** The host's game stopped (or a guest lost it for good): a friendly card back to the start screen. */
export function HostLeftCard({ why }: { why: 'left' | 'lost' | 'stopped' }) {
  const text =
    why === 'left'
      ? 'The host left the game.'
      : why === 'lost'
        ? "Couldn't reach the host's computer for a minute, so a paint-bot is playing your place. Is the computer still on, and on the same Wi-Fi? Join again on this device to get your place back."
        : 'The game on this computer stopped (was the "npm run host" window closed?).';
  return (
    <div className="overlay pause" data-net="host-left">
      <h1>{why === 'left' ? 'The host left' : 'Game over for now'}</h1>
      <p className="paused-by">{text}</p>
      <button type="button" className="play" onClick={() => session.leave()}>
        Back to the start screen
      </button>
    </div>
  );
}
