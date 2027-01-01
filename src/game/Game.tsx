import { Suspense, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, NoToneMapping } from 'three';
import { Physics } from '@react-three/rapier';
import { MATCH, MOVERS, PHYSICS } from '../config/constants';
import { matchRunning, useGameStore } from '../state/gameStore';
import { getMap } from './world/maps';
import { MapEffects } from './world/MapEffects';
import { BouncePads } from './world/BouncePads';
import { MapDecorations } from './world/MapDecorations';
import { MapDetail } from './world/detail/MapDetail';
import { MapEnvironment } from './world/MapEnvironment';
import { MapRenderer } from './world/MapRenderer';
import { PerfStats } from './PerfStats';
import { newPlayerEye, Player, SpawnView, type PlayerEye } from './player/Player';
import { PaintSystem } from './paint/PaintSystem';
import { MatchDirector } from './match/MatchDirector';
import { FlagWorld } from './match/FlagWorld';
import { HidePings } from './match/HidePings';
import { MoverRuntime } from './world/moverRuntime';
import { MoverCabins } from './world/MoverCabins';
import { MatchRuntime, navGridFor } from './match/matchRuntime';
import { MiniMapFeed } from './minimap/MiniMapFeed';
import { exposeMatchTestHooks, exposeQualityTestHooks } from './player/testHooks';
import { getCharacter, playerHitsToOut } from './characters/characters';
import { FrameWatch, tierBelow, tierSettings } from '../input/quality';
import { net } from '../net/link';
import { useMenu } from '../ui/menu';
import { Spectator } from '../net/Spectator';
import { rosterEntries } from '../net/lobby';

const params = new URLSearchParams(window.location.search);
/** `?debug` draws physics collider outlines. */
const debugPhysics = params.has('debug');
/**
 * Step 3a quality tiers (QUALITY in constants, picked in the store): `?quality=high|medium|low` overrides the device's
 * default (phones and tablets: medium, which steps itself down when frames stay slow; computers: high). Every tier
 * keeps the same colour look (the effect chain's AgX tone mapping, saturation, vignette and SMAA); tiers differ in
 * ambient occlusion, bloom, the painterly pass, shadow size, decor density, weather and pixel ratio.
 * `?lowfx` keeps its Step 2 meaning: no effect chain at all (the renderer anti-aliases and tone-maps itself with
 * ACES), 2048 shadows, half scatter, grass and weather, and no pixel ratio change; it never adapts.
 */
/** `?lowfx` is fixed for the visit: a WebGL context's anti-aliasing is set when it is made. */
const lowFxStart = useGameStore.getState().lowFx;
/** `?stats` shows FPS, draw calls, triangles and GPU resource counts in a corner. */
const showStats = params.has('stats');
/** `?spawn=<n>` starts at the n-th spawn point (0-based) instead of the first. `?testhooks` (dev only): see player/testHooks.ts. */
const spawnIndex = Math.max(0, Math.floor(Number(params.get('spawn') ?? 0)) || 0);

export function Game() {
  const map = getMap(useGameStore((s) => s.mapId));
  const mode = useGameStore((s) => s.mode);
  const phase = useGameStore((s) => s.phase);
  const tier = useGameStore((s) => s.quality);
  const lowFx = useGameStore((s) => s.lowFx);
  const quality = tierSettings(tier, lowFx);
  const adaptive = useGameStore((s) => s.qualityAuto) && !lowFx;
  const matchId = useGameStore((s) => s.matchId);
  const covered = useMenu((s) => s.covered > 0) && phase !== 'playing';
  // Every match mode builds a fresh match (roster, bots, paint, player) for every round; its start screen shows the bare
  // map. Practice is Step 1's yard of balloons and buddies.
  const teamScene = mode === 'team' && phase !== 'setup';
  const sceneKey = teamScene ? `match-${matchId}` : `${mode}-menu`;
  const match = useMemo(() => {
    if (!teamScene) return null;
    const { teamSize, ffaSize, botLevel, handicap, characterId, quality: q, net: netState, roundMode, roundSettings, startSeekers } = useGameStore.getState();
    const ragdollCap = tierSettings(q, useGameStore.getState().lowFx).ragdolls;
    // Step 3b: a home Wi-Fi round uses the host's line-up (the host's lobby), this device playing its own place.
    const setup = net.setup;
    // Its mode is the host's lobby pick (in the round start), not this device's own start-screen one.
    if (netState.role !== 'solo' && setup && setup.mapId === map.id) {
      const roster = rosterEntries(setup.roster);
      const mine = roster[setup.me];
      return new MatchRuntime(map, { teamSize: setup.teamSize, level: botLevel, playerHits: mine?.hitsToOut ?? MATCH.hitsToOut, ragdollCap, roster, me: setup.me, authority: netState.role === 'host', mode: setup.mode, round: setup.round, settings: setup.settings });
    }
    return new MatchRuntime(map, { teamSize, ffaSize, level: botLevel, playerHits: playerHitsToOut(getCharacter(characterId), handicap), ragdollCap, mode: roundMode, settings: roundSettings, seekers: startSeekers, round: matchId });
    // A new match only when the scene key (match id) or the map changes, not when options change mid-round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sceneKey]);
  // Moving platforms (glass elevators) and escalators run on the match clock (the host's on a guest), or their own outside a match.
  // A guest's match clock comes from the host once a frame; everywhere else it moves every physics step.
  const movers = useMemo(
    () => (map.movers?.length || map.detail?.escalators?.length ? new MoverRuntime(map, match ? () => match.match.elapsed : undefined, useGameStore.getState().net.role === 'guest' ? MOVERS.clockHold : 0) : null),
    [map, match],
  );
  const spawn = match ? match.startSpawn(match.me) : map.spawnPoints[spawnIndex % map.spawnPoints.length];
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
  useEffect(() => (__SPLAT_TESTHOOKS__ ? exposeMatchTestHooks(match) : undefined), [match]);

  return (
    <Canvas
      // Behind a full page (title, character page) the map only ticks over: enough to finish building itself.
      frameloop={covered ? 'demand' : 'always'}
      shadows="percentage"
      camera={{ fov: 75, near: 0.1, far: 600 }}
      // The tier caps the pixel ratio (a phone's 3x screen at 1.5x draws a quarter of the pixels).
      dpr={[1, quality.maxDpr]}
      // With effects on, tone mapping happens in the effect chain; the renderer must output linear colour.
      gl={{ antialias: lowFxStart, toneMapping: lowFxStart ? ACESFilmicToneMapping : NoToneMapping }}
    >
      {covered && <SlowTicks />}
      {__SPLAT_TESTHOOKS__ && <QualityHooks />}
      {adaptive && <QualityWatch mapId={map.id} sceneKey={sceneKey} />}
      {/* Keyed by map so switching maps builds a fresh scene and physics world. */}
      <group key={map.id}>
        {/* Not keyed by tier: a tier change only resizes the shadow map and thins the weather (no HDRI reload). */}
        <MapEnvironment theme={map.theme} size={map.size} shadowMapSize={quality.shadowMapSize} weather={quality.weather} />
        {/* Rapier loads a WebAssembly module, so the physics world mounts inside Suspense. The player only
            appears once the map's colliders exist, so it can never fall through a floor that is still loading. */}
        <Suspense fallback={<SpawnView spawn={spawn} />}>
          {/* updatePriority -1: physics steps before every other useFrame, so the camera sees this frame's step. */}
          <Physics gravity={PHYSICS.gravity} timeStep={PHYSICS.timeStep} updatePriority={-1} debug={debugPhysics}>
            <MapRenderer map={map} />
            {/* Before the player: each step the cabins move first, then the player rides them. */}
            {movers && <MoverCabins map={map} runtime={movers} />}
            {/* Detailed props, turning carousels and escalator steps (people are carried by moverRuntime.ts), on the same clock as the cabins. */}
            {map.detail && <MapDetail map={map} detail={map.detail} movers={movers} tier={tier} />}
            {/* Keyed by spawn and match so each builds a fresh player there (body, velocity, look). */}
            {/* Step 3b: a host that only runs the game has no player here, only a camera that watches. */}
            {match?.spectator ? <Spectator match={match} /> : <Player key={`${sceneKey}-${spawn.id}-${characterId}`} spawn={spawn} eye={eye} match={match} map={map} movers={movers} />}
            {/* The blaster, paintballs, splats, targets and bots: paintballs ray-cast this physics world. */}
            <PaintSystem key={`${sceneKey}-${characterId}`} map={map} eye={eye} match={match} movers={movers} />
            {!match?.spectator && <MiniMapFeed key={`${sceneKey}-mini-map`} map={map} match={match} eye={eye} />}
            {match && <MatchDirector key={`${sceneKey}-director`} match={match} />}
            {match?.flags && <FlagWorld key={`${sceneKey}-flags`} match={match} />}
            {match?.hide && <HidePings key={`${sceneKey}-pings`} match={match} />}
          </Physics>
        </Suspense>
        {/* Decorations load their own models; they have no colliders, so they live outside the physics world. */}
        <Suspense fallback={null}>
          <MapDecorations map={map} density={quality.decorDensity} />
        </Suspense>
        {/* Bounce pads: plain meshes with nothing to load, kept out of that Suspense so they never blink out. */}
        {map.bouncePads?.length ? <BouncePads map={map} /> : null}
      </group>
      {/* Keyed by level: the composer's pass list is built once, so a different level builds a fresh chain. */}
      {quality.effects !== 'none' && <MapEffects key={`fx-${map.id}-${quality.effects}`} settings={map.theme.post} level={quality.effects} />}
      {showStats && <PerfStats />}
    </Canvas>
  );
}

/**
 * Step 3a adaptive quality (only when the tier came from the device): when the frames stay slow for a few seconds
 * after warming up, step one tier down. Never steps back up within a visit (that would hitch back and forth).
 */
function QualityWatch({ mapId, sceneKey }: { mapId: string; sceneKey: string }) {
  const watch = useMemo(() => new FrameWatch(), []);
  // A new map or round starts the watch over, so load hitches never count.
  useEffect(() => watch.reset(), [watch, mapId, sceneKey]);
  useFrame((_, dt) => {
    // Only frames of real play count: menus, the get-ready and pause screens (and the frame after them) start it over.
    const s = useGameStore.getState();
    const playing = s.mode === 'team' ? matchRunning(s) : s.pointerLocked;
    if (!watch.push(dt, playing)) return;
    const { quality, setQuality } = useGameStore.getState();
    const next = tierBelow(quality);
    if (next) setQuality(next, tierBelow(next) !== null);
    else setQuality(quality, false);
  });
  return null;
}

/** About eight frames a second, while nobody can see them. */
function SlowTicks() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const t = setInterval(() => invalidate(), 125);
    return () => clearInterval(t);
  }, [invalidate]);
  return null;
}

/** Dev-only `window.__quality` (see testHooks.ts). */
function QualityHooks() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => exposeQualityTestHooks(scene, gl), [scene, gl]);
  return null;
}
