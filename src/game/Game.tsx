import { Suspense, useEffect, useMemo } from 'react';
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
import { newPlayerEye, Player, SpawnView, type PlayerEye } from './player/Player';
import { PaintSystem } from './paint/PaintSystem';
import { MatchDirector } from './match/MatchDirector';
import { MatchRuntime, navGridFor } from './match/matchRuntime';
import { exposeMatchTestHooks } from './player/testHooks';
import { getCharacter, playerHitsToOut } from './characters/characters';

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
  const mode = useGameStore((s) => s.mode);
  const phase = useGameStore((s) => s.phase);
  const matchId = useGameStore((s) => s.matchId);
  // Team Splat builds a fresh match (roster, bots, paint, player) for every round; its start screen shows the bare
  // map. Practice is Step 1's yard of balloons and buddies.
  const teamScene = mode === 'team' && phase !== 'setup';
  const sceneKey = teamScene ? `match-${matchId}` : `${mode}-menu`;
  const match = useMemo(() => {
    if (!teamScene) return null;
    const { teamSize, botLevel, handicap, characterId } = useGameStore.getState();
    return new MatchRuntime(map, { teamSize, level: botLevel, playerHits: playerHitsToOut(getCharacter(characterId), handicap) });
    // A new match only when the scene key (match id) or the map changes, not when options change mid-round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sceneKey]);
  const spawn = match ? match.startSpawn(0) : map.spawnPoints[spawnIndex % map.spawnPoints.length];
  // The player's simulated eye, written each physics step; paintballs launch from it. Fresh per map, spawn and match.
  const characterId = useGameStore((s) => s.characterId);
  const eye = useMemo<PlayerEye>(() => newPlayerEye(), [map.id, spawn.id, sceneKey, characterId]);

  // Build the bots' nav grid while the start screen shows, so pressing Play does not wait for it.
  useEffect(() => {
    if (mode !== 'team') return;
    const t = setTimeout(() => navGridFor(map), 200);
    return () => clearTimeout(t);
  }, [map, mode]);
  // The DEV check is static, so production builds drop the match hooks.
  useEffect(() => (import.meta.env.DEV ? exposeMatchTestHooks(match) : undefined), [match]);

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
            {/* Keyed by spawn and match so each builds a fresh player there (body, velocity, look). */}
            <Player key={`${sceneKey}-${spawn.id}-${characterId}`} spawn={spawn} eye={eye} match={match} map={map} />
            {/* The blaster, paintballs, splats, targets and bots: paintballs ray-cast this physics world. */}
            <PaintSystem key={`${sceneKey}-${characterId}`} map={map} eye={eye} match={match} />
            {match && <MatchDirector key={`${sceneKey}-director`} match={match} />}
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
