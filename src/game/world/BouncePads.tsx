import { useEffect, useMemo } from 'react';
import { CircleGeometry, MeshStandardMaterial, RingGeometry, TorusGeometry } from 'three';
import type { BouncePadDef } from './mapTypes';

/** Rim colours, picked by pad index. */
const RIM_COLORS = ['#ff4fa3', '#16b8b0', '#ffcf3a', '#8f4dff'];

/**
 * The map's bounce pads (map.bouncePads) drawn as in-ground trampolines: a padded rim, a dark springy mat and a
 * bright ring on it. Drawing only: the bounce itself is in Player.tsx (bouncePadRules.ts), and the ground under the pad
 * is the map's own walkable solid, so there is no collider here.
 */
export function BouncePads({ pads }: { pads: BouncePadDef[] }) {
  const parts = useMemo(() => {
    const torus = new TorusGeometry(1, 0.1, 10, 40).rotateX(-Math.PI / 2);
    const mat = new CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    const ring = new RingGeometry(0.42, 0.55, 40).rotateX(-Math.PI / 2);
    const matMaterial = new MeshStandardMaterial({ color: '#2b2b55', roughness: 0.9 });
    const ringMaterial = new MeshStandardMaterial({ color: '#8f86ff', roughness: 0.8 });
    const rims = RIM_COLORS.map((color) => new MeshStandardMaterial({ color, roughness: 0.6 }));
    return { torus, mat, ring, matMaterial, ringMaterial, rims };
  }, []);
  useEffect(
    () => () => {
      for (const g of [parts.torus, parts.mat, parts.ring]) g.dispose();
      for (const m of [parts.matMaterial, parts.ringMaterial, ...parts.rims]) m.dispose();
    },
    [parts],
  );
  return (
    <>
      {pads.map((p, i) => {
        const [x, y, z] = p.position;
        const r = p.radius;
        return (
          <group key={i} position={[x, y, z]}>
            {/* Rim tube 0.1 m thick (scaled with the pad in x/z only), half sunk into the ground. */}
            <mesh geometry={parts.torus} material={parts.rims[i % parts.rims.length]} scale={[r, 1, r]} position={[0, 0.04, 0]} castShadow receiveShadow />
            <mesh geometry={parts.mat} material={parts.matMaterial} scale={[r * 0.98, 1, r * 0.98]} position={[0, 0.025, 0]} receiveShadow />
            <mesh geometry={parts.ring} material={parts.ringMaterial} scale={[r, 1, r]} position={[0, 0.03, 0]} receiveShadow />
          </group>
        );
      })}
    </>
  );
}
