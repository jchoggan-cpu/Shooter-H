import { useState } from 'react';
import { HIDE, ROUND_OPTIONS } from '../config/constants';
import { scoreOptions, settingsLine, timeName, type RoundSettings } from '../game/match/roundSettings';
import { seekersFor } from '../game/match/hideTurns';
import { roundControl } from '../game/match/roundControl';
import { useGameStore, type MatchMode } from '../state/gameStore';

/** One setting with − and + buttons either side of its value: a row that fits any phone. */
function Stepper({ id, label, options, value, name, onPick }: { id: string; label: string; options: readonly number[]; value: number; name: (n: number) => string; onPick: (n: number) => void }) {
  // A value that isn't on the list (0 is always last) steps from its nearest neighbour.
  const exact = options.indexOf(value);
  const at = exact >= 0 ? exact : Math.max(0, options.findIndex((n) => n > value || n === 0));
  const go = (d: number) => onPick(options[Math.max(0, Math.min(options.length - 1, at + d))]);
  return (
    <div className="stepper" role="group" aria-label={label} data-setting={id}>
      <span className="choice-label">{label}</span>
      <div className="stepper-row">
        <button type="button" aria-label={`${label}: less`} disabled={at <= 0} onClick={() => go(-1)}>
          −
        </button>
        <output aria-live="polite">{name(value)}</output>
        <button type="button" aria-label={`${label}: more`} disabled={at >= options.length - 1} onClick={() => go(1)}>
          +
        </button>
      </div>
    </div>
  );
}

/**
 * The host's (or the one-device player's) choices for a round of `mode`: how long, and what it takes to win. `players`:
 * how many will play (at most half can seek); `online`: no round without an end there.
 */
export function RoundChoices({ mode, settings, players, online = false, onChange }: { mode: MatchMode; settings: RoundSettings; players: number; online?: boolean; onChange: (change: Partial<RoundSettings>) => void }) {
  if (mode === 'hide')
    return (
      <div className="round-choices" data-testid="round-choices">
        <Stepper id="hide" label="Time to hide" options={ROUND_OPTIONS.hideTimes} value={settings.hide} name={timeName} onPick={(hide) => onChange({ hide })} />
        <Stepper id="time" label="Time to seek" options={ROUND_OPTIONS.seekTimes} value={settings.time} name={timeName} onPick={(time) => onChange({ time })} />
        <Stepper id="seekers" label="Seekers" options={ROUND_OPTIONS.seekers.filter((n) => n <= seekersFor(n, players))} value={seekersFor(settings.seekers, players)} name={String} onPick={(seekers) => onChange({ seekers })} />
      </div>
    );
  return (
    <div className="round-choices" data-testid="round-choices">
      <Stepper id="time" label="Game length" options={online ? ROUND_OPTIONS.times.map((n) => n || ROUND_OPTIONS.maxTime) : ROUND_OPTIONS.times} value={settings.time} name={timeName} onPick={(time) => onChange({ time })} />
      <Stepper id="score" label={mode === 'flag' ? 'Captures to win' : 'Paint-outs to win'} options={scoreOptions(mode)} value={settings.score} name={(n) => (n ? String(n) : 'No target')} onPick={(score) => onChange({ score })} />
      <p className="hint">{settingsLine(mode, settings)}</p>
    </div>
  );
}

/**
 * On the pause cards of whoever runs the round (never a guest): shows the results now, for everyone. Two taps, so a
 * slip of the finger doesn't end everybody's game.
 */
export function EndRoundButton() {
  const guest = useGameStore((s) => s.net.role === 'guest');
  const everyone = useGameStore((s) => s.net.role === 'host');
  const [sure, setSure] = useState(false);
  if (guest) return null;
  return (
    <button type="button" className="secondary" data-testid="end-round" onClick={() => (sure ? roundControl.end?.() : setSure(true))}>
      {sure ? `Tap again: results now${everyone ? ' for everyone' : ''}` : 'End round'}
    </button>
  );
}

/** The round's length and target on the get-ready and pause cards. */
export function RoundLine() {
  const mode = useGameStore((s) => s.roundMode);
  const settings = useGameStore((s) => s.roundSettings);
  return <p className="round-line">{settingsLine(mode, settings)}</p>;
}

/** How to play Hide-and-Seek, in a few friendly lines (start screen, lobby, get-ready card). */
export function HideHelp({ short = false }: { short?: boolean }) {
  if (short)
    return (
      <p className="hint flag-help hide-help">
        Hiders sneak off while the seekers cover their eyes. Splatted by a seeker? You're found, and you seek too! Still hidden when the time is
        up? The hiders win.
      </p>
    );
  return (
    <ul className="hint flag-help hide-help">
      <li>
        <b>Hide:</b> the seekers' screens are covered while everyone else finds a good spot.
      </li>
      <li>
        <b>Seek:</b> one splat and a hider is found. Then they seek too! Seekers only have {HIDE.tankSize} shots before a slow refill, so aim well.
      </li>
      <li>
        <b>Shh!</b> Hiders can move and use their skill, but they have no paint, and now and then they make a little noise.
      </li>
      <li>
        <b>Win:</b> the seekers win if they find everyone, the hiders if anyone is still hidden at the end. Everyone takes turns seeking.
      </li>
    </ul>
  );
}
