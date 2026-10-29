import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { BallCollider, ConeCollider, CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier';
import { collisionShape, modelCollisionBox, parseModelRef } from './mapGeometry';
import { coverFor, coverModelMaterial, disposeTextures, makeMaterial, type CoverParams } from './materials';
import { castsShadow, hasCollider, isVisible, type CoverDef, type GameMap, type ModelSolid, type PrimitiveSolid, type Solid } from './mapTypes';
import { disposeModels, ModelErrorBoundary, modelParts, modelRoot, useModel } from './models';

// Unit-sized geometries shared by every map; each instance is scaled to its solid's size.
const UNIT_GEOMETRY: Record<PrimitiveSolid['shape'], BufferGeometry> = {
  box: new BoxGeometry(1, 1, 1),
  cylinder: new CylinderGeometry(1, 1, 1, 20),
  cone: new ConeGeometry(1, 1, 16),
  sphere: new SphereGeometry(1, 20, 14),
};

function unitScale(s: PrimitiveSolid): [number, number, number] {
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

/** Transform of a solid: primitives scale their unit geometry, models scale uniformly. */
function solidMatrix(s: Solid): Matrix4 {
  const scale = s.shape === 'model' ? new Vector3().setScalar(s.scale ?? 1) : new Vector3(...unitScale(s));
  return new Matrix4().compose(
    new Vector3(...s.position),
    new Quaternion().setFromEuler(new Euler(...(s.rotation ?? [0, 0, 0]))),
    scale,
  );
}

/** One draw call for many copies of one geometry + material, each with its own transform. */
function Instances({
  geometry,
  material,
  matrices,
  shadow,
}: {
  geometry: BufferGeometry;
  material: Material;
  matrices: Matrix4[];
  shadow: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current!;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere(); // so frustum culling sees every instance, not just the origin
  }, [matrices]);

  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} castShadow={shadow} receiveShadow />;
}

/** The cover layer for a model, if the theme's cover reaches models (`models: true` or a list naming it or its kit). */
function modelCover(cover: CoverDef | undefined, ref: string): CoverParams | undefined {
  const list = cover?.models;
  const applies = list === true || (Array.isArray(list) && (list.includes(ref) || list.includes(parseModelRef(ref).model)));
  return applies ? coverFor(cover) : undefined;
}

/**
 * Every static copy of one model (or kit piece), instanced per mesh part: a model made of three
 * meshes costs three draw calls however many times it appears.
 */
function ModelInstances({ model, solids, shadow, cover }: { model: string; solids: ModelSolid[]; shadow: boolean; cover?: CoverParams }) {
  const gltf = useModel(model);
  const parts = useMemo(
    () =>
      modelParts(gltf, model).map(({ mesh, matrix }) => {
        if (cover) for (const m of [mesh.material].flat()) coverModelMaterial(m, cover);
        return { mesh, matrices: solids.map((s) => solidMatrix(s).multiply(matrix)) };
      }),
    [gltf, model, solids, cover],
  );

  return (
    <>
      {parts.map(({ mesh, matrices }) => (
        <Instances key={mesh.uuid} geometry={mesh.geometry} material={mesh.material as Material} matrices={matrices} shadow={shadow} />
      ))}
    </>
  );
}

function SolidCollider({ s, local = false }: { s: PrimitiveSolid; local?: boolean }) {
  // Inside a dynamic RigidBody the collider is placed relative to the body; static colliders carry their own transform.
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

function DynamicPrimitive({ s, material }: { s: PrimitiveSolid; material: MeshStandardMaterial }) {
  return (
    <RigidBody type="dynamic" colliders={false} position={s.position} rotation={s.rotation} userData={{ id: s.id, role: s.role }}>
      <SolidCollider s={s} local />
      {isVisible(s) && <mesh geometry={UNIT_GEOMETRY[s.shape]} material={material} scale={unitScale(s)} castShadow receiveShadow />}
    </RigidBody>
  );
}

function DynamicModel({ s, cover }: { s: ModelSolid; cover?: CoverParams }) {
  const gltf = useModel(s.model);
  const scene = useMemo(() => {
    // A kit piece is cloned on its own and moved to the body's origin, keeping its rotation and scale.
    const root = modelRoot(gltf, s.model)!;
    const clone = root.clone();
    if (root !== gltf.scene) clone.position.set(0, 0, 0);
    clone.traverse((o) => {
      if (o instanceof Mesh && cover) for (const m of [o.material].flat()) coverModelMaterial(m, cover);
      if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
    });
    return clone;
  }, [gltf, s.model, cover]);
  // The collider box in the body's own frame: offset from the origin by the box centre, unrotated.
  const box = modelCollisionBox({ ...s, position: [0, 0, 0], rotation: undefined });
  return (
    <RigidBody type="dynamic" colliders={false} position={s.position} rotation={s.rotation} userData={{ id: s.id, role: s.role }}>
      <CuboidCollider args={[box.size[0] / 2, box.size[1] / 2, box.size[2] / 2]} position={box.position} />
      {isVisible(s) && <primitive object={scene} scale={s.scale ?? 1} />}
    </RigidBody>
  );
}

export function MapRenderer({ map }: { map: GameMap }) {
  const cover = map.theme.cover;
  const materials = useMemo(
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, makeMaterial(def, false, coverFor(cover, def.cover))])),
    [map, cover],
  );
  // Dynamic solids get their own copies whose textures move with them (see makeMaterial).
  const localMaterials = useMemo(
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, makeMaterial(def, true, coverFor(cover, def.cover))])),
    [map, cover],
  );
  // One cover setting per model reference, memoised so model instances keep stable props.
  const modelCovers = useMemo(() => {
    const refs = new Set(map.solids.flatMap((s) => (s.shape === 'model' ? [s.model] : [])));
    return new Map([...refs].map((ref) => [ref, modelCover(cover, ref)]));
  }, [map, cover]);

  const { primitiveGroups, modelGroups, staticColliders, dynamic } = useMemo(() => {
    const primitives = new Map<string, PrimitiveSolid[]>();
    const models = new Map<string, ModelSolid[]>();
    for (const s of map.solids) {
      if (s.dynamic || !isVisible(s)) continue;
      if (s.shape === 'model') {
        const key = `${s.model}|${castsShadow(s)}`;
        models.set(key, [...(models.get(key) ?? []), s]);
      } else {
        const key = `${s.shape}|${s.material}|${castsShadow(s)}`;
        primitives.set(key, [...(primitives.get(key) ?? []), s]);
      }
    }
    return {
      primitiveGroups: [...primitives.entries()].map(([key, solids]) => ({ key, solids, matrices: solids.map(solidMatrix) })),
      modelGroups: [...models.entries()],
      staticColliders: map.solids.filter((s) => !s.dynamic && hasCollider(s)).map((s) => ({ id: s.id, shape: collisionShape(s) })),
      dynamic: map.solids.filter((s) => s.dynamic),
    };
  }, [map]);

  // Free GPU programs when the map changes. Disposing is safe even under StrictMode's dev-only
  // remount: three.js re-uploads a disposed material the next time it is drawn.
  useLayoutEffect(
    () => () => {
      [...Object.values(materials), ...Object.values(localMaterials)].forEach((m) => m.dispose());
      disposeTextures();
      disposeModels();
    },
    [materials, localMaterials],
  );

  return (
    <group>
      {primitiveGroups.map(({ key, solids, matrices }) => (
        <Instances
          key={key}
          geometry={UNIT_GEOMETRY[solids[0].shape]}
          material={materials[solids[0].material]}
          matrices={matrices}
          shadow={castsShadow(solids[0])}
        />
      ))}
      {modelGroups.map(([key, solids]) => (
        <ModelErrorBoundary key={key} model={solids[0].model}>
          <ModelInstances model={solids[0].model} solids={solids} shadow={castsShadow(solids[0])} cover={modelCovers.get(solids[0].model)} />
        </ModelErrorBoundary>
      ))}
      {/* Every static collider lives on one fixed body: cheap for the physics engine. */}
      <RigidBody type="fixed" colliders={false} userData={{ role: 'world' }}>
        {staticColliders.map(({ id, shape }) => (
          <SolidCollider key={id} s={shape} />
        ))}
      </RigidBody>
      {dynamic.map((s) =>
        s.shape === 'model' ? (
          <ModelErrorBoundary key={s.id} model={s.model}>
            <DynamicModel s={s} cover={modelCovers.get(s.model)} />
          </ModelErrorBoundary>
        ) : (
          <DynamicPrimitive key={s.id} s={s} material={localMaterials[s.material]} />
        ),
      )}
    </group>
  );
}
