import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { BallCollider, ConeCollider, CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier';
import { castsShadow, hasCollider, type GameMap, type MaterialDef, type Solid } from './mapTypes';

// Unit-sized geometries shared by every map; each instance is scaled to its solid's size.
const UNIT_GEOMETRY: Record<Solid['shape'], BufferGeometry> = {
  box: new BoxGeometry(1, 1, 1),
  cylinder: new CylinderGeometry(1, 1, 1, 20),
  cone: new ConeGeometry(1, 1, 16),
  sphere: new SphereGeometry(1, 20, 14),
};

function unitScale(s: Solid): [number, number, number] {
  switch (s.shape) {
    case 'box':
      return s.size;
    case 'cylinder':
    case 'cone':
      return [s.radius, s.height, s.radius];
    case 'sphere':
      return [s.radius, s.radius, s.radius];
  }
}

function makeMaterial(def: MaterialDef) {
  const transparent = (def.opacity ?? 1) < 1;
  return new MeshStandardMaterial({
    color: def.color,
    roughness: def.roughness ?? 0.85,
    metalness: def.metalness ?? 0,
    emissive: def.emissive ?? '#000000',
    emissiveIntensity: def.emissiveIntensity ?? 1,
    transparent,
    opacity: def.opacity ?? 1,
    depthWrite: !transparent,
  });
}

/** One draw call for every static solid sharing a shape, material and shadow setting. */
function InstancedGroup({
  solids,
  material,
  shadow,
}: {
  solids: Solid[];
  material: MeshStandardMaterial;
  shadow: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current!;
    const m = new Matrix4();
    const q = new Quaternion();
    solids.forEach((s, i) => {
      q.setFromEuler(new Euler(...(s.rotation ?? [0, 0, 0])));
      m.compose(new Vector3(...s.position), q, new Vector3(...unitScale(s)));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere(); // so frustum culling sees every instance, not just the origin
  }, [solids]);

  return (
    <instancedMesh
      ref={ref}
      args={[UNIT_GEOMETRY[solids[0].shape], material, solids.length]}
      castShadow={shadow}
      receiveShadow
    />
  );
}

function SolidCollider({ s, local = false }: { s: Solid; local?: boolean }) {
  // Inside a dynamic RigidBody the collider sits at the body's origin; static colliders carry their own transform.
  const props = local ? {} : { position: s.position, rotation: s.rotation };
  switch (s.shape) {
    case 'box':
      return <CuboidCollider args={[s.size[0] / 2, s.size[1] / 2, s.size[2] / 2]} {...props} />;
    case 'cylinder':
      return <CylinderCollider args={[s.height / 2, s.radius]} {...props} />;
    case 'cone':
      return <ConeCollider args={[s.height / 2, s.radius]} {...props} />;
    case 'sphere':
      return <BallCollider args={[s.radius]} {...props} />;
  }
}

function DynamicSolid({ s, material }: { s: Solid; material: MeshStandardMaterial }) {
  return (
    <RigidBody type="dynamic" colliders={false} position={s.position} rotation={s.rotation} userData={{ id: s.id, role: s.role }}>
      <SolidCollider s={s} local />
      <mesh geometry={UNIT_GEOMETRY[s.shape]} material={material} scale={unitScale(s)} castShadow receiveShadow />
    </RigidBody>
  );
}

export function MapRenderer({ map }: { map: GameMap }) {
  const materials = useMemo(
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, makeMaterial(def)])),
    [map],
  );

  const { groups, staticColliders, dynamic } = useMemo(() => {
    const byKey = new Map<string, Solid[]>();
    for (const s of map.solids) {
      if (s.dynamic || s.role === 'boundary') continue;
      const key = `${s.shape}|${s.material}|${castsShadow(s)}`;
      byKey.set(key, [...(byKey.get(key) ?? []), s]);
    }
    return {
      groups: [...byKey.entries()],
      staticColliders: map.solids.filter((s) => !s.dynamic && hasCollider(s)),
      dynamic: map.solids.filter((s) => s.dynamic),
    };
  }, [map]);

  // Free GPU programs when the map changes. Disposing is safe even under StrictMode's dev-only
  // remount: three.js re-uploads a disposed material the next time it is drawn.
  useLayoutEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

  return (
    <group>
      {groups.map(([key, solids]) => (
        <InstancedGroup key={key} solids={solids} material={materials[solids[0].material]} shadow={castsShadow(solids[0])} />
      ))}
      {/* Every static collider lives on one fixed body: cheap for the physics engine. */}
      <RigidBody type="fixed" colliders={false} userData={{ role: 'world' }}>
        {staticColliders.map((s) => (
          <SolidCollider key={s.id} s={s} />
        ))}
      </RigidBody>
      {dynamic.map((s) => (
        <DynamicSolid key={s.id} s={s} material={materials[s.material]} />
      ))}
    </group>
  );
}
