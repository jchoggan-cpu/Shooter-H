import { useEffect, useState } from 'react';
import { MATCH, TEAM_COLORS } from '../config/constants';
import { formatClock } from '../game/match/matchState';
import { useGameStore } from '../state/gameStore';
import { Crosshair, GearCard, SkillBadge, TankMeter } from './HudParts';

/**
 * Team Splat HUD: team scores and the clock at the top centre, the splat feed in the top right, your splats and
 * paint-outs bottom left, the paint tank bottom right. A paint splotch flashes at the screen edge the paint came
 * from when you are splatted; painted out, a big friendly splash says who did it and counts you back in.
 */
/** `watching`: a host that only runs the game (Step 3b): the scoreboard and the feed, nothing about "you". */
export function TeamHud({ watching = false }: { watching?: boolean }) {
  const scores = useGameStore((s) => s.scores);
  const clock = useGameStore((s) => s.clock);
  return (
    <div className="hud team-hud">
      {!watching && <Crosshair />}
      <div className="scoreboard" aria-live="polite">
        <div className="score pink">
          <span>Pink</span>
          <strong>{scores.pink}</strong>
        </div>
        <div className="clock">
          <strong>{formatClock(clock)}</strong>
          <span>first to {MATCH.scoreToWin}</span>
        </div>
        <div className="score teal">
          <strong>{scores.teal}</strong>
          <span>Teal</span>
        </div>
      </div>
      <SplatFeed />
      {!watching && <MyHud />}
    </div>
  );
}

/** What is about this device's own player: splats on you, paint-outs, tank, skill, gear, painted out. */
function MyHud() {
  const me = useGameStore((s) => s.me);
  return (
    <>
      <div className="hud-card me">
        <span className="me-label">Splats on you</span>
        <span className="pips" aria-label={`${me.splats} of ${me.hitsToOut}`}>
          {Array.from({ length: me.hitsToOut }, (_, i) => (
            <span key={i} className={i < me.splats ? 'pip hit' : 'pip'} />
          ))}
        </span>
        <span className="me-label">Paint-outs</span>
        <strong>{me.paintOuts}</strong>
      </div>
      <TankMeter />
      <SkillBadge />
      <GearCard />
      <EdgeSplotch />
      {me.shielded && <div className="shield-glow" aria-hidden />}
      {me.out && <PaintedOut by={me.out.by} color={TEAM_COLORS[me.out.byTeam]} respawnIn={me.out.respawnIn} />}
    </>
  );
}

/** The latest paint-outs, newest at the bottom; each line fades after MATCH.feedTime seconds. */
function SplatFeed() {
  const feed = useGameStore((s) => s.feed);
  return (
    <ul className="splat-feed">
      {feed.map((f) => (
        <li key={f.id} style={{ animationDuration: `${MATCH.feedTime}s` }}>
          <b style={{ color: TEAM_COLORS[f.byTeam] }}>{f.by}</b> painted out <b style={{ color: TEAM_COLORS[f.victimTeam] }}>{f.victim}</b>
        </li>
      ))}
    </ul>
  );
}

/** A paint splotch at the screen edge, in the direction the splat came from. */
function EdgeSplotch() {
  const flash = useGameStore((s) => s.splatFlash);
  const [seen] = useState(flash.n);
  if (flash.n <= seen) return null;
  // Angle 0 = straight ahead (top edge), positive = to the right.
  const x = 50 + Math.sin(flash.angle) * 46;
  const y = 50 - Math.cos(flash.angle) * 44;
  return (
    <div
      key={flash.n}
      className="edge-splotch"
      aria-hidden
      style={{ left: `${x}%`, top: `${y}%`, background: `radial-gradient(circle, ${flash.color} 0 45%, transparent 70%)` }}
    />
  );
}

/** Painted out: a big splash, who did it, and the countdown back in. */
function PaintedOut({ by, color, respawnIn }: { by: string; color: string; respawnIn: number }) {
  // "3…2…1": the numbers so far, the current one big.
  const [start] = useState(respawnIn);
  const [count, setCount] = useState(respawnIn);
  useEffect(() => setCount(respawnIn), [respawnIn]);
  const steps = [];
  for (let n = start; n >= Math.max(1, count); n--) steps.push(n);
  return (
    <div className="painted-out" style={{ ['--splash' as string]: color }}>
      <div className="splash" aria-hidden />
      <div className="painted-out-text" role="status">
        <strong>
          Painted out by <span style={{ color }}>{by}</span>!
        </strong>
        <span className="countdown">
          Back in{' '}
          {steps.map((n, i) => (
            <span key={n} className={i === steps.length - 1 ? 'now' : ''}>
              {n}
              {i < steps.length - 1 ? '…' : ''}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
