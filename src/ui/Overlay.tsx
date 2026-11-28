import { useGameStore } from '../state/gameStore';
import { EndScreen } from './EndScreen';
import { Crosshair, GearCard, SkillBadge, TankMeter } from './HudParts';
import { PauseScreen, ReadyScreen, StartScreen } from './StartScreen';
import { TeamHud } from './TeamHud';

/**
 * The DOM over the canvas: the start screen while the mouse is free; in Team Splat a "get ready" card until the
 * mouse is first captured, then the pause screen (Esc) and the results screen; the HUD while playing (Team Splat's scoreboard or Practice's balloon counter).
 */
export function Overlay({ onStart }: { onStart: () => void }) {
  const locked = useGameStore((s) => s.pointerLocked);
  const mode = useGameStore((s) => s.mode);
  const phase = useGameStore((s) => s.phase);
  const begun = useGameStore((s) => s.matchLocked);

  if (mode === 'team' && phase === 'over') return <EndScreen onStart={onStart} />;
  if (mode === 'team' && phase === 'playing') {
    if (locked) return <TeamHud />;
    // Before the mouse is first captured the round has not started yet (the browser may take a moment, or refuse).
    return begun ? <PauseScreen onResume={onStart} /> : <ReadyScreen onStart={onStart} />;
  }
  if (locked) return <PracticeHud />;
  return <StartScreen onStart={onStart} />;
}

/** Practice: crosshair, the balloon counter and the paint tank meter. */
function PracticeHud() {
  const popped = useGameStore((s) => s.balloonsPopped);
  return (
    <div className="hud">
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
