import { useEffect, useRef } from 'react';
import { TEAM_COLORS } from '../config/constants';
import { flagPointer } from '../game/match/flagPointer';
import { TEAM_NAMES, type TeamId } from '../game/match/teams';
import { useGameStore, type FlagChip } from '../state/gameStore';

/**
 * Capture the Flag HUD parts (TeamHud.tsx): a flag icon in each team's score pill, the two flag chips under the
 * score (on touch screens only a flag that is away, compact, with who has it), the carrier's banner, and the edge
 * pointer towards the player's goal. Positions for touch screens are in styles.css (they keep clear of the touch
 * buttons and the gear card).
 */

/** What a chip says: home, who has it, or the seconds until a dropped flag goes home. */
export function chipText(c: FlagChip, mine = false): string {
  if (c.status === 'home') return 'home';
  if (c.status === 'carried' && mine) return 'you have it!';
  if (c.status === 'carried') return c.by ? `${c.by} has it!` : 'taken!';
  return `dropped · ${c.returnIn}s`;
}

/** A small waving-flag picture in the team's colour. */
function FlagGlyph({ team }: { team: TeamId }) {
  return (
    <svg className="flag-glyph" viewBox="0 0 20 20" aria-hidden>
      <rect x="3" y="2" width="2.2" height="17" rx="1.1" fill="#fff" />
      <path d="M5.2 3 C9 1.5 11 4.5 17 3 L17 11 C11 12.5 9 9.5 5.2 11 Z" fill={TEAM_COLORS[team]} stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}

/** In a score pill: the team's flag, with its state in a word or two (the full chips are hidden on phones). */
export function FlagIcon({ team }: { team: TeamId }) {
  const c = useGameStore((s) => s.flags[team]);
  const short = c.status === 'home' ? '' : c.status === 'carried' ? '!' : `${c.returnIn}s`;
  return (
    <span className={`flag-icon ${c.status}`} title={`${TEAM_NAMES[team]} flag: ${chipText(c)}`}>
      <FlagGlyph team={team} />
      {short && <em>{short}</em>}
    </span>
  );
}

/** Under the score: where each flag is (touch screens show only flags that are away). */
export function FlagChips() {
  const flags = useGameStore((s) => s.flags);
  return (
    <div className="flag-chips" aria-live="polite">
      {(['pink', 'teal'] as const).map((t) => (
        <span key={t} className={`flag-chip ${flags[t].status}`} style={{ ['--team' as string]: TEAM_COLORS[t] }}>
          <FlagGlyph team={t} />
          <b>{TEAM_NAMES[t]}</b> <span className="flag-chip-text">{chipText(flags[t], t !== flags.team && flags.carrying)}</span>
        </span>
      ))}
    </div>
  );
}

/** The carrier's banner: bring it home (or get your own flag back first). */
export function FlagBanner() {
  const carrying = useGameStore((s) => s.flags.carrying);
  const ownHome = useGameStore((s) => s.flags.ownHome);
  const team = useGameStore((s) => s.flags.team);
  const out = useGameStore((s) => s.me.out);
  if (!carrying || out) return null;
  return (
    <div className="flag-banner" role="status" style={{ ['--team' as string]: TEAM_COLORS[team] }}>
      {ownHome ? (
        <>
          <strong>You have the flag!</strong> Bring it home
        </>
      ) : (
        <>
          <strong>Get your flag back to capture!</strong>
        </>
      )}
    </div>
  );
}

/**
 * An arrow on an oval round the crosshair, pointing towards the player's goal, with its name and distance. Moved
 * every frame straight from `flagPointer` (no React renders).
 */
export function FlagPointer() {
  const el = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    let text = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const d = el.current;
      if (!d) return;
      const p = flagPointer;
      d.style.display = p.show ? '' : 'none';
      if (!p.show) return;
      // Angle 0 = straight ahead (top of the oval), positive = to the right.
      d.style.setProperty('--x', Math.sin(p.angle).toFixed(3));
      d.style.setProperty('--y', (-Math.cos(p.angle)).toFixed(3));
      d.style.setProperty('--turn', `${p.angle.toFixed(3)}rad`);
      d.style.setProperty('--team', p.color);
      const t = `${p.label} · ${Math.round(p.dist)} m`;
      if (t !== text && label.current) label.current.textContent = text = t;
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div ref={el} className="flag-pointer" aria-hidden>
      <span className="flag-pointer-arrow" />
      <span ref={label} className="flag-pointer-label" />
    </div>
  );
}
