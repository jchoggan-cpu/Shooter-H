import { useEffect, useMemo } from 'react';
import { useAfterPhysicsStep, useBeforePhysicsStep } from '@react-three/rapier';
import { NET, PHYSICS } from '../config/constants';
import { activeGear } from '../game/gear/inventory';
import type { MatchRuntime } from '../game/match/matchRuntime';
import type { PaintRuntime } from '../game/paint/paintRuntime';
import { isOut } from '../game/match/splatState';
import { seekerMask } from '../game/match/hideState';
import { invMessage, invSignature, worldMessage, worldSignature } from './gearSync';
import { PositionHistory } from './hostRules';
import { net } from './link';
import { ByteWriter, encodeEvents, encodeShots, encodeSnapshot, freshEntity, freshSnapshot, type Snapshot } from './protocol';
import { entityOf, feedTuple, flagsOf } from './snapshot';
import { session } from './session';
import { whenSceneReady } from '../state/gameStore';

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Step 3b, the host's side of a round (inside the PaintSystem, in the physics world). Its match decides everything;
 * this tells the guests: a snapshot of everyone 20 times a second, the paint launched (so guests fly it too), and
 * in order, the things that happened (splats, the score, respawns, knocks, inventories, the gear world, gear
 * moments, skills showing, flag moments; Capture the Flag's flag state rides in the snapshots). Guests away (page hidden, connection dropped) stand still behind a shield. It keeps
 * everyone's recent positions for judging guests' shots where they saw people (lag compensation), and hands a
 * place back to a guest that came back. Nothing goes out on one device.
 */
export function NetHost({ match, runtime }: { match: MatchRuntime; runtime: PaintRuntime }) {
  const gear = runtime.gear!;
  const st = useMemo(
    () => ({
      step: 0,
      seq: 0,
      snap: { ...freshSnapshot(), entities: match.participants.map(() => freshEntity()) } as Snapshot,
      writer: new ByteWriter(64 + match.participants.length * 32),
      shotWriter: new ByteWriter(4096),
      frames: [] as Uint8Array[],
      invSeen: match.participants.map(() => 0),
      invAt: 0,
      worldSeen: 0,
      worldAt: 0,
    }),
    [match],
  );

  /** Sends the paint launched and the events queued since the last time. */
  const flush = () => {
    for (let k = 0; k < net.shotsOut.length; k += 255) net.sendGuests(encodeShots(net.shotsOut, st.shotWriter, k));
    net.shotsOut.length = 0;
    if (net.eventsOut.length) {
      // Split under the relay's frame limit (a burst after a stall can be long).
      st.frames.length = 0;
      for (const f of encodeEvents(net.eventsOut, NET.maxFrame - 16, st.frames)) net.sendGuests(f);
      net.eventsOut.length = 0;
    }
  };

  useEffect(() => {
    // Tell the guests what this round's paint does (and the session that this device has the map loaded).
    match.netHooks = {
      hit: (victim, shooter, point, dirX, dirZ, result) => {
        if (result === 'splat' || result === 'out' || result === 'shielded')
          net.eventsOut.push({ k: 'hit', v: victim, s: shooter, x: r2(point.x), y: r2(point.y), z: r2(point.z), dx: r2(dirX), dz: r2(dirZ), r: result });
      },
      score: () => {
        const m = match.match;
        net.eventsOut.push({ k: 'score', pink: m.scores.pink, teal: m.scores.teal, feed: m.feed.map(feedTuple), ...(match.mode === 'ffa' ? { pts: [...m.points] } : {}) });
      },
      respawned: (index, sp) => {
        const p = match.participants[index];
        const d = net.drives.get(index);
        if (d) {
          d.epoch = p.epoch;
          d.buffer.clear();
          d.guard.reset(sp.position[0], sp.position[1], sp.position[2]);
        }
        net.eventsOut.push({ k: 'spawn', i: index, e: p.epoch, x: sp.position[0], y: sp.position[1], z: sp.position[2], yaw: r2(sp.yaw) });
      },
      finished: (result, stats, flagStats, hideStats) => {
        flush();
        session.finished(result, stats, flagStats, hideStats);
      },
      skill: (kind, index, x, y, z, life) => {
        net.eventsOut.push({ k: 'skill', s: kind, i: index, x: r2(x), y: r2(y), z: r2(z), life: r2(life) });
      },
    };
    // A guest back in its place (it came back and loaded, or spoke again): a new spawn epoch right where the place
    // is now (old poses no longer count), told at once, paused or not.
    net.handBack = (index) => {
      const p = match.participants[index];
      const d = net.drives.get(index);
      if (!p || !d) return;
      p.epoch = (p.epoch + 1) & 0xff;
      d.epoch = p.epoch;
      d.buffer.clear();
      d.clock.reset();
      d.guard.reset(p.feet.x, p.feet.y, p.feet.z);
      net.eventsOut.push({ k: 'spawn', i: index, e: p.epoch, x: r2(p.feet.x), y: r2(p.feet.y), z: r2(p.feet.z), yaw: r2(p.yaw) });
      // The scores and feed so far (in Free-for-All every place's points): a page that loaded the round again starts
      // with the leaderboard as it is, not at zero.
      match.netHooks?.score();
      flush();
    };
    // Capture the Flag: each flag moment goes to the guests in order (for the sounds; the state rides in snapshots).
    match.flagListener = (kind, team, by) => net.eventsOut.push({ k: 'flag', e: kind, t: team, i: by });
    net.history = new PositionHistory(match.participants.length, NET.historySize);
    const setup = net.setup;
    // Loaded means the map's props stand too (at once on maps without any).
    const off = setup ? whenSceneReady(() => session.localLoaded(setup.round)) : undefined;
    return () => {
      off?.();
      match.netHooks = null;
      match.flagListener = null;
      net.handBack = null;
      net.history = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match]);

  useBeforePhysicsStep(() => {
    // A guest whose page is hidden or whose connection dropped: still and shielded until it comes back (a paint-bot
    // plays a gone one's place).
    for (const d of net.drives.values()) {
      const p = match.participants[d.index];
      if (!p) continue;
      p.look.away = d.connected && d.away;
      // (Hide-and-Seek has no such shield: a hider who left can still be found, so nobody is safe by leaving.)
      if (p.look.away && !match.hide && p.state.target.status !== 'out') p.state.shield = Math.max(p.state.shield, 0.5);
    }
  });

  useAfterPhysicsStep(() => {
    const step = ++st.step;
    const running = match.running;
    const elapsed = match.match.elapsed;
    // Where everyone is (match time stands still while paused, so nothing is added then).
    const history = net.history;
    if (history && running) {
      const people = match.participants;
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        if (p) history.record(i, elapsed, p.feet.x, p.feet.y, p.feet.z, p.height, isOut(p.state));
      }
    }
    // Knocks on guests' players (a stomp, a hose push): their own devices move them, so they are told.
    for (const d of net.drives.values()) {
      const p = match.participants[d.index];
      if (!p || !p.knock.pending || !d.connected) continue;
      p.knock.pending = false;
      net.eventsOut.push({ k: 'knock', i: d.index, vx: r2(p.knock.x), vy: r2(p.knock.y), vz: r2(p.knock.z), stun: r2(Math.max(0, p.stunUntil - elapsed)) });
    }
    // Inventories: each guest's own when it changes (and everyone's now and then, for one that just came back).
    const t = performance.now() / 1000;
    const all = t - st.invAt > 2;
    if (all) st.invAt = t;
    for (const d of net.drives.values()) {
      const gp = gear.people[d.index];
      if (!gp) continue;
      const sig = invSignature(gp.inv, gp.swapOffer);
      if (sig === st.invSeen[d.index] && !all) continue;
      st.invSeen[d.index] = sig;
      net.eventsOut.push({ k: 'inv', i: d.index, inv: invMessage(gp.inv, gp.swapOffer) });
    }
    // The gear world: when mines or shields come or go or items change hands, and once a second for the rest.
    const worldSig = worldSignature(gear);
    if (worldSig !== st.worldSeen || t - st.worldAt > 1) {
      st.worldSeen = worldSig;
      st.worldAt = t;
      net.eventsOut.push({ k: 'gear', w: worldMessage(gear) });
    }
    if (step % NET.eventEvery === 0) flush();
    // Snapshots: 20 a second while running, 4 a second while paused or getting ready.
    const every = Math.max(1, Math.round(1 / PHYSICS.timeStep / NET.snapshotRate));
    if (step % (running ? every : every * 5) !== 0) return;
    flush();
    const s = st.snap;
    s.seq = ++st.seq & 0xffff;
    s.time = elapsed;
    s.timeLeft = match.match.timeLeft;
    s.pink = match.match.scores.pink;
    s.teal = match.match.scores.teal;
    s.running = running;
    for (let i = 0; i < match.participants.length; i++) {
      const d = net.drives.get(i);
      entityOf(match.participants[i], elapsed, activeGear(gear.people[i].inv), d ? d.connected : true, s.entities[i]);
    }
    flagsOf(match.flags, s.flags);
    s.hidePhase = !match.hide ? 0 : match.hide.phase === 'hide' ? 1 : 2;
    s.seekers = match.hide ? seekerMask(match.hide) : 0;
    net.sendGuests(encodeSnapshot(s, st.writer));
  });
  return null;
}
