import type { ReactElement } from 'react';
import { useGameStore } from '../state/gameStore';
import { getMap } from '../game/world/maps';
import { sceneReady } from '../game/world/sceneGate';
import { EndScreen } from './EndScreen';
import { MiniMap } from './MiniMap';
import { Crosshair, GearCard, SkillBadge, TankMeter } from './HudParts';
import { PauseScreen, ReadyScreen, StartScreen } from './StartScreen';
import { SeekerCover } from './HideHud';
import { TeamHud } from './TeamHud';
import { TouchControls } from './TouchControls';
import { HostLeftCard, NetPlaying } from './NetScreens';
import { Lobby } from './Lobby';
import { useMenu } from './menu';
import { MenuPanels } from './MenuPanels';
import { TitleScreen } from './title/TitleScreen';
import { useNetUi } from '../net/session';

/**
 * The DOM over the canvas: the title and setup pages while the mouse is free; in a match round a "get ready" card until the
 * mouse is first captured, then the pause screen (Esc) and the results screen; the HUD while playing (the round's scoreboard or Practice's balloon counter),
 * with the touch controls over it on phones and tablets.
 */
export function Overlay({ onStart }: { onStart: () => void }) {
  return (
    <>
      {/* Hide-and-Seek: under every card and the touch controls, so pausing never uncovers a seeker's eyes. */}
      <SeekerCover />
      <Screens onStart={onStart} />
    </>
  );
}

function Screens({ onStart }: { onStart: () => void }) {
  const locked = useGameStore((s) => s.pointerLocked);
  const mode = useGameStore((s) => s.mode);
  const phase = useGameStore((s) => s.phase);
  const begun = useGameStore((s) => s.matchLocked);
  const touch = useGameStore((s) => s.touchMode);
  /** The map's detailed props stand (always true on maps without any). */
  const ready = useGameStore(sceneReady);
  /** Step 3a: on phones and tablets the touch controls sit over the HUD while playing. */
  const withTouch = (hud: ReactElement) =>
    touch ? (
      <>
        {hud}
        <TouchControls />
      </>
    ) : (
      hud
    );

  const page = useMenu((s) => s.page);
  const netMode = useNetUi((s) => s.mode);
  const left = useNetUi((s) => s.left);
  const netRole = useGameStore((s) => s.net.role);

  // Step 3b: home Wi-Fi games (the lobby, the round's get-ready / pause / away cards, "The host left").
  if (left) return <HostLeftCard why={left} />;
  if (netRole !== 'solo' || netMode !== 'none') {
    if (mode === 'team' && phase === 'over') return <EndScreen onStart={onStart} />;
    if (mode === 'team' && phase === 'playing') return <NetPlaying onStart={onStart} hud={withTouch(<TeamHud />)} />;
    return <Lobby />;
  }
  if (mode === 'team' && phase === 'over') return <EndScreen onStart={onStart} />;
  if (mode === 'team' && phase === 'playing') {
    if (locked && !ready) return <GettingReady />;
    if (locked) return withTouch(<TeamHud />);
    // Before the mouse is first captured the round has not started yet (the browser may take a moment, or refuse).
    return begun ? <PauseScreen onResume={onStart} /> : <ReadyScreen onStart={onStart} />;
  }
  if (locked) return withTouch(<PracticeHud />);
  return (
    <>
      {page === 'title' ? <TitleScreen /> : <StartScreen onStart={onStart} />}
      <MenuPanels />
    </>
  );
}

/** A round waits for the map's detailed props: the controls are captured, the clock starts when they stand. */
function GettingReady() {
  const name = useGameStore((s) => getMap(s.mapId).name);
  return (
    <div className="overlay pause" data-ready="building">
      <h1>Get ready!</h1>
      <p className="countdown-inline" aria-live="polite">
        Getting {name} ready…
      </p>
    </div>
  );
}

/** Practice: crosshair, the balloon counter and the paint tank meter. */
function PracticeHud() {
  const popped = useGameStore((s) => s.balloonsPopped);
  return (
    <div className="hud">
      <MiniMap />
      <Crosshair />
      <div className="hud-card balloons">
        <span className="balloon-icon" aria-hidden />
        {/* Screen readers hear pops (rare), not every shot. */}
        <strong aria-live="polite">{popped}</strong>
        <span>popped</span>
      </div>
      <TankMeter />
      <SkillBadge />
      <GearCard />
    </div>
  );
}
