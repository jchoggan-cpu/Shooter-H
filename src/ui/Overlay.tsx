import { useGameStore } from '../state/gameStore';

/** Click-to-play prompt while unlocked, and a centre dot while playing. The full HUD arrives in Phase 3. */
export function Overlay({ onStart }: { onStart: () => void }) {
  const locked = useGameStore((s) => s.pointerLocked);
  const refused = useGameStore((s) => s.lockRefused);

  if (locked) return <div className="crosshair" aria-hidden />;

  return (
    <div
      className="overlay"
      onClick={onStart}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onStart()}
      role="button"
      tabIndex={0}
    >
      <h1>Shooter-H</h1>
      <p>Click to play</p>
      {refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>}
      <p className="hint">Mouse to look · Esc to release the mouse</p>
    </div>
  );
}
