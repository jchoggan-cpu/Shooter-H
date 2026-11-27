import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier';
import {
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { DROPLETS, PAINT, PHYSICS, TARGETS } from '../../config/constants';
import { useGameStore } from '../../state/gameStore';
import type { TargetDef } from '../world/mapTypes';
import { playBalloonPop, playPaintedOut } from './paintAudio';
import type { PaintRuntime, TargetHandle } from './paintRuntime';
import { makeSplatAtlas, SPLAT_VARIANTS, stylize } from './stylize';
import { freshTarget, hitTarget, outProgress, tickTarget, type TargetRules, type TargetState } from './targetState';

export const BALLOON_RULES: TargetRules = { hitsToOut: TARGETS.balloonHits, respawnTime: TARGETS.balloonRespawn };
export const BUDDY_RULES: TargetRules = { hitsToOut: TARGETS.buddyHits, respawnTime: TARGETS.buddyRespawn };

/** Bright party colours; balloons without a colour of their own take them in turn. */
const BALLOON_COLORS = ['#ff4d5e', '#ffb02e', '#ffe14d', '#4dd96b', '#3fb7ff', '#9a6bff', '#ff7ad9'];

const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const ZERO = new Matrix4().makeScale(0, 0, 0);

/** Balloons (instanced: three draws for all of them) and practice buddies, each with its Rapier body. */
export function Targets({ targets, runtime }: { targets: TargetDef[]; runtime: PaintRuntime }) {
  const balloons = useMemo(() => targets.map((def, index) => ({ def, index })).filter((t) => t.def.kind === 'balloon'), [targets]);
  const buddies = useMemo(() => targets.map((def, index) => ({ def, index })).filter((t) => t.def.kind === 'buddy'), [targets]);
  return (
    <>
      {balloons.length > 0 && <Balloons items={balloons} runtime={runtime} />}
      {buddies.map((b) => (
        <Buddy key={b.index} index={b.index} def={b.def} runtime={runtime} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Balloons
// ---------------------------------------------------------------------------------------------

interface BalloonSim {
  def: TargetDef;
  index: number;
  color: string;
  phase: number;
  state: TargetState;
  /** Seconds since it came back (for the grow-in), large when settled. */
  since: number;
  body: RapierRigidBody | null;
  collider: RapierCollider | null;
  pos: Vector3;
}

function Balloons({ items, runtime }: { items: { def: TargetDef; index: number }[]; runtime: PaintRuntime }) {
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const time = useRef(0);
  const sims = useMemo<BalloonSim[]>(
    () =>
      items.map(({ def, index }, k) => ({
        def,
        index,
        color: def.color ?? BALLOON_COLORS[k % BALLOON_COLORS.length],
        phase: k * 1.7,
        state: freshTarget(),
        since: 10,
        body: null,
        collider: null,
        pos: new Vector3(...def.position),
      })),
    [items],
  );

  const meshes = useMemo(() => {
    const n = sims.length;
    const r = TARGETS.balloonRadius;
    const make = (geometry: BufferGeometry, material: MeshStandardMaterial) => {
      const m = new InstancedMesh(geometry, material, n);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.castShadow = true;
      m.frustumCulled = false;
      return m;
    };
    const skin = stylize(new MeshStandardMaterial({ roughness: 0.22, metalness: 0, envMapIntensity: 1.3 }), { rimColor: '#fff1d6', rimStrength: 0.7, rimPower: 2.2 });
    const body = make(new SphereGeometry(r, 28, 18), skin);
    const knot = make(new ConeGeometry(0.05, 0.08, 10), skin);
    const string = make(new CylinderGeometry(0.004, 0.004, 0.9, 4), new MeshStandardMaterial({ color: '#f4f0e8', roughness: 0.8 }));
    string.castShadow = false;
    const c = new Color();
    sims.forEach((s, i) => {
      c.set(s.color);
      body.setColorAt(i, c);
      knot.setColorAt(i, c);
    });
    return { body, knot, string };
  }, [sims]);

  useLayoutEffect(
    () => () => {
      for (const m of Object.values(meshes)) {
        m.geometry.dispose();
        (m.material as MeshStandardMaterial).dispose();
        m.dispose();
      }
    },
    [meshes],
  );

  const bobAt = (s: BalloonSim, t: number) => Math.sin(t * TARGETS.bobSpeed + s.phase) * TARGETS.bobHeight;

  useEffect(() => {
    const registered: number[] = [];
    for (const s of sims) {
      const [x, y, z] = s.def.position;
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
      body.userData = { role: 'target', kind: 'balloon', index: s.index };
      // A sensor: paintballs hit it, but the player walks through instead of bumping a balloon around.
      const collider = world.createCollider(rapier.ColliderDesc.ball(TARGETS.balloonRadius * 1.08).setSensor(true), body);
      s.body = body;
      s.collider = collider;
      const handle: TargetHandle = {
        index: s.index,
        def: s.def,
        state: () => s.state,
        position: () => s.pos,
        hit: (point, normal) => {
          const r = hitTarget(s.state, BALLOON_RULES);
          s.state = r.state;
          if (r.result === 'out') {
            collider.setEnabled(false);
            runtime.balloonsPopped++;
            useGameStore.getState().addBalloonPop();
            // Pop: a ring of balloon-coloured bits and a splash of paint.
            runtime.burst(s.pos, normal, s.color, DROPLETS.perPop, 1.5);
            runtime.burst(point, normal, PAINT.color, 6);
            playBalloonPop(point.distanceTo(camera.position));
          }
          return r.result;
        },
      };
      runtime.targets.set(collider.handle, handle);
      registered.push(collider.handle);
    }
    return () => {
      for (const h of registered) runtime.targets.delete(h);
      for (const s of sims) {
        if (s.body && world.getRigidBody(s.body.handle)) world.removeRigidBody(s.body);
        s.body = s.collider = null;
      }
    };
  }, [world, rapier, sims, runtime, camera]);

  useBeforePhysicsStep(() => {
    const dt = PHYSICS.timeStep;
    time.current += dt;
    for (const s of sims) {
      const t = tickTarget(s.state, dt);
      s.state = t.state;
      if (t.respawned) {
        s.since = 0;
        s.collider?.setEnabled(true);
      }
      s.since += dt;
      const [x, y, z] = s.def.position;
      s.pos.set(x, y + bobAt(s, time.current), z);
      s.body?.setNextKinematicTranslation(s.pos);
    }
  });

  const tmp = useMemo(() => ({ m: new Matrix4(), q: new Quaternion(), p: new Vector3(), s: new Vector3() }), []);
  useFrame(() => {
    const r = TARGETS.balloonRadius;
    const t = time.current;
    sims.forEach((s, i) => {
      if (s.state.status === 'out') {
        meshes.body.setMatrixAt(i, ZERO);
        meshes.knot.setMatrixAt(i, ZERO);
        meshes.string.setMatrixAt(i, ZERO);
        return;
      }
      // Grows back in with a little overshoot.
      const g = s.since < 0.45 ? Math.sin((s.since / 0.45) * Math.PI * 0.75) / Math.sin(Math.PI * 0.75) : 1;
      const grow = Math.max(0.01, Math.min(1.15, g));
      const sway = Math.sin(t * 0.9 + s.phase) * 0.06;
      tmp.q.setFromAxisAngle(Z_AXIS, sway);
      tmp.m.compose(s.pos, tmp.q, tmp.s.set(grow, grow * 1.15, grow));
      meshes.body.setMatrixAt(i, tmp.m);
      tmp.p.set(0, -r * 1.15 * grow - 0.02, 0).applyQuaternion(tmp.q).add(s.pos);
      tmp.m.compose(tmp.p, tmp.q, tmp.s.set(grow, grow, grow));
      meshes.knot.setMatrixAt(i, tmp.m);
      tmp.p.set(0, -r * 1.15 * grow - 0.47, 0).applyQuaternion(tmp.q).add(s.pos);
      tmp.m.compose(tmp.p, tmp.q, tmp.s.set(1, grow, 1));
      meshes.string.setMatrixAt(i, tmp.m);
    });
    for (const m of Object.values(meshes)) m.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <primitive object={meshes.body} />
      <primitive object={meshes.knot} />
      <primitive object={meshes.string} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Practice buddies
// ---------------------------------------------------------------------------------------------

/** Shared buddy geometry and materials (one set for every buddy on the map). */
function useBuddyKit() {
  const kit = useMemo(() => {
    const opts = { rimColor: '#ffe6b8', rimStrength: 0.5, rimPower: 2.5 };
    const mat = (color: string, roughness = 0.55, extra: Partial<MeshStandardMaterial> = {}) =>
      stylize(new MeshStandardMaterial({ color, roughness, ...extra }), opts);
    const atlas = makeSplatAtlas(256);
    // One plane per atlas cell, so each paint blob shows a single splat shape.
    const blobs = Array.from({ length: SPLAT_VARIANTS }, (_, v) => {
      const g = new PlaneGeometry(1, 1);
      const uv = g.getAttribute('uv');
      const ox = (v % 2) * 0.5;
      const oy = Math.floor(v / 2) * 0.5;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + ox, uv.getY(i) * 0.5 + oy);
      return g;
    });
    return {
      geo: {
        base: new CylinderGeometry(0.36, 0.42, 0.1, 24),
        body: new CapsuleGeometry(0.3, 0.55, 8, 20),
        head: new SphereGeometry(0.25, 24, 16),
        ring: new TorusGeometry(0.17, 0.035, 8, 28),
        dot: new CylinderGeometry(0.07, 0.07, 0.03, 20),
        lens: new CylinderGeometry(0.075, 0.075, 0.05, 20),
        strap: new TorusGeometry(0.245, 0.022, 6, 32),
        smile: new TorusGeometry(0.09, 0.016, 6, 16, Math.PI),
        arm: new CapsuleGeometry(0.07, 0.28, 4, 10),
        blobs,
      },
      mat: {
        base: mat('#5a6b8c', 0.7),
        body: mat('#ffcf5a', 0.5),
        head: mat('#fff0d8', 0.5),
        red: mat('#ff4d5e', 0.45),
        white: mat('#ffffff', 0.45),
        lens: mat('#59d0ff', 0.08, { metalness: 0.2, envMapIntensity: 1.5 }),
        strap: mat('#3b3f5c', 0.6),
        smile: mat('#3b2a2a', 0.6),
        paint: new MeshStandardMaterial({
          color: PAINT.color,
          map: atlas,
          roughness: 0.18,
          alphaTest: 0.5,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -4,
        }),
      },
      atlas,
    };
  }, []);
  useLayoutEffect(
    () => () => {
      Object.values(kit.geo).flat().forEach((g) => g.dispose());
      Object.values(kit.mat).forEach((m) => m.dispose());
      kit.atlas.dispose();
    },
    [kit],
  );
  return kit;
}

/** Moves a point near the buddy (in its local space) onto its visible head or body, and gives the surface normal there. */
function buddySurface(local: Vector3, outNormal: Vector3): void {
  const headY = 1.38;
  if (local.y > 1.15) {
    // Head sphere.
    outNormal.set(local.x, local.y - headY, local.z).normalize();
    local.set(0, headY, 0).addScaledVector(outNormal, 0.25);
    return;
  }
  // Body capsule around the vertical axis (round ends treated as the cylinder: close enough for paint).
  outNormal.set(local.x, 0, local.z);
  if (outNormal.lengthSq() < 1e-6) outNormal.set(0, 0, -1);
  outNormal.normalize();
  const y = Math.min(Math.max(local.y, 0.25), 1.1);
  local.set(outNormal.x * 0.3, y, outNormal.z * 0.3);
}

function Buddy({ index, def, runtime }: { index: number; def: TargetDef; runtime: PaintRuntime }) {
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const kit = useBuddyKit();
  const root = useRef<Group>(null);
  const wobble = useRef<Group>(null);
  const blobRefs = useRef<(Mesh | null)[]>([]);
  const sim = useRef({ state: freshTarget(), since: 10, spin: 0, spinSpeed: 0, t: index * 2.3, pos: new Vector3(...def.position), nextBlob: 0 });
  const tmp = useMemo(() => ({ p: new Vector3(), n: new Vector3(), q: new Quaternion(), q2: new Quaternion() }), []);
  const yaw = def.yaw ?? 0;

  useEffect(() => {
    const [x, y, z] = def.position;
    const h = TARGETS.buddyHeight / 2;
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }));
    body.userData = { role: 'target', kind: 'buddy', index };
    const collider = world.createCollider(rapier.ColliderDesc.cuboid(TARGETS.buddyHalfWidth * 0.85, h, TARGETS.buddyHalfWidth * 0.85).setTranslation(0, h, 0), body);
    const s = sim.current;
    const handle: TargetHandle = {
      index,
      def,
      state: () => s.state,
      position: () => s.pos,
      hit: (point) => {
        const r = hitTarget(s.state, BUDDY_RULES);
        if (r.result === 'ignored') return r.result;
        s.state = r.state;
        // A paint blob where it hit, on the buddy's visible surface, carried along when it spins.
        const w = wobble.current;
        const blob = blobRefs.current[s.nextBlob % blobRefs.current.length];
        s.nextBlob++;
        if (w && blob) {
          w.updateWorldMatrix(true, false);
          const local = w.worldToLocal(tmp.p.copy(point));
          buddySurface(local, tmp.n);
          blob.position.copy(local).addScaledVector(tmp.n, 0.008);
          tmp.q.setFromUnitVectors(Z_AXIS, tmp.n);
          tmp.q2.setFromAxisAngle(Z_AXIS, Math.random() * Math.PI * 2);
          blob.quaternion.copy(tmp.q).multiply(tmp.q2);
          blob.scale.setScalar(0.32 + Math.random() * 0.14);
          blob.visible = true;
        }
        if (r.result === 'out') {
          runtime.buddiesPaintedOut++;
          s.spinSpeed = 16;
          runtime.burst(tmp.p.copy(s.pos).setY(s.pos.y + 1.2), Y_AXIS, PAINT.color, DROPLETS.perPop, 1.2);
          playPaintedOut(point.distanceTo(camera.position));
        }
        return r.result;
      },
    };
    runtime.targets.set(collider.handle, handle);
    return () => {
      runtime.targets.delete(collider.handle);
      if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
    };
  }, [world, rapier, def, index, yaw, runtime, camera, tmp]);

  useBeforePhysicsStep(() => {
    const s = sim.current;
    const t = tickTarget(s.state, PHYSICS.timeStep);
    s.state = t.state;
    if (t.respawned) {
      s.since = 0;
      s.nextBlob = 0;
      for (const b of blobRefs.current) if (b) b.visible = false;
    }
    s.since += PHYSICS.timeStep;
  });

  useFrame((_, rawDt) => {
    const w = wobble.current;
    if (!w) return;
    const dt = Math.min(rawDt, 0.1);
    const s = sim.current;
    s.t += dt;
    if (s.state.status === 'out') {
      // Painted out: a dizzy spin that winds down, a big wobble and a squish, then a pop back up.
      const p = outProgress(s.state, BUDDY_RULES);
      s.spinSpeed *= Math.exp(-1.2 * dt);
      s.spin += s.spinSpeed * dt;
      const wob = (1 - p) * 0.45;
      w.rotation.set(Math.sin(s.t * 7) * wob, s.spin, Math.cos(s.t * 6) * wob);
      const squish = 1 - 0.22 * Math.sin(Math.min(1, p * 3) * Math.PI * 0.5) * (1 - p);
      w.scale.set(1 / Math.sqrt(squish), squish, 1 / Math.sqrt(squish));
      return;
    }
    // In play: a gentle idle sway; a springy bounce right after coming back.
    const spinBack = Math.atan2(Math.sin(s.spin), Math.cos(s.spin));
    s.spin = spinBack * Math.exp(-10 * dt);
    const bounce = s.since < 0.6 ? Math.sin((s.since / 0.6) * Math.PI * 2) * (1 - s.since / 0.6) * 0.18 : 0;
    w.rotation.set(Math.sin(s.t * 1.3) * 0.03, s.spin, Math.sin(s.t * 1.1) * 0.04);
    w.scale.set(1 - bounce * 0.5, 1 + bounce, 1 - bounce * 0.5);
  });

  const { geo, mat } = kit;
  const shadow = { castShadow: true, receiveShadow: true } as const;
  return (
    <group ref={root} position={def.position} rotation={[0, yaw, 0]}>
      <mesh geometry={geo.base} material={mat.base} position={[0, 0.05, 0]} {...shadow} />
      <group ref={wobble}>
        <mesh geometry={geo.body} material={mat.body} position={[0, 0.7, 0]} {...shadow} />
        {/* Bullseye on the chest (front is local -z). */}
        <mesh geometry={geo.ring} material={mat.red} position={[0, 0.78, -0.285]} />
        <mesh geometry={geo.dot} material={mat.red} position={[0, 0.78, -0.3]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.head} material={mat.head} position={[0, 1.38, 0]} {...shadow} />
        {/* Goggles: two lenses on a strap. */}
        <mesh geometry={geo.strap} material={mat.strap} position={[0, 1.43, 0]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.lens} material={mat.lens} position={[-0.09, 1.43, -0.225]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.lens} material={mat.lens} position={[0.09, 1.43, -0.225]} rotation={[Math.PI / 2, 0, 0]} />
        {/* Smile: a half torus, open side up. */}
        <mesh geometry={geo.smile} material={mat.smile} position={[0, 1.3, -0.235]} rotation={[0.25, 0, Math.PI]} />
        {/* Arms up in a cheerful wave. */}
        <mesh geometry={geo.arm} material={mat.body} position={[-0.38, 1.0, 0]} rotation={[0, 0, -0.6]} {...shadow} />
        <mesh geometry={geo.arm} material={mat.body} position={[0.38, 1.0, 0]} rotation={[0, 0, 0.6]} {...shadow} />
        {Array.from({ length: TARGETS.buddyHits }, (_, i) => (
          <mesh
            key={i}
            ref={(m) => {
              blobRefs.current[i] = m;
            }}
            geometry={geo.blobs[(index + i) % geo.blobs.length]}
            material={mat.paint}
            visible={false}
            renderOrder={1}
          />
        ))}
      </group>
    </group>
  );
}
