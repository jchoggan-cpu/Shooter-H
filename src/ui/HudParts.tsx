import { useRef } from 'react';
import { PAINT, TARGETS } from '../config/constants';
import { useGameStore } from '../state/gameStore';

/** Crosshair with a hit marker; it flashes for every hit counted after the HUD (re)mounted, never for old ones. */
export function Crosshair() {
  const hits = useGameStore((s) => s.hitCount);
  const hitsAtMount = useRef(hits);
  return (
    <div className="crosshair" aria-hidden>
      {/* Re-keyed on every hit, so the pop animation restarts each time. */}
      {hits > hitsAtMount.current && <div key={hits} className="hit-marker" style={{ animationDuration: `${TARGETS.hitMarkerTime}s` }} />}
    </div>
  );
}

/** The paint tank meter: shots left, or "Refilling…". */
export function TankMeter() {
  const shots = useGameStore((s) => s.paintShots);
  const refilling = useGameStore((s) => s.refilling);
  const fraction = refilling ? 0 : shots / PAINT.tankSize;
  return (
    <div className={refilling ? 'hud-card tank refilling' : shots <= 5 ? 'hud-card tank low' : 'hud-card tank'}>
      <span className="tank-label" aria-live="polite">
        {refilling ? 'Refilling…' : 'Paint'}
      </span>
      <div className="tank-bar" aria-hidden>
        <div className="tank-fill" style={{ width: `${fraction * 100}%`, background: PAINT.color }} />
      </div>
      <strong>{refilling ? '' : shots}</strong>
    </div>
  );
}
