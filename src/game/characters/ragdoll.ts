import { Quaternion, Vector3 } from 'three';
import type { useRapier } from '@react-three/rapier';
import { RAGDOLL } from '../../config/constants';
import { RAGDOLL_GROUPS } from '../paint/paintGroups';
import { RAGDOLL_BONES, type BoneKey } from './characterKit';
import type { CharacterRig } from './CharacterRig';

type Rapier = ReturnType<typeof useRapier>['rapier'];
type World = ReturnType<typeof useRapier>['world'];
type Body = ReturnType<World['createRigidBody']>;
type Joint = ReturnType<World['createImpulseJoint']>;

/**
 * A painted-out character's floppy Rapier ragdoll: 11 capsule bodies (hips, chest, head, upper arms, forearms,
 * thighs, shins) built from the rig's current pose, joined by ball joints (hips, shoulders, neck, spine) and limited
 * hinges (elbows, knees), launched with the character's velocity plus a push from the paintball. Its limbs only touch
 * the world (paintGroups.ts; not even each other), never capsules, paint or sight rays, and use CCD so they never fall
 * through the floor. The rig copies its pose every frame (`sync`). Pausing disables the bodies; `destroy` removes
 * everything. At most RAGDOLL.cap exist at once (ragdollState.ts hands out the slots).
 */

/** Each driven bone: what it joins to, where its capsule ends, its radius (m at scale 1) and its share of the push. */
const PARTS: Record<string, { parent: BoneKey | null; end: BoneKey | 'up'; radius: number; push: number; hinge?: 'knee' | 'elbow' }> = {
  hips: { parent: null, end: 'spine2', radius: 0.14, push: 0.8 },
  spine2: { parent: 'hips', end: 'neck', radius: 0.15, push: 1 },
  head: { parent: 'spine2', end: 'up', radius: 0.16, push: 0.9 },
  upperArmL: { parent: 'spine2', end: 'forearmL', radius: 0.055, push: 0.7 },
  forearmL: { parent: 'upperArmL', end: 'handL', radius: 0.05, push: 0.6, hinge: 'elbow' },
  upperArmR: { parent: 'spine2', end: 'forearmR', radius: 0.055, push: 0.7 },
  forearmR: { parent: 'upperArmR', end: 'handR', radius: 0.05, push: 0.6, hinge: 'elbow' },
  thighL: { parent: 'hips', end: 'shinL', radius: 0.075, push: 0.5 },
  shinL: { parent: 'thighL', end: 'footL', radius: 0.06, push: 0.4, hinge: 'knee' },
  thighR: { parent: 'hips', end: 'shinR', radius: 0.075, push: 0.5 },
  shinR: { parent: 'thighR', end: 'footR', radius: 0.06, push: 0.4, hinge: 'knee' },
};

const v1 = new Vector3();
const v2 = new Vector3();
const q1 = new Quaternion();
const q2 = new Quaternion();
const s1 = new Vector3();

export class Ragdoll {
  readonly bodies = new Map<BoneKey, Body>();
  readonly joints: Joint[] = [];
  readonly startY: number;
  private paused = false;
  /** World pose per driven bone, read by the rig. */
  readonly pose = new Map<BoneKey, { p: Vector3; q: Quaternion }>();

  constructor(
    private world: World,
    rapier: Rapier,
    rig: CharacterRig,
    push: { x: number; y: number; z: number },
    base: { x: number; y: number; z: number },
  ) {
    rig.root.updateMatrixWorld(true);
    const scale = rig.scale;
    this.startY = rig.root.position.y;
    for (const key of RAGDOLL_BONES) {
      const part = PARTS[key];
      const bone = rig.bones[key];
      bone.matrixWorld.decompose(v1, q1, s1);
      const start = v1.clone();
      let length: number;
      // The head ball: from the head bone up through the big head's centre.
      if (part.end === 'up') length = Math.max(0.1, rig.look.headCenter * 2) * scale;
      else {
        rig.bones[part.end].getWorldPosition(v2);
        length = Math.max(0.08 * scale, v2.distanceTo(start) + (part.end === 'handL' || part.end === 'handR' ? 0.06 * scale : 0));
      }
      const thick = /arm/.test(key) ? rig.look.armThick : /thigh|shin/.test(key) ? rig.look.legThick : 1;
      const radius = key === 'head' ? rig.look.headRadius * scale * 0.9 : Math.min(length * 0.45, part.radius * scale * thick);
      const desc = rapier.RigidBodyDesc.dynamic()
        .setTranslation(start.x, start.y, start.z)
        .setRotation({ x: q1.x, y: q1.y, z: q1.z, w: q1.w })
        .setLinvel(base.x + push.x * part.push, base.y + push.y * part.push, base.z + push.z * part.push)
        .setAngvel({ x: (Math.random() - 0.5) * 3, y: (Math.random() - 0.5) * 3, z: (Math.random() - 0.5) * 3 })
        .setLinearDamping(RAGDOLL.linearDamping)
        .setAngularDamping(RAGDOLL.angularDamping)
        .setGravityScale(0.8)
        .setCcdEnabled(true);
      const body = world.createRigidBody(desc);
      body.userData = { role: 'ragdoll' };
      world.createCollider(
        rapier.ColliderDesc.capsule(Math.max(0.005, length / 2 - radius), radius)
          .setTranslation(0, length / 2, 0)
          .setCollisionGroups(RAGDOLL_GROUPS)
          .setDensity(500)
          .setFriction(0.9)
          .setRestitution(0.05),
        body,
      );
      this.bodies.set(key, body);
      this.pose.set(key, { p: start, q: q1.clone() });
    }
    // Joints at each child's bone origin.
    for (const key of RAGDOLL_BONES) {
      const part = PARTS[key];
      if (!part.parent) continue;
      const parent = this.bodies.get(part.parent)!;
      const child = this.bodies.get(key)!;
      const pp = parent.translation();
      const pr = parent.rotation();
      const cp = child.translation();
      q2.set(pr.x, pr.y, pr.z, pr.w).invert();
      const anchor = v1.set(cp.x - pp.x, cp.y - pp.y, cp.z - pp.z).applyQuaternion(q2);
      const a1 = { x: anchor.x, y: anchor.y, z: anchor.z };
      const a2 = { x: 0, y: 0, z: 0 };
      let data;
      if (part.hinge) {
        data = rapier.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 });
        // Bend only the way this joint bends now (or, nearly straight, the way knees and elbows do on this rig).
        const cr = child.rotation();
        q1.set(cr.x, cr.y, cr.z, cr.w).premultiply(q2);
        const angle = 2 * Math.atan2(q1.x, q1.w);
        const max = part.hinge === 'knee' ? RAGDOLL.kneeMax : RAGDOLL.elbowMax;
        const sign = Math.abs(angle) > 0.15 ? Math.sign(angle) : part.hinge === 'knee' ? 1 : -1;
        data.limitsEnabled = true;
        data.limits = sign > 0 ? [Math.min(angle, -0.05), max] : [-max, Math.max(angle, 0.05)];
      } else data = rapier.JointData.spherical(a1, a2);
      const joint = world.createImpulseJoint(data, parent, child, true);
      joint.setContactsEnabled(false);
      this.joints.push(joint);
    }
  }

  /** Copies the bodies' world poses for the rig; returns false if the ragdoll fell out of the world (end it). */
  sync(): boolean {
    let ok = true;
    for (const [key, body] of this.bodies) {
      const t = body.translation();
      const r = body.rotation();
      const pose = this.pose.get(key)!;
      pose.p.set(t.x, t.y, t.z);
      pose.q.set(r.x, r.y, r.z, r.w);
      if (t.y < this.startY - RAGDOLL.maxDrop || !Number.isFinite(t.y)) ok = false;
      // A solver hiccup: rein in anything flying off.
      const v = body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed > RAGDOLL.maxSpeed) {
        const k = RAGDOLL.maxSpeed / speed;
        body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
      }
    }
    return ok;
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    for (const b of this.bodies.values()) if (this.world.getRigidBody(b.handle)) b.setEnabled(!paused);
  }

  /** Lowest point of the hips body (m), for the get-up placement. */
  hipsPosition(out: Vector3): Vector3 {
    const t = this.bodies.get('hips')!.translation();
    return out.set(t.x, t.y, t.z);
  }

  destroy(): void {
    for (const j of this.joints) if (this.world.getImpulseJoint(j.handle)) this.world.removeImpulseJoint(j, false);
    for (const b of this.bodies.values()) if (this.world.getRigidBody(b.handle)) this.world.removeRigidBody(b);
    this.joints.length = 0;
    this.bodies.clear();
  }
}
