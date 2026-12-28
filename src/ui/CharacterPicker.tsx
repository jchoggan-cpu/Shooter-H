import { lazy, Suspense } from 'react';
import { CHARACTERS, getCharacter, SKILLS, type CharacterDef } from '../game/characters/characters';
import { useGameStore } from '../state/gameStore';

const CharacterPreview = lazy(() => import('./CharacterPreview').then((m) => ({ default: m.CharacterPreview })));

/** A stat as a 1–5 bar against the roster's spread (so the differences read at a glance). */
function bar(value: number, key: (c: CharacterDef) => number): number {
  const values = CHARACTERS.map(key);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return hi > lo ? 1 + Math.round(((value - lo) / (hi - lo)) * 4) : 3;
}

const STATS: { label: string; key: (c: CharacterDef) => number }[] = [
  { label: 'Size', key: (c) => c.height * c.radius },
  { label: 'Speed', key: (c) => c.speed },
  { label: 'Jump', key: (c) => c.jumpHeight },
  { label: 'Sturdy', key: (c) => c.splats },
  { label: 'Paint', key: (c) => c.tankSize },
  { label: 'Fire rate', key: (c) => c.fireRate },
];

/** Start screen: pick who to play (3D preview, personality, stat bars and the E skill). */
export function CharacterPicker() {
  const id = useGameStore((s) => s.characterId);
  const c = getCharacter(id);
  const skill = SKILLS[c.skill];
  return (
    <div className="character-picker">
      <div className="character-list" role="radiogroup" aria-label="Character">
        {CHARACTERS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={o.id === id}
            data-character={o.id}
            className={o.id === id ? 'chip selected' : 'chip'}
            onClick={() => useGameStore.getState().setCharacter(o.id)}
          >
            {o.name}
          </button>
        ))}
      </div>
      <div className="character-detail">
        <div className="character-stage">
          <Suspense fallback={<div className="character-preview loading">Loading…</div>}>
            <CharacterPreview id={id} />
          </Suspense>
        </div>
        <div className="character-info">
          <strong className="character-name">{c.name}</strong>
          <span className="character-tagline">{c.tagline}</span>
          <dl className="stat-bars">
            {STATS.map((s) => {
              const n = bar(s.key(c), s.key);
              return (
                <div key={s.label} className="stat">
                  <dt>{s.label}</dt>
                  <dd aria-label={`${n} of 5`}>
                    {[1, 2, 3, 4, 5].map((k) => (
                      <i key={k} className={k <= n ? 'on' : ''} />
                    ))}
                  </dd>
                </div>
              );
            })}
          </dl>
          <span className="character-numbers">
            {c.splats} splats · {c.tankSize} paint · {c.fireRate}/s
          </span>
          <span className="character-skill">
            <kbd>E</kbd> <b>{skill.name}</b>: {skill.blurb} ({skill.cooldown} s)
          </span>
        </div>
      </div>
    </div>
  );
}
