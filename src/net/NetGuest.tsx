import { useEffect, useMemo } from 'react';
import { useAfterPhysicsStep, useBeforePhysicsStep } from '@react-three/rapier';
import { Vector3 } from 'three';
import { PHYSICS } from '../config/constants';
import type { MatchRuntime } from '../game/match/matchRuntime';
import type { PaintRuntime } from '../game/paint/paintRuntime';
import { activeGear, type Inventory } from '../game/gear/inventory';
import { useGameStore, whenSceneReady } from '../state/gameStore';
import { applyInv, applyWorld, pickupToast } from './gearSync';
import { net } from './link';
import { playDeflect, playFlag } from '../game/audio/gameSounds';
import { ByteWriter, decodeSnapshot, encodePose, freshPose, freshSnapshot, type NetEvent, type Snapshot } from './protocol';
import { applyEntity, applyFlags, applyPoints, feedFrom, type EntityChange } from './snapshot';
import { session } from './session';

/** Own gear moments a guest already made itself (its own pump and dry clicks): the host's copy is not played again. */
const OWN_FX = new Set(['pump', 'empty']);

/**
 * Step 3b, a guest's side of a round (inside the PaintSystem, in the physics world). The host decides; this puts
 * the host's word into the guest's mirror of the match: the snapshots (everyone's paint state, the clock and the
 * score, Capture the Flag's flags; Puppets.tsx draws the others from them), and the events in order (splats,
 * respawns, knocks, its own inventory, the gear world, gear moments, ground paint, flag moments' sounds). It sends
 * this device's own pose 30 times a second.
 */
export function NetGuest({ match, runtime, paintGround }: { match: MatchRuntime; runtime: PaintRuntime; paintGround: (x: number, y: number, z: number, owner: number, radius: number) => void }) {
  const gear = runtime.gear!;
  const st = useMemo(
    () => ({
      snap: freshSnapshot(),
      pose: freshPose(),
      writer: new ByteWriter(64),
      seq: 0,
      poseAt: 0,
      change: { wentOut: false, cameBack: false } as EntityChange,
      point: new Vector3(),
      /** This device's own respawn, kept until its player's body exists (the first steps after loading). */
      pendingSpawn: null as Extract<NetEvent, { k: 'spawn' }> | null,
    }),
    [],
  );

  useEffect(() => {
    // Things this device may not decide go to the host: a stomp, a bubble shield; its own pickup-blaster paint too
    // (with the seed, so the host's copy flies the same way).
    match.askHost = (a) => net.act(a);
    gear.onShoot = (i, def, charge, origin, fwd, seed) => {
      if (i !== match.me || def.id === 'splatShot') return;
      net.fire({ gear: def.id, lucky: false, charge, seed, ox: origin.x, oy: origin.y, oz: origin.z, dx: fwd.x, dy: fwd.y, dz: fwd.z });
    };
    const setup = net.setup;
    // Loaded means the map's props stand too (at once on maps without any).
    const off = setup ? whenSceneReady(() => session.localLoaded(setup.round)) : undefined;
    // Start from what the host says: no score, the full clock.
    const s = useGameStore.getState();
    s.setScores({ ...match.match.scores });
    s.setFeed([]);
    return () => {
      off?.();
      match.askHost = null;
      gear.onShoot = null;
    };
  }, [match, gear]);

  const onEvent = (ev: NetEvent) => {
    const me = match.me;
    switch (ev.k) {
      case 'hit': {
        const p = st.point.set(ev.x, ev.y, ev.z);
        if (ev.r === 'shielded') {
          playDeflect(ev.v === me ? null : p, ev.v);
          runtime.burst(p, st.point.clone().set(-ev.dx, 0.4, -ev.dz).normalize(), '#ffffff', 5, 1.6);
          return;
        }
        match.mirrorHit(ev.v, ev.s, p, ev.dx, ev.dz, ev.r);
        return;
      }
      case 'score': {
        match.match.scores.pink = ev.pink;
        match.match.scores.teal = ev.teal;
        match.match.feed = feedFrom(ev.feed, match.match.elapsed);
        if (ev.pts) applyPoints(match.match.points, ev.pts);
        match.showScores();
        return;
      }
      case 'spawn': {
        const p = match.participants[ev.i];
        if (!p) return;
        p.epoch = ev.e;
        const sp = { id: 'net', position: [ev.x, ev.y, ev.z] as [number, number, number], yaw: ev.yaw };
        if (ev.i === me) {
          if (p.collider < 0 || !p.respawnAt) {
            st.pendingSpawn = ev;
            return;
          }
          net.myEpoch = ev.e;
          p.state.target.status = 'ready';
          p.state.target.hits = 0;
          p.respawnAt?.(sp);
        } else {
          p.feet.set(ev.x, ev.y, ev.z);
          net.feeds[ev.i]?.buffer.clear();
        }
        return;
      }
      case 'knock': {
        const p = match.participants[ev.i];
        if (!p) return;
        p.stunUntil = match.match.elapsed + ev.stun;
        if (ev.i === me) {
          p.knock.x = ev.vx;
          p.knock.y = ev.vy;
          p.knock.z = ev.vz;
          p.knock.pending = true;
          p.onKnock?.(ev.vx, ev.vz);
        }
        return;
      }
      case 'inv': {
        if (ev.i !== me) return;
        const mine = gear.people[me];
        const before: Inventory = { active: mine.inv.active, last: mine.inv.last, main: mine.inv.main ? { ...mine.inv.main } : null, extra: mine.inv.extra ? { ...mine.inv.extra } : null };
        applyInv(mine.inv, ev.inv);
        mine.swapOffer = ev.inv.swap;
        const toast = pickupToast(before, ev.inv);
        if (toast) {
          gear.toast.serial++;
          gear.toast.text = toast;
        }
        gear.hudSerial++;
        return;
      }
      case 'gear':
        applyWorld(gear, ev.w);
        return;
      case 'fx': {
        if (ev.o === me && OWN_FX.has(ev.f)) return;
        gear.host.fx(ev.f, ev.x, ev.y, ev.z, ev.o);
        return;
      }
      case 'paint':
        paintGround(ev.x, ev.y, ev.z, ev.o, ev.r);
        return;
      case 'flag':
        // A flag moment on the host (the flag state itself comes with the next snapshot).
        playFlag(ev.e);
        return;
      case 'skill':
        // Someone's stomp ring or bounce pad (this device draws its own already).
        if (ev.i !== me) match.showSkill(ev.s, ev.i, ev.x, ev.y, ev.z, ev.life);
        return;
    }
  };

  useBeforePhysicsStep(() => {
    const local = performance.now() / 1000;
    for (const ev of net.eventsIn) {
      try {
        onEvent(ev);
      } catch {
        // A garbled event: skip it.
      }
    }
    net.eventsIn.length = 0;
    const pending = st.pendingSpawn;
    if (pending && match.player.collider >= 0 && match.player.respawnAt) {
      st.pendingSpawn = null;
      onEvent(pending);
    }
    // Snapshots, oldest first: the clock (each with its own arrival time), the score, everyone's paint state; the
    // others' motion for the puppets.
    for (let k = 0; k < net.snapshotsIn.length; k++) {
      let s: Snapshot;
      try {
        s = decodeSnapshot(net.snapshotsIn[k], st.snap);
      } catch {
        continue;
      }
      net.clock.observe(s.time, net.snapshotTimes[k] ?? local, s.running);
      match.match.timeLeft = s.timeLeft;
      if (match.match.scores.pink !== s.pink || match.match.scores.teal !== s.teal) {
        match.match.scores.pink = s.pink;
        match.match.scores.teal = s.teal;
        match.showScores();
      }
      // Capture the Flag: where both flags are, who carries them, and the captures (drawn by FlagWorld, shown below).
      if (match.flags && s.flags.length) applyFlags(match.flags, s.flags, match.match.scores, match.participants.length);
      if (s.hidePhase) match.mirrorHide(s.hidePhase === 1 ? 'hide' : 'seek', s.seekers ?? 0);
      const n = Math.min(s.entities.length, match.participants.length);
      for (let i = 0; i < n; i++) {
        const e = s.entities[i];
        const p = match.participants[i];
        const ch = applyEntity(p, e, match.match.elapsed, i === match.me, st.change);
        if (ch.cameBack && i !== match.me) p.state.target.hits = 0;
        if (i === match.me) continue;
        const f = net.feeds[i];
        if (!f) continue;
        if (f.latest.epoch !== e.epoch) f.buffer.clear();
        Object.assign(f.latest, e);
        f.seen++;
        f.buffer.push({ t: s.time, x: e.x, y: e.y, z: e.z, yaw: e.yaw, pitch: e.pitch, vx: e.vx, vy: e.vy, vz: e.vz });
        f.buffer.trimBefore(s.time - 1.5);
      }
    }
    net.snapshotsIn.length = 0;
    net.snapshotTimes.length = 0;
    // Match time follows the host's clock (it stands still while paused).
    if (net.clock.ready) {
      const t = net.clock.now(local);
      const dt = Math.max(0, t - match.match.elapsed);
      match.match.elapsed = t;
      if (match.running) match.match.timeLeft = Math.max(0, match.match.timeLeft - dt);
    }
    match.syncHud();
    // The flag chips and banner (written to the store only when they change) and the pointer (every step: this
    // device's player moves itself).
    if (match.flags) match.syncFlagHud();
    // The puppets move now, with this step's snapshots in.
    net.afterSnapshots?.();
  });

  useAfterPhysicsStep(() => {
    // This device's pose for the host: 30 a second while playing, twice a second otherwise (it still says "here").
    const local = performance.now() / 1000;
    const every = match.running ? 1 / net.poseRate : 0.5;
    if (local - st.poseAt < every - PHYSICS.timeStep * 0.5) return;
    st.poseAt = local;
    const p = match.player;
    const pose = st.pose;
    pose.seq = ++st.seq & 0xffff;
    // Its send time on this page's own clock (ms): the host measures the time between poses with it.
    pose.t = Math.floor(performance.now()) >>> 0;
    pose.epoch = net.myEpoch;
    pose.x = p.feet.x;
    pose.y = p.feet.y;
    pose.z = p.feet.z;
    pose.yaw = p.yaw;
    pose.pitch = p.look.pitch;
    pose.vx = p.vel.x;
    pose.vy = p.look.vy;
    pose.vz = p.vel.z;
    pose.grounded = p.look.grounded;
    pose.crouched = p.look.crouched;
    pose.aiming = p.look.aiming;
    pose.special = p.look.special;
    pose.shots = p.look.shots & 0xff;
    pose.held = activeGear(gear.people[match.me].inv);
    net.sendHost(encodePose(pose, st.writer));
  });

  return null;
}
