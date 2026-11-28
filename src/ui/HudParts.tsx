import { useRef } from 'react';
import { PAINT, TARGETS } from '../config/constants';
import { getCharacter, SKILLS } from '../game/characters/characters';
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
  const tankSize = useGameStore((s) => getCharacter(s.characterId).tankSize);
  const fraction = refilling ? 0 : Math.min(1, shots / tankSize);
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

/** The character's skill (E): its name, and a sweep with the seconds left while it recharges. */
export function SkillBadge() {
  const def = useGameStore((s) => SKILLS[getCharacter(s.characterId).skill]);
  const { cooldown, active } = useGameStore((s) => s.skill);
  const ready = cooldown <= 0;
  const left = def.cooldown > 0 ? Math.min(1, cooldown / def.cooldown) : 0;
  return (
    <div className={ready ? 'hud-card skill-badge ready' : active ? 'hud-card skill-badge active' : 'hud-card skill-badge'} data-cooldown={cooldown}>
      <div className="skill-dial" style={{ ['--left' as string]: `${left * 360}deg` }} aria-hidden>
        <kbd>E</kbd>
      </div>
      <span className="skill-name">{def.name}</span>
      <strong aria-live="polite">{ready ? 'Ready' : `${cooldown}s`}</strong>
    </div>
  );
}
