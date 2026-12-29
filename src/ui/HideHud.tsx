import { useEffect, useState } from 'react';
import { HIDE } from '../config/constants';
import { formatClock, plural } from '../game/match/matchState';
import { useGameStore } from '../state/gameStore';

/** Hide-and-Seek HUD parts (TeamHud.tsx puts them together), and the seekers' covered eyes (Overlay.tsx). */

/** Seekers, the phase's clock, and how many are still hidden. */
export function HideScoreboard() {
  const hide = useGameStore((s) => s.hide);
  const clock = useGameStore((s) => s.clock);
  if (!hide) return null;
  return (
    <div className="scoreboard hide-board" aria-live="polite">
      <div className="score pink">
        <span>Seekers</span>
        <strong data-testid="hide-seekers">{hide.seekers}</strong>
      </div>
      <div className="clock">
        <strong>{formatClock(clock)}</strong>
        <span className="clock-mode">{hide.phase === 'hide' ? 'Time to hide' : 'Seekers are looking'}</span>
      </div>
      <div className="score teal">
        <strong data-testid="hide-hidden">{hide.hidden}</strong>
        <span>Hidden</span>
      </div>
    </div>
  );
}

const WORDS = {
  hide: { hider: ['Go and hide!', 'The seekers have their eyes covered'], seeker: ['', ''] },
  seek: { hider: ["You're hiding!", 'Shh! The seekers are coming'], seeker: ["You're seeking!", 'One splat and they are found'] },
} as const;

/** Big and brief, whenever this player's part or the phase changes. */
export function RoleBanner() {
  const phase = useGameStore((s) => s.hide?.phase);
  const role = useGameStore((s) => s.hide?.role);
  const out = useGameStore((s) => s.me.out !== null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    setShown(true);
    const t = setTimeout(() => setShown(false), HIDE.bannerTime * 1000);
    return () => clearTimeout(t);
  }, [phase, role, out]);
  const heard = useGameStore((s) => s.hide?.heard);
  if (heard && !out)
    return (
      <div className="role-banner hider" role="status" key="heard">
        <strong>They can hear you!</strong>
        <span>Come up out of the tunnel, or it gives you away</span>
      </div>
    );
  if (!shown || out || !phase || !role || role === 'watcher') return null;
  const [title, text] = WORDS[phase][role];
  if (!title) return null;
  return (
    <div className={`role-banner ${role}`} role="status" key={`${phase}-${role}`}>
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

/** Bottom left: this player's part, and what it comes to so far. */
export function RoleCard() {
  const role = useGameStore((s) => s.hide?.role);
  const finds = useGameStore((s) => s.me.paintOuts);
  if (!role || role === 'watcher') return null;
  return (
    <div className={`hud-card me role-card ${role}`} data-testid="role-card" data-role={role}>
      <strong>{role === 'seeker' ? 'Seeker' : 'Hider'}</strong>
      <span className="me-label">{role === 'seeker' ? `Found ${finds}` : 'Keep still and stay out of sight'}</span>
    </div>
  );
}

/** Found: who by, and what happens next. */
export function Found({ by, color }: { by: string; color: string }) {
  return (
    <div className="painted-out found" style={{ ['--splash' as string]: color }}>
      <div className="splash" aria-hidden />
      <div className="painted-out-text" role="status">
        <strong>
          Found by <span style={{ color }}>{by}</span>!
        </strong>
        <span className="found-next">You're a seeker now. Help find the rest!</span>
      </div>
    </div>
  );
}

const TIPS = [
  'No peeking!',
  'Listen: hiders make a little noise now and then.',
  'One splat and they are found. Then they help you look!',
  `Only ${HIDE.tankSize} shots, then a slow refill. Aim before you splat!`,
  'Look in corners, behind walls and up high.',
];

/** The seekers' eyes are covered while everyone hides: nothing of the map shows, also behind the pause card. */
export function SeekerCover() {
  const on = useGameStore((s) => s.mode === 'team' && s.phase === 'playing' && s.hide?.phase === 'hide' && s.hide.role === 'seeker');
  const clock = useGameStore((s) => s.clock);
  const hidden = useGameStore((s) => s.hide?.hidden ?? 0);
  if (!on) return null;
  return (
    <div className="seeker-cover" data-testid="seeker-cover">
      <p className="seeker-cover-role">You're seeking!</p>
      <strong className="seeker-cover-clock" aria-live="off">
        {clock}
      </strong>
      <p>
        {hidden} {plural(hidden, 'player is', 'players are')} finding a hiding spot…
      </p>
      <p className="seeker-cover-tip">{TIPS[Math.floor(clock / 6) % TIPS.length]}</p>
    </div>
  );
}
