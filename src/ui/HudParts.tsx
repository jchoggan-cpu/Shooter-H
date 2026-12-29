import { useRef } from 'react';
import { HIDE, TARGETS } from '../config/constants';
import { GEAR_DEFS, type GearId } from '../game/gear/gearDefs';
import { gearIconUrl } from '../game/gear/gearIcons';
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

/** The paint tank meter: shots left, or "Refilling…"; with a pickup blaster in hand, the paint left in that. */
export function TankMeter() {
  const starterShots = useGameStore((s) => s.paintShots);
  const starterRefilling = useGameStore((s) => s.refilling);
  const tankSize = useGameStore((s) => (s.hide ? HIDE.tankSize : getCharacter(s.characterId).tankSize));
  const gear = useGameStore((s) => s.gear);
  const myPaint = useGameStore((s) => s.myPaint);
  const onMain = gear.active === 'main' && !!gear.main;
  const shots = onMain ? gear.mainPaint : starterShots;
  const refilling = !onMain && starterRefilling;
  const fraction = refilling ? 0 : Math.min(1, shots / (onMain ? Math.max(1, gear.mainMax) : tankSize));
  return (
    <div className={refilling ? 'hud-card tank refilling' : fraction <= 0.17 ? 'hud-card tank low' : 'hud-card tank'}>
      <span className="tank-label" aria-live="polite">
        {refilling ? 'Refilling…' : 'Paint'}
      </span>
      <div className="tank-bar" aria-hidden>
        <div className="tank-fill" style={{ width: `${fraction * 100}%`, background: onMain ? GEAR_DEFS[gear.main as GearId].color : myPaint }} />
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

const gearName = (id: string | null) => (id ? GEAR_DEFS[id as GearId].name : '');

/**
 * Step 2.6 gear card: the two blaster slots (1 the Paint Popper, 2 the pickup blaster; the one in hand lit up) and the
 * extra slot (G or right mouse) with how many are left; a hint when F would swap for the item underfoot; and a toast
 * for each pickup ("Got the Bloop Pump!").
 */
export function GearCard() {
  const g = useGameStore((s) => s.gear);
  const toastAtMount = useRef(g.toast.n);
  return (
    <>
      <div className="hud-card gear-card" data-active={g.active} data-main={g.main ?? ''} data-extra={g.extra ?? ''}>
        <div className={g.active === 'starter' ? 'gear-slot on' : 'gear-slot'}>
          <kbd>1</kbd>
          <img src={gearIconUrl('splatShot')} alt="" />
          <span>Paint Popper</span>
        </div>
        <div className={g.main ? (g.active === 'main' ? 'gear-slot on' : 'gear-slot') : 'gear-slot empty'} style={g.main ? { ['--gear' as string]: GEAR_DEFS[g.main as GearId].color } : undefined}>
          <kbd>2</kbd>
          {g.main ? <img src={gearIconUrl(g.main as GearId)} alt="" /> : <span className="gear-none" aria-hidden />}
          <span>{g.main ? gearName(g.main) : 'Find gear!'}</span>
          {g.main && <strong className="gear-count">{g.mainPaint}</strong>}
        </div>
        <div className={g.extra ? 'gear-slot extra' : 'gear-slot extra empty'} style={g.extra ? { ['--gear' as string]: GEAR_DEFS[g.extra as GearId].color } : undefined}>
          <kbd>G</kbd>
          {g.extra ? <img src={gearIconUrl(g.extra as GearId)} alt="" /> : <span className="gear-none" aria-hidden />}
          <span>{g.extra ? gearName(g.extra) : 'Extra'}</span>
          {g.extra && <strong className="gear-count">×{g.extraCount}</strong>}
        </div>
      </div>
      {g.swap && (
        <div className="gear-swap" role="status">
          <kbd>F</kbd> swap for the {gearName(g.swap)}
        </div>
      )}
      {g.toast.n > toastAtMount.current && (
        <div key={g.toast.n} className="gear-toast" role="status">
          {g.toast.text}
        </div>
      )}
    </>
  );
}
