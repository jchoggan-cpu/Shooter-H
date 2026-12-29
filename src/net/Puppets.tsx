import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import { Vector3, type Sprite } from 'three';
import { ANIM, PHYSICS } from '../config/constants';
import { useGameStore } from '../state/gameStore';
import { BotBody } from '../game/bots/BotBody';
import { botFace, botVariant, characterVariant, nameSeed, type BotVariant } from '../game/characters/botVariants';
import { restInput, type CharacterRig, type RigInput } from '../game/characters/CharacterRig';
import { botLook, characterLook, makeBotRig, makeCharacterRig } from '../game/characters/characterRigs';
import { getCharacter } from '../game/characters/characters';
import { endTumble, startTumble, stepTumble } from '../game/characters/ragdollState';
import { useCharacterKit } from '../game/characters/useCharacterKit';
import { useDeferredDispose } from '../game/characters/useRigDisposal';
import type { MatchRuntime, Participant } from '../game/match/matchRuntime';
import { isOut, isShielded } from '../game/match/splatState';
import type { PaintRuntime } from '../game/paint/paintRuntime';
import { CAPSULE_GROUPS } from '../game/paint/paintGroups';
import { capsuleHalfHeight } from '../game/player/movementMath';
import { surfaceHeightAt } from '../game/world/surface';
import { freshSample } from './interpolation';
import { net } from './link';

/** Everyone else on a guest's screen: a body drawn where the host's snapshots say, a moment behind. */
interface Puppet {
  index: number;
  p: Participant;
  variant: BotVariant;
  rig: CharacterRig;
  rigInput: RigInput;
  body: RapierRigidBody | null;
  collider: RapierCollider | null;
  /** Where it was put this physics step (the collider) and the drawn sample (each frame). */
  at: Vector3;
  sample: ReturnType<typeof freshSample>;
  wasOut: boolean;
  splatAt: number;
  tag: Sprite | null;
}

/**
 * Step 3b, a guest's view of the other players and the paint-bots (the host runs the bots; this only draws them).
 * Each one has a kinematic capsule where the host's snapshots put it, `NET.interpDelay` behind the host's clock and
 * blended between snapshots (interpolation.ts), so this device's own paint hits them where they are drawn (only for
 * show: the host decides). Splats make them flinch and wear the paint, a paint-out makes them flop (no physics
 * ragdolls on guests), and they get up again when the host brings them back.
 */
export function Puppets({ match, runtime }: { match: MatchRuntime; runtime: PaintRuntime }) {
  const { world, rapier } = useRapier();
  const kit = useCharacterKit();
  const puppets = useMemo<Puppet[]>(
    () =>
      match.participants
        .filter((p) => p.entry.index !== match.me)
        .map((p) => {
          const def = p.entry.isPlayer ? getCharacter(p.entry.character) : null;
          const variant = def ? characterVariant(def) : botVariant(nameSeed(p.entry.name));
          const rig = def ? makeCharacterRig(kit, def.id, match.paintColor(p.entry.index)) : makeBotRig(kit, variant, match.paintColor(p.entry.index));
          const at = p.feet.clone();
          return { index: p.entry.index, p, variant, rig, rigInput: { ...restInput(), feet: at.clone() }, body: null, collider: null, at, sample: freshSample(), wasOut: false, splatAt: -Infinity, tag: null };
        }),
    [match, kit],
  );
  useDeferredDispose(useMemo(() => ({ dispose: () => puppets.forEach((s) => s.rig.dispose()) }), [puppets]));
  // Hide-and-Seek: someone found wears the seekers' colour from then on.
  const roles = useGameStore((s) => s.hide?.serial ?? 0);
  useEffect(() => {
    if (!roles) return;
    for (const pp of puppets) {
      const paint = match.paintColor(pp.index);
      pp.rig.repaint(pp.p.entry.isPlayer ? characterLook(kit, getCharacter(pp.p.entry.character).id, paint) : botLook(kit, pp.variant, paint), paint);
    }
  }, [roles, puppets, match, kit]);
  // Capture the Flag: a flag someone carries hangs on their drawn body (match/FlagWorld.tsx).
  useEffect(() => {
    for (const pp of puppets) pp.p.body = pp.rig.root;
    return () => {
      for (const pp of puppets) if (pp.p.body === pp.rig.root) pp.p.body = null;
    };
  }, [puppets]);

  useLayoutEffect(() => {
    const cleanups: (() => void)[] = [];
    for (const pp of puppets) {
      const { x, y, z } = pp.at;
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
      body.userData = { role: 'bot', participant: pp.index };
      const { radius, height } = pp.variant;
      const half = capsuleHalfHeight(height, radius);
      const collider = world.createCollider(rapier.ColliderDesc.capsule(half, radius).setTranslation(0, radius + half, 0).setCollisionGroups(CAPSULE_GROUPS), body);
      pp.body = body;
      pp.collider = collider;
      const unregister = match.register(pp.index, collider.handle);
      pp.p.height = height;
      pp.p.onSplat = (point, shooter, _r, dirX, dirZ) => {
        const len = Math.hypot(dirX, dirZ) || 1;
        pp.splatAt = match.match.elapsed;
        pp.rig.hit(point, dirX / len, 0, dirZ / len, match.paintColor(shooter), pp.p.yaw);
      };
      pp.p.onKnock = (dx, dz) => pp.rig.stagger(dx, dz, pp.p.yaw);
      cleanups.push(() => {
        unregister();
        pp.p.onSplat = null;
        pp.p.onKnock = null;
        endTumble(pp.rig.tumble, match.ragdolls);
        pp.body = pp.collider = null;
        if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
      });
    }
    return () => cleanups.forEach((c) => c());
  }, [world, rapier, puppets, match]);

  // Paint the host launched for them starts at their drawn blaster.
  useEffect(() => {
    const byIndex = new Map(puppets.map((s) => [s.index, s]));
    runtime.muzzleOf = (index, out) => {
      const pp = byIndex.get(index);
      if (!pp) return false;
      pp.rig.muzzleWorld(out);
      return true;
    };
    return () => {
      runtime.muzzleOf = null;
    };
  }, [runtime, puppets]);

  // Each physics step, right after NetGuest has put that step's snapshots in (so a fresh one is always used).
  useEffect(() => {
    net.afterSnapshots = step;
    return () => {
      if (net.afterSnapshots === step) net.afterSnapshots = null;
    };
  });
  const step = () => {
    const t = net.clock.now(performance.now() / 1000) - net.interpDelay;
    const dt = match.running ? PHYSICS.timeStep : 0;
    for (const pp of puppets) {
      const f = net.feeds[pp.index];
      const p = pp.p;
      const out = isOut(p.state);
      if (out !== pp.wasOut) {
        pp.wasOut = out;
        pp.collider?.setEnabled(!out);
        if (out) startTumble(pp.rig.tumble, match.ragdolls, false);
        else {
          endTumble(pp.rig.tumble, match.ragdolls);
          pp.rig.resetTumble();
        }
      }
      if (pp.rig.tumble.phase !== 'off') stepTumble(pp.rig.tumble, dt, match.ragdolls);
      if (!f || f.buffer.sample(t, pp.sample) === 'empty') continue;
      const s = pp.sample;
      pp.at.set(s.x, s.y, s.z);
      p.feet.copy(pp.at);
      p.vel.x = s.vx;
      p.vel.z = s.vz;
      p.yaw = s.yaw;
      pp.body?.setNextKinematicTranslation(pp.at);
    }
  };

  const camera = useThree((st) => st.camera);
  const groundAt = useMemo(() => (x: number, z: number, ceiling: number) => surfaceHeightAt(match.map, x, z, ceiling), [match]);
  const frame = useMemo(() => ({ last: 0, sample: freshSample() }), []);
  useFrame(() => {
    const now = match.match.elapsed;
    const dt = Math.min(0.1, Math.max(0, now - frame.last));
    frame.last = now;
    const t = net.clock.now(performance.now() / 1000) - net.interpDelay;
    for (const pp of puppets) {
      const f = net.feeds[pp.index];
      const p = pp.p;
      const e = f?.latest;
      const inp = pp.rigInput;
      const out = isOut(p.state);
      const s = frame.sample;
      if (f && f.buffer.sample(t, s) !== 'empty') inp.feet.set(s.x, s.y, s.z);
      else {
        inp.feet.copy(pp.at);
        s.yaw = p.yaw;
        s.pitch = 0;
        s.vx = s.vz = s.vy = 0;
      }
      inp.dt = dt;
      inp.yaw = s.yaw;
      inp.pitch = s.pitch;
      inp.vx = s.vx;
      inp.vz = s.vz;
      inp.vy = s.vy;
      inp.grounded = e?.grounded ?? true;
      inp.crouched = e?.crouched ?? false;
      inp.shots = e?.shots ?? 0;
      inp.aiming = (e?.aiming ?? false) && !out;
      inp.out = out;
      inp.shielded = isShielded(p.state);
      inp.stunned = match.stunned(pp.index);
      inp.special = out ? 'none' : (e?.special ?? 'none');
      inp.face = botFace({ out, stunned: inp.stunned, sinceSplat: now - pp.splatAt, aiming: inp.aiming });
      const dist = camera.position.distanceTo(inp.feet);
      inp.detail = dist < ANIM.detailDistance ? 0 : dist < ANIM.halfRateDistance ? 1 : dist < ANIM.quarterRateDistance ? 2 : 3;
      inp.distance = dist;
      inp.lookAt = null;
      inp.groundAt = groundAt;
      pp.rig.holdGear(match.hidden(p.entry.index) ? 'none' : (e?.held ?? 'splatShot'), match.paintColor(p.entry.index));
      pp.rig.update(inp);
      if (pp.tag) {
        pp.tag.position.set(inp.feet.x, inp.feet.y + pp.variant.height + 0.35, inp.feet.z);
        pp.tag.visible = !out && match.showsTag(pp.index);
      }
    }
  });

  return (
    <>
      {puppets.map((pp) => (
        <BotBody key={pp.index} rig={pp.rig} color={match.paintColor(pp.index)} name={pp.p.entry.name} friendly={match.me >= 0 && !match.rivals(match.me, pp.index)} tagRef={(t) => void (pp.tag = t)} />
      ))}
    </>
  );
}
