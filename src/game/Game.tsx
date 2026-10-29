import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { ACESFilmicToneMapping, NoToneMapping } from 'three';
import { Physics } from '@react-three/rapier';
import { PHYSICS } from '../config/constants';
import { useGameStore } from '../state/gameStore';
import { getMap } from './world/maps';
import { MapEffects } from './world/MapEffects';
import { MapDecorations } from './world/MapDecorations';
import { MapEnvironment } from './world/MapEnvironment';
import { MapRenderer } from './world/MapRenderer';
import { PerfStats } from './PerfStats';
import { SpawnCamera } from './SpawnCamera';

const params = new URLSearchParams(window.location.search);
/** `?debug` draws physics collider outlines. */
const debugPhysics = params.has('debug');
/** `?lowfx` turns off screen effects (ambient occlusion, bloom), halves shadow detail, scatter, grass and weather particles. */
const lowFx = params.has('lowfx');
/** `?stats` shows FPS, draw calls, triangles and GPU resource counts in a corner. */
const showStats = params.has('stats');
/** `?spawn=<n>` starts at the n-th spawn point (0-based) instead of the first. */
const spawnIndex = Math.max(0, Math.floor(Number(params.get('spawn') ?? 0)) || 0);

export function Game() {
  const map = getMap(useGameStore((s) => s.mapId));
  const spawn = map.spawnPoints[spawnIndex % map.spawnPoints.length];

  return (
    <Canvas
      shadows="percentage"
      camera={{ fov: 75, near: 0.1, far: 600 }}
      // With effects on, tone mapping happens in the effect chain; the renderer must output linear colour.
      gl={{ antialias: lowFx, toneMapping: lowFx ? ACESFilmicToneMapping : NoToneMapping }}
    >
      {/* Keyed by map so switching maps builds a fresh scene and physics world. */}
      <group key={map.id}>
        <MapEnvironment theme={map.theme} size={map.size} shadowMapSize={lowFx ? 2048 : 4096} lowFx={lowFx} />
        {/* Rapier loads a WebAssembly module, so the physics world mounts inside Suspense. */}
        <Suspense fallback={null}>
          <Physics gravity={PHYSICS.gravity} timeStep={PHYSICS.timeStep} debug={debugPhysics}>
            <MapRenderer map={map} />
          </Physics>
        </Suspense>
        {/* Decorations load their own models; they have no colliders, so they live outside the physics world. */}
        <Suspense fallback={null}>
          <MapDecorations map={map} lowFx={lowFx} />
        </Suspense>
        <SpawnCamera spawn={spawn} />
      </group>
      {!lowFx && <MapEffects key={`fx-${map.id}`} settings={map.theme.post} />}
      {showStats && <PerfStats />}
    </Canvas>
  );
}
