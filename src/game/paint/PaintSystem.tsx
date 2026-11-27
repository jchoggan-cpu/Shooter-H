import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider } from '@react-three/rapier';
import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type BufferGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { DROPLETS, PAINT, PHYSICS, PLAYER, SPLATS } from '../../config/constants';
import { useFireInput } from '../../hooks/useFireInput';
import { useGameStore } from '../../state/gameStore';
import type { GameMap } from '../world/mapTypes';
import type { PlayerEye } from '../player/Player';
import { exposePaintTestHooks } from '../player/testHooks';
import { ProjectilePool, spreadDirection, type SegmentHit, type Vec3Like } from './ballistics';
import { Blaster } from './Blaster';
import { playFire, playRefill, playSplat } from './paintAudio';
import { keepsPaint, PAINT_RAY_GROUPS } from './paintGroups';
import { paintSurfaces } from './paintSurfaces';
import { PaintRuntime } from './paintRuntime';
import { RingSlots } from './ringBuffer';
import { makeSplatAtlas, SPLAT_VARIANTS, stylize } from './stylize';
import { stepTank } from './tank';
import { Targets } from './Targets';

const ZERO = new Matrix4().makeScale(0, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);

/** Splat material: the canvas atlas as colour, alpha shape and bump; glossy; never fights the wall for depth. */
function makeSplatMaterial() {
  const map = makeSplatAtlas();
  const m = new MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: 1.5,
    roughness: 0.18,
    metalness: 0,
    envMapIntensity: 1.2,
    alphaTest: 0.5,
    // Drawn over the surface without writing depth, pulled forward by polygonOffset as well as lifted along the
    // normal: no flicker against the wall, and overlapping splats simply draw in order instead of fighting.
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aVariant;\nvoid main() {')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vec2 atlasOffset = vec2(mod(aVariant, 2.0), floor(aVariant / 2.0)) * 0.5;
        vMapUv = vMapUv * 0.5 + atlasOffset;
        vBumpMapUv = vBumpMapUv * 0.5 + atlasOffset;`,
      );
  };
  m.customProgramCacheKey = () => 'paint-splat';
  return m;
}

/**
 * Splat Squad's paint: the blaster, paintballs in flight, splats left on surfaces, droplet bursts and the map's
 * targets. Lives inside <Physics> because paintballs ray-cast the Rapier world every physics step.
 *
 * Per physics step (60 Hz): the tank decides whether a shot fires (tank.ts), new paintballs launch from the eye
 * along the crosshair with a little spread, and every ball in flight moves along its arc (ballistics.ts), casting
 * a ray along the segment it travelled so it can never pass through a thin wall. A hit on a target goes to that
 * target; a hit on a paintable surface leaves a splat (ring buffer of SPLATS.max instances, oldest recycled).
 * Per frame: balls are drawn blended between their last two step positions, starting at the blaster's muzzle
 * and gliding onto their true path; droplets fly and fade.
 */
export function PaintSystem({ map, eye }: { map: GameMap; eye: PlayerEye }) {
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const input = useFireInput();
  const runtime = useMemo(() => new PaintRuntime(), []);
  const reloadSeen = useRef(0);
  const sinceStep = useRef(0);

  const paintColor = useMemo(() => new Color(PAINT.color), []);
  const pool = useMemo(() => new ProjectilePool(PAINT.maxInFlight), []);
  /** Per ball: world offset from its true (eye) position to the muzzle at launch, faded out over muzzleBlend. */
  const muzzleOffset = useMemo(() => new Float32Array(PAINT.maxInFlight * 3), []);
  const ring = useMemo(() => new RingSlots(SPLATS.max), []);

  const ballMesh = useMemo(() => {
    const mat = stylize(new MeshStandardMaterial({ color: PAINT.color, roughness: 0.25, emissive: PAINT.color, emissiveIntensity: 0.25 }), {
      rimStrength: 0.4,
    });
    const mesh = new InstancedMesh(new SphereGeometry(PAINT.ballRadius, 12, 8), mat, PAINT.maxInFlight);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < PAINT.maxInFlight; i++) mesh.setMatrixAt(i, ZERO);
    return mesh;
  }, []);

  const splatMesh = useMemo(() => {
    const geometry = new PlaneGeometry(1, 1);
    geometry.setAttribute('aVariant', new InstancedBufferAttribute(new Float32Array(SPLATS.max), 1));
    const mesh = new InstancedMesh(geometry, makeSplatMaterial(), SPLATS.max);
    mesh.count = 0;
    mesh.frustumCulled = false; // one draw for all splats; its bounds would change with every splat
    mesh.receiveShadow = true;
    mesh.renderOrder = 1; // after the opaque world it sits on
    for (let i = 0; i < SPLATS.max; i++) mesh.setColorAt(i, paintColor);
    return mesh;
  }, [paintColor]);

  // Decals: splats fitted to drawn model and decor meshes (trees, rocks, roofs), where a flat quad would sink into
  // bumps or hang off curves. Each is a small geometry cut from the mesh (three's DecalGeometry), kept in a ring.
  const decals = useMemo(() => {
    const atlas = (splatMesh.material as MeshStandardMaterial).map;
    const material = new MeshStandardMaterial({
      color: PAINT.color,
      map: atlas,
      bumpMap: atlas,
      bumpScale: 1.5,
      roughness: 0.18,
      envMapIntensity: 1.2,
      alphaTest: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    });
    const group = new Group();
    return { material, group, meshes: [] as Mesh[], ring: new RingSlots(SPLATS.maxDecals) };
  }, [splatMesh]);

  // Droplets: a fixed pool of tiny spheres flung out of each splat or pop.
  const drops = useMemo(() => {
    const n = DROPLETS.pool;
    const mesh = new InstancedMesh(
      new IcosahedronGeometry(1, 1),
      stylize(new MeshStandardMaterial({ roughness: 0.3 }), { rimStrength: 0.35 }),
      n,
    );
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      mesh.setMatrixAt(i, ZERO);
      mesh.setColorAt(i, paintColor);
    }
    return { mesh, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), life: new Float32Array(n), size: new Float32Array(n), cursor: 0, live: 0 };
  }, [paintColor]);

  useLayoutEffect(
    () => () => {
      for (const m of decals.meshes) m.geometry.dispose();
      decals.material.dispose();
      for (const m of [ballMesh, splatMesh, drops.mesh]) {
        m.geometry.dispose();
        const mat = m.material as MeshStandardMaterial;
        mat.map?.dispose();
        mat.dispose();
        m.dispose();
      }
    },
    [ballMesh, splatMesh, drops, decals],
  );

  // Scratch objects for the hot loop.
  const tmp = useMemo(
    () => ({
      m: new Matrix4(),
      m2: new Matrix4(),
      q: new Quaternion(),
      q2: new Quaternion(),
      p: new Vector3(),
      n: new Vector3(),
      hp: new Vector3(),
      hn: new Vector3(),
      s: new Vector3(),
      fwd: new Vector3(),
      dir: { x: 0, y: 0, z: 0 } as Vec3Like,
      vel: { x: 0, y: 0, z: 0 } as Vec3Like,
      c: new Color(),
      hit: { distance: 0, normal: { x: 0, y: 0, z: 0 } } as SegmentHit,
      /** What the latest hit test hit: a collider, or a drawn surface (collider null, `surface` true). */
      collider: null as RapierCollider | null,
      surface: false,
      surfaceGeometry: null as BufferGeometry | null,
      surfaceMatrix: new Matrix4(),
      probe: new Mesh(),
      euler: new Euler(),
      up: new Vector3(),
      look: new Vector3(),
      origin: new Vector3(),
    }),
    [],
  );

  // Droplet bursts.
  useEffect(() => {
    runtime.burst = (point, normal, color, count, speed = 1) => {
      const d = drops;
      tmp.c.set(color);
      for (let k = 0; k < count; k++) {
        const i = d.cursor;
        d.cursor = (d.cursor + 1) % DROPLETS.pool;
        if (d.life[i] <= 0) d.live++;
        // A random direction in the hemisphere around the normal, biased outwards.
        let x = Math.random() * 2 - 1;
        let y = Math.random() * 2 - 1;
        let z = Math.random() * 2 - 1;
        const l = Math.hypot(x, y, z) || 1;
        x = x / l + normal.x * 1.2;
        y = y / l + normal.y * 1.2 + 0.4;
        z = z / l + normal.z * 1.2;
        const l2 = Math.hypot(x, y, z) || 1;
        const v = (DROPLETS.minSpeed + Math.random() * (DROPLETS.maxSpeed - DROPLETS.minSpeed)) * speed;
        d.pos[i * 3] = point.x + normal.x * 0.03;
        d.pos[i * 3 + 1] = point.y + normal.y * 0.03;
        d.pos[i * 3 + 2] = point.z + normal.z * 0.03;
        d.vel[i * 3] = (x / l2) * v;
        d.vel[i * 3 + 1] = (y / l2) * v;
        d.vel[i * 3 + 2] = (z / l2) * v;
        d.life[i] = DROPLETS.life * (0.6 + Math.random() * 0.4);
        d.size[i] = DROPLETS.radius * (0.5 + Math.random());
        d.mesh.setColorAt(i, tmp.c);
      }
      if (d.mesh.instanceColor) d.mesh.instanceColor.needsUpdate = true;
    };
    return () => {
      runtime.burst = () => {};
    };
  }, [runtime, drops, tmp]);

  /** Leaves a splat at `point` on a surface facing `normal`. */
  const placeSplat = (point: Vector3, normal: Vector3) => {
    const slot = ring.next();
    runtime.splatsPlaced++;
    const size = SPLATS.minSize + Math.random() * (SPLATS.maxSize - SPLATS.minSize);
    tmp.q.setFromUnitVectors(Z_AXIS, normal);
    tmp.q2.setFromAxisAngle(Z_AXIS, Math.random() * Math.PI * 2);
    tmp.q.multiply(tmp.q2);
    tmp.p.copy(point).addScaledVector(normal, SPLATS.surfaceOffset);
    tmp.s.set(size * (0.85 + Math.random() * 0.3), size * (0.85 + Math.random() * 0.3), 1);
    tmp.m.compose(tmp.p, tmp.q, tmp.s);
    splatMesh.setMatrixAt(slot, tmp.m);
    tmp.c.copy(paintColor).offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
    splatMesh.setColorAt(slot, tmp.c);
    const variant = splatMesh.geometry.getAttribute('aVariant') as InstancedBufferAttribute;
    variant.setX(slot, Math.floor(Math.random() * SPLAT_VARIANTS));
    // Upload only this splat's slot (three clears the ranges after each upload).
    variant.addUpdateRange(slot, 1);
    variant.needsUpdate = true;
    splatMesh.instanceMatrix.addUpdateRange(slot * 16, 16);
    splatMesh.instanceMatrix.needsUpdate = true;
    if (splatMesh.instanceColor) {
      splatMesh.instanceColor.addUpdateRange(slot * 3, 3);
      splatMesh.instanceColor.needsUpdate = true;
    }
    splatMesh.count = ring.used;
  };

  /** Fits a splat to a drawn mesh (geometry with world `matrix`) at `point`; falls back to a flat splat. */
  const placeDecal = (point: Vector3, normal: Vector3, geometry: BufferGeometry, matrix: Matrix4) => {
    const size = SPLATS.minSize + Math.random() * (SPLATS.maxSize - SPLATS.minSize);
    tmp.probe.geometry = geometry;
    tmp.probe.matrixWorld.copy(matrix);
    // Projector looking down the normal (its +z along the normal), turned randomly about it.
    tmp.up.set(0, 1, 0);
    if (Math.abs(normal.y) > 0.99) tmp.up.set(1, 0, 0);
    tmp.m.lookAt(tmp.look.copy(point).add(normal), point, tmp.up);
    tmp.m.multiply(tmp.m2.makeRotationZ(Math.random() * Math.PI * 2));
    tmp.euler.setFromRotationMatrix(tmp.m);
    const geo = new DecalGeometry(tmp.probe, point, tmp.euler, tmp.s.set(size, size, size * SPLATS.decalDepth));
    if (!geo.getAttribute('position')?.count) {
      geo.dispose();
      placeSplat(point, normal);
      return;
    }
    // Map the decal's 0..1 UVs onto one shape of the 2 × 2 splat atlas.
    const variant = Math.floor(Math.random() * SPLAT_VARIANTS);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + (variant % 2) * 0.5, uv.getY(i) * 0.5 + Math.floor(variant / 2) * 0.5);
    const slot = decals.ring.next();
    runtime.splatsPlaced++;
    let mesh = decals.meshes[slot];
    if (mesh) mesh.geometry.dispose();
    else {
      mesh = decals.meshes[slot] = new Mesh(geo, decals.material);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      decals.group.add(mesh);
    }
    mesh.geometry = geo;
  };

  // Hit test for the segment a ball travelled: a Rapier ray that only sees colliders that stop paint (visible
  // primitives, targets, loose props, boundary walls; never the player's own capsule, model boxes or invisible
  // stand-ins), then the drawn model and decor meshes up to that distance (paintSurfaces.ts). One Ray, reused.
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const notPlayer = useMemo(() => (c: RapierCollider) => (c.parent()?.userData as { role?: string } | undefined)?.role !== 'player', []);
  const hitTest = (from: Vec3Like, dir: Vec3Like, length: number): SegmentHit | null => {
    ray.origin.x = from.x;
    ray.origin.y = from.y;
    ray.origin.z = from.z;
    ray.dir.x = dir.x;
    ray.dir.y = dir.y;
    ray.dir.z = dir.z;
    const hit = world.castRayAndGetNormal(ray, length, true, undefined, PAINT_RAY_GROUPS, undefined, undefined, notPlayer);
    const surface = paintSurfaces.raycast(from, dir, hit ? hit.timeOfImpact : length);
    if (surface) {
      tmp.collider = null;
      tmp.surface = true;
      tmp.surfaceGeometry = surface.geometry;
      tmp.surfaceMatrix.copy(surface.matrix);
      tmp.hit.distance = surface.distance;
      tmp.hit.normal.x = surface.normal.x;
      tmp.hit.normal.y = surface.normal.y;
      tmp.hit.normal.z = surface.normal.z;
      return tmp.hit;
    }
    if (!hit) return null;
    tmp.collider = hit.collider;
    tmp.surface = false;
    tmp.hit.distance = hit.timeOfImpact;
    const n = hit.normal;
    // A ray starting inside a shape reports no usable normal: face the paint back along the ball's path.
    if (hit.timeOfImpact === 0 || n.x * n.x + n.y * n.y + n.z * n.z < 0.5) {
      tmp.hit.normal.x = -dir.x;
      tmp.hit.normal.y = -dir.y;
      tmp.hit.normal.z = -dir.z;
    } else {
      tmp.hit.normal.x = n.x;
      tmp.hit.normal.y = n.y;
      tmp.hit.normal.z = n.z;
    }
    return tmp.hit;
  };

  const onHit = (_i: number, point: Vec3Like, normal: Vec3Like) => {
    // Own scratch vectors: placeSplat and the targets use tmp.p / tmp.n themselves.
    const p = tmp.hp.set(point.x, point.y, point.z);
    const n = tmp.hn.set(normal.x, normal.y, normal.z).normalize();
    const collider = tmp.collider;
    const distance = p.distanceTo(camera.position);
    const target = collider ? runtime.targets.get(collider.handle) : undefined;
    runtime.lastHit.point.copy(p);
    runtime.lastHit.kind = tmp.surface ? 'surface' : target ? 'target' : collider?.parent()?.isDynamic() ? 'loose' : keepsPaint(collider?.collisionGroups() ?? 0) ? 'collider' : 'boundary';
    if (target) {
      const result = target.hit(p, n);
      if (result !== 'ignored') {
        runtime.targetHits++;
        useGameStore.getState().addHit();
      }
      if (target.def.kind === 'buddy') {
        runtime.burst(p, n, PAINT.color, DROPLETS.perSplat);
        playSplat(distance);
      }
      return;
    }
    if (tmp.surface) {
      // A drawn model or decor surface: a decal fitted to its real shape.
      if (tmp.surfaceGeometry) placeDecal(p, n, tmp.surfaceGeometry, tmp.surfaceMatrix);
      else placeSplat(p, n);
    } else if (collider) {
      const groups = collider.collisionGroups();
      const dynamic = collider.parent()?.isDynamic() ?? false;
      // Boundary walls stop paint without a trace: there is nothing drawn there to splat.
      if (!keepsPaint(groups) && !dynamic) return;
      // Loose props get droplets but no splat (it would not move with them).
      if (!dynamic) placeSplat(p, n);
    }
    runtime.burst(p, n, PAINT.color, DROPLETS.perSplat);
    playSplat(distance);
  };

  useBeforePhysicsStep(() => {
    const dt = PHYSICS.timeStep;
    const inp = input.current;
    const reloadPressed = inp.reloadPresses !== reloadSeen.current;
    reloadSeen.current = inp.reloadPresses;
    const before = runtime.tank;
    const r = stepTank(before, { triggerHeld: inp.triggerHeld, reloadPressed, pulses: inp.pulses }, dt, PAINT);
    runtime.tank = r.state;
    inp.pulses -= r.pulsesUsed;
    if (r.refilled) playRefill();
    // Launch from the player's eye in the simulation (falls back to the camera until the player has stepped).
    const origin = eye.ready ? eye.position : tmp.origin.copy(camera.position);
    for (let k = 0; k < r.fired; k++) {
      tmp.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      spreadDirection(tmp.fwd, PAINT.spread, Math.random(), Math.random(), tmp.dir);
      tmp.vel.x = tmp.dir.x * PAINT.muzzleSpeed;
      tmp.vel.y = tmp.dir.y * PAINT.muzzleSpeed;
      tmp.vel.z = tmp.dir.z * PAINT.muzzleSpeed;
      const slot = pool.spawn(origin, tmp.vel);
      // Drawn starting at the blaster's muzzle: the muzzle's offset from the camera, measured in the same frame.
      muzzleOffset[slot * 3] = runtime.muzzleOffset.x;
      muzzleOffset[slot * 3 + 1] = runtime.muzzleOffset.y;
      muzzleOffset[slot * 3 + 2] = runtime.muzzleOffset.z;
      runtime.shotsFired++;
      playFire();
    }
    const refilling = r.state.reloading > 0;
    if (r.state.shots !== before.shots || refilling !== before.reloading > 0) useGameStore.getState().setTank(r.state.shots, refilling);

    if (pool.count > 0) pool.step(dt, PAINT.gravity, hitTest, onHit, PAINT.maxFlightTime, PLAYER.killY);
  });

  useFrame((_, rawDt) => {
    // Same blend as the Player's camera (see Player.tsx): how far we are into the next physics step.
    sinceStep.current = (sinceStep.current + Math.min(Math.max(rawDt, 0), 0.5)) % PHYSICS.timeStep;
    const alpha = sinceStep.current / PHYSICS.timeStep;
    const dt = Math.min(rawDt, 0.1);

    if (pool.count > 0 || ballMesh.userData.wasLive) {
      for (let i = 0; i < pool.capacity; i++) {
        if (!pool.alive[i]) {
          ballMesh.setMatrixAt(i, ZERO);
          continue;
        }
        const o = i * 3;
        const age = pool.age[i] + alpha * PHYSICS.timeStep;
        const blend = Math.max(0, 1 - age / PAINT.muzzleBlend);
        tmp.p.set(
          pool.prev[o] + (pool.pos[o] - pool.prev[o]) * alpha + muzzleOffset[o] * blend,
          pool.prev[o + 1] + (pool.pos[o + 1] - pool.prev[o + 1]) * alpha + muzzleOffset[o + 1] * blend,
          pool.prev[o + 2] + (pool.pos[o + 2] - pool.prev[o + 2]) * alpha + muzzleOffset[o + 2] * blend,
        );
        tmp.m.makeTranslation(tmp.p.x, tmp.p.y, tmp.p.z);
        ballMesh.setMatrixAt(i, tmp.m);
      }
      ballMesh.instanceMatrix.needsUpdate = true;
      ballMesh.userData.wasLive = pool.count > 0;
    }

    const d = drops;
    if (d.live > 0) {
      d.live = 0;
      for (let i = 0; i < DROPLETS.pool; i++) {
        if (d.life[i] <= 0) continue;
        d.life[i] -= dt;
        if (d.life[i] <= 0) {
          d.mesh.setMatrixAt(i, ZERO);
          continue;
        }
        d.live++;
        const o = i * 3;
        d.vel[o + 1] -= PAINT.gravity * dt;
        d.pos[o] += d.vel[o] * dt;
        d.pos[o + 1] += d.vel[o + 1] * dt;
        d.pos[o + 2] += d.vel[o + 2] * dt;
        const s = d.size[i] * Math.min(1, d.life[i] / (DROPLETS.life * 0.5));
        tmp.m.makeScale(s, s, s).setPosition(d.pos[o], d.pos[o + 1], d.pos[o + 2]);
        d.mesh.setMatrixAt(i, tmp.m);
      }
      d.mesh.instanceMatrix.needsUpdate = true;
    }
  });

  // The HUD shows this map's tank and balloons; push them on mount so the store can never disagree with the game.
  useEffect(() => {
    useGameStore.getState().syncPaintHud(runtime.tank.shots, runtime.tank.reloading > 0, runtime.balloonsPopped);
  }, [runtime]);

  useEffect(() => {
    // The DEV check is static, so production builds drop the hooks module's paint part too.
    if (import.meta.env.DEV)
      return exposePaintTestHooks({
        runtime,
        input,
        splatsVisible: () => splatMesh.count + decals.ring.used,
        inFlight: () => pool.count,
      });
  }, [runtime, input, splatMesh, pool]);

  return (
    <>
      <primitive object={ballMesh} />
      <primitive object={splatMesh} />
      <primitive object={decals.group} />
      <primitive object={drops.mesh} />
      <Blaster runtime={runtime} />
      {map.targets?.length ? <Targets targets={map.targets} runtime={runtime} /> : null}
    </>
  );
}
