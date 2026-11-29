import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  Quaternion,
  RGBADepthPacking,
  Vector3,
  type BufferGeometry,
  type Material,
  type Mesh,
} from 'three';
import { effectTime } from './effects/glsl';
import { scatterVariants } from './mapGeometry';
import type { GameMap, ScatterDef } from './mapTypes';
import { ModelErrorBoundary, modelParts, useModels } from './models';
import { cellReach, chunkInstances, scatterInstances, swayReach, type ScatterInstance } from './scatterMath';

/**
 * Vertex code for scatter instances: each instance's base is its instance translation. Beyond
 * `swayFar` metres it shrinks to nothing toward that base (so far grass fades out instead of popping),
 * and it bends with a gusting wind in proportion to height above the base, so roots stay put.
 */
// The bend below peaks at 1.2 × strength × 0.1 × h / (1 + 0.3 h); swayReach (scatterMath.ts) and grassSwayReach (grassMath.ts) mirror it.
export const SWAY_VERTEX = `
  vec4 mvPosition = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
    vec3 swayBase = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
  #else
    vec3 swayBase = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  #endif
  mvPosition = modelMatrix * mvPosition;
  float swayKeep = 1.0 - smoothstep( swayFar * 0.75, swayFar, distance( swayBase.xz, cameraPosition.xz ) );
  mvPosition.xyz = swayBase + ( mvPosition.xyz - swayBase ) * swayKeep;
  float swayH = max( mvPosition.y - swayBase.y, 0.0 );
  float swayPhase = swayTime * 1.6 + dot( swayBase.xz, vec2( 0.31, 0.23 ) );
  float swayGust = sin( swayPhase ) * 0.55 + sin( swayPhase * 2.37 + 1.3 ) * 0.25 + sin( swayTime * 0.45 + swayBase.x * 0.04 ) * 0.4;
  mvPosition.xz += vec2( 0.8, 0.6 ) * swayGust * swayStrength * 0.1 * swayH / ( 1.0 + 0.3 * swayH );
  mvPosition = viewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;
`;

function applySway(material: Material, strength: number, far: number) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { swayTime: effectTime, swayStrength: { value: strength }, swayFar: { value: far } });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float swayTime;\nuniform float swayStrength;\nuniform float swayFar;\nvoid main() {')
      .replace('#include <project_vertex>', SWAY_VERTEX);
  };
  // Strength and distance are uniforms, so every scatter material shares one program per base shader.
  material.customProgramCacheKey = () => 'scatter-sway';
}

/**
 * The scatter copy of a model material: swaying, and for foliage (alpha-blended or masked) an
 * alpha-tested, double-sided cutout. Cutouts write depth and need no sorting, which blended leaves
 * would (BLEND foliage from Poly Haven is treated the same way).
 */
function scatterMaterial(source: Material, strength: number, far: number) {
  const m = source.clone();
  if (m.transparent || m.alphaTest > 0) {
    m.transparent = false;
    m.depthWrite = true;
    m.alphaTest = m.alphaTest > 0 ? m.alphaTest : 0.5;
    m.side = DoubleSide;
  }
  applySway(m, strength, far);
  return m;
}

/**
 * Shadow-pass material that sways the same way as the colour pass. three.js copies `map`, `alphaMap`,
 * `alphaTest` and `side` from the colour material onto a custom depth material every shadow render
 * (WebGLShadowMap.getDepthMaterial), so the leaves are cut out by the cutout copy's own settings.
 */
function scatterDepthMaterial(strength: number, far: number) {
  const d = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  applySway(d, strength, far);
  return d;
}

interface Batch {
  key: string;
  geometry: BufferGeometry;
  material: Material;
  depth?: Material;
  matrices: Matrix4[];
  colors: Color[];
}

function InstanceBatch({ batch, shadow, sway }: { batch: Batch; shadow: boolean; sway: number }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    batch.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    batch.colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // The cell's own bounds, so frustum culling skips cells off screen; grown by the sway, which moves
    // vertices in the shader beyond where the instance matrices put them.
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius += sway;
  }, [batch, sway]);
  return (
    <instancedMesh
      ref={ref}
      args={[batch.geometry, batch.material, batch.matrices.length]}
      customDepthMaterial={batch.depth}
      castShadow={shadow}
      receiveShadow
    />
  );
}

function ScatterEntry({ map, def, density }: { map: GameMap; def: ScatterDef; density: number }) {
  const variants = useMemo(() => scatterVariants(def.model), [def.model]);
  const gltfs = useModels(variants);
  const shadow = def.castShadow ?? false;
  const far = def.maxDistance ?? 1e6;
  const sway = swayReach(def);

  const { cells, materials } = useMemo(() => {
    const strength = def.sway ?? 1;
    const materials = new Map<Material, { material: Material; depth?: Material }>();
    const materialFor = (src: Material) => {
      let entry = materials.get(src);
      if (!entry) {
        entry = { material: scatterMaterial(src, strength, far), depth: shadow ? scatterDepthMaterial(strength, far) : undefined };
        materials.set(src, entry);
      }
      return entry;
    };
    const parts = variants.map((ref, i) => modelParts(gltfs[i], ref));
    const tint = new Color(def.tint ?? '#ffffff');
    const cellSize = def.cellSize ?? 16;
    const reach = cellReach(def, cellSize);
    const cells = chunkInstances(scatterInstances(map, def, density), cellSize).map((cell) => {
      const batches = new Map<string, Batch>();
      const key = `${cell.ix},${cell.iz}`;
      for (const inst of cell.items) addInstance(inst, parts[inst.variant], `${key}|${inst.variant}`, batches, materialFor, tint);
      return { key, centre: cell.centre, reach, batches: [...batches.values()] };
    });
    return { cells, materials };
  }, [map, def, density, variants, gltfs, shadow, far]);

  useEffect(
    () => () => {
      for (const { material, depth } of materials.values()) {
        material.dispose();
        depth?.dispose();
      }
    },
    [materials],
  );

  // Distance culling: whole cells beyond the draw distance stop drawing (the shader fades their edge).
  const groups = useRef<(Group | null)[]>([]);
  useFrame(({ camera }) => {
    if (far >= 1e6) return;
    cells.forEach((cell, i) => {
      const g = groups.current[i];
      if (g) g.visible = Math.hypot(cell.centre[0] - camera.position.x, cell.centre[1] - camera.position.z) - cell.reach < far;
    });
  });

  return (
    <>
      {cells.map((cell, i) => (
        <group key={cell.key} ref={(g) => void (groups.current[i] = g)}>
          {cell.batches.map((b) => (
            <InstanceBatch key={b.key} batch={b} shadow={shadow} sway={sway} />
          ))}
        </group>
      ))}
    </>
  );
}

const _q = new Quaternion();
const _e = new Euler();

/** Adds one placed instance to the batches of its cell: one batch per mesh part of its variant. */
function addInstance(
  inst: ScatterInstance,
  parts: { mesh: Mesh; matrix: Matrix4 }[],
  prefix: string,
  batches: Map<string, Batch>,
  materialFor: (m: Material) => { material: Material; depth?: Material },
  tint: Color,
) {
  const root = new Matrix4().compose(new Vector3(...inst.position), _q.setFromEuler(_e.set(0, inst.yaw, 0)), new Vector3().setScalar(inst.scale));
  const colour = tint.clone().multiplyScalar(inst.shade);
  parts.forEach(({ mesh, matrix }, p) => {
    const key = `${prefix}|${p}`;
    let b = batches.get(key);
    if (!b) {
      const { material, depth } = materialFor(mesh.material as Material);
      batches.set(key, (b = { key, geometry: mesh.geometry, material, depth, matrices: [], colors: [] }));
    }
    b.matrices.push(root.clone().multiply(matrix));
    b.colors.push(colour);
  });
}

/**
 * Foliage and clutter without colliders (map.scatter): each entry is seeded-scattered over its areas
 * (see scatterMath.ts), then drawn instanced per spatial cell, model variant and mesh part, so cells off
 * screen or beyond the draw distance cost nothing. `density` is the quality tier's decor share.
 */
export function Scatter({ map, density = 1 }: { map: GameMap; density?: number }) {
  return (
    <>
      {(map.scatter ?? []).map((def, i) => (
        <ModelErrorBoundary key={i} model={[def.model].flat().join(', ')}>
          <Suspense fallback={null}>
            <ScatterEntry map={map} def={def} density={density} />
          </Suspense>
        </ModelErrorBoundary>
      ))}
    </>
  );
}
