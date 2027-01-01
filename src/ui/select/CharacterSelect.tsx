import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { playSkill, playSmallBoing } from '../../game/audio/gameSounds';
import { CHARACTERS, getCharacter, SKILLS, type CharacterDef, type CharacterId } from '../../game/characters/characters';
import { THEMES, TRAITS } from '../../game/characters/personalities';
import { takePortraits, usePortraits } from '../../game/characters/portraits';
import { useCharacterKit } from '../../game/characters/useCharacterKit';
import { useGameStore } from '../../state/gameStore';
import { calmDown, useCoversMap, useMenu } from '../menu';
import { Quietly } from '../Quietly';
import type { Act } from '../show/acts';
import type { StageCue } from '../show/CharacterStage';

const CharacterStage = lazy(() => import('../show/CharacterStage').then((m) => ({ default: m.CharacterStage })));

/** A stat as a 1–5 bar against the roster's spread (so the differences read at a glance). */
function bar(value: number, key: (c: CharacterDef) => number): number {
  const values = CHARACTERS.map(key);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return hi > lo ? 1 + Math.round(((value - lo) / (hi - lo)) * 4) : 3;
}

const STATS: { label: string; key: (c: CharacterDef) => number }[] = [
  { label: 'Speed', key: (c) => c.speed },
  { label: 'Jump', key: (c) => c.jumpHeight },
  { label: 'Sturdy', key: (c) => c.splats },
  { label: 'Paint', key: (c) => c.tankSize },
  { label: 'Fire rate', key: (c) => c.fireRate },
  { label: 'Size', key: (c) => c.height * c.radius },
];

const EVERYONE = CHARACTERS.map((c) => c.id);
/** Takes the face pictures (`only` one, or everyone's) that aren't taken yet; draws nothing. */
export function PortraitMaker({ only }: { only?: CharacterId }) {
  return (
    <Quietly>
      <Suspense fallback={null}>
        <Photographer only={only} />
      </Suspense>
    </Quietly>
  );
}

function Photographer({ only }: { only?: CharacterId }) {
  const kit = useCharacterKit();
  useEffect(() => takePortraits(kit, only ? [only] : EVERYONE), [kit, only]);
  return null;
}

/** A character's face: at rest, or beaming while picked or pointed at. */
export function Face({ id, glad = false }: { id: CharacterId; glad?: boolean }) {
  const p = usePortraits((s) => s[id]);
  return (
    <span className={glad ? 'face glad' : 'face'} style={{ '--main': THEMES[id].main, '--deep': THEMES[id].deep } as CSSProperties} aria-hidden>
      {p && (
        <>
          <img src={p.rest} alt="" draggable={false} />
          <img src={p.cheer} alt="" draggable={false} />
        </>
      )}
    </span>
  );
}

/**
 * The character page: everyone's face to choose from, and the picked one on a stage, standing, shooting and doing its
 * special move. `onDone` gets whether they pressed the pick button (or went back).
 */
function CharacterSelect({ onDone }: { onDone: (picked: boolean) => void }) {
  useCoversMap();
  // Browsing changes nothing in the game (or the lobby) until they press Pick.
  const [id, setId] = useState(() => useGameStore.getState().characterId);
  const touch = useGameStore((s) => s.touchMode);
  const c = getCharacter(id);
  const skill = SKILLS[c.skill];
  const theme = THEMES[id];
  const [act, setAct] = useState<Act>('enter');
  const [cue, setCue] = useState<StageCue>({ act: 'pose', n: 0 });
  const [leaving, setLeaving] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const play = (a: Act) => {
    setCue((q) => ({ act: a, n: q.n + 1 }));
    if (a === 'special') playSkill(c.skill, null);
  };
  const choose = (to: CharacterId) => {
    if (to === id || leaving) return;
    setId(to);
    playSmallBoing(null);
  };
  // A little dance, then on.
  const pick = () => {
    if (leaving) return;
    setLeaving(true);
    useGameStore.getState().setCharacter(id);
    play('picked');
    playSkill(c.skill, null);
  };
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => onDone(true), 750);
    return () => clearTimeout(t);
  }, [leaving, onDone]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus({ preventScroll: true });
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (leaving) return;
    const i = CHARACTERS.findIndex((o) => o.id === id);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (e.key === 'Escape') onDone(false);
    if (!step) return;
    e.preventDefault();
    const to = CHARACTERS[(i + step + CHARACTERS.length) % CHARACTERS.length].id;
    choose(to);
    list.current?.querySelector<HTMLElement>(`[data-character=${to}]`)?.focus();
  };
  // On the window: Safari gives a clicked button no focus, so the page itself would miss its keys.
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    const press = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  return (
    <div
      className={leaving ? 'overlay select leaving' : 'overlay select'}
      role="dialog"
      aria-label="Choose your character"
      style={{ '--main': theme.main, '--deep': theme.deep, '--paint': theme.paint } as CSSProperties}
    >
      <PortraitMaker />
      <header className="select-head">
        <button type="button" className="round-button" data-menu="back" aria-label="Back" disabled={leaving} onClick={() => onDone(false)}>
          ‹
        </button>
        <h1>Choose your character</h1>
      </header>
      <div className="select-stage">
        <span className="select-word" key={id} aria-hidden>
          {c.name}
        </span>
        <Suspense fallback={null}>
          <Quietly>
            <CharacterStage id={id} cue={cue} onAct={setAct} calm={calmDown} />
          </Quietly>
        </Suspense>
        <div className="select-acts" role="group" aria-label={`See ${c.name} in action`}>
          {(
            [
              ['pose', 'Pose'],
              ['shoot', 'Shoot'],
              ['special', skill.name],
            ] as const
          ).map(([a, name]) => (
            <button key={a} type="button" data-act={a} className={act === a ? 'act on' : 'act'} onClick={() => play(a)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="select-info" key={id}>
        <strong className="character-name">{c.name}</strong>
        <span className="select-trait">{TRAITS[id]}</span>
        <p className="character-tagline">{c.tagline}</p>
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
        <p className="character-skill">
          {touch ? <b className="star">★</b> : <kbd>E</kbd>} <b>{skill.name}</b>: {skill.blurb}
        </p>
      </div>
      <div className="select-faces" role="radiogroup" aria-label="Character" ref={list}>
        {CHARACTERS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            tabIndex={o.id === id ? 0 : -1}
            aria-checked={o.id === id}
            data-character={o.id}
            className={o.id === id ? 'face-button selected' : 'face-button'}
            onClick={() => choose(o.id)}
          >
            <Face id={o.id} glad={o.id === id} />
            <span>{o.name}</span>
          </button>
        ))}
      </div>
      <button type="button" className="play select-pick" data-menu="pick" onClick={pick}>
        Pick {c.name}!
      </button>
    </div>
  );
}

/**
 * Who you play as, on the setup page and in the lobbies: a card with its face that opens the character page.
 * `openFirst`: it starts open; going back from there calls `onBack`.
 */
export function CharacterCard({ openFirst = false, onBack }: { openFirst?: boolean; onBack?: () => void }) {
  const id = useGameStore((s) => s.characterId);
  const [open, setOpen] = useState(openFirst);
  const first = useRef(openFirst);
  const c = getCharacter(id);
  const root = document.querySelector('.game-root');
  // One function for the page's lifetime: the page waits for its dance before calling it.
  const done = useRef((picked: boolean) => {
    setOpen(false);
    // Only once per Play on the title: pausing Practice and coming back from a round show the setup page itself.
    useMenu.setState({ pickFirst: false });
    if (!picked && first.current) onBack?.();
    first.current = false;
  });
  return (
    <>
      <button type="button" className="character-card" data-menu="character" onClick={() => setOpen(true)} style={{ '--main': THEMES[id].main, '--deep': THEMES[id].deep } as CSSProperties}>
        <Face id={id} glad />
        <span className="character-card-text">
          <small>Playing as</small>
          <strong>{c.name}</strong>
          <small>
            {TRAITS[id]} · {SKILLS[c.skill].name}
          </small>
        </span>
        <span className="character-card-change">Change</span>
      </button>
      <PortraitMaker only={id} />
      {open && root && createPortal(<CharacterSelect onDone={done.current} />, root)}
    </>
  );
}
