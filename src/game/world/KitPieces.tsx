import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, Color, Euler, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry, type Material, type MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintSurfaces } from '../paint/paintSurfaces';
import { kitGeometry } from './kitShapes';
import type { GameMap, KitPieceDef } from './mapTypes';
import { tierSettings } from '../../input/quality';
import { useGameStore } from '../../state/gameStore';

/** Shapes repeated at least this often stay instanced; rarer ones are baked together per material, to save draw calls. */
const INSTANCE_FROM = 40;
/** On the low tier only the big shapes cast shadows. */
const BIG = /^(hull|sail|nest|stump|gable|treeShadow)/;
/** Below the ground (map.underground) things are drawn only for a camera lower than this (m): nothing shows them above. */
export const UNDER_EYE = 0.6;

const matrixOf = (() => {
  const q = new Quaternion();
  const e = new Euler();
  const s = new Vector3();
  const p = new Vector3();
  return (d: KitPieceDef, m: Matrix4) => {
    if (Array.isArray(d.scale)) s.set(...d.scale);
    else s.setScalar(d.scale ?? 1);
    return m.compose(p.set(...d.position), q.setFromEuler(e.set(0, d.yaw ?? 0, 0)), s);
  };
})();

/** Several pieces of any kinds as one geometry in world space, tints worked into the vertex colours. */
function bake(pieces: KitPieceDef[]): BufferGeometry {
  const m = new Matrix4();
  const c = new Color();
  const parts = pieces.map((p) => {
    const g = kitGeometry(p.kind).clone().applyMatrix4(matrixOf(p, m));
    if (p.tint) {
      c.set(p.tint);
      const col = g.getAttribute('color') as BufferAttribute;
      for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
    }
    return g;
  });
  const out = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  out.computeBoundingSphere();
  return out;
}

interface Batch {
  key: string;
  material: string;
  shadow: boolean;
  /** Same shape many times (drawn instanced), or null: `baked`. */
  kind: string | null;
  pieces: KitPieceDef[];
  under: boolean;
  shadowOnly: boolean;
}

/** For stand-ins that only cast shadows: drawn without colour or depth, so nothing of them shows. */
const shadowOnly = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** Which pieces are drawn together. */
export function kitBatches(map: GameMap, low = false): Batch[] {
  const count = new Map<string, number>();
  const own = (p: KitPieceDef) => `${p.kind}|${p.material}`;
  for (const p of map.kit ?? []) count.set(own(p), (count.get(own(p)) ?? 0) + 1);
  const below = map.underground?.below ?? -Infinity;
  const out = new Map<string, Batch>();
  for (const piece of map.kit ?? []) {
    if (low && piece.low === 'none') continue;
    const p = low && piece.low ? { ...piece, kind: piece.low } : piece;
    // (Roof fittings hang from just above `below`.)
    const under = p.position[1] <= below + 0.7;
    const kind = count.get(own(p))! >= INSTANCE_FROM && !under ? p.kind : null;
    const shadow = p.castShadow !== false && (!low || BIG.test(p.kind));
    const key = `${kind ?? 'baked'}|${p.material}|${shadow}|${under}|${!!p.shadowOnly}`;
    const b = out.get(key);
    if (b) b.pieces.push(p);
    else out.set(key, { key, material: p.material, shadow, kind, pieces: [p], under, shadowOnly: !!p.shadowOnly });
  }
  return [...out.values()];
}

/**
 * The map's procedural shapes (map.kit, kitShapes.ts). Very common ones are instanced, the rest baked into one mesh
 * per material. Vertex colours and each piece's tint multiply the material's colour. Paint lands on them as drawn.
 */
export function KitPieces({ map, materials }: { map: GameMap; materials: Record<string, MeshStandardMaterial> }) {
  const low = useGameStore((s) => tierSettings(s.quality, s.lowFx).decorDensity < 0.5);
  const batches = useMemo(() => kitBatches(map, low), [map, low]);
  // The same material with vertex colours on (its own copy: solids share the plain one).
  const coloured = useMemo(() => {
    const out: Record<string, MeshStandardMaterial> = {};
    for (const { material } of batches) {
      if (out[material]) continue;
      const source = materials[material];
      const m = source.clone();
      m.onBeforeCompile = source.onBeforeCompile;
      const key = source.customProgramCacheKey();
      m.customProgramCacheKey = () => `${key}-kit`;
      m.vertexColors = true;
      out[material] = m;
    }
    return out;
  }, [batches, materials]);
  useLayoutEffect(() => () => Object.values(coloured).forEach((m) => m.dispose()), [coloured]);

  // What paint hits: every piece by its own shape (never drawn), so a ray only tests the few it passes near.
  useLayoutEffect(() => {
    const byKind = new Map<string, KitPieceDef[]>();
    for (const p of map.kit ?? []) {
      if (p.paint === false) continue;
      const k = `${p.kind}|${p.material}`;
      if (!byKind.has(k)) byKind.set(k, []);
      byKind.get(k)!.push(p);
    }
    const m = new Matrix4();
    const offs = [...byKind.values()].map((pieces) => {
      const probe = new InstancedMesh(kitGeometry(pieces[0].kind), coloured[pieces[0].material], pieces.length);
      pieces.forEach((p, i) => probe.setMatrixAt(i, matrixOf(p, m)));
      return paintSurfaces.register(probe, pieces.map((_, i) => i));
    });
    return () => offs.forEach((off) => off());
  }, [map, coloured]);

  const under = useRef<Group>(null);
  useFrame(({ camera }) => {
    if (under.current) under.current.visible = camera.position.y < UNDER_EYE;
  });
  return (
    <>
      {batches.filter((b) => !b.under).map((b) => <KitBatch key={b.key} batch={b} material={b.shadowOnly ? shadowOnly : coloured[b.material]} />)}
      <group ref={under}>
        {batches.filter((b) => b.under).map((b) => <KitBatch key={b.key} batch={b} material={b.shadowOnly ? shadowOnly : coloured[b.material]} />)}
      </group>
    </>
  );
}

function KitBatch({ batch, material }: { batch: Batch; material: Material }) {
  const { kind, pieces, shadow } = batch;
  const ref = useRef<InstancedMesh>(null);
  const baked = useMemo(() => (kind ? null : bake(pieces)), [kind, pieces]);
  useLayoutEffect(() => () => baked?.dispose(), [baked]);
  useLayoutEffect(() => {
    if (!kind) return;
    const mesh = ref.current!;
    const m = new Matrix4();
    const c = new Color();
    pieces.forEach((p, i) => {
      mesh.setMatrixAt(i, matrixOf(p, m));
      mesh.setColorAt(i, c.set(p.tint ?? '#ffffff'));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [kind, pieces]);
  if (baked) return <mesh geometry={baked} material={material} castShadow={shadow} receiveShadow={!batch.shadowOnly} dispose={null} />;
  // The shape's geometry is shared and kept (kitShapes.ts), so it is not disposed with the mesh.
  return <instancedMesh ref={ref} args={[kitGeometry(kind!), material, pieces.length]} castShadow={shadow} receiveShadow={!batch.shadowOnly} dispose={null} />;
}
