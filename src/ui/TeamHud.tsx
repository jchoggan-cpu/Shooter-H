import { useEffect, useState } from 'react';
import { MATCH, TEAM_COLORS } from '../config/constants';
import { boardPills, ordinal, placeLine, textOn, topAndMe, type PlaceRow } from '../game/match/ffaText';
import { formatClock } from '../game/match/matchState';
import { TEAM_NAMES } from '../game/match/teams';
import { modeRules, useGameStore, type FeedLine } from '../state/gameStore';
import { MiniMap } from './MiniMap';
import { Crosshair, GearCard, SkillBadge, TankMeter } from './HudParts';
import { targetLine } from '../game/match/roundSettings';
import { Found, HideScoreboard, RoleBanner, RoleCard } from './HideHud';
import { FlagBanner, FlagChips, FlagIcon, FlagPointer } from './FlagHud';

/**
 * Team Splat HUD: team scores and the clock at the top centre, the splat feed in the top right, your splats and
 * paint-outs bottom left, the paint tank bottom right. A paint splotch flashes at the screen edge the paint came
 * from when you are splatted; painted out, a big friendly splash says who did it and counts you back in.
 */
/** `watching`: a host that only runs the game (Step 3b): the scoreboard and the feed, nothing about "you". */
export function TeamHud({ watching = false }: { watching?: boolean }) {
  return (
    <>
      {!watching && <MiniMap />}
      <RoundHud watching={watching} />
    </>
  );
}

function RoundHud({ watching }: { watching: boolean }) {
  const scores = useGameStore((s) => s.scores);
  const clock = useGameStore((s) => s.clock);
  const mode = useGameStore((s) => s.roundMode);
  const flag = mode === 'flag';
  const rules = modeRules(mode);
  const target = useGameStore((s) => targetLine(s.roundSettings));
  if (mode === 'ffa') return <FfaHud watching={watching} />;
  if (mode === 'hide') return <HideHud watching={watching} />;
  return (
    <div className={flag ? 'hud team-hud flag-mode' : 'hud team-hud'}>
      {!watching && <Crosshair />}
      <div className="scoreboard" aria-live="polite">
        <div className="score pink">
          <span>Pink</span>
          {flag && <FlagIcon team="pink" />}
          <strong>{scores.pink}</strong>
        </div>
        <div className="clock">
          <strong>{formatClock(clock)}</strong>
          <span className="clock-mode">
            <span className="clock-mode-name">{rules.name} · </span>
            {target}
          </span>
        </div>
        <div className="score teal">
          <strong>{scores.teal}</strong>
          {flag && <FlagIcon team="teal" />}
          <span>Teal</span>
        </div>
      </div>
      {flag && <FlagChips />}
      <SplatFeed />
      {!watching && <MyHud />}
      {!watching && flag && <FlagBanner />}
      {!watching && flag && <FlagPointer />}
    </div>
  );
}

/**
 * Free-for-All HUD: no team pills. The scoreboard shows your own place and points ("2nd · 4 pts") in your colour, the
 * clock with "Free-for-All · first to 10", and the leader (or, when you lead, who is chasing you); under it, on wider
 * screens, a small leaderboard of the top three plus you. No flag chips.
 */
function FfaHud({ watching }: { watching: boolean }) {
  const board = useGameStore((s) => s.board);
  const myIndex = useGameStore((s) => s.myIndex);
  const clock = useGameStore((s) => s.clock);
  const rules = modeRules('ffa');
  const target = useGameStore((s) => targetLine(s.roundSettings));
  const me = watching ? -1 : myIndex;
  const { mine, other } = boardPills(board, me);
  return (
    <div className="hud team-hud ffa-mode">
      {!watching && <Crosshair />}
      <div className="scoreboard" aria-live="polite">
        <BoardPill row={mine} you={!watching} side="left" />
        <div className="clock">
          <strong>{formatClock(clock)}</strong>
          <span className="clock-mode">
            <span className="clock-mode-name">{rules.name} · </span>
            {target}
          </span>
        </div>
        <BoardPill row={other} you={false} side="right" />
      </div>
      <ol className="ffa-board" aria-label="Leaderboard">
        {topAndMe(board, me).map((r) => (
          <li key={r.index} className={r.index === me ? 'me' : undefined} style={{ ['--paint' as string]: r.color }}>
            <span className="ffa-place">{ordinal(r.place)}</span>
            <span className="ffa-dot" aria-hidden />
            <span className="ffa-name">{r.index === me ? 'You' : r.name}</span>
            <strong>{r.points}</strong>
          </li>
        ))}
      </ol>
      <SplatFeed />
      {!watching && <MyHud />}
    </div>
  );
}

/**
 * Hide-and-Seek HUD: seekers and hidden players either side of the phase's clock, who found whom, this player's part.
 * Hiders have no crosshair, paint or gear; nothing here says where anyone hides.
 */
function HideHud({ watching }: { watching: boolean }) {
  const seeking = useGameStore((s) => s.hide?.role === 'seeker');
  const covered = useGameStore((s) => s.hide?.phase === 'hide');
  const out = useGameStore((s) => s.me.out);
  // Eyes covered (SeekerCover): not even the names of who does what.
  if (seeking && covered) return null;
  return (
    <div className="hud team-hud hide-mode">
      {!watching && seeking && !out && <Crosshair />}
      <HideScoreboard />
      <SplatFeed />
      {!watching && (
        <>
          <RoleCard />
          {seeking && <TankMeter />}
          <SkillBadge />
          <RoleBanner />
          {out && <Found by={out.by} color={out.byColor} />}
        </>
      )}
    </div>
  );
}

/** One scoreboard pill in Free-for-All: a place's colour, its place and points (yours says "You"). */
function BoardPill({ row, you, side }: { row: PlaceRow | null; you: boolean; side: 'left' | 'right' }) {
  if (!row) return <div className={`score ffa-pill ${side} empty`} />;
  return (
    <div className={`score ffa-pill ${side}${you ? ' mine' : ''}`} style={{ background: row.color, color: textOn(row.color) }} data-ffa-pill={side}>
      {you ? (
        <>
          <span>You</span>
          <strong className="ffa-pill-line">{placeLine(row)}</strong>
        </>
      ) : (
        <>
          <span className="ffa-pill-place">{ordinal(row.place)}</span>
          <span className="ffa-pill-name">{row.name}</span>
          <strong>{row.points}</strong>
        </>
      )}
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
      {me.out && <PaintedOut by={me.out.by} color={me.out.byColor ?? TEAM_COLORS[me.out.byTeam]} respawnIn={me.out.respawnIn} />}
    </>
  );
}

/** The latest paint-outs (and in Capture the Flag, grabs, captures and returns), newest at the bottom; each line
 *  fades after MATCH.feedTime seconds. */
function SplatFeed() {
  const feed = useGameStore((s) => s.feed);
  return (
    <ul className="splat-feed">
      {feed.map((f) => (
        <li key={f.id} className={f.kind ? `flag-line ${f.kind}` : undefined} style={{ animationDuration: `${MATCH.feedTime}s` }}>
          <FeedText f={f} />
        </li>
      ))}
    </ul>
  );
}

function FeedText({ f }: { f: FeedLine }) {
  // Each name in its paint colour: the team's, or in Free-for-All the person's own.
  const who = <b style={{ color: f.byColor ?? TEAM_COLORS[f.byTeam] }}>{f.by}</b>;
  const found = useGameStore((s) => s.roundMode === 'hide');
  const flag = f.flag ? <b style={{ color: TEAM_COLORS[f.flag] }}>{TEAM_NAMES[f.flag]}</b> : null;
  switch (f.kind) {
    case 'grab':
      return (
        <>
          {who} grabbed the {flag} flag!
        </>
      );
    case 'capture':
      return (
        <>
          {who} captured the {flag} flag!
        </>
      );
    case 'return':
      return (
        <>
          {who} returned the {flag} flag
        </>
      );
    case 'home':
      return <>The {flag} flag went home</>;
    default:
      return (
        <>
          {who} {found ? 'found' : 'painted out'} <b style={{ color: f.victimColor ?? TEAM_COLORS[f.victimTeam] }}>{f.victim}</b>
        </>
      );
  }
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
