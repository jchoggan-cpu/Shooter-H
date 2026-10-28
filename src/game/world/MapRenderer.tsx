import { Component, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useLoader } from '@react-three/fiber';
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
  type Texture,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BallCollider, ConeCollider, CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier';
import { collisionShape, modelCollisionBox } from './mapGeometry';
import { disposeTextures, makeMaterial } from './materials';
import { castsShadow, hasCollider, isVisible, type GameMap, type ModelSolid, type PrimitiveSolid, type Solid } from './mapTypes';
import { modelUrl } from './textures';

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

/** glTFs loaded for the current map, so they can be freed from the GPU when the map unloads. */
const loadedModels = new Map<string, GLTF>();

function useModel(id: string): GLTF {
  const url = modelUrl(id);
  const gltf = useLoader(GLTFLoader, url);
  loadedModels.set(url, gltf);
  return gltf;
}

function disposeModels() {
  for (const [url, gltf] of loadedModels) {
    gltf.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat() as MeshStandardMaterial[]) {
        for (const value of Object.values(m)) if ((value as Texture)?.isTexture) (value as Texture).dispose();
        m.dispose();
      }
    });
    useLoader.clear(GLTFLoader, url);
  }
  loadedModels.clear();
}

/** A model that fails to load (missing or corrupt file) is skipped and logged instead of crashing the scene. */
class ModelErrorBoundary extends Component<{ model: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(`Could not load model "${this.props.model}"`, error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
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

/**
 * Every static copy of one model, instanced per mesh part: a model made of three meshes costs
 * three draw calls however many times it appears.
 */
function ModelInstances({ model, solids, shadow }: { model: string; solids: ModelSolid[]; shadow: boolean }) {
  const gltf = useModel(model);
  const parts = useMemo(() => {
    gltf.scene.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    gltf.scene.traverse((o) => o instanceof Mesh && meshes.push(o));
    return meshes.map((mesh) => ({
      mesh,
      matrices: solids.map((s) => solidMatrix(s).multiply(mesh.matrixWorld)),
    }));
  }, [gltf, solids]);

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

function DynamicModel({ s }: { s: ModelSolid }) {
  const gltf = useModel(s.model);
  const scene = useMemo(() => {
    const clone = gltf.scene.clone();
    clone.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
    });
    return clone;
  }, [gltf]);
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
  const materials = useMemo(
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, makeMaterial(def)])),
    [map],
  );
  // Dynamic solids get their own copies whose textures move with them (see makeMaterial).
  const localMaterials = useMemo(
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, makeMaterial(def, true)])),
    [map],
  );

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
          <ModelInstances model={solids[0].model} solids={solids} shadow={castsShadow(solids[0])} />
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
            <DynamicModel s={s} />
          </ModelErrorBoundary>
        ) : (
          <DynamicPrimitive key={s.id} s={s} material={localMaterials[s.material]} />
        ),
      )}
    </group>
  );
}
