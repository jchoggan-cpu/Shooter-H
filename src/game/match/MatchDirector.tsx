import { useEffect } from 'react';
import { useAfterPhysicsStep, useBeforePhysicsStep } from '@react-three/rapier';
import { PAINT, PHYSICS } from '../../config/constants';
import { freshFlagHud, useGameStore } from '../../state/gameStore';
import type { MatchRuntime } from './matchRuntime';
import { roundControl } from './roundControl';

/**
 * Runs a Team Splat match inside the physics world: every physics step while the match runs (playing, and the
 * mouse captured), it advances respawns, spawn shields and the clock (MatchRuntime.step). Esc frees the mouse and so
 * pauses it, bots and paintballs included.
 */
export function MatchDirector({ match }: { match: MatchRuntime }) {
  useEffect(() => {
    // Start from what this match shows: no score, the full clock, the player's handicap.
    const s = useGameStore.getState();
    s.setScores({ ...match.match.scores });
    s.setFeed([]);
    s.setFlags(freshFlagHud());
    // Free-for-All: everyone on 0 points, in order (empty in team modes).
    s.setBoard(match.mode === 'ffa' ? match.board() : [], match.me);
    s.setRoundMode(match.mode);
    s.setMyPaint(match.me >= 0 ? match.paintColor(match.me) : PAINT.color);
    s.setMe({ splats: 0, hitsToOut: match.player.rules.hitsToOut, out: null, paintOuts: 0 });
    match.syncHud();
    match.syncHideHud();
    // Forced: the flag HUD was just reset above, so it is written again even if the match showed it before
    // (StrictMode runs this effect twice with the same match).
    match.syncFlagHud(true);
    roundControl.end = () => match.endNow();
    // Back to the plain paint colour when the match goes (Practice's tank).
    return () => {
      roundControl.end = null;
      useGameStore.getState().setMyPaint(PAINT.color);
      useGameStore.getState().setHide(null);
    };
  }, [match]);

  useBeforePhysicsStep(() => {
    // Step 3b: a guest's match only mirrors the host's (NetGuest puts the clock and respawns in place).
    if (match.running && match.authority) match.step(PHYSICS.timeStep);
  });
  useAfterPhysicsStep(() => {
    if (match.frozen && match.advance > 0) match.advance--;
  });
  return null;
}
