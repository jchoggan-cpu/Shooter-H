import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  ShaderChunk,
  Vector3,
} from 'three';
import { effectTime } from './effects/glsl';
import { grassCellReach, grassSwayReach, grassTufts, tuftData, type GrassTuft } from './grassMath';
import type { GameMap, GrassFieldDef } from './mapTypes';
import { chunkInstances } from './scatterMath';
import { SWAY_VERTEX } from './Scatter';

/** One tuft's geometry for a field, with its base-to-tip colour baked into the vertex colours. */
function tuftGeometry(def: GrassFieldDef) {
  const data = tuftData();
  const base = new Color(def.baseColor ?? '#2c4219');
  const tip = new Color(def.tipColor ?? '#9cb35a');
  const colors = new Float32Array(data.heights.length * 3);
  const c = new Color();
  data.heights.forEach((t, i) => c.copy(base).lerp(tip, Math.pow(t, 0.8)).toArray(colors, i * 3));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(data.positions, 3));
  g.setAttribute('normal', new BufferAttribute(data.normals, 3));
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setIndex(new BufferAttribute(data.indices, 1));
  return g;
}

/**
 * Grass material: vertex-coloured, double-sided, swaying and shrinking with distance like scatter
 * (SWAY_VERTEX). Back faces keep the upward-bent normal instead of flipping it, so a blade seen from
 * behind is lit like its front and the carpet never turns black where blades face away.
 */
function grassMaterial(strength: number, far: number) {
  const m = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { swayTime: effectTime, swayStrength: { value: strength }, swayFar: { value: far } });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float swayTime;\nuniform float swayStrength;\nuniform float swayFar;\nvoid main() {')
      .replace('#include <project_vertex>', SWAY_VERTEX);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
    );
  };
  m.customProgramCacheKey = () => 'grass';
  return m;
}

const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();

function GrassCell({ tufts, geometry, material, sway }: { tufts: GrassTuft[]; geometry: BufferGeometry; material: MeshStandardMaterial; sway: number }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    const m = new Matrix4();
    const c = new Color();
    tufts.forEach((t, i) => {
      m.compose(_p.set(...t.position), _q.setFromEuler(_e.set(0, t.yaw, 0)), _s.set(t.width, t.height, t.width));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setScalar(t.shade));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius += sway;
  }, [tufts, sway]);
  return <instancedMesh ref={ref} args={[geometry, material, tufts.length]} receiveShadow />;
}

function GrassField({ map, def, density }: { map: GameMap; def: GrassFieldDef; density: number }) {
  const far = def.maxDistance ?? 30;
  const sway = grassSwayReach(def);
  const { cells, geometry, material } = useMemo(() => {
    const cellSize = def.cellSize ?? 20;
    const reach = grassCellReach(def, cellSize);
    const cells = chunkInstances(grassTufts(map, def, density), cellSize).map((c) => ({ key: `${c.ix},${c.iz}`, centre: c.centre, reach, tufts: c.items }));
    return { cells, geometry: tuftGeometry(def), material: grassMaterial(def.sway ?? 1.5, far) };
  }, [map, def, density, far]);

  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  // Distance culling: whole cells beyond the draw distance stop drawing (the shader shrinks their edge away).
  const groups = useRef<(Group | null)[]>([]);
  useFrame(({ camera }) => {
    cells.forEach((cell, i) => {
      const g = groups.current[i];
      if (g) g.visible = Math.hypot(cell.centre[0] - camera.position.x, cell.centre[1] - camera.position.z) - cell.reach < far;
    });
  });

  return (
    <>
      {cells.map((cell, i) => (
        <group key={cell.key} ref={(g) => void (groups.current[i] = g)}>
          <GrassCell tufts={cell.tufts} geometry={geometry} material={material} sway={sway} />
        </group>
      ))}
    </>
  );
}

/** Procedural grass carpets (map.grass, see grassMath.ts): one instanced mesh per cell and field. `density` is the quality tier's decor share. */
export function Grass({ map, density = 1 }: { map: GameMap; density?: number }) {
  return (
    <>
      {(map.grass ?? []).map((def, i) => (
        <GrassField key={i} map={map} def={def} density={density} />
      ))}
    </>
  );
}
