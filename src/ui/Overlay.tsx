import { MAPS } from '../game/world/maps';
import { useGameStore } from '../state/gameStore';

/** Start screen with the map picker while unlocked, and a centre dot while playing. The full HUD arrives in Phase 3. */
export function Overlay({ onStart }: { onStart: () => void }) {
  const locked = useGameStore((s) => s.pointerLocked);
  const refused = useGameStore((s) => s.lockRefused);
  const mapId = useGameStore((s) => s.mapId);
  const setMapId = useGameStore((s) => s.setMapId);

  if (locked) return <div className="crosshair" aria-hidden />;

  return (
    <div className="overlay">
      <h1>Shooter-H</h1>
      <div className="map-picker" role="radiogroup" aria-label="Map">
        {MAPS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={m.id === mapId}
            className={m.id === mapId ? 'map-card selected' : 'map-card'}
            onClick={() => setMapId(m.id)}
          >
            <strong>{m.name}</strong>
            <span>{m.description}</span>
          </button>
        ))}
      </div>
      <button type="button" className="play" onClick={onStart}>
        Play
      </button>
      {refused && <p className="warn">The browser didn't capture the mouse. Wait a second and click again.</p>}
      <p className="hint">
        WASD to move · Mouse to look · Space to jump · Shift while moving forward to sprint · C to crouch · Esc to
        release the mouse
      </p>
    </div>
  );
}
