import type { ReactElement } from 'react';
import { paintColorOf } from '../game/match/teams';
import { net } from '../net/link';
import { session, useNetUi } from '../net/session';
import { modeRules, useGameStore } from '../state/gameStore';
import { ModeHelp, PauseScore } from './StartScreen';
import { EndRoundButton, RoundLine } from './RoundChoices';
import { TeamHud } from './TeamHud';
import { ControlsChoice, SoundChoice, SoundOffNote } from './StartScreen';

/**
 * Step 3b, the cards of a home Wi-Fi round: the synced get-ready countdown, "Paused by Sunny" (anyone can resume),
 * "Waiting for the host's screen" (its window was hidden), "Jump back in" when this device let go of the controls
 * while the round goes on, "The host left", and the watch bar of a host that only runs the game.
 */
export function NetPlaying({ onStart, hud }: { onStart: () => void; hud: ReactElement }) {
  const watching = useNetUi((s) => s.watching);
  const locked = useGameStore((s) => s.pointerLocked);
  const net = useGameStore((s) => s.net);
  const touch = useGameStore((s) => s.touchMode);
  const refused = useGameStore((s) => s.lockRefused);
  const roundMode = useGameStore((s) => s.roundMode);
  const leaveLabel = net.role === 'host' ? 'Stop hosting' : 'Leave';
  const warn = refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>;
  const score = <PauseScore />;
  const online = useNetUi((s) => s.online);
  const hostLost = useNetUi((s) => s.hostLost);

  // Online: the host's internet connection broke; the room waits for it.
  if (hostLost)
    return (
      <div className="overlay pause" data-net="host-lost">
        <h1>Hang on!</h1>
        <p className="paused-by">{net.role === 'host' ? 'Your internet connection dropped. Getting back in…' : "The host's connection dropped. Waiting for them…"}</p>
        <p>The game is paused and everyone keeps their place.</p>
        {score}
        <button type="button" className="secondary" onClick={() => session.leave()}>
          {leaveLabel}
        </button>
      </div>
    );

  if (net.hostAway)
    return (
      <div className="overlay pause" data-net="host-hidden">
        <h1>Paused</h1>
        <p className="paused-by">Waiting for the host's screen…</p>
        <p>{online ? 'The host switched to another window or app. The game carries on when they are back.' : 'The game window on the computer is hidden or the computer went to sleep. It carries on when the window is back.'}</p>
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
        <EndRoundButton />
        <button type="button" className="secondary" onClick={() => session.leave()}>
          {leaveLabel}
        </button>
        <SoundChoice />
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
        <RoundLine />
        <ModeHelp mode={roundMode} />
        <p className="countdown-inline" aria-live="assertive">
          {net.countdown !== null ? `Starting in ${net.countdown}…` : 'Waiting for everyone to load the map…'}
        </p>
        <button type="button" className="play" onClick={onStart}>
          {touch ? 'Tap to get ready' : 'Click to get ready'}
        </button>
        <SoundOffNote />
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
      <SoundChoice />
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
  // Hide-and-Seek: only seekers can be followed (this screen may stand where they can see it).
  const seekers = useGameStore((s) => s.hide?.mask);
  const step = (d: number) => {
    let to = watch;
    do to = ((to + 1 + d + (n + 1)) % (n + 1)) - 1;
    while (to >= 0 && seekers !== undefined && !(seekers & (1 << to)));
    useNetUi.setState({ watch: to });
  };
  const who = watch >= 0 ? roster[watch] : null;
  const mode = net.setup?.mode ?? 'splat';
  return (
    <>
      <TeamHud watching />
      <div className="watch-bar" data-net="watching">
        <button type="button" className="secondary" onClick={() => step(-1)} aria-label="Previous player">
          ◀
        </button>
        <span className={`watch-who ${who && mode !== 'ffa' ? `team-${mode === 'hide' ? 'pink' : who.team}` : ''}`} style={who && mode === 'ffa' ? { color: paintColorOf(mode, { index: watch, team: who.team }) } : undefined}>
          {who ? `Watching ${who.name}` : 'Watching the whole map'}
        </span>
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
export function HostLeftCard({ why }: { why: 'left' | 'lost' | 'stopped' | 'idle' | 'updated' }) {
  const role = useNetUi((s) => s.mode);
  const online = useNetUi((s) => s.online);
  const text =
    why === 'left'
      ? 'The host left the game.'
      : why === 'idle'
        ? 'This room was open for a long time, so it closed. You can host a new game any time.'
        : why === 'updated'
          ? 'Splat Squad was just updated. Everyone in the game needs to reload the page, then the host starts a new game.'
          : online && role === 'hosting'
            ? "Your internet connection was gone too long, so the game closed. Check it, then host a new game and send a new invite."
        : online
          ? "Couldn't get back to the game. Check your internet connection. If the game is still going, the same invite link or code gets you back to your place."
      : why === 'lost'
        ? "Couldn't reach the host's computer for a minute, so a paint-bot is playing your place. Is the computer still on, and on the same Wi-Fi? Join again on this device to get your place back."
        : 'The game on this computer stopped (was the "npm run host" window closed?).';
  return (
    <div className="overlay pause" data-net="host-left">
      <h1>{why === 'left' ? 'The host left' : why === 'updated' ? 'New version!' : 'Game over for now'}</h1>
      <p className="paused-by">{text}</p>
      {why === 'updated' && (
        <button type="button" className="play" onClick={() => globalThis.location.assign('/')}>
          Reload
        </button>
      )}
      <button type="button" className={why === 'updated' ? 'secondary' : 'play'} onClick={() => session.leave()}>
        Back to the start screen
      </button>
    </div>
  );
}
