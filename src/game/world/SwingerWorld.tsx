import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Bone, Box3, Euler, Matrix4, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3 } from 'three';
import type { MatchRuntime } from '../match/matchRuntime';
import type { PlayerEye } from '../player/Player';
import type { GameMap, SwingerDef } from './mapTypes';
import { SWINGERS } from '../../config/constants';
import { paintSweep } from './paintSweep';
import { swingersGeometry } from './swingerShapes';
import { pushSwinger, restSwinger, segmentToSphere, stepSwinger, SWINGER_KINDS, swingerHitPoint, type SwingerState } from './swingers';
import { exposeParkTestHooks } from '../player/testHooks';
import { WorldPeople } from './worldPeople';

const STEP = 1 / 60;

/** Moments worth a sound (a bell rung, a creaking swing): SOUND may set `listener`. */
export const swingerEvents: { listener: ((kind: SwingerDef['kind'], x: number, y: number, z: number, strength: number) => void) | null } = { listener: null };

/**
 * The playground things that move (map.swingers): one draw call per half of the map (swingersGeometry), nudged by paint (paintSweep.ts) and by people
 * running into them, settled by swingers.ts. Looks only, on each device; what sleeps costs no work.
 */
export function Swingers({ map, match, eye, onPaint, shadows = true }: { map: GameMap; match: MatchRuntime | null; eye: PlayerEye; onPaint?: (x: number, y: number, z: number, color: string) => void; shadows?: boolean }) {
  const kit = useMemo(() => {
    const defs = map.swingers ?? [];
    const material = new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.55, metalness: 0.05 });
    // One skinned mesh per half of the map (so the half behind the camera is culled): each thing is a "bone".
    const halves = [defs.map((_, i) => i).filter((i) => defs[i].position[2] >= 0), defs.map((_, i) => i).filter((i) => defs[i].position[2] < 0)].filter((ids) => ids.length);
    const boneOf: Bone[] = [];
    const meshes = halves.map((ids) => {
      const mesh = new SkinnedMesh(swingersGeometry(ids.map((i) => defs[i])), material);
      const bones = ids.map((i) => {
        const bone = (boneOf[i] = new Bone());
        bone.matrixAutoUpdate = false;
        return bone;
      });
      // Bones placed straight in the world (no parents), with nothing to undo at rest.
      mesh.bind(new Skeleton(bones, bones.map(() => new Matrix4())), new Matrix4());
      mesh.receiveShadow = true;
      const box = new Box3();
      for (const i of ids) box.expandByPoint(new Vector3(...defs[i].position));
      mesh.boundingSphere = box.getBoundingSphere(new Sphere());
      mesh.boundingSphere.radius += 3.5; // room for what hangs and swings
      return mesh;
    });
    return { defs, states: defs.map((d, i): SwingerState => restSwinger(d, i)), boneOf, meshes, material, people: new WorldPeople(), calm: new Float32Array(defs.length), late: 0 };
  }, [map]);
  const tmp = useMemo(() => ({ m: new Matrix4(), q: new Quaternion(), qy: new Quaternion(), e: new Euler(), p: new Vector3(), s: new Vector3(), at: { x: 0, y: 0, z: 0 }, up: new Vector3(0, 1, 0) }), []);

  const place = (i: number) => {
    const d = kit.defs[i];
    const s = kit.states[i];
    switch (SWINGER_KINDS[d.kind].motion) {
      case 'spinY':
        tmp.e.set(0, s.a, 0);
        break;
      case 'spinZ':
      case 'tilt':
        tmp.e.set(0, 0, s.a);
        break;
      default:
        tmp.e.set(s.a, 0, s.b);
    }
    tmp.q.setFromAxisAngle(tmp.up, d.yaw ?? 0).multiply(tmp.qy.setFromEuler(tmp.e));
    const k = d.scale ?? 1;
    // A longer or shorter hang stretches the ropes only a little (lengths stay near the shape's own).
    tmp.s.set(k, d.length ? d.length / SWINGER_KINDS[d.kind].length : k, k);
    kit.boneOf[i].matrixWorld.copy(tmp.m.compose(tmp.p.set(...d.position), tmp.q, tmp.s));
  };

  useLayoutEffect(() => {
    kit.defs.forEach((_, i) => place(i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit]);
  // Shadows on the high tier only: they draw every moving thing a second time.
  useLayoutEffect(() => {
    for (const m of kit.meshes) m.castShadow = shadows;
  }, [kit, shadows]);
  useEffect(
    () => () => {
      kit.material.dispose();
      for (const m of kit.meshes) {
        m.geometry.dispose();
        m.skeleton.dispose();
      }
    },
    [kit],
  );

  useEffect(
    () =>
      paintSweep.add((from, dir, length, color) => {
        for (let i = 0; i < kit.defs.length; i++) {
          const d = kit.defs[i];
          const p = d.position;
          // Far away: most of them, most of the time.
          const fx = from.x - p[0];
          const fz = from.z - p[2];
          const near = 4 + length;
          if (fx * fx + fz * fz > near * near) continue;
          swingerHitPoint(d, kit.states[i], tmp.at);
          const t = segmentToSphere(from.x, from.y, from.z, dir.x, dir.y, dir.z, length + 0.1, tmp.at.x, tmp.at.y, tmp.at.z, SWINGER_KINDS[d.kind].hitRadius * (d.scale ?? 1));
          if (t <= 0) continue; // missed, or already counted when it flew in
          const x = from.x + dir.x * t;
          const y = from.y + dir.y * t;
          const z = from.z + dir.z * t;
          pushSwinger(d, kit.states[i], x, y, z, dir.x, dir.y, dir.z, SWINGERS.paint, false);
          swingerEvents.listener?.(d.kind, x, y, z, 1);
          onPaint?.(x, y, z, color);
        }
      }),
    [kit, tmp, onPaint],
  );

  useFrame((_, rawDt) => {
    if (match && !match.running) return;
    const dt = Math.min(rawDt, 0.1);
    const { defs, states, people, calm } = kit;
    people.update(match, eye, rawDt);
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const s = states[i];
      const k = SWINGER_KINDS[d.kind];
      calm[i] = Math.max(0, calm[i] - dt);
      for (let n = 0; n < people.count; n++) {
        const q = people.list[n];
        const dx = q.x - d.position[0];
        const dz = q.z - d.position[2];
        if (dx * dx + dz * dz > 9) continue;
        const speed = Math.hypot(q.vx, q.vz);
        if (speed < 0.7) continue;
        swingerHitPoint(d, s, tmp.at);
        // The nearest point of an upright body to the part that swings.
        const y = Math.max(q.y, Math.min(q.y + q.height, tmp.at.y));
        const reach = k.hitRadius * (d.scale ?? 1) + 0.3;
        if (Math.hypot(q.x - tmp.at.x, y - tmp.at.y, q.z - tmp.at.z) > reach) continue;
        if (k.motion === 'tilt') {
          const c = Math.cos(d.yaw ?? 0);
          const w = Math.sin(d.yaw ?? 0);
          if (Math.abs(dx * w + dz * c) > 0.75 || calm[i] > 0) continue;
          calm[i] = 0.6;
        }
        const was = s.va;
        pushSwinger(d, s, q.x, y, q.z, q.vx / speed, 0, q.vz / speed, speed * SWINGERS.bump, true);
        if (Math.abs(s.va - was) > 0.8) swingerEvents.listener?.(d.kind, tmp.at.x, tmp.at.y, tmp.at.z, Math.min(1, speed / 8));
      }
    }
    kit.late = Math.min(kit.late + dt, 0.1);
    let steps = 0;
    while (kit.late >= STEP) {
      kit.late -= STEP;
      steps++;
    }
    if (!steps) return;
    for (let i = 0; i < defs.length; i++) {
      if (!states[i].awake) continue;
      for (let k = 0; k < steps; k++) stepSwinger(defs[i], states[i], STEP);
      place(i);
    }
  });

  // Dev-only `window.__park` (testHooks.ts): how every moving thing is.
  useEffect(() => {
    if (__SPLAT_TESTHOOKS__) return exposeParkTestHooks({ swingers: () => kit.defs.map((d, i) => ({ id: d.id, kind: d.kind, position: d.position, ...kit.states[i] })) });
  }, [kit]);

  return (
    <>
      {kit.meshes.map((m) => (
        <primitive key={m.uuid} object={m} dispose={null} />
      ))}
    </>
  );
}
