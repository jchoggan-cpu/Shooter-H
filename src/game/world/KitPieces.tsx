import { useLayoutEffect, useMemo, useRef } from 'react';
import { Color, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type MeshStandardMaterial } from 'three';
import { paintSurfaces } from '../paint/paintSurfaces';
import { kitGeometry } from './kitShapes';
import type { GameMap, KitPieceDef } from './mapTypes';

/**
 * The map's procedural shapes (map.kit, kitShapes.ts), instanced: one draw call per shape, material and shadow
 * setting. Vertex colours and each piece's tint multiply the material's colour. Paint lands on them as drawn.
 */
export function KitPieces({ map, materials }: { map: GameMap; materials: Record<string, MeshStandardMaterial> }) {
  const groups = useMemo(() => {
    const out = new Map<string, KitPieceDef[]>();
    for (const p of map.kit ?? []) {
      const key = `${p.kind}|${p.material}|${p.castShadow !== false}|${p.paint !== false}`;
      const list = out.get(key);
      if (list) list.push(p);
      else out.set(key, [p]);
    }
    return [...out.entries()];
  }, [map]);
  // The same material with vertex colours on (its own copy: solids share the plain one).
  const coloured = useMemo(() => {
    const out: Record<string, MeshStandardMaterial> = {};
    for (const p of map.kit ?? []) {
      if (out[p.material]) continue;
      const source = materials[p.material];
      const m = source.clone();
      m.onBeforeCompile = source.onBeforeCompile;
      const key = source.customProgramCacheKey();
      m.customProgramCacheKey = () => `${key}-kit`;
      m.vertexColors = true;
      out[p.material] = m;
    }
    return out;
  }, [map, materials]);
  useLayoutEffect(() => () => Object.values(coloured).forEach((m) => m.dispose()), [coloured]);
  return (
    <>
      {groups.map(([key, pieces]) => (
        <KitGroup key={key} pieces={pieces} material={coloured[pieces[0].material]} />
      ))}
    </>
  );
}

function KitGroup({ pieces, material }: { pieces: KitPieceDef[]; material: MeshStandardMaterial }) {
  const ref = useRef<InstancedMesh>(null);
  const geometry = kitGeometry(pieces[0].kind);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const c = new Color();
    const s = new Vector3();
    pieces.forEach((p, i) => {
      if (Array.isArray(p.scale)) s.set(...p.scale);
      else s.setScalar(p.scale ?? 1);
      mesh.setMatrixAt(i, m.compose(new Vector3(...p.position), q.setFromEuler(e.set(0, p.yaw ?? 0, 0)), s));
      mesh.setColorAt(i, c.set(p.tint ?? '#ffffff'));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (pieces[0].paint === false) return;
    return paintSurfaces.register(mesh, pieces.map((_, i) => i));
  }, [pieces, geometry]);
  // The geometry is shared and kept (kitShapes.ts), so it is not disposed with the mesh.
  return <instancedMesh ref={ref} args={[geometry, material, pieces.length]} castShadow={pieces[0].castShadow !== false} receiveShadow dispose={null} />;
}
