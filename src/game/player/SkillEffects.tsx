import { useEffect, useMemo, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, RingGeometry, TorusGeometry, DoubleSide } from 'three';
import type { BouncePad } from '../characters/skills';

/** What the skills show in the world (written by the Player's physics step, drawn here). */
export interface SkillFx {
  /** Seconds since the latest Ground Stomp, where it was and how far it reaches. */
  stompT: number;
  stompX: number;
  stompY: number;
  stompZ: number;
  stompRadius: number;
  /** The bounce pad lying in the world (null when there is none), and its squash after a bounce (1 → 0). */
  pad: BouncePad | null;
  padSquash: number;
}

export const STOMP_TIME = 0.55;

/** Ground Stomp's ring (lying flat, unit radius: scale it to the reach). */
export function makeStompRing() {
  const ringMat = new MeshStandardMaterial({ color: '#eaf6ff', emissive: '#bfe6ff', emissiveIntensity: 0.6, transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide });
  const ring = new Mesh(new RingGeometry(0.82, 1, 48, 1), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  ring.renderOrder = 2;
  return { ring, ringMat, dispose: () => (ring.geometry.dispose(), ringMat.dispose()) };
}

/** Bloop's bounce pad: a drum on a coil (its top and coil squash on a bounce). */
export function makeBouncePad() {
  const pad = new Group();
  const drumMat = new MeshStandardMaterial({ color: '#ffd84d', roughness: 0.35 });
  const topMat = new MeshStandardMaterial({ color: '#ff5fa2', roughness: 0.3 });
  const coilMat = new MeshStandardMaterial({ color: '#9aa7c7', roughness: 0.3, metalness: 0.6 });
  const base = new Mesh(new CylinderGeometry(0.85, 0.9, 0.08, 28), drumMat);
  base.position.y = 0.04;
  const coil = new Mesh(new TorusGeometry(0.55, 0.05, 8, 24), coilMat);
  coil.rotation.x = Math.PI / 2;
  coil.position.y = 0.12;
  const top = new Mesh(new CylinderGeometry(0.8, 0.8, 0.1, 28), topMat);
  top.position.y = 0.22;
  for (const m of [base, coil, top]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  pad.add(base, coil, top);
  pad.visible = false;
  const dispose = () => {
    for (const m of [base, coil, top]) {
      m.geometry.dispose();
      (m.material as MeshStandardMaterial).dispose();
    }
  };
  return { pad, top, coil, dispose };
}

/**
 * Ground Stomp's snowy shockwave ring (spreading to the stomp's reach and fading) and Bloop's springy bounce pad
 * (a squashy drum on a coil that squishes when someone bounces).
 */
export function SkillEffects({ fx, running }: { fx: RefObject<SkillFx>; running: () => boolean }) {
  const parts = useMemo(() => {
    const r = makeStompRing();
    const p = makeBouncePad();
    return { ring: r.ring, ringMat: r.ringMat, pad: p.pad, top: p.top, coil: p.coil, dispose: () => (r.dispose(), p.dispose()) };
  }, []);
  useEffect(() => () => parts.dispose(), [parts]);

  useFrame((_, rawDt) => {
    const f = fx.current;
    const dt = running() ? Math.min(rawDt, 0.1) : 0;
    f.stompT += dt;
    const k = f.stompT / STOMP_TIME;
    parts.ring.visible = k < 1;
    if (k < 1) {
      const r = 0.6 + (f.stompRadius - 0.6) * (1 - (1 - k) * (1 - k));
      parts.ring.position.set(f.stompX, f.stompY + 0.06, f.stompZ);
      parts.ring.scale.setScalar(r);
      parts.ringMat.opacity = 0.8 * (1 - k);
    }
    const p = f.pad;
    parts.pad.visible = !!p;
    if (p) {
      parts.pad.position.set(p.x, p.y, p.z);
      f.padSquash = Math.max(0, f.padSquash - dt * 4);
      const sq = Math.sin(f.padSquash * Math.PI) * 0.5;
      parts.top.position.y = 0.22 - sq * 0.12;
      parts.coil.scale.set(1, 1, 1 - sq);
      // Fades away (shrinks) in its last half second.
      parts.pad.scale.setScalar(Math.min(1, p.life * 2));
    }
  });

  return (
    <>
      <primitive object={parts.ring} />
      <primitive object={parts.pad} />
    </>
  );
}
