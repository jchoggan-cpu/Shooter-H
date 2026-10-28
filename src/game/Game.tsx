import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { PHYSICS } from '../config/constants';
import { useGameStore } from '../state/gameStore';
import { getMap } from './world/maps';
import { MapEnvironment } from './world/MapEnvironment';
import { MapRenderer } from './world/MapRenderer';
import { SpawnCamera } from './SpawnCamera';

const params = new URLSearchParams(window.location.search);
/** `?debug` draws physics collider outlines. */
const debugPhysics = params.has('debug');
/** `?spawn=<n>` starts at the n-th spawn point (0-based) instead of the first. */
const spawnIndex = Math.max(0, Math.floor(Number(params.get('spawn') ?? 0)) || 0);

export function Game() {
  const map = getMap(useGameStore((s) => s.mapId));
  const spawn = map.spawnPoints[spawnIndex % map.spawnPoints.length];

  return (
    <Canvas shadows="percentage" camera={{ fov: 75, near: 0.05, far: 600 }} gl={{ antialias: true }}>
      {/* Keyed by map so switching maps builds a fresh scene and physics world. */}
      <group key={map.id}>
        <MapEnvironment theme={map.theme} size={map.size} />
        {/* Rapier loads a WebAssembly module, so the physics world mounts inside Suspense. */}
        <Suspense fallback={null}>
          <Physics gravity={PHYSICS.gravity} timeStep={PHYSICS.timeStep} debug={debugPhysics}>
            <MapRenderer map={map} />
          </Physics>
        </Suspense>
        <SpawnCamera spawn={spawn} />
      </group>
    </Canvas>
  );
}
