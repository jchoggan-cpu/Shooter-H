import { useEffect } from 'react';
import { CHARACTERS, SKILLS } from '../game/characters/characters';
import { useGameStore } from '../state/gameStore';
import { useMenu } from './menu';
import { Face, PortraitMaker } from './select/CharacterSelect';
import { ControlsChoice, KeyboardHelp, MODES, SoundChoice, TouchChoice, TouchHelp } from './StartScreen';

/** The cards over the title and setup pages: How to play, and Settings. */
export function MenuPanels() {
  const panel = useMenu((s) => s.panel);
  const close = () => useMenu.getState().open(null);
  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel]);
  if (!panel) return null;
  return (
    <div className="overlay start menu-panel" role="dialog" aria-label={panel === 'help' ? 'How to play' : 'Settings'} data-panel={panel}>
      <div className="start-scroll">{panel === 'help' ? <HowToPlay /> : <Settings />}</div>
      <div className="start-footer">
        <button type="button" className="play" data-menu="close" autoFocus onClick={close}>
          Got it
        </button>
      </div>
    </div>
  );
}

function HowToPlay() {
  const touch = useGameStore((s) => s.touchMode);
  return (
    <>
      <PortraitMaker />
      <h1 className="title">
        How to <span>play</span>
      </h1>
      <ol className="how-steps">
        <li>
          <b>Splat them!</b> A few splats and a player is painted out. They're back in a moment.
        </li>
        <li>
          <b>Keep your paint topped up.</b> An empty tank refills by itself, but not right away.
        </li>
        <li>
          <b>Use your special move.</b> Everyone has their own, and it recharges.
        </li>
      </ol>
      <h2 className="how-head">Controls</h2>
      {touch ? <TouchHelp /> : <KeyboardHelp />}
      <h2 className="how-head">Special moves</h2>
      <ul className="how-moves">
        {CHARACTERS.map((c) => (
          <li key={c.id}>
            <Face id={c.id} glad />
            <span>
              <b>{SKILLS[c.skill].name}</b> <small>({c.name})</small>
              <br />
              {SKILLS[c.skill].blurb}
            </span>
          </li>
        ))}
      </ul>
      <h2 className="how-head">Ways to play</h2>
      <ul className="how-modes">
        {MODES.map((m) => (
          <li key={m.id}>
            <b>{m.name}</b> {m.blurb}
          </li>
        ))}
      </ul>
    </>
  );
}

function Settings() {
  const touch = useGameStore((s) => s.touchMode);
  return (
    <>
      <h1 className="title">
        Set<span>tings</span>
      </h1>
      <SoundChoice />
      <TouchChoice />
      {touch && <ControlsChoice />}
    </>
  );
}
