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
import { PAINT_BLOCK_GROUPS, PAINT_PASS_GROUPS } from '../paint/paintGroups';
import { paintSurfaces } from '../paint/paintSurfaces';
import { collisionShape, modelCollisionBox, parseModelRef } from './mapGeometry';
import { KitPieces } from './KitPieces';
import { lampLit } from './lamps';
import { coverFor, coveredCopy, holdTextures, makeMaterial, type CoverParams } from './materials';
import { castsShadow, hasCollider, isVisible, type CoverDef, type GameMap, type ModelSolid, type PrimitiveSolid, type Solid } from './mapTypes';
import { ModelErrorBoundary, modelParts, modelRoot, useModel } from './models';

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
  paintIds,
}: {
  geometry: BufferGeometry;
  material: Material;
  matrices: Matrix4[];
  shadow: boolean;
  /** Instances paint should land on as drawn (no collider keeps splats for them): see paintSurfaces.ts. */
  paintIds?: number[];
}) {
  const ref = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current!;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere(); // so frustum culling sees every instance, not just the origin
  }, [matrices]);

  useLayoutEffect(() => {
    if (!paintIds?.length) return;
    return paintSurfaces.register(ref.current!, paintIds);
  }, [paintIds, matrices]);

  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} castShadow={shadow} receiveShadow />;
}

/** Whether the theme's cover reaches a model (`models: true`, or a list naming it or its kit). */
function modelCover(cover: CoverDef | undefined, ref: string): CoverParams | undefined {
  const list = cover?.models;
  const applies = list === true || (Array.isArray(list) && (list.includes(ref) || list.includes(parseModelRef(ref).model)));
  return applies ? coverFor(cover) : undefined;
}

/** Maps a model's own material to the material to draw it with (a covered copy, or itself). */
type MaterialFor = (m: Material) => Material;
const asIs: MaterialFor = (m) => m;

/** Holds the cached textures of a component's covered copies while it is mounted. */
function useHeldTextures(materials: Material[]) {
  useLayoutEffect(() => holdTextures(materials), [materials]);
}

/**
 * Every static copy of one model (or kit piece), instanced per mesh part: a model made of three
 * meshes costs three draw calls however many times it appears.
 */
function ModelInstances({ model, solids, shadow, materialFor }: { model: string; solids: ModelSolid[]; shadow: boolean; materialFor: MaterialFor }) {
  const gltf = useModel(model);
  const parts = useMemo(
    () =>
      modelParts(gltf, model).map(({ mesh, matrix }) => ({
        mesh,
        material: materialFor(mesh.material as Material),
        matrices: solids.map((s) => solidMatrix(s).multiply(matrix)),
      })),
    [gltf, model, solids, materialFor],
  );
  // Paint lands on the drawn model, not its collision box.
  const paintIds = useMemo(() => solids.map((_, i) => i), [solids]);
  useHeldTextures(useMemo(() => parts.map((p) => p.material), [parts]));

  return (
    <>
      {parts.map(({ mesh, material, matrices }) => (
        <Instances key={mesh.uuid} geometry={mesh.geometry} material={material} matrices={matrices} shadow={shadow} paintIds={paintIds} />
      ))}
    </>
  );
}

/** How a static collider treats paintballs (paintGroups.ts): keeps splats, blocks silently, or lets them through. */
type PaintMode = 'splat' | 'block' | 'pass';
const PAINT_GROUPS: Record<PaintMode, number | undefined> = { splat: undefined, block: PAINT_BLOCK_GROUPS, pass: PAINT_PASS_GROUPS };

/** Boundary walls block paint; colliders whose surface is not drawn exactly (invisible stand-ins, model boxes) let it
 *  through to the drawn meshes; visible primitives keep splats. */
const paintMode = (s: Solid): PaintMode => (s.role === 'boundary' ? 'block' : isVisible(s) && s.shape !== 'model' ? 'splat' : 'pass');

function SolidCollider({ s, local = false, paint = 'splat' }: { s: PrimitiveSolid; local?: boolean; paint?: PaintMode }) {
  // Inside a dynamic RigidBody the collider is placed relative to the body; static colliders carry their own transform.
  const groups = PAINT_GROUPS[paint];
  const props = { ...(local ? {} : { position: s.position, rotation: s.rotation }), ...(groups === undefined ? {} : { collisionGroups: groups }) };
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

function DynamicModel({ s, materialFor }: { s: ModelSolid; materialFor: MaterialFor }) {
  const gltf = useModel(s.model);
  const scene = useMemo(() => {
    // A kit piece is cloned on its own and moved to the body's origin. It keeps its world rotation and
    // scale, including any wrapper node's, exactly as the static path (modelParts) and the registry bounds do.
    const root = modelRoot(gltf, s.model)!;
    const clone = root.clone();
    if (root !== gltf.scene) {
      gltf.scene.updateMatrixWorld(true);
      root.matrixWorld.decompose(new Vector3(), clone.quaternion, clone.scale);
      clone.position.set(0, 0, 0);
    }
    clone.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.material = Array.isArray(o.material) ? o.material.map(materialFor) : materialFor(o.material);
      o.castShadow = o.receiveShadow = true;
    });
    return clone;
  }, [gltf, s.model, materialFor]);
  const materials = useMemo(() => {
    const list: Material[] = [];
    scene.traverse((o) => o instanceof Mesh && list.push(...[o.material].flat()));
    return list;
  }, [scene]);
  useHeldTextures(materials);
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
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, lampLit(makeMaterial(def, false, coverFor(cover, def.cover)), def, map)])),
    [map, cover],
  );
  // Dynamic solids get their own copies whose textures move with them (see makeMaterial).
  const localMaterials = useMemo(
    () => Object.fromEntries(Object.entries(map.materials).map(([k, def]) => [k, makeMaterial(def, true, coverFor(cover, def.cover))])),
    [map, cover],
  );
  // Covered copies of model materials, one per source material, owned (and disposed) by this map.
  const coverCopies = useMemo(() => new Map<Material, Material>(), [map, cover]);
  const materialFors = useMemo(() => {
    const refs = new Set(map.solids.flatMap((s) => (s.shape === 'model' ? [s.model] : [])));
    return new Map(
      [...refs].map((ref): [string, MaterialFor] => {
        const params = modelCover(cover, ref);
        if (!params) return [ref, asIs];
        return [
          ref,
          (m) => {
            if (!coverCopies.has(m)) coverCopies.set(m, coveredCopy(m, params));
            return coverCopies.get(m)!;
          },
        ];
      }),
    );
  }, [map, cover, coverCopies]);

  const { primitiveGroups, modelGroups, staticColliders, dynamic } = useMemo(() => {
    const primitives = new Map<string, PrimitiveSolid[]>();
    const models = new Map<string, ModelSolid[]>();
    for (const s of map.solids) {
      if (s.dynamic || !isVisible(s)) continue;
      if (s.shape === 'model') {
        const key = `${s.model}|${castsShadow(s)}`;
        if (!models.has(key)) models.set(key, []);
        models.get(key)!.push(s);
      } else {
        const key = `${s.shape}|${s.material}|${castsShadow(s)}`;
        if (!primitives.has(key)) primitives.set(key, []);
        primitives.get(key)!.push(s);
      }
    }
    return {
      primitiveGroups: [...primitives.entries()].map(([key, solids]) => ({
        key,
        solids,
        matrices: solids.map(solidMatrix),
        // Decor (no collider) still catches paint where it is drawn: roofs, spruce tiers, road strips.
        paintIds: solids.flatMap((s, i) => (hasCollider(s) ? [] : [i])),
      })),
      modelGroups: [...models.entries()],
      staticColliders: map.solids
        .filter((s) => !s.dynamic && hasCollider(s))
        .map((s) => ({ id: s.id, shape: collisionShape(s), paint: paintMode(s) })),
      dynamic: map.solids.filter((s) => s.dynamic),
    };
  }, [map]);

  // Hold this map's textures while mounted; free GPU programs when the map changes. Textures and models
  // are reference-counted (lifetime.ts), so ones the next map shares are kept. Disposing materials is safe
  // even under StrictMode's dev-only remount: three.js re-uploads a disposed material when next drawn.
  useLayoutEffect(() => {
    const release = holdTextures([...Object.values(materials), ...Object.values(localMaterials)]);
    return () => {
      release();
      [...Object.values(materials), ...Object.values(localMaterials)].forEach((m) => m.dispose());
    };
  }, [materials, localMaterials]);
  useLayoutEffect(
    () => () => {
      // Not cleared: after StrictMode's dev remount the same copies are drawn (and re-uploaded) again.
      for (const [source, copy] of coverCopies) if (copy !== source) copy.dispose();
    },
    [coverCopies],
  );

  return (
    <group>
      {primitiveGroups.map(({ key, solids, matrices, paintIds }) => (
        <Instances
          key={key}
          geometry={UNIT_GEOMETRY[solids[0].shape]}
          material={materials[solids[0].material]}
          matrices={matrices}
          shadow={castsShadow(solids[0])}
          paintIds={paintIds}
        />
      ))}
      {map.kit?.length ? <KitPieces map={map} materials={materials} /> : null}
      {modelGroups.map(([key, solids]) => (
        <ModelErrorBoundary key={key} model={solids[0].model}>
          <ModelInstances model={solids[0].model} solids={solids} shadow={castsShadow(solids[0])} materialFor={materialFors.get(solids[0].model)!} />
        </ModelErrorBoundary>
      ))}
      {/* Every static collider lives on one fixed body: cheap for the physics engine. */}
      <RigidBody type="fixed" colliders={false} userData={{ role: 'world' }}>
        {staticColliders.map(({ id, shape, paint }) => (
          <SolidCollider key={id} s={shape} paint={paint} />
        ))}
      </RigidBody>
      {dynamic.map((s) =>
        s.shape === 'model' ? (
          <ModelErrorBoundary key={s.id} model={s.model}>
            <DynamicModel s={s} materialFor={materialFors.get(s.model)!} />
          </ModelErrorBoundary>
        ) : (
          <DynamicPrimitive key={s.id} s={s} material={localMaterials[s.material]} />
        ),
      )}
    </group>
  );
}
