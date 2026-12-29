import { TEAM_COLORS } from '../config/constants';
import { formatClock, plural } from '../game/match/matchState';
import { TEAM_NAMES } from '../game/match/teams';
import { reachedLine } from '../game/match/roundSettings';
import { ordinal, podiumSplit, textOn, winnerLine } from '../game/match/ffaText';
import { modeRules, useGameStore, type RankLine } from '../state/gameStore';
import { session } from '../net/session';

/** End of a round (any match mode): the winner in big letters, the score (or the Free-for-All ranking), awards, your numbers, play again or menu. */
export function EndScreen({ onStart }: { onStart: () => void }) {
  const result = useGameStore((s) => s.result);
  const netRole = useGameStore((s) => s.net.role);
  const netGame = netRole !== 'solo';
  if (!result) return null;
  const { winner, scores, awards, mine, endReason, flagMine } = result;
  const flag = result.mode === 'flag';
  const ffa = result.mode === 'ffa';
  const hide = result.mode === 'hide';
  const still = result.stillHidden ?? [];
  const settings = useGameStore((s) => s.roundSettings);
  const ranking = result.ranking ?? [];
  const myIndex = result.myIndex ?? -1;
  const firsts = ranking.filter((r) => r.place === 1);
  const headline = hide ? (winner === 'pink' ? 'The seekers win!' : 'The hiders win!') : ffa ? winnerLine(ranking, myIndex) : winner === 'tie' ? "It's a tie!" : `${TEAM_NAMES[winner]} team wins!`;
  const color = ffa ? (firsts.length === 1 ? firsts[0].color : '#ffe14d') : winner === 'tie' ? '#ffe14d' : TEAM_COLORS[winner];
  const again = () => {
    useGameStore.getState().startMatch();
    onStart();
  };
  return (
    <div className={ffa || hide ? 'overlay end ffa-end' : 'overlay end'}>
      <p className="round-mode">{modeRules(result.mode ?? 'splat').name}</p>
      <h1 className="winner" style={{ color }}>
        {headline}
      </h1>
      {ffa ? (
        <Ranking ranking={ranking} myIndex={myIndex} />
      ) : hide ? (
        <p className="still-hidden" data-testid="still-hidden">
          {still.length ? `Still hidden: ${still.join(', ')}` : 'Everyone was found!'}
        </p>
      ) : (
        <div className="end-score">
          <span className="team-pink">Pink {scores.pink}</span>
          <span className="dash">–</span>
          <span className="team-teal">{scores.teal} Teal</span>
        </div>
      )}
      <p className="end-reason">
        {endReason === 'time' ? "Time's up!" : endReason === 'host' ? (netGame ? 'The host ended the round' : 'Round ended early') : hide ? 'Every hiding spot searched!' : reachedLine(result.mode ?? 'splat', settings)}
      </p>
      <ul className="awards">
        {awards.map((a) => (
          <li key={a.title}>
            <span className="award-title">{a.title}</span>
            {a.name && (a.color || a.team) ? (
              <>
                <strong className="award-name" style={{ color: a.color ?? TEAM_COLORS[a.team!] }}>
                  {a.name}
                </strong>
                <span className="award-detail">
                  {a.value} {a.detail}
                </span>
              </>
            ) : (
              <strong className="award-nobody">Nobody yet</strong>
            )}
          </li>
        ))}
      </ul>
      {flag && flagMine && (
        <p className="mine flag-mine">
          Your flags: {flagMine.captures} {plural(flagMine.captures, 'capture', 'captures')} · {flagMine.grabs} {plural(flagMine.grabs, 'grab', 'grabs')} · {flagMine.returns}{' '}
          {plural(flagMine.returns, 'return', 'returns')}
        </p>
      )}
      {result.hideMine && (
        <p className="mine">
          You: {result.hideMine.hiddenFor < 0 ? 'a seeker from the start' : `hidden for ${formatClock(result.hideMine.hiddenFor)}`} · found {result.hideMine.finds}
        </p>
      )}
      {!hide && (
      <p className="mine">
        You: {mine.paintOuts} {plural(mine.paintOuts, 'paint-out', 'paint-outs')} · {mine.splatsPlaced} {plural(mine.splatsPlaced, 'splat', 'splats')} placed · painted out {mine.timesOut}{' '}
        {plural(mine.timesOut, 'time', 'times')}
      </p>
      )}
      {netGame ? (
        // Step 3b: Play again takes everyone back to the lobby, with the same people.
        <div className="end-buttons">
          <button type="button" className="play" onClick={() => session.playAgain()}>
            Play again
          </button>
          <button type="button" className="secondary" onClick={() => session.leave()}>
            {netRole === 'host' ? 'Stop hosting' : 'Leave'}
          </button>
        </div>
      ) : (
        <div className="end-buttons">
          <button type="button" className="play" onClick={again}>
            Play again
          </button>
          <button type="button" className="secondary" onClick={() => useGameStore.getState().backToMenu()}>
            Back to menu
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Free-for-All results: a podium for the top three (1st in the middle, highest), then everyone else in order, each in
 * their own colour with points and paint-outs; places sharing points share a number. Your own place is outlined.
 */
function Ranking({ ranking, myIndex }: { ranking: RankLine[]; myIndex: number }) {
  const { podium: top, rest } = podiumSplit(ranking);
  // Podium order: 2nd, 1st, 3rd.
  const podium = [top[1], top[0], top[2]].filter((r): r is RankLine => !!r);
  return (
    <div className="ffa-ranking" data-testid="ffa-ranking">
      {podium.length > 0 && (
        <div className="ffa-podium">
          {podium.map((r) => (
          <div key={r.index} className={`ffa-step p${Math.min(3, r.place)}${r.index === myIndex ? ' me' : ''}`} style={{ background: r.color, color: textOn(r.color) }} data-place={r.place}>
            <span className="ffa-medal">{ordinal(r.place)}</span>
            <span className="ffa-step-name">{nameOf(r, myIndex)}</span>
            <strong>{r.points}</strong>
            <small>
              {r.paintOuts} {plural(r.paintOuts, 'paint-out', 'paint-outs')} · out {r.timesOut}×
            </small>
          </div>
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <ol className="ffa-rest">
          {rest.map((r) => (
            <li key={r.index} className={r.index === myIndex ? 'me' : undefined} style={{ ['--paint' as string]: r.color }} data-place={r.place}>
              <span>{ordinal(r.place)}</span>
              <b style={{ color: r.color }}>{nameOf(r, myIndex)}</b>
              <strong>{r.points}</strong>
              <small>
                · {r.paintOuts} {plural(r.paintOuts, 'paint-out', 'paint-outs')}
              </small>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** A ranking line's name: yours gets "(you)", unless the name already is "You". */
function nameOf(r: { index: number; name: string }, myIndex: number | undefined): string {
  if (r.index !== myIndex) return r.name;
  return /^you$/i.test(r.name.trim()) ? r.name : `${r.name} (you)`;
}
