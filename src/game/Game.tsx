import { Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { ACESFilmicToneMapping, NoToneMapping, Vector3 } from 'three';
import { Physics } from '@react-three/rapier';
import { PHYSICS } from '../config/constants';
import { useGameStore } from '../state/gameStore';
import { getMap } from './world/maps';
import { MapEffects } from './world/MapEffects';
import { MapDecorations } from './world/MapDecorations';
import { MapEnvironment } from './world/MapEnvironment';
import { MapRenderer } from './world/MapRenderer';
import { PerfStats } from './PerfStats';
import { Player, SpawnView, type PlayerEye } from './player/Player';
import { PaintSystem } from './paint/PaintSystem';

const params = new URLSearchParams(window.location.search);
/** `?debug` draws physics collider outlines. */
const debugPhysics = params.has('debug');
/** `?lowfx` turns off screen effects (ambient occlusion, bloom, the painterly look; `?nopaint` turns off only the last), halves shadow detail, scatter, grass and weather particles. */
const lowFx = params.has('lowfx');
/** `?stats` shows FPS, draw calls, triangles and GPU resource counts in a corner. */
const showStats = params.has('stats');
/** `?spawn=<n>` starts at the n-th spawn point (0-based) instead of the first. `?testhooks` (dev only): see player/testHooks.ts. */
const spawnIndex = Math.max(0, Math.floor(Number(params.get('spawn') ?? 0)) || 0);

export function Game() {
  const map = getMap(useGameStore((s) => s.mapId));
  const spawn = map.spawnPoints[spawnIndex % map.spawnPoints.length];
  // The player's simulated eye, written each physics step; paintballs launch from it. Fresh per map and spawn.
  const eye = useMemo<PlayerEye>(() => ({ position: new Vector3(), ready: false }), [map.id, spawn.id]);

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
        {/* Rapier loads a WebAssembly module, so the physics world mounts inside Suspense. The player only
            appears once the map's colliders exist, so it can never fall through a floor that is still loading. */}
        <Suspense fallback={<SpawnView spawn={spawn} />}>
          {/* updatePriority -1: physics steps before every other useFrame, so the camera sees this frame's step. */}
          <Physics gravity={PHYSICS.gravity} timeStep={PHYSICS.timeStep} updatePriority={-1} debug={debugPhysics}>
            <MapRenderer map={map} />
            {/* Keyed by spawn so a different spawn builds a fresh player there (body, velocity, look). */}
            <Player key={spawn.id} spawn={spawn} eye={eye} />
            {/* The blaster, paintballs, splats and targets: paintballs ray-cast this physics world. */}
            <PaintSystem map={map} eye={eye} />
          </Physics>
        </Suspense>
        {/* Decorations load their own models; they have no colliders, so they live outside the physics world. */}
        <Suspense fallback={null}>
          <MapDecorations map={map} lowFx={lowFx} />
        </Suspense>
      </group>
      {!lowFx && <MapEffects key={`fx-${map.id}`} settings={map.theme.post} />}
      {showStats && <PerfStats />}
    </Canvas>
  );
}
