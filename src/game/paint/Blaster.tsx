import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CylinderGeometry, Euler, Group, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BLASTER, CAMERA, PAINT } from '../../config/constants';
import type { PaintRuntime } from './paintRuntime';
import { stylize } from './stylize';
import { refillProgress } from './tank';

/** The blaster's depth is squeezed into the nearest 2% of the depth range (see stylize's viewDepth). */
const VIEW_DEPTH = 0.02;

const damp = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);

/**
 * The first-person paint blaster: a chunky toy built from a rounded body (with a grip), a see-through round
 * paint hopper on top showing how much paint is left, and a short barrel with an orange safety tip.
 *
 * Drawn in the main scene, so it gets the same light and screen effects as the world, but its materials squeeze
 * its depth right up to the near plane, so it is always in front of walls (never clips into them) while still
 * sorting correctly against itself. It follows the camera each frame (after the camera has moved) with a little
 * lag when turning, a walking bob, a recoil kick per shot and a tip-down while refilling.
 */
export function Blaster({ runtime }: { runtime: PaintRuntime }) {
  const camera = useThree((s) => s.camera);
  const root = useRef<Group>(null);
  const kick = useRef<Group>(null);
  const paintLevel = useRef<Mesh>(null);

  const parts = useMemo(() => {
    const opts = { viewDepth: VIEW_DEPTH, rimColor: '#ffe0b0', rimStrength: 0.55, rimPower: 2.5 };
    const body = stylize(new MeshStandardMaterial({ color: '#25b5a8', roughness: 0.45, metalness: 0 }), opts);
    const trim = stylize(new MeshStandardMaterial({ color: '#ffcc33', roughness: 0.4 }), opts);
    const tip = stylize(new MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.5, emissive: '#ff5a00', emissiveIntensity: 0.15 }), opts);
    const paint = stylize(new MeshStandardMaterial({ color: PAINT.color, roughness: 0.15, emissive: PAINT.color, emissiveIntensity: 0.12 }), opts);
    const glass = stylize(
      new MeshStandardMaterial({ color: '#dff6ff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false }),
      { ...opts, rimColor: '#ffffff', rimStrength: 0.45, rimPower: 3 },
    );
    return {
      materials: [body, trim, tip, paint, glass],
      body: { geometry: new RoundedBoxGeometry(0.12, 0.13, 0.34, 3, 0.04), material: body },
      grip: { geometry: new RoundedBoxGeometry(0.07, 0.16, 0.08, 2, 0.025), material: body },
      hopper: { geometry: new SphereGeometry(0.075, 24, 16), material: glass },
      paint: { geometry: new SphereGeometry(0.068, 20, 14), material: paint },
      neck: { geometry: new CylinderGeometry(0.03, 0.03, 0.04, 16), material: trim },
      barrel: { geometry: new CylinderGeometry(0.026, 0.03, 0.2, 20), material: trim },
      tip: { geometry: new CylinderGeometry(0.035, 0.035, 0.035, 20), material: tip },
    };
  }, []);

  useLayoutEffect(
    () => () => {
      for (const p of Object.values(parts)) if ('geometry' in p) p.geometry.dispose();
      parts.materials.forEach((m) => m.dispose());
    },
    [parts],
  );

  const state = useRef({ recoil: 0, seenShots: 0, swayX: 0, swayY: 0, yaw: 0, pitch: 0, bobPhase: 0, bobAmp: 0, refill: 0, fill: 1, last: new Vector3(), first: true });
  const tmp = useMemo(() => ({ euler: new Euler(0, 0, 0, 'YXZ'), q: new Quaternion(), v: new Vector3() }), []);

  useFrame((_, rawDt) => {
    const g = root.current;
    const k = kick.current;
    if (!g || !k) return;
    const dt = Math.min(Math.max(rawDt, 1e-4), CAMERA.maxFrameDt);
    const s = state.current;

    // Turning lag: how fast the view turned this frame tilts the blaster the other way a little.
    tmp.euler.setFromQuaternion(camera.quaternion, 'YXZ');
    if (s.first) {
      s.yaw = tmp.euler.y;
      s.pitch = tmp.euler.x;
      s.last.copy(camera.position);
      s.first = false;
    }
    let dyaw = tmp.euler.y - s.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const dpitch = tmp.euler.x - s.pitch;
    s.yaw = tmp.euler.y;
    s.pitch = tmp.euler.x;
    const clampSway = (v: number) => Math.max(-BLASTER.maxSway, Math.min(BLASTER.maxSway, v));
    s.swayX = damp(s.swayX, clampSway((-dyaw / dt) * BLASTER.swayPerTurn), BLASTER.swayRecovery, dt);
    s.swayY = damp(s.swayY, clampSway((-dpitch / dt) * BLASTER.swayPerTurn), BLASTER.swayRecovery, dt);

    // Walking bob from how far the camera moved sideways this frame.
    const moved = Math.hypot(camera.position.x - s.last.x, camera.position.z - s.last.z);
    s.last.copy(camera.position);
    const speed = Math.min(moved / dt, 10);
    s.bobPhase += moved * BLASTER.bobPerMetre;
    s.bobAmp = damp(s.bobAmp, Math.min(speed / 5.5, 1.3), 8, dt);

    // Recoil kick per shot fired since the last frame.
    if (runtime.shotsFired !== s.seenShots) {
      s.recoil = Math.min(1.6, s.recoil + (runtime.shotsFired - s.seenShots));
      s.seenShots = runtime.shotsFired;
    }
    s.recoil = damp(s.recoil, 0, BLASTER.recoilRecovery, dt);

    // Refill: tip down and back up, and the paint level rises in the hopper.
    const refilling = runtime.tank.reloading > 0;
    const progress = refillProgress(runtime.tank, PAINT);
    s.refill = damp(s.refill, refilling ? Math.sin(progress * Math.PI) : 0, 12, dt);
    const fill = refilling ? progress : runtime.tank.shots / PAINT.tankSize;
    s.fill = damp(s.fill, fill, 10, dt);

    // Place at the camera, then offset in camera space.
    const [ox, oy, oz] = BLASTER.offset;
    const bobX = Math.cos(s.bobPhase * 0.5) * BLASTER.bob * s.bobAmp;
    const bobY = -Math.abs(Math.sin(s.bobPhase * 0.5)) * BLASTER.bob * s.bobAmp;
    g.position.copy(camera.position);
    g.quaternion.copy(camera.quaternion);
    tmp.v.set(ox + bobX + s.swayX * 0.3, oy + bobY + s.swayY * 0.3 - s.refill * 0.04, oz).applyQuaternion(camera.quaternion);
    g.position.add(tmp.v);
    tmp.q.setFromEuler(tmp.euler.set(s.swayY + s.refill * -0.5, s.swayX, s.refill * 0.35, 'YXZ'));
    g.quaternion.multiply(tmp.q);
    g.scale.setScalar(BLASTER.scale);
    // Kick: slide back and tip the barrel up, around the grip.
    k.position.set(0, 0, BLASTER.recoilBack * s.recoil);
    k.rotation.set(BLASTER.recoilTip * s.recoil, 0, 0);

    const lvl = paintLevel.current;
    if (lvl) {
      // The paint ball inside the hopper shrinks towards the hopper's bottom as the tank empties.
      const sc = 0.3 + 0.7 * Math.max(0, Math.min(1, s.fill));
      lvl.scale.setScalar(sc);
      lvl.position.y = 0.115 - 0.068 * (1 - sc);
      lvl.visible = s.fill > 0.02;
    }

    g.updateMatrixWorld(true);
    runtime.muzzle.set(...BLASTER.muzzle);
    k.localToWorld(runtime.muzzle);
    runtime.muzzleOffset.subVectors(runtime.muzzle, camera.position);
  });

  const vm = { castShadow: false, receiveShadow: false, frustumCulled: false } as const;
  return (
    <group ref={root}>
      <group ref={kick}>
        <mesh {...parts.body} {...vm} />
        <mesh {...parts.grip} {...vm} position={[0, -0.1, 0.09]} rotation={[-0.3, 0, 0]} />
        <mesh {...parts.neck} {...vm} position={[0, 0.075, 0.03]} />
        <mesh ref={paintLevel} {...parts.paint} {...vm} position={[0, 0.115, 0.03]} />
        <mesh {...parts.hopper} {...vm} position={[0, 0.115, 0.03]} renderOrder={2} />
        <mesh {...parts.barrel} {...vm} position={[0, 0.02, -0.25]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh {...parts.tip} {...vm} position={[0, 0.02, -0.345]} rotation={[Math.PI / 2, 0, 0]} />
      </group>
    </group>
  );
}
