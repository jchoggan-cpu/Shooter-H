import { TEAM_COLORS } from '../config/constants';
import { plural } from '../game/match/matchState';
import { TEAM_NAMES } from '../game/match/teams';
import { modeRules, useGameStore } from '../state/gameStore';
import { session } from '../net/session';

/** End of a Team Splat round: the winning team in big letters, the score, awards, your numbers, play again or menu. */
export function EndScreen({ onStart }: { onStart: () => void }) {
  const result = useGameStore((s) => s.result);
  const netRole = useGameStore((s) => s.net.role);
  const netGame = netRole !== 'solo';
  if (!result) return null;
  const { winner, scores, awards, mine, endReason, flagMine } = result;
  const flag = result.mode === 'flag';
  const headline = winner === 'tie' ? "It's a tie!" : `${TEAM_NAMES[winner]} team wins!`;
  const color = winner === 'tie' ? '#ffe14d' : TEAM_COLORS[winner];
  const again = () => {
    useGameStore.getState().startMatch();
    onStart();
  };
  return (
    <div className="overlay end">
      <p className="round-mode">{modeRules(result.mode ?? 'splat').name}</p>
      <h1 className="winner" style={{ color }}>
        {headline}
      </h1>
      <div className="end-score">
        <span className="team-pink">Pink {scores.pink}</span>
        <span className="dash">–</span>
        <span className="team-teal">{scores.teal} Teal</span>
      </div>
      <p className="end-reason">{endReason === 'score' ? (flag ? `First to ${modeRules('flag').scoreToWin} captures!` : 'First to the target score!') : "Time's up!"}</p>
      <ul className="awards">
        {awards.map((a) => (
          <li key={a.title}>
            <span className="award-title">{a.title}</span>
            {a.name && a.team ? (
              <>
                <strong style={{ color: TEAM_COLORS[a.team] }}>{a.name}</strong>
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
      <p className="mine">
        You: {mine.paintOuts} {plural(mine.paintOuts, 'paint-out', 'paint-outs')} · {mine.splatsPlaced} {plural(mine.splatsPlaced, 'splat', 'splats')} placed · painted out {mine.timesOut}{' '}
        {plural(mine.timesOut, 'time', 'times')}
      </p>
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
