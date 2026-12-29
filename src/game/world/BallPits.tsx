import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { CanvasTexture, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, SRGBColorSpace } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BALL_PIT } from '../../config/constants';
import type { MatchRuntime } from '../match/matchRuntime';
import type { PlayerEye } from '../player/Player';
import { makeMaterial } from './materials';
import { throughTrapdoor } from './ballPit';
import { ballLayout, pitDoors } from './ballPitRuntime';
import { seededRandom } from './mapBuilders';
import type { BallPitDef, GameMap } from './mapTypes';
import { paintSweep } from './paintSweep';
import { ShapeBuilder } from './shapeBuilder';
import { WorldPeople } from './worldPeople';

const COLOURS = ['#f0483e', '#ff9a2e', '#ffd93a', '#4cc35a', '#2f9bea', '#9a5cf0', '#ff6fb1', '#35c9c0'];
/** Loose balls hanging in the space below the surface, drawn only for a camera down among them. */
const DEEP = 420;

/** Beyond this from a pit's middle its balls are drawn with fewer triangles (m). */
const FAR = 17;

/** Round balls that stay cheap: 80 triangles near, 20 far away, smooth normals. */
function ballGeometry(radius: number, far = false) {
  const g = new IcosahedronGeometry(far ? radius * 1.12 : radius, far ? 0 : 1);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g);
  g.dispose();
  m.computeVertexNormals();
  return m;
}

/** A painted bed of balls just under the top layer, so there are no gaps to look through from above. */
function bedTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a2f55';
  g.fillRect(0, 0, 256, 256);
  const r = seededRandom(9);
  for (let i = 0; i < 230; i++) {
    const [x, y, s] = [r() * 256, r() * 256, 15];
    for (const ox of [-256, 0, 256])
      for (const oy of [-256, 0, 256]) {
        if (x + ox < -s || x + ox > 256 + s || y + oy < -s || y + oy > 256 + s) continue;
        const f = g.createRadialGradient(x + ox - 4, y + oy - 5, 1, x + ox, y + oy, s);
        f.addColorStop(0, '#ffffff');
        f.addColorStop(0.25, COLOURS[i % 8]);
        f.addColorStop(1, '#2c2444');
        g.fillStyle = f;
        g.beginPath();
        g.arc(x + ox, y + oy, s, 0, Math.PI * 2);
        g.fill();
      }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** One pit's balls: rest spots, how far each is pushed from its own, and its speed. */
interface Pit {
  def: BallPitDef;
  mesh: InstancedMesh;
  deep: InstancedMesh;
  bed: Mesh;
  lid: Group | null;
  star: Mesh | null;
  rest: Float32Array;
  off: Float32Array;
  vel: Float32Array;
  count: number;
  awake: boolean;
  swing: number;
  /** Whether the lid was on its way open last frame. */
  opened: boolean;
}

/**
 * The map's ball pits (map.ballPits): a layer of balls that bodies push aside and paint splashes, a painted bed under
 * it, loose balls for a camera inside, and the secret lid with its golden ball. All looks, worked out on each device
 * from the people it draws, and asleep when nobody is in there; only the lids are colliders (shut for everyone but a
 * player passing through, see ballPitRuntime.ts). `density` (the quality tier's) spreads the balls out.
 */
export function BallPits({ map, match, eye, density = 1 }: { map: GameMap; match: MatchRuntime | null; eye: PlayerEye; density?: number }) {
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const kit = useMemo(() => {
    const defs = map.ballPits ?? [];
    // Bigger, fewer balls on the lower quality tiers.
    const grow = density < 0.5 ? 1.25 : density < 0.9 ? 1.1 : 1;
    const radius = BALL_PIT.ballRadius * grow;
    const spacing = BALL_PIT.spacing * grow;
    const geometry = ballGeometry(radius);
    const farGeometry = ballGeometry(radius, true);
    const material = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.32 });
    const deepMaterial = material.clone();
    // Never right in the eye: they shrink away close to the camera.
    deepMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          transformed *= smoothstep( 0.45, 1.0, distance( cameraPosition, ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz ) );
        #endif`,
      );
    };
    deepMaterial.customProgramCacheKey = () => 'deep-balls';
    const texture = bedTexture();
    const starGeometry = new SphereGeometry(radius * 1.35, 18, 12);
    const starMaterial = new MeshStandardMaterial({ color: '#ffc928', roughness: 0.2, metalness: 0.35, emissive: '#ffb000', emissiveIntensity: 0.45 });
    const lidGeometry = new ShapeBuilder().box([1, 1, 1], '#ffffff', [0.5, 0, 0]).build();
    const m = new Matrix4();
    const c = new Color();
    const extra: { dispose(): void }[] = [];
    const pits = defs.map((def, k): Pit => {
      const rand = seededRandom(300 + k);
      const spots = ballLayout(def.rect, spacing, radius, rand);
      const n = spots.length;
      const mesh = new InstancedMesh(geometry, material, n);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.receiveShadow = true;
      const rest = new Float32Array(n * 3);
      const y = def.surface - radius * 0.7;
      spots.forEach((s, i) => {
        rest.set([s.x, y + s.y, s.z], i * 3);
        mesh.setMatrixAt(i, m.makeTranslation(s.x, y + s.y, s.z));
        mesh.setColorAt(i, c.set(COLOURS[Math.floor(rand() * COLOURS.length)]));
      });
      mesh.computeBoundingSphere();
      const deep = new InstancedMesh(geometry, deepMaterial, DEEP);
      const [x0, z0, x1, z1] = def.rect;
      for (let i = 0; i < DEEP; i++) {
        deep.setMatrixAt(i, m.makeTranslation(x0 + 0.2 + rand() * (x1 - x0 - 0.4), def.floor + 0.15 + rand() * (def.surface - def.floor - 0.5), z0 + 0.2 + rand() * (z1 - z0 - 0.4)));
        deep.setColorAt(i, c.set(COLOURS[Math.floor(rand() * COLOURS.length)]));
      }
      deep.computeBoundingSphere();
      deep.visible = false;
      const map2 = texture.clone();
      map2.repeat.set((x1 - x0) / 2.6, (z1 - z0) / 2.6);
      const bedMaterial = new MeshStandardMaterial({ map: map2, roughness: 0.6 });
      const bedGeometry = new PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
      const bed = new Mesh(bedGeometry, bedMaterial);
      bed.position.set((x0 + x1) / 2, def.surface - radius * 1.7, (z0 + z1) / 2);
      bed.receiveShadow = true;
      extra.push(map2, bedMaterial, bedGeometry);
      let lid: Group | null = null;
      let star: Mesh | null = null;
      const door = def.trapdoor;
      if (door) {
        const [a0, b0, a1, b1] = door.rect;
        const lidMaterial = makeMaterial(map.materials[door.material], true);
        const slab = new Mesh(lidGeometry, lidMaterial);
        slab.castShadow = true;
        slab.scale.set(a1 - a0 - 0.02, 0.1, b1 - b0 - 0.02);
        lid = new Group();
        lid.add(slab);
        lid.position.set(a0 + 0.01, def.floor - 0.05, (b0 + b1) / 2);
        star = new Mesh(starGeometry, starMaterial);
        star.position.set((a0 + a1) / 2, def.surface + 0.02, (b0 + b1) / 2);
        extra.push(lidMaterial);
      }
      return { def, mesh, deep, bed, lid, star, rest, off: new Float32Array(n * 3), vel: new Float32Array(n * 3), count: n, awake: false, swing: 0, opened: false };
    });
    return { pits, geometry, farGeometry, people: new WorldPeople(), dispose: () => [geometry, farGeometry, material, deepMaterial, texture, starGeometry, starMaterial, lidGeometry, ...extra, ...pits.flatMap((p) => [p.mesh, p.deep])].forEach((x) => x.dispose()) };
  }, [map, density]);
  useEffect(() => () => kit.dispose(), [kit]);

  // The lids: thin fixed colliders. Layout effect, so they go before <Physics> frees the world (see Player.tsx).
  useLayoutEffect(() => {
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
    body.userData = { role: 'world', mover: 'trapdoor' }; // paint bursts on a lid but leaves no splat (it swings)
    pitDoors.handles = (map.ballPits ?? []).map((p) => {
      if (!p.trapdoor) return -1;
      const [x0, z0, x1, z1] = p.trapdoor.rect;
      return world.createCollider(rapier.ColliderDesc.cuboid((x1 - x0) / 2, 0.06, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, p.floor - 0.06, (z0 + z1) / 2), body).handle;
    });
    return () => {
      pitDoors.handles = [];
      if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
    };
  }, [world, rapier, map]);

  // Paint splashing into the balls.
  useEffect(
    () =>
      paintSweep.add((from, dir, length) => {
        for (const p of kit.pits) {
          const y = p.def.surface - 0.05;
          const y1 = from.y + dir.y * length;
          if ((from.y - y) * (y1 - y) > 0 || dir.y === 0) continue;
          const t = (y - from.y) / dir.y;
          const x = from.x + dir.x * t;
          const z = from.z + dir.z * t;
          const [x0, z0, x1, z1] = p.def.rect;
          if (x < x0 || x > x1 || z < z0 || z > z1) continue;
          p.awake = true;
          for (let i = 0; i < p.count; i++) {
            const dx = p.rest[i * 3] - x;
            const dz = p.rest[i * 3 + 2] - z;
            const d = Math.hypot(dx, dz);
            if (d > 0.8) continue;
            const k = 1 - d / 0.8;
            p.vel[i * 3] += (dx / (d + 0.1)) * 2.4 * k;
            p.vel[i * 3 + 1] += 3.6 * k;
            p.vel[i * 3 + 2] += (dz / (d + 0.1)) * 2.4 * k;
          }
        }
      }),
    [kit],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    kit.people.update(match, eye, rawDt);
    kit.pits.forEach((p, k) => {
      const { rect, surface, floor } = p.def;
      const cam = camera.position;
      const inside = cam.x > rect[0] && cam.x < rect[2] && cam.z > rect[1] && cam.z < rect[3];
      p.deep.visible = inside && cam.y > floor - 0.2 && cam.y < surface + 0.1;
      p.mesh.geometry = Math.hypot(cam.x - (rect[0] + rect[2]) / 2, cam.y - surface, cam.z - (rect[1] + rect[3]) / 2) > FAR ? kit.farGeometry : kit.geometry;
      // Who is in there.
      let any = false;
      let through = false;
      for (let n = 0; n < kit.people.count; n++) {
        const q = kit.people.list[n];
        if (throughTrapdoor(p.def, q.x, q.y, q.z)) through = true;
        if (q.y < surface && q.y > floor - 0.6 && q.x > rect[0] - 0.6 && q.x < rect[2] + 0.6 && q.z > rect[1] - 0.6 && q.z < rect[3] + 0.6) any = true;
      }
      if (any) p.awake = true;
      if (p.awake) moveBalls(p, any, dt, kit.people);
      if (p.lid) {
        const own = pitDoors.at === k && pitDoors.open > 0;
        const want = through || own ? 1 : 0;
        if (want && !p.opened) {
          const [x0, z0, x1, z1] = p.def.trapdoor!.rect;
          pitDoors.onOpen?.(own, (x0 + x1) / 2, floor, (z0 + z1) / 2);
        }
        p.opened = want === 1;
        p.swing += (want - p.swing) * Math.min(1, dt * (want ? 14 : 5));
        p.lid.rotation.z = -p.swing * 1.45;
      }
      if (p.star) {
        // It rocks now and then on its own, and trembles as the lid is about to give.
        const t = clock.elapsedTime + k * 3;
        const shake = pitDoors.at === k ? pitDoors.charge : 0;
        const now = Math.max(0, Math.sin(t * 0.7) - 0.75) * 4;
        p.star.position.y = surface + 0.02 + Math.sin(t * 5) * 0.03 * now + Math.sin(t * 38) * 0.05 * shake;
        p.star.rotation.set(Math.sin(t * 5) * 0.3 * now, 0, Math.cos(t * 4.3) * 0.3 * now);
      }
    });
  });

  return (
    <>
      {kit.pits.map((p) => (
        <group key={p.def.id}>
          <primitive object={p.mesh} dispose={null} />
          <primitive object={p.deep} dispose={null} />
          <primitive object={p.bed} dispose={null} />
          {p.lid && <primitive object={p.lid} dispose={null} />}
          {p.star && <primitive object={p.star} dispose={null} />}
        </group>
      ))}
    </>
  );
}

/** One frame of a pit's balls: pushed out round bodies that stand through the surface, humped up over ones crawling under it. */
function moveBalls(p: Pit, any: boolean, dt: number, people: WorldPeople): void {
  const array = p.mesh.instanceMatrix.array as Float32Array;
  const drag = Math.exp(-BALL_PIT.damping * dt);
  let moving = false;
  for (let i = 0; i < p.count; i++) {
    const o = i * 3;
    const rx = p.rest[o];
    const rz = p.rest[o + 2];
    let tx = 0;
    let ty = 0;
    let tz = 0;
    if (any)
      for (let n = 0; n < people.count; n++) {
        const q = people.list[n];
        const dx = rx - q.x;
        const dz = rz - q.z;
        if (Math.abs(dx) > 0.9 || Math.abs(dz) > 0.9 || q.y > p.def.surface || q.y < p.def.floor - 0.6) continue;
        const d = Math.hypot(dx, dz);
        const speed = Math.min(6, Math.hypot(q.vx, q.vz));
        if (!q.crouched && q.y + q.height > p.def.surface + 0.05) {
          const r = 0.42 + BALL_PIT.push * 0.5;
          if (d < r) {
            const k = (r - d) / (d + 0.05);
            tx += dx * k * 0.6;
            tz += dz * k * 0.6;
            ty += 0.07 * (1 - d / r) + speed * 0.012;
          }
        } else if (d < 0.8 && speed > 0.3) ty += 0.05 * (1 - d / 0.8) * Math.min(1, speed / 2);
      }
    for (let a = 0; a < 3; a++) {
      const want = a === 0 ? tx : a === 1 ? ty : tz;
      p.vel[o + a] = (p.vel[o + a] + (want - p.off[o + a]) * BALL_PIT.spring * dt) * drag;
      p.off[o + a] += p.vel[o + a] * dt;
      if (Math.abs(p.vel[o + a]) > 0.02 || Math.abs(p.off[o + a]) > 0.004) moving = true;
      array[i * 16 + 12 + a] = p.rest[o + a] + p.off[o + a];
    }
  }
  p.mesh.instanceMatrix.needsUpdate = true;
  if (!any && !moving) p.awake = false;
}
