import { useRef } from 'react';
import { PAINT, TARGETS } from '../config/constants';
import { MAPS } from '../game/world/maps';
import { useGameStore } from '../state/gameStore';

/** Start screen with the map picker while unlocked; the HUD while playing. */
export function Overlay({ onStart }: { onStart: () => void }) {
  const locked = useGameStore((s) => s.pointerLocked);
  const refused = useGameStore((s) => s.lockRefused);
  const mapId = useGameStore((s) => s.mapId);
  const setMapId = useGameStore((s) => s.setMapId);

  if (locked) return <Hud />;

  return (
    <div className="overlay">
      <h1 className="title">
        Splat <span>Squad</span>
      </h1>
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
        WASD to move · Mouse to look · Click to shoot paint · R to refill · Space to jump · Shift while moving forward
        to sprint · C to crouch · Esc to release the mouse
      </p>
    </div>
  );
}

/** Crosshair with a hit marker, the paint tank meter and the balloon counter. */
function Hud() {
  const shots = useGameStore((s) => s.paintShots);
  const refilling = useGameStore((s) => s.refilling);
  const popped = useGameStore((s) => s.balloonsPopped);
  const hits = useGameStore((s) => s.hitCount);
  // The HUD unmounts while the mouse is free; only hits after it (re)mounts flash the marker, never old ones.
  const hitsAtMount = useRef(hits);
  const fraction = refilling ? 0 : shots / PAINT.tankSize;
  return (
    <div className="hud">
      <div className="crosshair" aria-hidden>
        {/* Re-keyed on every hit, so the pop animation restarts each time. */}
        {hits > hitsAtMount.current && <div key={hits} className="hit-marker" style={{ animationDuration: `${TARGETS.hitMarkerTime}s` }} />}
      </div>
      <div className="hud-card balloons">
        <span className="balloon-icon" aria-hidden />
        {/* Screen readers hear pops (rare), not every shot. */}
        <strong aria-live="polite">{popped}</strong>
        <span>popped</span>
      </div>
      <div className={refilling ? 'hud-card tank refilling' : shots <= 5 ? 'hud-card tank low' : 'hud-card tank'}>
        <span className="tank-label" aria-live="polite">
          {refilling ? 'Refilling…' : 'Paint'}
        </span>
        <div className="tank-bar" aria-hidden>
          <div className="tank-fill" style={{ width: `${fraction * 100}%`, background: PAINT.color }} />
        </div>
        <strong>{refilling ? '' : shots}</strong>
      </div>
    </div>
  );
}
