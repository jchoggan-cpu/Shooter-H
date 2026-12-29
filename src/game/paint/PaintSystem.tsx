import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider } from '@react-three/rapier';
import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type PerspectiveCamera,
  PlaneGeometry,
  type BufferGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { DROPLETS, GEAR, HIDE, NET, PAINT, PHYSICS, PLAYER, SKILL_TUNING, SPLATS } from '../../config/constants';
import { stompKnock } from '../characters/skills';
import type { GearFx } from '../gear/gearRuntime';
import { useFireInput } from '../../hooks/useFireInput';
import { useGameStore } from '../../state/gameStore';
import type { MatchRuntime } from '../match/matchRuntime';
import { isOut, isShielded, isTargetable } from '../match/splatState';
import { rivalSides } from '../match/teams';
import type { GameMap } from '../world/mapTypes';
import type { PlayerEye } from '../player/Player';
import { exposeGearTestHooks, exposePaintTestHooks } from '../player/testHooks';
import { GearRuntime, type GearHost } from '../gear/gearRuntime';
import { GearWorld } from '../gear/GearWorld';
import { SHOT_GEAR, SHOT_KIND, type ShotKind } from '../gear/gearDefs';
import { activeGear } from '../gear/inventory';
import { shieldStops } from '../gear/shields';
import { surfaceHeightAt } from '../world/surface';
import { hiddenInPit } from '../world/ballPit';
import { MapPlay } from '../world/MapPlay';
import { paintSweep } from '../world/paintSweep';
import { tierSettings } from '../../input/quality';
import { ProjectilePool, spreadDirection, type SegmentHit, type Vec3Like } from './ballistics';
import { Bots } from '../bots/Bots';
import { Blaster } from './Blaster';
import { playBalloonBurst, playCharge, playDeflect, playFire, playGearFx, playGearShot, playPersonSplat, playReaction, playRefill, playRefillStart, playSpin, playSplat, playSputter } from '../audio/gameSounds';
import { shotPitch } from '../audio/cast';
import { exposeSoundTestHooks } from '../audio/soundHooks';
import { Soundscape } from '../audio/Soundscape';
import { keepsPaint, PAINT_RAY_GROUPS } from './paintGroups';
import { autoReach, autoTrigger, fillAutoCandidates, freshAutoTrigger, pickAutoTarget, type AutoCandidate } from '../../input/autoSplat';
import { autoAim } from '../../input/autoAim';
import { controlsFeatures } from '../../input/controlsMode';
import { triggerDown } from '../../input/inputState';
import { paintSurfaces, type SurfaceMotion } from './paintSurfaces';
import { nearTriangles } from './rayParts';
import { carryDecals, rideAlong } from './movingDecals';
import { PaintRuntime } from './paintRuntime';
import { RingSlots } from './ringBuffer';
import { makeSplatAtlas, SPLAT_VARIANTS, stylize } from './stylize';
import { dropletStep, nearCameraScale } from './nearFade';
import { fullTank, sputterDue, stepTank, type TankConfig } from './tank';
import { getCharacter, SKILLS, tankConfig } from '../characters/characters';
import { Targets } from './Targets';
import { net } from '../../net/link';
import { cosmeticSplatSize, stepMirror } from '../../net/gearSync';
import { NetGuest } from '../../net/NetGuest';
import { NetHost } from '../../net/NetHost';
import { Puppets } from '../../net/Puppets';
import { isMainGear, balloonDef, blasterDef, blasterReach, GEAR_DEFS, mineDef, type MainGearId } from '../gear/gearDefs';
import { nearBody, pausedFire, rewindFor, segmentHitsCapsule, type PastBody } from '../../net/hostRules';
import { splashLook, splashRing } from '../gear/splash';
import { SkillShows } from '../../net/SkillShows';
import type { ActMsg, FireMsg } from '../../net/protocol';
import type { MoverRuntime } from '../world/moverRuntime';
import { noGearAt } from '../world/noGear';

/** Capture the Flag: shown to a carrier who has been underground or up in a nest for a while (flagHideout.ts). */
const FLAG_SLIPPING = 'Out you go! The flag slips away in 5 s';
const ZERO = new Matrix4().makeScale(0, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);
/** A loose prop, an elevator cabin or a landing gate: paint bursts into droplets there but leaves no splat (it would not
 * move or vanish with it). */
const movesWithBody = (collider: { parent(): { isDynamic(): boolean; userData?: unknown } | null }) => {
  const body = collider.parent();
  return !!body && (body.isDynamic() || !!(body.userData as { mover?: string } | undefined)?.mover);
};

/** Drawn size in flight per shot kind (times a paintball): ball, pellet, rapid, droplet, drip, balloon. */
const KIND_SCALE = [1, GEAR.pelletScale, GEAR.rapidScale, GEAR.dropletScale, GEAR.dripScale, GEAR.balloonRadius / PAINT.ballRadius, GEAR.luckyScale];
/** Droplets per splat by shot kind (small paint splashes less). */
const KIND_DROPS = GEAR.kindDrops;
/** Step 3b: the gear moments the host tells guests about (the rest guests make themselves from their own paint). */
const NET_FX = new Set<GearFx>(['pickup', 'drop', 'appear', 'mineArmed', 'mineTriggered', 'minePop', 'mineFizzle', 'shieldOpen', 'shieldHit', 'shieldPop', 'throw', 'minePlace', 'pump', 'empty']);
/** Gear moments in the hands of whoever does them (the others happen where the thing is). */
const IN_HAND = new Set<GearFx>(['pickup', 'throw', 'pump', 'empty', 'lucky']);
const mineSplash = mineDef().splash;
const NO_HOST: GearHost = { spawn: () => {}, splat: () => {}, clear: () => true, paint: () => {}, push: () => {}, fx: () => {} };

/** Hide-and-Seek: the seekers' small, slow tank (HIDE in constants) instead of the character's own. */
const hideTank = (c: Parameters<typeof tankConfig>[0], boost = 1) => ({ tankSize: HIDE.tankSize, fireRate: c.fireRate * boost * HIDE.rateShare, reloadTime: HIDE.reloadTime });

/** Splat material: the canvas atlas as colour, alpha shape and bump; glossy; never fights the wall for depth. */
function makeSplatMaterial() {
  const map = makeSplatAtlas();
  const m = new MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: 1.5,
    roughness: 0.18,
    metalness: 0,
    envMapIntensity: 1.2,
    alphaTest: 0.5,
    // Drawn over the surface without writing depth, pulled forward by polygonOffset as well as lifted along the
    // normal: no flicker against the wall, and overlapping splats simply draw in order instead of fighting.
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aVariant;\nvoid main() {')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vec2 atlasOffset = vec2(mod(aVariant, 2.0), floor(aVariant / 2.0)) * 0.5;
        vMapUv = vMapUv * 0.5 + atlasOffset;
        vBumpMapUv = vBumpMapUv * 0.5 + atlasOffset;`,
      );
  };
  m.customProgramCacheKey = () => 'paint-splat';
  return m;
}

/**
 * Splat Squad's paint: the blaster, paintballs in flight, splats left on surfaces, droplet bursts and the map's
 * targets. Lives inside <Physics> because paintballs ray-cast the Rapier world every physics step.
 *
 * Per physics step (60 Hz): the tank decides whether a shot fires (tank.ts), new paintballs launch from the eye
 * along the crosshair with a little spread, and every ball in flight moves along its arc (ballistics.ts), casting
 * a ray along the segment it travelled so it can never pass through a thin wall. A hit on a target goes to that
 * target; a hit on a paintable surface leaves a splat (ring buffer of SPLATS.max instances, oldest recycled).
 * Per frame: balls are drawn blended between their last two step positions, starting at the blaster's muzzle
 * and gliding onto their true path; droplets fly and fade.
 */
export function PaintSystem({ map, eye, match = null, movers = null }: { map: GameMap; eye: PlayerEye; match?: MatchRuntime | null; movers?: MoverRuntime | null }) {
  const camera = useThree((s) => s.camera);
  // Step 3b: this device's place in the match (0 on one device), and its part in a home Wi-Fi game. A guest's paint
  // is only for show (the host's copy of every shot counts); the host also launches the paint guests fire.
  const me = match?.me ?? 0;
  const guest = !!match && net.role === 'guest';
  const hosting = !!match && net.role === 'host';
  // A host that only runs the game plays no place: no blaster, no tank, no gear keys here.
  const spectator = !!match && match.spectator;
  const { world, rapier } = useRapier();
  const input = useFireInput();
  // The picked character's tank and fire rate (the PaintSystem is keyed by character, so this is fixed here).
  const character = useMemo(() => getCharacter(useGameStore.getState().characterId), []);
  // Step 2.6: the arena's gear for this map and match (everyone in the roster; in Practice just the player). Built
  // in the same memo as the runtime so the bots (which read `runtime.gear`) and this system share one GearRuntime:
  // a memo that set `runtime.gear` as a side effect could leave the two apart when React calls it twice.
  const runtime = useMemo(() => {
    const r = new PaintRuntime();
    r.match = match;
    // Hide-and-Seek: a small, slow tank for the seekers, and no gear lying about (it is about finding, not firepower).
    const hiding = match?.mode === 'hide';
    r.tank = fullTank(hiding ? hideTank(character) : tankConfig(character));
    r.gear = new GearRuntime(hiding ? [] : (map.pickups ?? []), match ? match.sides : ['pink'], NO_HOST);
    r.gear.local = match?.me ?? 0;
    // No mines or shields where the floor moves away under them: over an elevator, on an escalator.
    if (map.movers?.length || map.detail?.escalators?.length) r.gear.noPlace = (x, y, z, margin) => noGearAt(map, x, y, z, margin);
    return r;
  }, [map, match, character]);
  const gear = runtime.gear!;
  // Tank tuning per fire-rate boost, made once per boost value (not every physics step).
  const tanks = useMemo(() => {
    const cache = new Map<number, TankConfig>();
    return {
      get(boost: number): TankConfig {
        let t = cache.get(boost);
        if (!t) cache.set(boost, (t = match?.mode === 'hide' ? hideTank(character, boost) : tankConfig(character, boost)));
        return t;
      },
    };
  }, [character, match]);
  // Hide-and-Seek: hiders carry no blaster (this follows the role).
  const hider = useGameStore((s) => s.hide?.role === 'hider') && !!match;
  const thirdPerson = useGameStore((s) => s.thirdPerson);
  const reloadSeen = useRef(0);
  const triggerSeen = useRef(0);
  const sinceStep = useRef(0);
  const hudSeen = useRef(-1);
  const refusalsSeen = useRef(0);
  /** A bigger holder's Paint Popper sounds a little deeper. */
  const pitchOf = (owner: number) => (match?.cast[owner] ? shotPitch(match.cast[owner].size) : 1);
  const sputter = useMemo(() => ({ t: 0 }), []);

  const paintColor = useMemo(() => new Color(PAINT.color), []);
  /**
   * Whoever fired a ball's paint colour (`MatchRuntime.paintColor`: their team's, or in Free-for-All their own; in
   * Practice everything is Pink), and a three.js Color per colour (and a much lighter one for a glowing Lucky Glob),
   * made once per colour.
   */
  const colorOf = (owner: number): string => match?.paintColor(owner) ?? PAINT.color;
  const paints = useMemo(() => {
    const plain = new Map<string, Color>();
    const lucky = new Map<string, Color>();
    return {
      plain(hex: string): Color {
        let c = plain.get(hex);
        if (!c) plain.set(hex, (c = new Color(hex)));
        return c;
      },
      lucky(hex: string): Color {
        let c = lucky.get(hex);
        if (!c) lucky.set(hex, (c = new Color(hex).lerp(new Color('#fff6c8'), 0.55)));
        return c;
      },
    };
  }, []);
  const pool = useMemo(() => new ProjectilePool(PAINT.maxInFlight), []);
  /** Per ball: world offset from its true (eye) position to the muzzle at launch, faded out over muzzleBlend. */
  const muzzleOffset = useMemo(() => new Float32Array(PAINT.maxInFlight * 3), []);
  // Step 3b host: per ball in flight, how far back (s) its hits on people are judged (a guest's shot: where that
  // guest saw them; 0: where they are now).
  const shotRewind = useMemo(() => new Float32Array(PAINT.maxInFlight), []);
  const past = useMemo<PastBody>(() => ({ x: 0, y: 0, z: 0, height: 0, out: false }), []);
  const ring = useMemo(() => new RingSlots(SPLATS.max), []);

  const ballMesh = useMemo(() => {
    // White, tinted per instance with the shooter's team paint; the instance colour tints the glow too.
    const mat = stylize(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, emissive: '#ffffff', emissiveIntensity: 0.25 }), {
      rimStrength: 0.4,
    });
    const stylized = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      stylized.call(mat, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\ntotalEmissiveRadiance *= vColor;\n#endif',
      );
    };
    const cacheKey = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => `${cacheKey}:ball`;
    const mesh = new InstancedMesh(new SphereGeometry(PAINT.ballRadius, 12, 8), mat, PAINT.maxInFlight);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    const white = new Color('#ffffff');
    for (let i = 0; i < PAINT.maxInFlight; i++) {
      mesh.setMatrixAt(i, ZERO);
      mesh.setColorAt(i, white); // tinted per ball with its shooter's team paint when launched
    }
    return mesh;
  }, []);

  const splatMesh = useMemo(() => {
    const geometry = new PlaneGeometry(1, 1);
    geometry.setAttribute('aVariant', new InstancedBufferAttribute(new Float32Array(SPLATS.max), 1));
    const mesh = new InstancedMesh(geometry, makeSplatMaterial(), SPLATS.max);
    mesh.count = 0;
    mesh.frustumCulled = false; // one draw for all splats; its bounds would change with every splat
    mesh.receiveShadow = true;
    mesh.renderOrder = 1; // after the opaque world it sits on
    for (let i = 0; i < SPLATS.max; i++) mesh.setColorAt(i, paintColor);
    return mesh;
  }, [paintColor]);

  // Decals: splats fitted to drawn model and decor meshes (trees, rocks, roofs), where a flat quad would sink into
  // bumps or hang off curves. Each is a small geometry cut from the mesh (three's DecalGeometry), kept in a ring.
  const decals = useMemo(() => {
    const atlas = (splatMesh.material as MeshStandardMaterial).map;
    const material = new MeshStandardMaterial({
      color: PAINT.color,
      map: atlas,
      bumpMap: atlas,
      bumpScale: 1.5,
      roughness: 0.18,
      envMapIntensity: 1.2,
      alphaTest: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    });
    // One material per paint colour (Pink is the first; the others are made on first use).
    const materials = new Map<string, MeshStandardMaterial>([[PAINT.color, material]]);
    const materialFor = (hex: string) => {
      let m = materials.get(hex);
      if (!m) {
        m = material.clone();
        m.color.set(hex);
        materials.set(hex, m);
      }
      return m;
    };
    const group = new Group();
    return { material, materials, materialFor, group, meshes: [] as Mesh[], ring: new RingSlots(SPLATS.maxDecals) };
  }, [splatMesh]);

  // Droplets: a fixed pool of tiny spheres flung out of each splat or pop.
  const drops = useMemo(() => {
    const n = DROPLETS.pool;
    const mesh = new InstancedMesh(
      new IcosahedronGeometry(1, 1),
      stylize(new MeshStandardMaterial({ roughness: 0.3 }), { rimStrength: 0.35 }),
      n,
    );
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      mesh.setMatrixAt(i, ZERO);
      mesh.setColorAt(i, paintColor);
    }
    return { mesh, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), life: new Float32Array(n), size: new Float32Array(n), cursor: 0, live: 0 };
  }, [paintColor]);

  useLayoutEffect(
    () => () => {
      for (const m of decals.meshes) m.geometry.dispose();
      for (const m of decals.materials.values()) m.dispose();
      for (const m of [ballMesh, splatMesh, drops.mesh]) {
        m.geometry.dispose();
        const mat = m.material as MeshStandardMaterial;
        mat.map?.dispose();
        mat.dispose();
        m.dispose();
      }
    },
    [ballMesh, splatMesh, drops, decals],
  );

  // Scratch objects for the hot loop.
  const tmp = useMemo(
    () => ({
      m: new Matrix4(),
      m2: new Matrix4(),
      q: new Quaternion(),
      q2: new Quaternion(),
      p: new Vector3(),
      n: new Vector3(),
      hp: new Vector3(),
      hn: new Vector3(),
      s: new Vector3(),
      fwd: new Vector3(),
      dir: { x: 0, y: 0, z: 0 } as Vec3Like,
      vel: { x: 0, y: 0, z: 0 } as Vec3Like,
      c: new Color(),
      hit: { distance: 0, normal: { x: 0, y: 0, z: 0 } } as SegmentHit,
      /** What the latest hit test hit: a collider, or a drawn surface (collider null, `surface` true). */
      collider: null as RapierCollider | null,
      surface: false,
      surfaceGeometry: null as BufferGeometry | null,
      surfaceMatrix: new Matrix4(),
      surfaceMotion: null as SurfaceMotion | null,
      probe: new Mesh(),
      euler: new Euler(),
      up: new Vector3(),
      look: new Vector3(),
      origin: new Vector3(),
      muzzleAt: new Vector3(),
      muzzleOff: new Vector3(),
      netOrigin: new Vector3(),
      netDir: new Vector3(),
    }),
    [],
  );

  // Droplet bursts.
  useEffect(() => {
    runtime.burst = (point, normal, color, count, speed = 1) => {
      const d = drops;
      tmp.c.set(color);
      for (let k = 0; k < count; k++) {
        const i = d.cursor;
        d.cursor = (d.cursor + 1) % DROPLETS.pool;
        if (d.life[i] <= 0) d.live++;
        // A random direction in the hemisphere around the normal, biased outwards.
        let x = Math.random() * 2 - 1;
        let y = Math.random() * 2 - 1;
        let z = Math.random() * 2 - 1;
        const l = Math.hypot(x, y, z) || 1;
        x = x / l + normal.x * 1.2;
        y = y / l + normal.y * 1.2 + 0.4;
        z = z / l + normal.z * 1.2;
        const l2 = Math.hypot(x, y, z) || 1;
        const v = (DROPLETS.minSpeed + Math.random() * (DROPLETS.maxSpeed - DROPLETS.minSpeed)) * speed;
        d.pos[i * 3] = point.x + normal.x * 0.03;
        d.pos[i * 3 + 1] = point.y + normal.y * 0.03;
        d.pos[i * 3 + 2] = point.z + normal.z * 0.03;
        d.vel[i * 3] = (x / l2) * v;
        d.vel[i * 3 + 1] = (y / l2) * v;
        d.vel[i * 3 + 2] = (z / l2) * v;
        d.life[i] = DROPLETS.life * (0.6 + Math.random() * 0.4);
        d.size[i] = DROPLETS.radius * (0.5 + Math.random());
        d.mesh.setColorAt(i, tmp.c);
      }
      if (d.mesh.instanceColor) d.mesh.instanceColor.needsUpdate = true;
    };
    return () => {
      runtime.burst = () => {};
    };
  }, [runtime, drops, tmp]);

  /** Leaves a splat in paint colour `team` (a '#rrggbb' from `colorOf`) at `point` on a surface facing `normal`. */
  const placeSplat = (point: Vector3, normal: Vector3, team: string, scale = 1) => {
    const slot = ring.next();
    runtime.splatsPlaced++;
    const size = (SPLATS.minSize + Math.random() * (SPLATS.maxSize - SPLATS.minSize)) * scale;
    tmp.q.setFromUnitVectors(Z_AXIS, normal);
    tmp.q2.setFromAxisAngle(Z_AXIS, Math.random() * Math.PI * 2);
    tmp.q.multiply(tmp.q2);
    tmp.p.copy(point).addScaledVector(normal, SPLATS.surfaceOffset);
    tmp.s.set(size * (0.85 + Math.random() * 0.3), size * (0.85 + Math.random() * 0.3), 1);
    tmp.m.compose(tmp.p, tmp.q, tmp.s);
    splatMesh.setMatrixAt(slot, tmp.m);
    tmp.c.copy(paints.plain(team)).offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
    splatMesh.setColorAt(slot, tmp.c);
    const variant = splatMesh.geometry.getAttribute('aVariant') as InstancedBufferAttribute;
    variant.setX(slot, Math.floor(Math.random() * SPLAT_VARIANTS));
    // Upload only this splat's slot (three clears the ranges after each upload).
    variant.addUpdateRange(slot, 1);
    variant.needsUpdate = true;
    splatMesh.instanceMatrix.addUpdateRange(slot * 16, 16);
    splatMesh.instanceMatrix.needsUpdate = true;
    if (splatMesh.instanceColor) {
      splatMesh.instanceColor.addUpdateRange(slot * 3, 3);
      splatMesh.instanceColor.needsUpdate = true;
    }
    splatMesh.count = ring.used;
  };

  /** Fits a splat to a drawn mesh (geometry with world `matrix`) at `point`; falls back to a flat splat. */
  const placeDecal = (point: Vector3, normal: Vector3, geometry: BufferGeometry, matrix: Matrix4, team: string, scale = 1) => {
    const size = (SPLATS.minSize + Math.random() * (SPLATS.maxSize - SPLATS.minSize)) * scale;
    // Only the triangles round the splat (its box's half diagonal, and a little more).
    tmp.probe.geometry = nearTriangles(geometry, matrix, point, Math.hypot(size, size, size * SPLATS.decalDepth) / 2 + 0.01);
    tmp.probe.matrixWorld.copy(matrix);
    // Projector looking down the normal (its +z along the normal), turned randomly about it.
    tmp.up.set(0, 1, 0);
    if (Math.abs(normal.y) > 0.99) tmp.up.set(1, 0, 0);
    tmp.m.lookAt(tmp.look.copy(point).add(normal), point, tmp.up);
    tmp.m.multiply(tmp.m2.makeRotationZ(Math.random() * Math.PI * 2));
    tmp.euler.setFromRotationMatrix(tmp.m);
    const geo = new DecalGeometry(tmp.probe, point, tmp.euler, tmp.s.set(size, size, size * SPLATS.decalDepth));
    if (!geo.getAttribute('position')?.count) {
      geo.dispose();
      if (!tmp.surfaceMotion) placeSplat(point, normal, team, scale);
      return;
    }
    // Map the decal's 0..1 UVs onto one shape of the 2 × 2 splat atlas.
    const variant = Math.floor(Math.random() * SPLAT_VARIANTS);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + (variant % 2) * 0.5, uv.getY(i) * 0.5 + Math.floor(variant / 2) * 0.5);
    const slot = decals.ring.next();
    runtime.splatsPlaced++;
    let mesh = decals.meshes[slot];
    if (mesh) mesh.geometry.dispose();
    else {
      mesh = decals.meshes[slot] = new Mesh(geo, decals.material);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      decals.group.add(mesh);
    }
    mesh.geometry = geo;
    mesh.material = decals.materialFor(team);
    rideAlong(mesh, tmp.surfaceMotion, point);
  };

  // Hit test for the segment a ball travelled: a Rapier ray that only sees colliders that stop paint (visible
  // primitives, targets, loose props, boundary walls; never the player's own capsule, model boxes or invisible
  // stand-ins), then the drawn model and decor meshes up to that distance (paintSurfaces.ts). One Ray, reused.
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  // Who fired the ball being tested: its own body, team-mates and anyone painted out let it through (no friendly
  // fire). In Practice only the player's own capsule is skipped.
  const shooter = useRef(0);
  // A guest's shot judged where people were (lag compensation): the ray skips everyone's bodies now.
  const rewinding = useRef(false);
  const paintFilter = useMemo(
    () => (c: RapierCollider) => {
      const idx = match?.byCollider.get(c.handle);
      if (idx !== undefined) return !rewinding.current && !match!.passesThrough(shooter.current, idx);
      // Mines and shields: only the other team's paint stops on them.
      const sensor = runtime.sensors.get(c.handle);
      if (sensor) {
        const team = runtime.gear?.teamOf(shooter.current) ?? 'pink';
        if (sensor.shield) return shieldStops(sensor.shield, team);
        return !!sensor.mine && sensor.mine.status !== 'gone' && rivalSides(sensor.mine.team, team);
      }
      return (c.parent()?.userData as { role?: string } | undefined)?.role !== 'player';
    },
    [match, runtime],
  );
  /**
   * Step 3b host, lag compensation: the nearest body a guest's shot meets within `limit` m, where everyone was
   * `rewind` s ago (when that guest saw them). Returns its participant index (distance in tmp.hit), or -1.
   */
  const rewoundPerson = (from: Vec3Like, dir: Vec3Like, limit: number, owner: number, rewind: number): number => {
    const history = net.history;
    if (!match || !history) return -1;
    const at = match.match.elapsed - rewind;
    let best = -1;
    let bestD = limit;
    for (let k = 0; k < match.participants.length; k++) {
      const q = match.participants[k];
      if (q.collider < 0 || match.passesThrough(owner, k) || !history.at(k, at, past) || past.out) continue;
      const c = world.getCollider(q.collider);
      const radius = (c?.shape as { radius?: number } | undefined)?.radius ?? 0.4;
      const d = segmentHitsCapsule(from.x, from.y, from.z, dir.x, dir.y, dir.z, bestD, past.x, past.y, past.z, past.height, radius);
      if (d >= 0 && d <= bestD) {
        best = k;
        bestD = d;
      }
    }
    if (best >= 0) tmp.hit.distance = bestD;
    return best;
  };

  const hitTest = (from: Vec3Like, dir: Vec3Like, length: number, index: number): SegmentHit | null => {
    shooter.current = pool.owner[index];
    ray.origin.x = from.x;
    ray.origin.y = from.y;
    ray.origin.z = from.z;
    ray.dir.x = dir.x;
    ray.dir.y = dir.y;
    ray.dir.z = dir.z;
    const rewind = hosting ? shotRewind[index] : 0;
    rewinding.current = rewind > 0;
    const hit = world.castRayAndGetNormal(ray, length, true, undefined, PAINT_RAY_GROUPS, undefined, undefined, paintFilter);
    rewinding.current = false;
    const surface = paintSurfaces.raycast(from, dir, hit ? hit.timeOfImpact : length);
    // Looks that answer to paint flying by (swings, balls in a pit); they never change what it hits.
    if (paintSweep.listeners.size) for (const seen of paintSweep.listeners) seen(from, dir, surface ? surface.distance : hit ? hit.timeOfImpact : length, colorOf(shooter.current));
    if (rewind > 0) {
      // A guest's shot: people where that guest saw them, if nearer than whatever else it meets.
      const k = rewoundPerson(from, dir, surface ? surface.distance : hit ? hit.timeOfImpact : length, shooter.current, rewind);
      const q = k >= 0 ? match!.participants[k] : null;
      const c = q ? world.getCollider(q.collider) : null;
      if (c) {
        tmp.collider = c;
        tmp.surface = false;
        tmp.hit.normal.x = -dir.x;
        tmp.hit.normal.y = -dir.y;
        tmp.hit.normal.z = -dir.z;
        return tmp.hit;
      }
    }
    if (surface) {
      tmp.collider = null;
      tmp.surface = true;
      tmp.surfaceGeometry = surface.geometry;
      tmp.surfaceMatrix.copy(surface.matrix);
      tmp.surfaceMotion = surface.motion;
      tmp.hit.distance = surface.distance;
      tmp.hit.normal.x = surface.normal.x;
      tmp.hit.normal.y = surface.normal.y;
      tmp.hit.normal.z = surface.normal.z;
      return tmp.hit;
    }
    if (!hit) return null;
    tmp.collider = hit.collider;
    tmp.surface = false;
    tmp.hit.distance = hit.timeOfImpact;
    const n = hit.normal;
    // A ray starting inside a shape reports no usable normal: face the paint back along the ball's path.
    if (hit.timeOfImpact === 0 || n.x * n.x + n.y * n.y + n.z * n.z < 0.5) {
      tmp.hit.normal.x = -dir.x;
      tmp.hit.normal.y = -dir.y;
      tmp.hit.normal.z = -dir.z;
    } else {
      tmp.hit.normal.x = n.x;
      tmp.hit.normal.y = n.y;
      tmp.hit.normal.z = n.z;
    }
    return tmp.hit;
  };

  /** A splat that counts on participant `person` (a player or bot): the match decides, droplets and a sound show it. */
  const splatPerson = (person: number, owner: number, p: Vector3, n: Vector3, dx: number, dz: number, drops: number) => {
    if (!match) return;
    const result = match.splat(person, owner, p, dx, dz);
    if (result === 'ignored' || result === 'friendly') return;
    runtime.burst(p, n, colorOf(owner), result === 'shielded' ? 5 : drops, result === 'shielded' ? 1.6 : 1);
    if (result === 'shielded') playDeflect(person === me ? null : p);
    else playPersonSplat(person === me ? null : p);
  };

  const onHit = (i: number, point: Vec3Like, normal: Vec3Like) => {
    const owner = pool.owner[i];
    const kind = pool.kind[i] as ShotKind;
    const team = colorOf(owner);
    const color = team;
    // Own scratch vectors: placeSplat and the targets use tmp.p / tmp.n themselves.
    const p = tmp.hp.set(point.x, point.y, point.z);
    const n = tmp.hn.set(normal.x, normal.y, normal.z).normalize();
    const collider = tmp.collider;
    const target = collider ? runtime.targets.get(collider.handle) : undefined;
    const person = collider && match ? match.byCollider.get(collider.handle) : undefined;
    const sensor = collider ? runtime.sensors.get(collider.handle) : undefined;
    if (guest) {
      // Step 3b: a guest's paint is only for show: droplets, splats and sounds where it lands; the host's copy of the
      // same shot decides who it splats, what it pops and what it wears down.
      runtime.lastHit.point.copy(p);
      runtime.lastHit.kind = sensor ? (sensor.shield ? 'shield' : 'mine') : person !== undefined ? 'participant' : tmp.surface ? 'surface' : 'collider';
      if (sensor || person !== undefined) {
        if (kind !== SHOT_KIND.balloon) runtime.burst(p, n, color, person !== undefined ? DROPLETS.perSplat : Math.min(6, KIND_DROPS[kind]));
        // (Behind a shield it bounces off: the host's word on it makes that sound.)
        if (person !== undefined && !isShielded(match!.participants[person].state)) playPersonSplat(person === me ? null : p, person);
        if (kind === SHOT_KIND.balloon) {
          paintGround(p.x, p.y, p.z, owner, balloonDef().splash);
          playBalloonBurst(tmp.hp.set(point.x, point.y, point.z));
        }
        return;
      }
      if (kind === SHOT_KIND.balloon) {
        paintGround(p.x, p.y, p.z, owner, balloonDef().splash);
        playBalloonBurst(tmp.hp.set(point.x, point.y, point.z));
        return;
      }
      const size = cosmeticSplatSize(kind, pool.power[i], pool.tag[i]);
      if (tmp.surface) {
        if (size > 0) {
          if (tmp.surfaceGeometry) placeDecal(p, n, tmp.surfaceGeometry, tmp.surfaceMatrix, team, size);
          else placeSplat(p, n, team, size);
        }
      } else if (collider) {
        const dynamic = movesWithBody(collider);
        if (!keepsPaint(collider.collisionGroups()) && !dynamic) return;
        if (!dynamic && size > 0) placeSplat(p, n, team, size);
      }
      runtime.burst(p, n, color, KIND_DROPS[kind]);
      if (kind !== SHOT_KIND.droplet || size > 0) playSplat(point, map, size);
      return;
    }
    if (sensor) {
      // Paint on a shield (it wears down and ripples) or a mine (other-team paint pops it harmlessly).
      runtime.lastHit.point.copy(p);
      runtime.lastHit.kind = sensor.shield ? 'shield' : 'mine';
      if (sensor.shield) gear.hitShield(sensor.shield, kind, owner, p.x, p.y, p.z, n);
      else if (sensor.mine) gear.hitMine(sensor.mine, kind, owner, p.x, p.y, p.z, n);
      if (kind !== SHOT_KIND.balloon) runtime.burst(p, n, color, Math.min(6, KIND_DROPS[kind]));
      return;
    }
    runtime.lastHit.point.copy(p);
    runtime.lastHit.kind = tmp.surface
      ? 'surface'
      : person !== undefined
        ? 'participant'
        : target
          ? 'target'
          : collider?.parent()?.isDynamic()
            ? 'loose'
            : keepsPaint(collider?.collisionGroups() ?? 0)
              ? 'collider'
              : 'boundary';
    if (person !== undefined && match) {
      // A player or bot: their paint state decides (the ray filter already let team-mates' paint through). A spawn
      // shield bounces the paint off in a few droplets.
      // Where it came from: the ball's horizontal travel (the velocity it had going into this step). Paint dropping
      // straight down falls back to the side it hit, and failing that to no direction.
      let dx = pool.vel[i * 3];
      let dz = pool.vel[i * 3 + 2];
      let len = Math.hypot(dx, dz);
      if (len < 0.5) {
        dx = -n.x;
        dz = -n.z;
        len = Math.hypot(dx, dz);
      }
      const ok = len > 1e-3;
      if (kind === SHOT_KIND.ball) splatPerson(person, owner, p, n, ok ? dx / len : 0, ok ? dz / len : 0, DROPLETS.perSplat);
      else gear.hitPerson(kind, owner, pool.power[i], pool.tag[i], pool.travelled(i), person, p.x, p.y, p.z, ok ? dx / len : 0, ok ? dz / len : 0, n);
      return;
    }
    if (target && kind === SHOT_KIND.balloon) {
      // Practice: a balloon splashes every target within reach (gear.splash → paint below).
      gear.hitSurface(kind, owner, 1, 0, p.x, p.y, p.z, 0, n);
      return;
    }
    if (target) {
      const result = target.hit(p, n);
      if (result !== 'ignored') {
        runtime.targetHits++;
        useGameStore.getState().addHit();
      }
      if (target.def.kind === 'buddy') {
        runtime.burst(p, n, color, DROPLETS.perSplat);
        playPersonSplat(p);
        playReaction(1000 + target.index, { speaker: 'bot', pitch: 1 + (target.index % 5) * 0.05 }, 'hit', p);
      }
      return;
    }
    // Gear paint: a balloon splashes (and paints the ground itself), droplets leave a splat only now and then, the
    // pump's pellets small ones, a charged drip a big one.
    const size = kind === SHOT_KIND.ball ? 1 : gear.hitSurface(kind, owner, pool.power[i], pool.tag[i], p.x, p.y, p.z, pool.travelled(i), n);
    if (kind === SHOT_KIND.balloon) return;
    if (tmp.surface) {
      // A drawn model or decor surface: a decal fitted to its real shape.
      if (size > 0) {
        if (tmp.surfaceGeometry) placeDecal(p, n, tmp.surfaceGeometry, tmp.surfaceMatrix, team, size);
        else placeSplat(p, n, team, size);
        match?.splatPlaced(owner);
      }
    } else if (collider) {
      const groups = collider.collisionGroups();
      const dynamic = movesWithBody(collider);
      // Boundary walls stop paint without a trace: there is nothing drawn there to splat.
      if (!keepsPaint(groups) && !dynamic) return;
      // Loose props and elevator cabins get droplets but no splat (it would not move with them).
      if (!dynamic && size > 0) {
        placeSplat(p, n, team, size);
        match?.splatPlaced(owner);
      }
    }
    runtime.burst(p, n, color, KIND_DROPS[kind]);
    if (kind !== SHOT_KIND.droplet || size > 0) playSplat(point, map, size);
  };

  /** Launches one ball for `owner` from `origin` along unit `dir`, tinted with the owner's team paint. */
  /** Turns `fwd` (the camera's forward) into the direction from `origin` to the point the camera's ray hits. */
  const aimRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const aimFromEye = (origin: Vec3Like, fwd: Vector3) => {
    aimRay.origin.x = camera.position.x;
    aimRay.origin.y = camera.position.y;
    aimRay.origin.z = camera.position.z;
    aimRay.dir.x = fwd.x;
    aimRay.dir.y = fwd.y;
    aimRay.dir.z = fwd.z;
    const far = 80;
    const hit = world.castRay(aimRay, far, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, PAINT_RAY_GROUPS, undefined, undefined, (c) => c.handle !== eye.collider);
    // Never aim at something between the camera and the character (it would shoot backwards).
    const toEye = (origin.x - camera.position.x) * fwd.x + (origin.y - camera.position.y) * fwd.y + (origin.z - camera.position.z) * fwd.z;
    const d = hit && hit.timeOfImpact > toEye + 0.5 ? hit.timeOfImpact : far;
    fwd.set(camera.position.x + fwd.x * d - origin.x, camera.position.y + fwd.y * d - origin.y, camera.position.z + fwd.z * d - origin.z).normalize();
  };

  /** One Paint Popper ball (player or bot); every `luckyEvery`-th is a sparkly Lucky Glob. Returns whether it was. */
  const launch = (origin: Vec3Like, dir: Vec3Like, owner: number, offset: Vec3Like | null) => {
    tmp.vel.x = dir.x * PAINT.muzzleSpeed;
    tmp.vel.y = dir.y * PAINT.muzzleSpeed;
    tmp.vel.z = dir.z * PAINT.muzzleSpeed;
    const lucky = gear.starterShot(owner);
    spawnShot(origin, tmp.vel, owner, lucky ? SHOT_KIND.lucky : SHOT_KIND.ball, 1, 0, Infinity, offset);
    if (lucky) playGearFx('lucky', owner === me ? null : origin);
    // Step 3b: a guest's own ball, for the host to launch too.
    if (guest && owner === me) net.fire({ gear: 'splatShot', lucky, charge: 0, seed: 0, ox: origin.x, oy: origin.y, oz: origin.z, dx: dir.x, dy: dir.y, dz: dir.z });
    return lucky;
  };
  /** Any projectile (a paintball, a pellet, a droplet, a drip, a balloon) for `owner` with velocity `vel`. */
  const spawnShot = (origin: Vec3Like, vel: Vec3Like, owner: number, kind: ShotKind, power: number, tag: number, life: number, offset: Vec3Like | null) => {
    const slot = pool.spawn(origin, vel, owner, kind, power, tag, life);
    shotRewind[slot] = hosting ? net.rewind : 0;
    muzzleOffset[slot * 3] = offset ? offset.x : 0;
    muzzleOffset[slot * 3 + 1] = offset ? offset.y : 0;
    muzzleOffset[slot * 3 + 2] = offset ? offset.z : 0;
    ballMesh.setColorAt(slot, kind === SHOT_KIND.lucky ? paints.lucky(colorOf(owner)) : paints.plain(colorOf(owner)));
    if (ballMesh.instanceColor) ballMesh.instanceColor.needsUpdate = true;
    // Step 3b: guests fly every shot the host launches themselves (the host still decides what it hits).
    if (hosting)
      net.shotsOut.push({ owner, kind, fromGuest: net.forGuest, power, tag, life, ox: origin.x, oy: origin.y, oz: origin.z, vx: vel.x, vy: vel.y, vz: vel.z });
    return slot;
  };

  /** Paint splashed on the ground round (x, y, z): a few big splats and a burst of droplets (for show only). */
  const paintGround = (x: number, y: number, z: number, owner: number, radius: number) => {
    const team = colorOf(owner);
    tmp.hp.set(x, y, z);
    tmp.hn.set(0, 1, 0);
    const look = splashLook(radius, GEAR.splashSplats, GEAR.splashSplatSize, DROPLETS.perPop);
    runtime.burst(tmp.hp, tmp.hn, team, look.droplets, look.speed);
    for (let k = 0; k < look.splats; k++) {
      const a = (k / look.splats) * Math.PI * 2 + Math.random();
      const r = radius * splashRing(k, look.splats, Math.random());
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      const gy = surfaceHeightAt(map, px, pz, y + 0.6);
      if (gy === undefined || Math.abs(gy - y) > 1.2) continue;
      placeSplat(tmp.p.set(px, gy, pz), tmp.n.set(0, 1, 0), team, k === 0 ? look.size * 1.3 : look.size);
    }
  };
  /** Where participant `owner`'s blaster tip is drawn, as an offset from `origin` (null: draw from `origin`). */
  const muzzleOffsetFor = (owner: number, origin: Vec3Like): Vec3Like | null => {
    if (!runtime.muzzleOf?.(owner, tmp.muzzleAt)) return null;
    tmp.muzzleOff.set(tmp.muzzleAt.x - origin.x, tmp.muzzleAt.y - origin.y, tmp.muzzleAt.z - origin.z);
    // Only a short reach (a bad rig position must not draw paint flying in from far away).
    return tmp.muzzleOff.lengthSq() < 4 ? tmp.muzzleOff : null;
  };
  /**
   * Step 3b host: a guest's own shot (it drew it already), launched here with the same seed so it really counts.
   * The host decides: the round must be on (or the shot fired before a pause: its paint then waits in the air with
   * the rest), the shot must start near the guest's body here, keep to the fire rate and the Paint Popper's tank, and
   * a pickup blaster must really be in that guest's hands with paint left. Lucky Globs are counted here. Its hits are
   * judged where the guest saw people (lag compensation, at most `NET.maxRewind` back).
   */
  const hostFire = (index: number, f: FireMsg) => {
    if (!match) return;
    const stats = net.fireStats;
    if (!match.running) {
      const s = useGameStore.getState();
      const paused = s.phase === 'playing' && s.net.started && (!!s.net.pausedBy || match.frozen);
      if (!paused || !pausedFire(f.t, match.match.elapsed, NET.pauseSlack)) {
        stats.pause++;
        return;
      }
    }
    const q = match.participants[index];
    if (!q || isOut(q.state)) return;
    if (!match.mayFire(index)) {
      stats.role++;
      return;
    }
    const d = net.drives.get(index);
    // Near where it is believed to be (its newest pose) or where it is drawn here.
    const g = d?.guard.position;
    if (!nearBody(f.ox, f.oy, f.oz, q.feet.x, q.feet.y, q.feet.z, q.height, NET.fireReach) && !(g && nearBody(f.ox, f.oy, f.oz, g.x, g.y, g.z, q.height, NET.fireReach))) {
      stats.reach++;
      return;
    }
    const origin = tmp.netOrigin.set(f.ox, f.oy, f.oz);
    tmp.netDir.set(f.dx, f.dy, f.dz);
    if (f.gear === 'splatShot') {
      const ok = d ? d.gate.starter(f.t) : 'ok';
      if (ok !== 'ok') {
        stats[ok]++;
        return;
      }
    } else if (isMainGear(f.gear)) {
      const main = gear.people[index]?.inv.main;
      if (!main || main.id !== f.gear || main.paint <= 0) {
        stats.gear++;
        return;
      }
      if (d && d.gate.main(f.t, blasterDef(f.gear as MainGearId).fireRate) !== 'ok') {
        stats.rate++;
        return;
      }
    } else return;
    const offset = muzzleOffsetFor(index, origin);
    net.forGuest = true;
    net.rewind = rewindFor(match.match.elapsed, f.t, net.interpDelay, net.rewindCap);
    stats.lastWantMs = Math.round(rewindFor(match.match.elapsed, f.t, net.interpDelay, Infinity) * 1000);
    stats.lastRewindMs = Math.round(net.rewind * 1000);
    try {
      if (f.gear === 'splatShot') {
        // The host counts the Lucky Globs itself.
        const lucky = gear.starterShot(index);
        tmp.vel.x = f.dx * PAINT.muzzleSpeed;
        tmp.vel.y = f.dy * PAINT.muzzleSpeed;
        tmp.vel.z = f.dz * PAINT.muzzleSpeed;
        spawnShot(origin, tmp.vel, index, lucky ? SHOT_KIND.lucky : SHOT_KIND.ball, 1, 0, Infinity, offset ? { x: offset.x, y: offset.y, z: offset.z } : null);
        playFire(origin, pitchOf(index));
      } else gear.shootFor(index, f.gear as MainGearId, f.charge, origin, tmp.netDir, offset ? { x: offset.x, y: offset.y, z: offset.z } : null, f.seed);
    } finally {
      net.forGuest = false;
      net.rewind = 0;
    }
    stats.ok++;
    match.fired(index);
  };
  // The gear's view of the world: projectiles, splats on people, walls in the way, ground paint, pushes, effects.
  const losRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const peopleFilter = useMemo(() => (c: RapierCollider) => !match?.byCollider.has(c.handle) && (c.parent()?.userData as { role?: string } | undefined)?.role !== 'player', [match]);
  useEffect(() => {
    gear.host = {
      spawn: (o, v, owner, kind, power, tag, life, offset) => {
        spawnShot(o, v, owner, kind, power, tag, life, offset);
        if (kind !== SHOT_KIND.balloon && kind !== SHOT_KIND.pellet) playGearShot(SHOT_GEAR[kind], owner === me ? null : o, power, owner);
      },
      splat: (victim, shooter, x, y, z, dx, dz) => {
        const pt = tmp.p.set(x, y, z);
        splatPerson(victim, shooter, pt, tmp.n.set(-dx, 0.4, -dz).normalize(), dx, dz, DROPLETS.perSplat);
      },
      clear: (ax, ay, az, bx, by, bz) => {
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-3) return true;
        losRay.origin.x = ax;
        losRay.origin.y = ay;
        losRay.origin.z = az;
        losRay.dir.x = dx / len;
        losRay.dir.y = dy / len;
        losRay.dir.z = dz / len;
        const hit = world.castRay(losRay, len, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, PAINT_RAY_GROUPS, undefined, undefined, peopleFilter);
        return !hit || hit.timeOfImpact >= len - 0.05;
      },
      paint: (x, y, z, owner, radius) => {
        // A splash: a few big splats on the ground round it, and a big burst of droplets.
        paintGround(x, y, z, owner, radius);
        match?.splatPlaced(owner);
        // Practice targets in reach count a hit each.
        if (!match)
          for (const t of runtime.targets.values()) {
            if (t.position().distanceTo(tmp.hp.set(x, y, z)) > radius + 0.4) continue;
            if (t.hit(t.position().clone(), tmp.hn.set(0, 1, 0)) !== 'ignored') {
              runtime.targetHits++;
              useGameStore.getState().addHit();
            }
          }
      },
      push: (victim, vx, vz) => {
        const k = match?.participants[victim]?.knock;
        if (!k) return;
        if (!k.pending) {
          k.x = k.z = 0;
          k.y = -1;
        }
        k.x += vx;
        k.z += vz;
        const l = Math.hypot(k.x, k.z);
        if (l > GEAR.hosePushMax) {
          k.x *= GEAR.hosePushMax / l;
          k.z *= GEAR.hosePushMax / l;
        }
        k.pending = true;
      },
      fx: (kind, x, y, z, owner) => {
        // Step 3b: guests hear (and see) the gear's moments too; the ones they make themselves stay at home.
        if (hosting && NET_FX.has(kind)) {
          net.eventsOut.push({ k: 'fx', f: kind, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), o: owner });
          if (kind === 'minePop') net.eventsOut.push({ k: 'paint', x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), o: owner, r: mineSplash });
        }
        // What the player does with their own hands is heard right here; what goes off out there, from there.
        playGearFx(kind, owner === me && IN_HAND.has(kind) ? null : { x, y, z }, owner);
        if (kind === 'shieldPop' || kind === 'mineFizzle' || kind === 'appear') {
          tmp.hp.set(x, y, z);
          tmp.hn.set(0, 1, 0);
          runtime.burst(tmp.hp, tmp.hn, kind === 'appear' ? '#ffffff' : colorOf(owner >= 0 ? owner : me), kind === 'appear' ? 10 : 14, 1.4);
        }
      },
    };
    return () => {
      gear.host = NO_HOST;
    };
  });

  // Bots fire through the same pool: real paintballs with the same flight, hits and splats as the player's.
  useEffect(() => {
    runtime.launch = (origin, dir, owner) => {
      launch(origin, dir, owner, null);
      playFire(origin, pitchOf(owner));
    };
    return () => {
      runtime.launch = () => {};
    };
  });

  /** Step 3b host: what a guest asked for (it may not decide these on its own device). */
  const hostAct = (index: number, act: ActMsg) => {
    if (!match) return;
    const q = match.participants[index];
    if (!q) return;
    const running = match.running && !isOut(q.state) && !match.held(index);
    if (act.a === 'extra') {
      if (!running) return;
      const [ox, oy, oz] = act.o;
      const [fx, fy, fz] = act.f;
      tmp.netOrigin.set(ox, oy, oz);
      tmp.netDir.set(fx, fy, fz).normalize();
      if (gear.useExtra(index, tmp.netOrigin, tmp.netDir, act.yaw)) match.fired(index);
    } else if (act.a === 'choose') gear.choose(index, act.how);
    else if (act.a === 'swap') {
      // Latched a moment: the guest's body here is a moment behind where it saw itself on the item.
      if (gear.people[index]) gear.people[index].swapLatch = GEAR.swapLatch;
    } else if (act.a === 'stomp' || act.a === 'shield') {
      // Only the skill this person's character has, not before its cooldown, and not while painted out or paused.
      const skill = act.a === 'stomp' ? 'stomp' : 'bubbleShield';
      const owned = q.entry.character ? getCharacter(q.entry.character).skill : null;
      if (!running || !net.skills.take(index, skill, owned, match.match.elapsed, SKILLS[skill].cooldown)) {
        net.fireStats.skillsRefused++;
        return;
      }
      if (act.a === 'shield') {
        match.grantShield(index, Math.min(act.t, SKILL_TUNING.shieldTime));
        return;
      }
      const clear = (o: { feet: Vector3 }) => gear.host.clear(act.x, act.y + 0.5, act.z, o.feet.x, o.feet.y + 0.5, o.feet.z);
      match.stomp(index, act.x, act.y, act.z, stompKnock, clear);
    } else if (act.a === 'pad') {
      // A guest's bounce pad: everyone else sees it (near its body only: as drawn here, or its newest pose). Its
      // first bounce may already be in the poses that arrived with it, so height counts only as far as a bounce goes.
      const g = net.drives.get(index)?.guard.position;
      const lift = NET.fireReach + SKILL_TUNING.padLaunch ** 2 / (2 * Math.abs(PHYSICS.gravity[1]));
      const at = (x: number, y: number, z: number) => Math.hypot(act.x - x, act.z - z) <= NET.fireReach && y >= act.y - 1 && y <= act.y + lift;
      const near = Number.isFinite(act.x + act.y + act.z) && (at(q.feet.x, q.feet.y, q.feet.z) || (!!g && at(g.x, g.y, g.z)));
      if (!running || !near) {
        net.fireStats.padsRefused++;
        return;
      }
      net.fireStats.pads++;
      const c = q.entry.character ? getCharacter(q.entry.character) : null;
      match.showSkill('pad', index, act.x, act.y, act.z, c?.skill === 'bouncePad' ? SKILLS.bouncePad.duration : 0);
    }
  };

  useBeforePhysicsStep(() => {
    const dt = PHYSICS.timeStep;
    const inp = input.current;
    const reloadPressed = inp.reloadPresses !== reloadSeen.current;
    reloadSeen.current = inp.reloadPresses;
    // A click shorter than one physics step still fires: a press since the last step counts as holding for this one.
    const tapped = inp.triggerPresses !== triggerSeen.current;
    triggerSeen.current = inp.triggerPresses;
    // In Team Splat nothing moves while the match is paused (Esc) or over, and nobody fires while painted out.
    const paused = !!match && !match.running;
    // Knocked off balance by a stomp: no firing for a moment either.
    const canFire = !match || (!paused && !isOut(match.player.state) && !match.stunned(me) && match.mayFire(me));
    if (!canFire) inp.pulses = 0;
    // Step 3b host: guests' own shots and requests (extra items, slot keys, swaps, stomps, bubble shields).
    if (hosting) {
      for (const f of net.fireIn) hostFire(f.index, f.msg);
      net.fireIn.length = 0;
      for (const { index, act } of net.actsIn) hostAct(index, act);
      net.actsIn.length = 0;
    }
    // Paused: the tank (and a refill in progress) waits too, and paint in flight hangs where it is. Paused (Esc),
    // getting ready or over: a charge or spin-up is lost and gear keys pressed meanwhile are dropped, so nothing goes
    // off on resume. (A test script holding the match still keeps its presses for when it lets it run, like Player.)
    if (paused) {
      inp.autoHeld = false;
      autoAim.onTarget = false;
      // Forget the last target too, so Resume can't fire a stray ball within keepFor.
      auto.trigger.held = false;
      auto.trigger.lostFor = Infinity;
      if (!match.frozen) {
        inp.gear.length = 0;
        if (!spectator) gear.cancel(me);
      }
      return;
    }
    if (!spectator) playerStep(dt, inp, canFire, tapped, reloadPressed);
    else {
      // A spectator has no trigger to hold and no crosshair to slow.
      inp.autoHeld = false;
      autoAim.onTarget = false;
      auto.trigger.held = false;
      auto.trigger.lostFor = Infinity;
    }
    gearWorldStep(dt);
  });

  // Step 3c auto-splat (touch only): who the crosshair is on, checked each physics step (one sight ray for the pick).
  // Pooled, so a physics step allocates nothing: `pool` keeps one candidate object per participant seen so far,
  // `candidates` is this step's list of them.
  const auto = useMemo(() => ({ trigger: freshAutoTrigger(), pool: [] as AutoCandidate[], candidates: [] as AutoCandidate[], ray: new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), fwd: new Vector3() }), [rapier]);
  // Nothing keeps the crosshair slowed after the round's paint system is gone.
  useEffect(
    () => () => {
      autoAim.onTarget = false;
      input.current.autoHeld = false;
    },
    [input],
  );
  const autoStep = (dt: number, inp: typeof input.current, canFire: boolean, usingMain: boolean, mine: (typeof gear.people)[number]) => {
    const s = useGameStore.getState();
    // Never in Hide-and-Seek: the trigger pulling itself would give hidden players away.
    const enabled = !!match && match.mode !== 'hide' && !spectator && canFire && s.touchMode && s.pointerLocked && controlsFeatures(s.controls, s.autoSplat).autoSplat;
    let onTarget = false;
    const def = usingMain && mine.inv.main ? blasterDef(mine.inv.main.id) : GEAR_DEFS.splatShot;
    if (enabled && match) {
      const list = fillAutoCandidates(match.participants, me, match.mode, isTargetable, auto.pool, auto.candidates);
      const fwd = auto.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const pick = pickAutoTarget(camera.position, fwd, list, autoReach(blasterReach(def)));
      let c: AutoCandidate | null = null;
      if (pick) for (const x of list) if (x.index === pick.index) c = x;
      if (pick && c) {
        const len = pick.distance;
        const r = auto.ray;
        r.origin.x = camera.position.x;
        r.origin.y = camera.position.y;
        r.origin.z = camera.position.z;
        r.dir.x = (c.x - camera.position.x) / len;
        r.dir.y = (c.y - camera.position.y) / len;
        r.dir.z = (c.z - camera.position.z) / len;
        const clear = len - c.radius;
        const hit = world.castRay(r, clear, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, PAINT_RAY_GROUPS, undefined, undefined, peopleFilter);
        const q = match.participants[c.index];
        // Someone crouched down in a ball pit is hidden from a distance, like for the bots.
        const hidden = hiddenInPit(map.ballPits, q.feet.x, q.feet.y, q.feet.z, q.look.crouched || q.look.special === 'slide', camera.position.x, camera.position.y, camera.position.z, match.sinceShot(c.index));
        onTarget = !hidden && (!hit || hit.timeOfImpact >= clear - 0.05) && !paintSurfaces.blocked(r.origin, r.dir, clear);
      }
    }
    const ready = usingMain ? (mine.inv.main?.paint ?? 0) > 0 : runtime.tank.shots > 0 && runtime.tank.reloading === 0;
    inp.autoHeld = autoTrigger(auto.trigger, { onTarget, mode: def.mode, charge: mine.charge, ready, enabled, dt });
    autoAim.onTarget = enabled && onTarget;
  };

  /** This device's player's part of a physics step: gear keys, the tank, firing. */
  const playerStep = (dt: number, inp: typeof input.current, canFire: boolean, tapped: boolean, reloadPressed: boolean) => {
    // Gear keys: 1 / 2 / wheel / Q pick the blaster, G (or right mouse) uses the extra item, F swaps for the item
    // underfoot. Not while painted out or knocked off balance.
    const mine = gear.people[me];
    const origin = eye.ready ? eye.position : tmp.origin.copy(camera.position);
    for (const a of inp.gear) {
      if (a === 'swap') {
        if (guest) net.act({ a: 'swap' });
        else mine.wantSwap = true;
      } else if (a === 'extra') {
        if (!canFire) continue;
        tmp.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
        const yaw = Math.atan2(-tmp.fwd.x, -tmp.fwd.z);
        // Step 3b: a guest's balloon, mine or shield is the host's to place (everyone sees the same one).
        if (guest) {
          if (mine.inv.extra) net.act({ a: 'extra', o: [origin.x, origin.y, origin.z], f: [tmp.fwd.x, tmp.fwd.y, tmp.fwd.z], yaw });
        } else if (gear.useExtra(me, origin, tmp.fwd, yaw)) match?.fired(me);
      } else {
        gear.choose(me, a);
        if (guest) net.act({ a: 'choose', how: a });
      }
    }
    inp.gear.length = 0;
    const third = useGameStore.getState().thirdPerson && !!eye.rig;
    const usingMain = mine.inv.active === 'main' && !!mine.inv.main;
    autoStep(dt, inp, canFire, usingMain, mine);
    const pull = triggerDown(inp) || tapped;
    const before = runtime.tank;
    // The Paint Popper's tank keeps refilling while a pickup blaster is in hand (but only fires when it is held).
    const r = stepTank(
      before,
      { triggerHeld: !usingMain && canFire && pull, reloadPressed, pulses: usingMain ? 0 : inp.pulses },
      dt,
      tanks.get(eye.fireBoost),
    );
    runtime.tank = r.state;
    inp.pulses -= r.pulsesUsed;
    if (r.state.reloading > 0 && before.reloading <= 0) playRefillStart();
    if (r.refilled) playRefill();
    // Holding the trigger while the Paint Popper refills: it sputters (a cough and a dribble at the muzzle).
    if (sputterDue(sputter, !usingMain && canFire && pull && r.state.reloading > 0, dt, GEAR.sputterEvery)) {
      playSputter();
      tmp.hp.set(origin.x + runtime.muzzleOffset.x, origin.y + runtime.muzzleOffset.y, origin.z + runtime.muzzleOffset.z);
      tmp.hn.set(0, -1, 0);
      runtime.burst(tmp.hp, tmp.hn, colorOf(me), 3, 0.6);
    }
    if (usingMain) {
      // A pickup blaster: its own trigger (pump, spin-up, stream, charge) and limited paint (gearRuntime.ts).
      tmp.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      let offset: Vec3Like = runtime.muzzleOffset;
      if (third) {
        aimFromEye(origin, tmp.fwd);
        eye.rig!.muzzleWorld(tmp.s);
        offset = tmp.hp.subVectors(tmp.s, origin);
      }
      // Painted out or knocked off balance: the charge or spin-up is lost and nothing fires (not even a release).
      if (!canFire) gear.cancel(me);
      else {
        const t = gear.trigger(me, pull, inp.pulses, dt, origin, tmp.fwd, offset);
        inp.pulses -= t.pulsesUsed;
        if (t.fired > 0) {
          runtime.shotsFired += t.fired;
          eye.shots += t.fired;
          match?.fired(me);
        }
      }
      // Pressure building in the Long Drip, and the Buzz Blaster's barrels turning.
      if (mine.charge > 0) playCharge(mine.charge);
      if (mine.trig.spin > 0) playSpin(mine.trig.spin);
    } else {
      mine.moveScale = 1;
      mine.charge = 0;
    }
    eye.moveScale = mine.moveScale;
    eye.charge = mine.charge;
    for (let k = 0; k < r.fired; k++) {
      tmp.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      if (third) {
        // Third person: the camera sits behind the shoulder, so aim at what the crosshair ray hits and send the
        // paint there from the eye. It is drawn leaving the character's own blaster.
        aimFromEye(origin, tmp.fwd);
        eye.rig!.muzzleWorld(tmp.s);
        tmp.hp.subVectors(tmp.s, origin);
      }
      spreadDirection(tmp.fwd, PAINT.spread, Math.random(), Math.random(), tmp.dir);
      // Drawn starting at the blaster's muzzle: the muzzle's offset from the camera, measured in the same frame.
      launch(origin, tmp.dir, me, third ? tmp.hp : runtime.muzzleOffset);
      runtime.shotsFired++;
      eye.shots++;
      match?.fired(me);
      playFire(null, pitchOf(me) * (eye.fireBoost > 1 ? 1.06 : 1));
    }
    const refilling = r.state.reloading > 0;
    if (r.state.shots !== before.shots || refilling !== before.reloading > 0) useGameStore.getState().setTank(r.state.shots, refilling);
  };

  /** The rest of a physics step: the gear world, and every ball in flight. */
  const gearWorldStep = (dt: number) => {
    // The gear world: everyone's body, drops when painted out, pickups, mines, shields. Step 3b: a guest's is the
    // host's (net/NetGuest.tsx puts it in place); here its timers only keep moving for drawing, and the paint the host
    // launched for everyone else flies here too.
    if (guest) {
      stepMirror(gear, dt);
      for (const sh of net.shotsIn) {
        net.shotPool.push(sh);
        if (sh.fromGuest && sh.owner === me) continue; // drawn when fired here
        match?.sawShot(sh.owner);
        tmp.vel.x = sh.vx;
        tmp.vel.y = sh.vy;
        tmp.vel.z = sh.vz;
        tmp.netOrigin.set(sh.ox, sh.oy, sh.oz);
        const off = muzzleOffsetFor(sh.owner, tmp.netOrigin);
        spawnShot(tmp.netOrigin, tmp.vel, sh.owner, sh.kind as ShotKind, sh.power, sh.tag, sh.life, off ? { x: off.x, y: off.y, z: off.z } : null);
        if (sh.kind === SHOT_KIND.ball || sh.kind === SHOT_KIND.lucky) playFire(tmp.netOrigin, pitchOf(sh.owner));
        else if (sh.kind !== SHOT_KIND.balloon && sh.kind !== SHOT_KIND.pellet) playGearShot(SHOT_GEAR[sh.kind as ShotKind], tmp.netOrigin, sh.power, sh.owner);
        if (sh.kind === SHOT_KIND.lucky) playGearFx('lucky', tmp.netOrigin);
      }
      net.shotsIn.length = 0;
    } else if (match) {
      const ps = match.participants;
      for (let k = 0; k < ps.length; k++) {
        const q = ps[k];
        const out = isOut(q.state);
        const wasOut = gear.bodies[k].out;
        // (Sides change in Hide-and-Seek: whoever is found seeks.)
        gear.bodies[k].team = match.sides[k];
        gear.setBody(k, q.feet.x, q.feet.y, q.feet.z, q.height, out);
        if (out && !wasOut && q.collider >= 0) gear.paintedOut(k);
      }
    } else if (eye.ready) gear.setBody(0, eye.feet.x, eye.feet.y, eye.feet.z, 1.7, false);
    if (!guest) gear.step(dt);
    if (eye.refusals !== refusalsSeen.current) {
      refusalsSeen.current = eye.refusals;
      if (!spectator) gear.note(eye.refusedFor);
    }
    if (match?.hideoutWarning(dt)) gear.note(FLAG_SLIPPING);
    if (!spectator && gear.hudSerial !== hudSeen.current) {
      hudSeen.current = gear.hudSerial;
      const h = gear.playerHud();
      useGameStore.getState().setGear({ ...h, toast: { n: gear.toast.serial, text: gear.toast.text } });
    }

    if (pool.count > 0) pool.step(dt, PAINT.gravity, hitTest, onHit, PAINT.maxFlightTime, PLAYER.killY);
  };

  useFrame((_, rawDt) => {
    // Same blend as the Player's camera (see Player.tsx): how far we are into the next physics step.
    sinceStep.current = (sinceStep.current + Math.min(Math.max(rawDt, 0), 0.5)) % PHYSICS.timeStep;
    const alpha = sinceStep.current / PHYSICS.timeStep;
    const dt = Math.min(rawDt, 0.1);
    carryDecals(decals.meshes);
    // Droplets age by the physics' clamp (bursts arrive per physics step), or slow frames pile them up (nearFade.ts).
    const dropDt = dropletStep(rawDt);
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;

    // The player's character holds the blaster in hand (third person); the Long Drip's charge zooms the view in.
    const held = spectator ? 'splatShot' : activeGear(gear.people[me].inv);
    if (!spectator) eye.rig?.holdGear(match?.hidden(me) ? 'none' : held, colorOf(me));
    const cam = camera as PerspectiveCamera;
    if (cam.isPerspectiveCamera) {
      const base = (cam.userData.baseFov as number | undefined) ?? (cam.userData.baseFov = cam.fov);
      const want = held === 'longDrip' && !thirdPerson ? base + (GEAR.zoomFov - base) * eye.charge : base;
      if (Math.abs(cam.fov - want) > 0.01) {
        cam.fov += (want - cam.fov) * Math.min(1, dt * 12);
        if (Math.abs(cam.fov - want) < 0.05) cam.fov = want;
        cam.updateProjectionMatrix();
      }
    }

    if (pool.count > 0 || ballMesh.userData.wasLive) {
      for (let i = 0; i < pool.capacity; i++) {
        if (!pool.alive[i]) {
          ballMesh.setMatrixAt(i, ZERO);
          continue;
        }
        const o = i * 3;
        const age = pool.age[i] + alpha * PHYSICS.timeStep;
        const blend = Math.max(0, 1 - age / PAINT.muzzleBlend);
        tmp.p.set(
          pool.prev[o] + (pool.pos[o] - pool.prev[o]) * alpha + muzzleOffset[o] * blend,
          pool.prev[o + 1] + (pool.pos[o + 1] - pool.prev[o + 1]) * alpha + muzzleOffset[o + 1] * blend,
          pool.prev[o + 2] + (pool.pos[o + 2] - pool.prev[o + 2]) * alpha + muzzleOffset[o + 2] * blend,
        );
        const kind = pool.kind[i];
        const sc = KIND_SCALE[kind] ?? 1;
        if (kind === SHOT_KIND.balloon) {
          // A wobbly water balloon.
          const w = Math.sin(age * 16 + i) * 0.12;
          tmp.m.makeScale(sc * (1 + w), sc * (1.12 - w), sc * (1 + w));
        } else if (kind === SHOT_KIND.drip) {
          const k2 = sc * (0.6 + 0.6 * pool.power[i]);
          tmp.m.makeScale(k2, k2 * 1.25, k2);
        } else tmp.m.makeScale(sc, sc, sc);
        // Never drawn right in front of the eye (a ball passing the camera would fill the screen).
        const near = nearCameraScale(Math.hypot(tmp.p.x - cx, tmp.p.y - cy, tmp.p.z - cz));
        if (near < 1) tmp.m.scale(tmp.s.setScalar(near));
        tmp.m.setPosition(tmp.p.x, tmp.p.y, tmp.p.z);
        ballMesh.setMatrixAt(i, tmp.m);
      }
      ballMesh.instanceMatrix.needsUpdate = true;
      ballMesh.userData.wasLive = pool.count > 0;
    }

    const d = drops;
    if (d.live > 0) {
      d.live = 0;
      for (let i = 0; i < DROPLETS.pool; i++) {
        if (d.life[i] <= 0) continue;
        d.life[i] -= dropDt;
        if (d.life[i] <= 0) {
          d.mesh.setMatrixAt(i, ZERO);
          continue;
        }
        d.live++;
        const o = i * 3;
        d.vel[o + 1] -= PAINT.gravity * dropDt;
        d.pos[o] += d.vel[o] * dropDt;
        d.pos[o + 1] += d.vel[o + 1] * dropDt;
        d.pos[o + 2] += d.vel[o + 2] * dropDt;
        const near = nearCameraScale(Math.hypot(d.pos[o] - cx, d.pos[o + 1] - cy, d.pos[o + 2] - cz));
        const s = d.size[i] * Math.min(1, d.life[i] / (DROPLETS.life * 0.5)) * near;
        tmp.m.makeScale(s, s, s).setPosition(d.pos[o], d.pos[o + 1], d.pos[o + 2]);
        d.mesh.setMatrixAt(i, tmp.m);
      }
      d.mesh.instanceMatrix.needsUpdate = true;
    }
  });

  // The HUD shows this map's tank and balloons; push them on mount so the store can never disagree with the game.
  useEffect(() => {
    useGameStore.getState().syncPaintHud(runtime.tank.shots, runtime.tank.reloading > 0, runtime.balloonsPopped);
  }, [runtime]);

  useEffect(() => {
    // The DEV check is static, so production builds drop the hooks module's paint part too.
    if (__SPLAT_TESTHOOKS__)
      return exposePaintTestHooks({
        runtime,
        input,
        splatsVisible: () => splatMesh.count + decals.ring.used,
        inFlight: () => pool.count,
      });
  }, [runtime, input, splatMesh, pool]);
  useEffect(() => {
    if (__SPLAT_TESTHOOKS__) return exposeGearTestHooks(gear, input);
  }, [gear, input]);
  useEffect(() => {
    if (__SPLAT_TESTHOOKS__) return exposeSoundTestHooks(map);
  }, [map]);

  /** A few droplets where paint nudged a playground thing. */
  const onNudge = useMemo(
    () => (x: number, y: number, z: number, color: string) => {
      runtime.burst(tmp.hp.set(x, y, z), tmp.hn.set(0, 1, 0), color, 4);
    },
    [runtime, tmp],
  );
  const decorDensity = useGameStore((s) => tierSettings(s.quality, s.lowFx).decorDensity);

  return (
    <>
      <MapPlay map={map} match={match} eye={eye} density={decorDensity} onPaint={onNudge} />
      <primitive object={ballMesh} />
      <primitive object={splatMesh} />
      <primitive object={decals.group} />
      <primitive object={drops.mesh} />
      {/* The first-person blaster; in third person the character holds its own. */}
      {!thirdPerson && !spectator && !hider && <Blaster runtime={runtime} gear={gear} />}
      {/* Step 2.6: pickups, dropped gear, mines and shields. */}
      <GearWorld gear={gear} runtime={runtime} />
      {/* Balloons and practice buddies are for Practice; Team Splat keeps the field clear for the two teams. */}
      {map.targets?.length && !match ? <Targets targets={map.targets} runtime={runtime} /> : null}
      {/* Team Splat's paint-bots fire through this paint system's pool (runtime.launch). Step 3b: on the host they
          also move the guests' players (from their poses); a guest draws everyone else from the host's snapshots. */}
      {match && !guest && <Bots match={match} runtime={runtime} movers={movers} />}
      {match && guest && <Puppets match={match} runtime={runtime} />}
      {match && hosting && <NetHost match={match} runtime={runtime} />}
      {match && guest && <NetGuest match={match} runtime={runtime} paintGround={paintGround} />}
      {/* Footsteps, bounces, blasters switched and skills going off, for everyone; and the listener. */}
      <Soundscape map={map} match={match} eye={eye} gear={gear} />
      {/* Step 3b: the others' stomp rings and bounce pads. */}
      {match && (hosting || guest) && <SkillShows match={match} />}
    </>
  );
}
