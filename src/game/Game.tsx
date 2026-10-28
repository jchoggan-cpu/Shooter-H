import { Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { PHYSICS } from '../config/constants';
import { Arena } from './world/Arena';
import { createDefaultArena } from './world/arenaLayout';
import { Lighting } from './Lighting';
import { SpawnCamera } from './SpawnCamera';

/** Add `?debug` to the URL to draw physics collider outlines. */
const debugPhysics = new URLSearchParams(window.location.search).has('debug');

export function Game() {
  const layout = useMemo(() => createDefaultArena(), []);

  return (
    <Canvas shadows="percentage" camera={{ fov: 75, near: 0.05, far: 200 }} gl={{ antialias: true }}>
      <Lighting />
      {/* Rapier loads a WebAssembly module, so the physics world mounts inside Suspense. */}
      <Suspense fallback={null}>
        <Physics gravity={PHYSICS.gravity} timeStep={PHYSICS.timeStep} debug={debugPhysics}>
          <Arena layout={layout} />
        </Physics>
      </Suspense>
      <SpawnCamera spawn={layout.spawnPoints[0]} />
    </Canvas>
  );
}
