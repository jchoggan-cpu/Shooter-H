import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { CircleGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, RingGeometry, TorusGeometry, Vector3 } from 'three';
import { TEAM_COLORS } from '../../config/constants';
import { paintSurfaces } from '../paint/paintSurfaces';
import { laneOf } from './pickupPlacement';
import type { GameMap } from './mapTypes';

/** Heights above the ground of the rim's centre, the mat and the ring on it (m). */
const RIM_Y = 0.04;
const MAT_Y = 0.03;
const RING_Y = 0.034;
/** Rim colour for a pad on the centre line (no team's colour on neutral ground). */
const NEUTRAL_RIM = '#ffcf3a';

/**
 * The map's bounce pads (map.bouncePads) drawn as in-ground trampolines: a padded rim in the colour of the team
 * whose half it lies in, a dark springy mat and a bright ring on it; one instanced mesh each, so three draw calls
 * for all the pads. Drawing only: the bounce itself is in Player.tsx (bouncePadRules.ts), and the ground under a pad
 * is the map's own walkable solid, so there is no collider. The rim, mat and ring are registered as paint surfaces,
 * so splats land on them as drawn instead of on the ground hidden under them. Mounted outside the decorations'
 * Suspense (Game.tsx) so the pads never vanish while scatter models load.
 */
export function BouncePads({ map }: { map: GameMap }) {
  const pads = useMemo(() => map.bouncePads ?? [], [map]);
  const parts = useMemo(() => {
    // Rim: a flat torus of tube radius 0.1, scaled by the pad radius in x / z only (0.1 m tall, 0.1 × radius wide).
    const torus = new TorusGeometry(1, 0.1, 10, 40).rotateX(-Math.PI / 2);
    const mat = new CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    const ring = new RingGeometry(0.42, 0.55, 40).rotateX(-Math.PI / 2);
    const rimMaterial = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
    const matMaterial = new MeshStandardMaterial({ color: '#2b2b55', roughness: 0.9 });
    const ringMaterial = new MeshStandardMaterial({ color: '#8f86ff', roughness: 0.8 });
    return { torus, mat, ring, rimMaterial, matMaterial, ringMaterial };
  }, []);
  useEffect(
    () => () => {
      for (const g of [parts.torus, parts.mat, parts.ring]) g.dispose();
      for (const m of [parts.rimMaterial, parts.matMaterial, parts.ringMaterial]) m.dispose();
    },
    [parts],
  );

  const rim = useRef<InstancedMesh>(null);
  const matMesh = useRef<InstancedMesh>(null);
  const ringMesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!pads.length || !rim.current || !matMesh.current || !ringMesh.current) return;
    const meshes = [rim.current, matMesh.current, ringMesh.current];
    const m = new Matrix4();
    const q = new Quaternion();
    const color = new Color();
    pads.forEach((p, i) => {
      const [x, y, z] = p.position;
      [RIM_Y, MAT_Y, RING_Y].forEach((dy, k) => {
        const s = k === 1 ? p.radius * 0.98 : p.radius;
        meshes[k].setMatrixAt(i, m.compose(new Vector3(x, y + dy, z), q, new Vector3(s, 1, s)));
      });
      const { side } = laneOf(map, x, z);
      meshes[0].setColorAt(i, color.set(side < -1 ? TEAM_COLORS.pink : side > 1 ? TEAM_COLORS.teal : NEUTRAL_RIM));
    });
    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    if (meshes[0].instanceColor) meshes[0].instanceColor.needsUpdate = true;
    const ids = pads.map((_, i) => i);
    const offs = meshes.map((mesh) => paintSurfaces.register(mesh, ids));
    return () => offs.forEach((off) => off());
  }, [map, pads]);

  if (!pads.length) return null;
  return (
    <>
      <instancedMesh ref={rim} args={[parts.torus, parts.rimMaterial, pads.length]} castShadow receiveShadow />
      <instancedMesh ref={matMesh} args={[parts.mat, parts.matMaterial, pads.length]} receiveShadow />
      <instancedMesh ref={ringMesh} args={[parts.ring, parts.ringMaterial, pads.length]} receiveShadow />
    </>
  );
}
