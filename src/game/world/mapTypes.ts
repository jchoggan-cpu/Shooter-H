import type { CarouselDef } from './detail/carousel';
import type { EscalatorDef } from './detail/escalator';
import type { PropDef } from './detail/propTypes';
import type { CullDef } from './detail/seen';

/**
 * Maps are plain data: a list of primitive solids plus a theme. Keeping them as data means a new
 * map never needs new rendering code, and every map can be checked by the same unit tests
 * (see mapValidation.ts). Units are metres; y is up; the main ground surface is at y = 0.
 */
export type Vec3 = [number, number, number];

/** What a solid is for. Drives defaults (decor has no collider) and lets later phases query by role. */
export type SolidRole =
  | 'ground' // walkable surfaces: floors, roads, platforms, ramps
  | 'boundary' // invisible map edge walls
  | 'structure' // buildings, hull walls, cliffs: large, block movement and sight
  | 'cover' // waist/chest-high pieces players fight around
  | 'prop' // smaller solid objects: cars, crates, barrels, consoles
  | 'decor'; // purely visual, no collider (windows, trims, lights, distant scenery)

interface SolidBase {
  id: string;
  role: SolidRole;
  /** Centre of the shape. */
  position: Vec3;
  /** Euler XYZ in radians. Optional; most solids are axis-aligned. */
  rotation?: Vec3;
  /** Pushed around by physics (crates, barrels). Default false. */
  dynamic?: boolean;
  /** Override whether it blocks movement. Default: true for every role except 'decor' and 'boundary' is always solid. */
  collider?: boolean;
  /** Override shadow casting. Default true except for decor. */
  castShadow?: boolean;
  /** Collider only, nothing drawn: e.g. a simple trunk collider under a detailed tree model. */
  invisible?: boolean;
}

/** Primitive shapes coloured or textured by a map material. */
interface PrimitiveBase extends SolidBase {
  /** Key into the map's `materials` table. */
  material: string;
}

export type PrimitiveSolid =
  | (PrimitiveBase & { shape: 'box'; size: Vec3 })
  | (PrimitiveBase & { shape: 'cylinder'; radius: number; height: number })
  | (PrimitiveBase & { shape: 'cone'; radius: number; height: number })
  | (PrimitiveBase & { shape: 'sphere'; radius: number });

/**
 * A detailed 3D model from public/models (see MODELS in assetRegistry.generated.ts), carrying its own
 * textures. `position` is the model's origin, which for Poly Haven models is the centre of its base.
 * Its collider is its bounding box unless `collider: false` (add invisible primitives for a tighter fit).
 */
export interface ModelSolid extends SolidBase {
  shape: 'model';
  /**
   * A model id, or one piece of a kit as `'<model>#<node>'` (e.g. 'rock_moss_set_01#rock_moss_set_01_rock01')
   * for models whose manifest entry is `"split": true`; MODELS[id].nodes lists the pieces and their bounds.
   * A piece is placed by its own origin and keeps its authored rotation and scale; its spot in the kit file is dropped.
   */
  model: string;
  /** Uniform scale, default 1 (Poly Haven models are real-world size). */
  scale?: number;
}

export type Solid = PrimitiveSolid | ModelSolid;

export interface MaterialDef {
  color: string;
  roughness?: number; // 0..1, default 0.85
  metalness?: number; // 0..1, default 0
  emissive?: string;
  emissiveIntensity?: number;
  /** < 1 makes the material transparent (glass, holograms). */
  opacity?: number;
  /**
   * A photo-based surface texture (see TEXTURE_SETS in textures.ts). It is projected in world space,
   * so it tiles at the same real-world size on every solid however that solid is scaled.
   * `color` tints it: use '#ffffff' for the texture's own colours.
   */
  texture?: {
    set: string;
    /** Metres covered by one repeat of the texture. Default: the real size of the photographed area. */
    tile?: number;
    /** Strength of the surface relief, default 1. */
    normalScale?: number;
    /** Use only the photo's relief and shine, and keep `color` exactly (painted planks, coloured plaster). Default false. */
    reliefOnly?: boolean;
  };
  /** Uneven colour, stains and grain drawn in the shader, so a big plain surface doesn't read as flat plastic. */
  wear?: WearDef;
  /** Square tiles with dark joints drawn over the surface's upward faces only (a floor slab's underside stays plain). */
  tiles?: TilesDef;
  /**
   * Opt out of the theme's surface cover (`false`, e.g. glowing windows, interiors) or override its
   * amount for this material (0..1; see CoverDef.amount, e.g. 0.05 to dust its tops only patchily).
   */
  cover?: false | number;
  /** Lit by the map's underground lamps (map.underground.lamps); needs `texture` or `wear`. */
  lamps?: boolean;
}

/** A tiled floor in world space (materials.ts): each tile a little different in tone, tilt and shine; no textures. */
export interface TilesDef {
  /** Edge of a tile in metres. */
  size: number;
  /** Colour mixed over the surface's own (amount 0..1), so its stains stay visible. */
  color: string;
  amount: number;
  /** Colour of the joints. */
  joint: string;
  /** Roughness of a clean tile, 0..1 (low = polished). */
  roughness: number;
}

/** Procedural wear in world space (materials.ts): no textures, no extra solids, the same on every device. */
export interface WearDef {
  /** Colour of the stained, faded or dirty patches. */
  color: string;
  /** How strongly the patches replace the surface's own colour, 0..1. */
  amount: number;
  /** Size of the patches in metres. Default 2.5. */
  scale?: number;
  /** Vertical run-down streaks on walls in the same colour, 0..1. Default 0. */
  streaks?: number;
  /** Fine light / dark speckle (rubber crumb, sand, concrete), 0..1; fades out with distance. Default 0. */
  grain?: number;
  /** Changes the roughness inside the patches: below 0 = damp and shiny, above 0 = dull. Default 0. */
  roughness?: number;
}

export interface PointLightDef {
  position: Vec3;
  color: string;
  intensity: number;
  distance: number;
}

/**
 * A second texture set blended onto upward-facing surfaces in world space: snow on roofs and ground,
 * moss on a ruined city, dust on the Moon. Noise breaks up its edge so the boundary looks natural.
 * Applies to every map material (see MaterialDef.cover to opt out) and optionally to models.
 */
export interface CoverDef {
  /** Texture set (TEXTURE_SETS) for the cover, e.g. 'snow_02'. */
  set: string;
  /**
   * How far down the slopes the cover reaches. It rises fast: share covered at the default sharpness
   * (measured) — 0.05: flat 68 %, 30° slopes 26 %; 0.1: flat 84 %, 30° 46 %; 0.15: flat 94 %,
   * 30° 67 %, 45° 15 %; 0.2: flat 98 %, 45° 33 %; 0.3: flat and 30° full, 45° 77 %, 60° 8 %;
   * 0.5: up to 45° full, 60° 91 %; walls start at 0.7 (3 %), are half covered at 0.8 and full at 1.
   * So patchy ground is below about 0.1, and above 0.15 flat ground is all covered.
   */
  amount: number;
  /** Multiplies the cover texture's colour, default '#ffffff'. */
  tint?: string;
  /** Edge hardness: 1 = soft, gradual blend; 8 = crisp edge. Default 4. */
  sharpness?: number;
  /** Size in metres of the noise blobs that break up the edge. Default 3. */
  noiseScale?: number;
  /** Metres per texture repeat. Default: the texture's real size. */
  tile?: number;
  /** Also cover glTF models: `true` for every model, or a list of model ids. Default false. */
  models?: boolean | string[];
}

/** GPU particles in a box around the camera that wraps, so weather is everywhere at a fixed cost. */
export interface ParticlesDef {
  /** snow: drifts and flutters down; dust: slow motes hanging in the air; ash: grey flakes; embers: glowing, rising. */
  kind: 'snow' | 'dust' | 'ash' | 'embers';
  /** Particles in the box (halved by ?lowfx). Around 3000 to 8000 for snow. */
  count: number;
  /** Default per kind (snow white, dust beige, ash grey, embers orange). */
  color?: string;
  /** Sprite size in metres. Default per kind (snow 0.06). */
  size?: number;
  /** Fall (or rise) speed multiplier, default 1. */
  speed?: number;
  /** Constant horizontal drift in m/s, [x, z]. Default [0.6, 0.2] for snow and ash, [0.08, 0.03] dust, [0.2, 0.1] embers. */
  wind?: [number, number];
  /** Edge length of the box around the camera in metres, default 40. */
  area?: number;
}

/** A planet or moon drawn in the sky at infinite distance, lit from the sun's direction. Angles in degrees. */
export interface SkyBodyDef {
  kind: 'earth' | 'moon' | 'gasGiant';
  /** Compass direction, as physicalSky measures it: 0 = +Z, 90 = +X, 180 = -Z (straight ahead at yaw 0). */
  azimuth: number;
  /** Height above the horizon, -90..90. */
  elevation: number;
  /** Apparent diameter. Earth from the Moon is about 2; use 10 to 30 for a dramatic backdrop. */
  angularSize: number;
  /** Turns the body about its axis so a different face shows, degrees. Default 0. */
  spin?: number;
  /**
   * Direction the body is lit from, in the same compass azimuth and elevation (-90..90) as its own
   * position. Default: the map's sun. Lets a map keep its sun where the floors need it while the body
   * shows the phase the art wants: the lit share of the disc is (1 - cos θ) / 2, θ being the angle
   * between this direction and the body's (θ 180° = full, 90° = half, 120° ≈ 3/4 lit).
   */
  light?: { azimuth: number; elevation: number };
}

export interface MapTheme {
  /** Background colour. */
  sky: string;
  /**
   * Linear fog from `near` to `far` metres. Set `density` (e.g. 0.02 light haze, 0.05 thick snow fog)
   * for exponential fog instead, which thickens with distance like real fog; near/far are then ignored.
   */
  fog: { color: string; near: number; far: number; density?: number };
  hemisphere: { sky: string; ground: string; intensity: number };
  /** The single shadow-casting light (sun, moon, or station key light). */
  sun: { position: Vec3; color: string; intensity: number };
  /**
   * A soft back light opposite the sun (no shadows) that edges silhouettes in a cool glow, for the painterly
   * warm-light / cool-shadow look. `intensity` is a fraction of the sun's. Default: RIM_LIGHT_DEFAULT in
   * MapEnvironment.tsx. Intensity 0 turns it off.
   */
  rimLight?: { color: string; intensity: number };
  /** Non-shadow accent lights. Keep to 8 or fewer for performance. */
  pointLights?: PointLightDef[];
  /** Background star field (for space or night skies). */
  stars?: { count: number; radius: number; color: string };
  /**
   * Image-based lighting from a small HDR photo of a real place: gives every surface realistic
   * ambient light and reflections. Not shown as the background.
   */
  environment?: { hdri: HdriName; intensity: number };
  /** A physically based sky dome instead of the flat `sky` colour. Angles in degrees. */
  physicalSky?: { elevation: number; azimuth: number; turbidity: number; rayleigh: number };
  /** Screen effects. Any omitted field uses POST_DEFAULTS in MapEffects.tsx. */
  post?: Partial<PostSettings>;
  /** Snow, moss or dust on upward-facing surfaces. */
  cover?: CoverDef;
  /** Falling snow, drifting dust, ash or embers. */
  particles?: ParticlesDef;
  /** A planet or moon in the sky (Earth over a Moon base). */
  skyBody?: SkyBodyDef;
}

/** HDR environments bundled by @pmndrs/assets (CC0, from Poly Haven). */
export type HdriName =
  | 'apartment' | 'bridge' | 'city' | 'dawn' | 'esplanade' | 'forest' | 'hall' | 'lab' | 'lobby'
  | 'night' | 'park' | 'sky' | 'studio' | 'sunrise' | 'sunset' | 'venice' | 'warehouse' | 'workshop';

export interface PostSettings {
  /** Ambient occlusion: darkens creases and contact points. 0 disables it. */
  aoIntensity: number;
  /** How far (metres) occlusion reaches. */
  aoRadius: number;
  /** Glow around bright and emissive surfaces. 0 disables it. */
  bloomIntensity: number;
  /** Brightness (0..1+) above which a pixel starts to glow. */
  bloomThreshold: number;
  /** Darkened screen edges, 0..1. */
  vignette: number;
  /** Colour saturation adjustment, -1..1. */
  saturation: number;
  /** Painterly look (PainterlyEffect.ts): how much the brush smoothing replaces the image, 0..1. 0 disables the effect. */
  paintStrength: number;
  /** Brush size in pixels at 1080p (scaled with the screen height), 1..6. */
  paintRadius: number;
  /** Canvas and brush-stroke texture, 0..1. */
  paintTexture: number;
  /** Warm highlights / cool shadows colour split, 0..1. */
  paintSplitTone: number;
  /** Ink darkening along strong edges, 0..1. */
  paintInk: number;
}

/** The two Team Splat teams: Pink (the player's) and Teal. */
export type TeamId = 'pink' | 'teal';

export interface SpawnPoint {
  id: string;
  /**
   * Team Splat base this spawn belongs to. Every spawn on a map has one or none does; with teams, each team needs
   * at least four (the largest team), and the two bases must be far apart (validateMap). Practice ignores it.
   */
  team?: TeamId;
  /** Feet position; must stand on a ground or structure surface. */
  position: Vec3;
  /** Facing in radians; 0 looks down -Z, PI/2 looks down -X. */
  yaw: number;
}

/** An area rectangle on the ground: [x0, z0, x1, z1] with x0 < x1 and z0 < z1. */
export type Rect = [number, number, number, number];

/**
 * Many copies of a model with no collider (grass, ferns, shrubs, pebbles), placed on the ground by
 * seeded random scatter. Rendered instanced in spatial cells so off-screen cells are culled, with
 * wind sway and an optional draw distance. `?lowfx` halves the count.
 */
export interface ScatterDef {
  /**
   * A model id, a kit piece ('<model>#<node>'), or a list of them. A split model given without a node
   * (e.g. 'grass_medium_01') uses all of its pieces as random variants.
   */
  model: string | string[];
  /** Rectangles to fill; `count` is spread over them by area. */
  areas?: Rect[];
  /** Instances wanted across `areas` (points that land in a solid are retried, so this is usually met). */
  count?: number;
  /** Exact spots [x, z], one instance each, on top of the area count. */
  points?: [number, number][];
  /** Random seed; change it to reshuffle. Default 1. */
  seed?: number;
  /** Uniform scale range [min, max]. Default [0.8, 1.2]. */
  scale?: [number, number];
  /** Random rotation about the vertical axis. Default true. */
  randomYaw?: boolean;
  /** Multiplies the model's colour, e.g. '#c8d890' for dry grass. */
  tint?: string;
  /** Random per-instance brightness variation, 0..1. Default 0.15. */
  colorJitter?: number;
  /** Default false: hundreds of shadow-casting plants are expensive. */
  castShadow?: boolean;
  /** Skip points inside colliding solids (walls, crates, cars). Default true. Plants still grow on roofs and platforms. */
  exclude?: boolean;
  /** Rectangles to keep clear, e.g. roads and doorways. */
  avoid?: Rect[];
  /** Only place on surfaces lower than this height (e.g. 1 keeps grass off roofs). Default: any height. */
  maxHeight?: number;
  /** Beyond this distance (m) instances shrink away and their cells stop drawing. Default: always drawn. */
  maxDistance?: number;
  /** Wind sway strength; 0 = rigid (rocks, debris). Default 1. */
  sway?: number;
  /** Spatial cell size in metres for culling. Default 16. */
  cellSize?: number;
}

/**
 * A procedural grass carpet (map.grass): tufts of a few tapered blades (12 triangles each, no textures),
 * coloured from a dark base to a light tip, swaying, receiving but not casting shadows, shrinking away
 * toward `maxDistance`. About 100x cheaper than a Poly Haven grass model, so tens of thousands of tufts
 * fit: aim for 200-400k triangles on screen. Placement is seeded and stands on surfaceHeightAt like
 * scatter. Drawn as one instanced mesh per culling cell. `?lowfx` halves the density.
 */
export interface GrassFieldDef {
  /** Rectangles to fill. Overlapping rectangles add up, so many thin strips along kerbs work well. */
  areas: Rect[];
  /** Tufts per square metre of open area, before `edgeBias`. Sparse weeds 0.5, lush lawn 6-10. */
  density: number;
  /** Rectangles to keep clear, e.g. the middle of roads and doorways. */
  avoid?: Rect[];
  /**
   * Thickens the grass where it meets something: within `width` m of the footprint edge of any
   * colliding solid (walls, kerbs, pavement slabs, cars) the density is multiplied by 1 + `strength`.
   * For weeds in the cracks along kerbs and wall feet, e.g. { width: 0.6, strength: 4 }.
   */
  edgeBias?: { width: number; strength: number };
  /** Tuft height range in metres. Default [0.25, 0.55]. */
  height?: [number, number];
  /** Blade width multiplier. Default 1 (blades about 6 cm wide at the root). */
  width?: number;
  /** Colour at the root, default '#2c4219'. Darker than the tip so tufts read as lit from above. */
  baseColor?: string;
  /** Colour at the blade tips, default '#9cb35a'. Dry grass: '#b9a46a'. */
  tipColor?: string;
  /** Random per-tuft brightness variation, 0..1. Default 0.2. */
  colorJitter?: number;
  /** Random seed; change it to reshuffle. Default 1. */
  seed?: number;
  /** Beyond this distance (m) tufts shrink away and their cells stop drawing. Default 30. */
  maxDistance?: number;
  /** Wind sway strength; 0 = still. Default 1.5. */
  sway?: number;
  /** Only place on surfaces lower than this height (keeps grass off roofs). Default: any height. */
  maxHeight?: number;
  /** Skip points inside colliding solids, like scatter. Default true. */
  exclude?: boolean;
  /** Spatial cell size in metres for culling. Default 20. */
  cellSize?: number;
}

/** A decorative, non-colliding effect: fire, hologram, light shaft or animated screen. */
export type EffectDef = FireEffect | HologramEffect | LightShaftEffect | ScreenEffect;

/** Animated flame (torches, braziers, fire pits): additive noise shader on camera-facing quads. */
export interface FireEffect {
  kind: 'fire';
  /** Base of the flame. */
  position: Vec3;
  /** Flame height in metres; width is 0.6 of it. Torch 0.5, brazier 0.9, fire pit 1.4. */
  size: number;
  /** Flame colour (the core is always brighter), default '#ff8a2a'. */
  color?: string;
  /** Glowing sparks rising from the flame, default 0. 6 to 20 looks good. */
  embers?: number;
  /** A flickering point light just above the flame; counts toward the point-light budget. */
  light?: { intensity: number; distance: number; color?: string };
}

/** A hologram: glowing fresnel wireframe sphere with orbiting rings and a soft projector cone below. */
export interface HologramEffect {
  kind: 'hologram';
  /** Centre of the sphere. */
  position: Vec3;
  radius: number;
  /** Default '#3ad8ff'. */
  color?: string;
  /** Orbiting rings, 0 to 4, default 3. */
  rings?: number;
  /** Height of the light cone below the sphere down to the projector, default 0 (no cone). */
  coneHeight?: number;
}

/**
 * A fake volumetric beam (sun through a window, lamp cone): an open, soft-edged additive cone from
 * `from` to `to`. Fades at both ends and near the floor below `to`, so it never shows a hard edge
 * where it meets the ground (an analytic fade, no depth buffer read).
 */
export interface LightShaftEffect {
  kind: 'lightShaft';
  from: Vec3;
  to: Vec3;
  /** Radius at `from` and at `to`. */
  radius: [number, number];
  /** Default '#fff2d0'. */
  color?: string;
  /** Brightness, default 0.35. Keep low: shafts are additive. */
  intensity?: number;
  /** Cross-section sides: 4 makes a square window shaft, default 24 (round). */
  sides?: number;
}

/** A flat emissive panel showing an animated, procedurally drawn sci-fi interface. */
export interface ScreenEffect {
  kind: 'screen';
  /** Centre of the panel. */
  position: Vec3;
  /** Euler XYZ in radians; the unrotated panel faces +Z. */
  rotation?: Vec3;
  /** Width and height in metres. */
  size: [number, number];
  variant: 'console' | 'graph' | 'map' | 'warning';
  /** Default '#3ad8ff' ('#ffb020' for warning). */
  color?: string;
  /** Brightness multiplier; above ~1.2 it blooms. Default 1.4. */
  intensity?: number;
}

/**
 * A paint target. A balloon floats with its centre at `position` and bobs gently; a practice buddy stands with
 * its feet at `position`, facing `yaw`. validateMap checks every target is inside the map, clear of solids, and
 * (balloons) floats at a reachable height over a walkable surface or (buddies) stands on one.
 */
export interface TargetDef {
  kind: 'balloon' | 'buddy';
  position: Vec3;
  /** Balloon colour; default picks from a bright palette by index. */
  color?: string;
  /** Buddies only: facing in radians (same convention as spawn yaw). */
  yaw?: number;
}

/**
 * A Step 2.6 pickup spot: a little toy pedestal where gear appears (blasters, balloons, mines, shields). The arena
 * keeps a fixed number of each item (GEAR.counts); a spot holds at most one, and used or dropped gear comes back at a
 * random free spot. `gear` asks for that item to be here at the start. validateMap checks every spot stands on a
 * walkable surface the bots can reach, clear of solids and spawns, spread across both halves and the lanes.
 */
export interface PickupSpot {
  position: Vec3;
  gear?: 'bloopPump' | 'rapidSplatter' | 'hoseSprayer' | 'longDrip' | 'waterBalloons' | 'splatMine' | 'popShield';
}

/**
 * A trampoline set into the ground (map.bouncePads): anyone landing on it, or walking onto it, is thrown straight up
 * so their feet peak `launch` metres above it (they keep their run, so a run-up carries them forward); crouching
 * on it stops the bouncing. Only the local player bounces (every device moves its own player, so guests bounce
 * too); bots walk over pads. validateMap checks each pad (bouncePadProblems in bouncePadRules.ts): sane radius and
 * launch, the whole rim inside the map on flat walkable ground, nothing solid through it or over it up to the launch
 * height plus the tallest body, and clear of spawns, pickups, flags, targets, elevators and other pads
 * (BOUNCE_PADS in constants).
 */
export interface BouncePadDef {
  /** Centre of the pad's top, on the walkable surface it is set into. */
  position: Vec3;
  /** Metres. */
  radius: number;
  /** Peak height of the bounce above the pad, metres. */
  launch: number;
}

/**
 * A moving platform (map.movers): for now a glass elevator cabin that rides up and down a fixed shaft on a
 * deterministic timetable (movers.ts: `moverHeight`), stopping `wait` s at each of `stops` in turn (up through them,
 * then back down). The cabin's floor top is at the stop height while it waits; its footprint is `size` (x by z)
 * centred on (x, z). Walls (drawn glass, no collider) stand on its `closed` sides; a solid column under the floor
 * fills the shaft below it, so nobody can be under the cabin. The shaft itself (fixed glass, jambs, openings) is
 * ordinary map solids around the footprint. validateMap checks it (moverProblems): sane numbers, each stop level
 * with a walkable floor beside an open side, and the shaft clear of every colliding solid, every decor piece (it
 * would z-fight with or poke through the moving cabin), spawn, pickup, target and flag; mines, shields and Bloop's
 * pad are refused over it in play. The bots' nav grid treats the shaft as solid (bots never ride it). The local
 * player rides it (Player.tsx carries the feet with the floor), landing gates close its doorways while the cabin is
 * away; the clock follows the match clock (the host's on guests; moverRuntime.ts). Numbers are MOVERS in constants.
 */
export interface MoverDef {
  id: string;
  kind: 'elevator';
  /** Centre of the cabin floor's footprint. */
  x: number;
  z: number;
  /** Footprint of the cabin floor, x by z (m). */
  size: [number, number];
  /** Heights of the cabin floor's top at each stop, lowest first. */
  stops: number[];
  /** Seconds it waits at each stop. */
  wait: number;
  /** Average speed between stops (m/s); it eases in and out, peaking at π/2 times this. */
  speed: number;
  /** Seconds into the timetable at time 0, so a map can start the cabin mid-cycle. Default 0. */
  offset?: number;
  /** Sides with a cabin wall ('n' = -z, 's' = +z, 'e' = +x, 'w' = -x); the others are doorways. */
  closed: ('n' | 's' | 'e' | 'w')[];
  /** Height of the drawn cabin walls above the floor (m). Default 2.6. */
  wallHeight?: number;
  /** Map materials for the floor, the walls, the frame, the trims and the column under the floor (default: glass). */
  materials: { floor: string; glass: string; frame: string; trim?: string; column?: string };
}

/**
 * One copy of a procedural shape from kitShapes.ts (a tree's crown, a ship's hull): drawn instanced per kind and
 * material, never a collider (add an invisible primitive for that). Paint lands on it as drawn unless `paint: false`.
 */
export interface KitPieceDef {
  kind: string;
  /** Map material; the shape's own vertex shading multiplies its colour. */
  material: string;
  position: Vec3;
  yaw?: number;
  scale?: number | Vec3;
  /** Multiplies the material's colour, e.g. a greener tree. */
  tint?: string;
  castShadow?: boolean;
  paint?: boolean;
  /** A lighter shape drawn instead on the low quality tier, or 'none' (paint still meets `kind`). */
  low?: string;
  /** Never seen, only casts a shadow (a coarse stand-in for a detailed shape that casts none). */
  shadowOnly?: boolean;
}

/**
 * A net or ladder players climb (map.climbs; rules in climb.ts): an upright face `width` wide with its foot's centre
 * at `position`, `height` tall. Pushing `into` (a unit direction along x or z) from in front of it climbs; over the
 * top you step on to whatever is behind it. Drawn by the map's own solids or kit pieces. Bots don't climb.
 */
export interface ClimbDef {
  id: string;
  position: Vec3;
  into: [number, number];
  width: number;
  height: number;
}

/**
 * A pit full of balls (map.ballPits; ballPit.ts): players and bots in it wade slowly and jump lower, and crouching hides
 * you. The hole, floor and rim are ordinary solids. `trapdoor` is a square in its floor (a hole in the floor solids)
 * that opens for whoever crouches or stands still on it, and always lets people through from below.
 */
export interface BallPitDef {
  id: string;
  rect: Rect;
  /** Heights of the floor and of the balls' surface (m). */
  floor: number;
  surface: number;
  trapdoor?: { rect: Rect; material: string };
}

export type SwingerKind = 'swing' | 'tyre' | 'seesaw' | 'merry' | 'wheel' | 'rider' | 'bell' | 'rope' | 'pinwheel' | 'spinner';

/**
 * A playground thing that moves when painted or bumped (map.swingers; physics in swingers.ts, shapes in
 * swingerShapes.ts). Drawing only, worked out on each device: it never blocks or pushes anyone and stops no paint.
 */
export interface SwingerDef {
  id: string;
  kind: SwingerKind;
  /** The pivot: the beam a swing hangs from, a wheel's hub, a seesaw's or rider's foot joint. */
  position: Vec3;
  yaw?: number;
  /** Uniform size, default 1. */
  scale?: number;
  /** Hanging length from the pivot (swing, tyre, rope), default per kind. */
  length?: number;
  /** Shape variant (riders: 0 snail, 1 whale; other kinds: colours). */
  variant?: number;
}

/** Soft clouds drifting round the sky (map.clouds, Clouds.tsx): purely looks, no shadows. */
export interface CloudsDef {
  count: number;
  /** Heights and distances from the middle, [min, max] (m). */
  height: [number, number];
  distance: [number, number];
  /** Metres across, [min, max]. */
  size: [number, number];
  /** How fast the sky turns (m/s at the mean distance). */
  drift: number;
  color: string;
  shade: string;
  seed?: number;
}

/** A lantern or glowing mushroom underground: lights only materials marked `lamps` (cheap: no real point light). */
export interface LampDef {
  position: Vec3;
  color: string;
  /** How far its light reaches (m) and its brightness, default 1. */
  reach: number;
  power?: number;
}

export interface GameMap {
  id: string;
  name: string;
  /** One line shown in the map picker. */
  description: string;
  /** Playable area is x and z within ±size/2. Boundary walls sit just outside it. */
  size: number;
  materials: Record<string, MaterialDef>;
  theme: MapTheme;
  solids: Solid[];
  spawnPoints: SpawnPoint[];
  /** Foliage and clutter without colliders. */
  scatter?: ScatterDef[];
  /** Procedural grass carpets: cheap tufts by the tens of thousands. */
  grass?: GrassFieldDef[];
  /** Fires, holograms, light shafts and screens. */
  effects?: EffectDef[];
  /** Balloons and practice buddies to paint. */
  targets?: TargetDef[];
  /** Where gear appears (Step 2.6). */
  pickups?: PickupSpot[];
  /**
   * Capture the Flag: each team's flag spot (feet position of the flag's base pad). Optional: without it each spot is
   * the centre of the team's spawns snapped to the nearest walkable nav node (`flagSpots` in flagPlacement.ts), so a
   * new map works with no extra data; give spots when that lands somewhere poor (judge it in a screenshot). Given
   * spots are checked by validateMap (`flagProblems`): inside the playable area, standing on a walkable surface,
   * clear of solids, reachable on the nav grid from both teams' spawns, clear of spawns and pickups (CTF.fromSpawn,
   * CTF.fromPickup) and at least CTF.minApart apart.
   */
  flags?: Record<TeamId, Vec3>;
  /**
   * Free-for-all spawn spots (no team): 8 or more, at least 8 m apart, spread over the whole map, on walkable ground the
   * bots can reach, clear of solids, pickups (3 m), flags (4 m) and elevators. The free-for-all mode's validator
   * (ffaSpawnProblems) checks them; without them it derives spots from the nav grid.
   */
  ffaSpawns?: SpawnPoint[];
  /** Trampolines that throw players up (see BouncePadDef). */
  bouncePads?: BouncePadDef[];
  /** Moving platforms (glass elevators), see MoverDef. */
  movers?: MoverDef[];
  /** Procedural shapes drawn instanced (trees, a ship's hull), see KitPieceDef. */
  kit?: KitPieceDef[];
  /** Nets and ladders players climb, see ClimbDef. */
  climbs?: ClimbDef[];
  /** Pits full of balls to wade through and hide in, see BallPitDef. */
  ballPits?: BallPitDef[];
  /** Playground things that move when painted or bumped, see SwingerDef. */
  swingers?: SwingerDef[];
  clouds?: CloudsDef;
  /** Capture the Flag: spots (feet higher than `above` inside `rect`) where a carrier may not keep a flag for long (flagHideout.ts). */
  flagLimits?: { rect: Rect; above: number }[];
  /**
   * Tunnels under the ground: walkable surfaces below `below` (m) are left out of the bots' nav grid, light dims for a
   * camera down there, and a bot that falls in is put back up. `rects` are the open tunnel floors (x / z).
   */
  underground?: { below: number; floor: number; rects: Rect[]; lamps?: LampDef[] };
  /** The floors the mini-map shows one at a time, lowest first (see MapLevelDef). Leave out for a map on one level. */
  levels?: MapLevelDef[];
  /** What the mini-map outlines as the play area, when that is less than the whole square (a building). */
  miniMapArea?: Rect;
  /**
   * Detailed procedural props, drawn only (world/detail/): furniture, goods, signs, machines, escalator steps, a turning
   * carousel. What blocks people under a prop is an ordinary solid, usually `invisible: true` (collider only: paint and
   * bots' sight then meet the drawn prop instead).
   */
  detail?: MapDetailDef;
}

/** One floor of a map as the mini-map knows it (map.levels; game/minimap/). Checked by `levelProblems`. */
export interface MapLevelDef {
  /** Standing this high (m) or higher counts as being on it (up to the next one's `from`). */
  from: number;
  /** Height of its floor: walls and cover are cut at a person's height above it. */
  floor: number;
  /** Shown under the map, e.g. "Floor 2". */
  label?: string;
  /** The tunnels: never drawn, hinted at or shown to anyone who isn't down there. */
  secret?: boolean;
}

export interface MapDetailDef {
  props: PropDef[];
  /** Drawn steps that also carry whoever stands on them (escalatorRide.ts); the ramp under each is an ordinary solid. */
  escalators?: EscalatorDef[];
  carousels?: CarouselDef[];
  /** What hides groups from the camera, so they are not drawn at all. */
  cull?: CullDef;
}

export const hasCollider = (s: Solid) => s.role === 'boundary' || (s.collider ?? s.role !== 'decor');
export const castsShadow = (s: Solid) => s.role !== 'boundary' && (s.castShadow ?? s.role !== 'decor');
export const isVisible = (s: Solid) => s.role !== 'boundary' && !s.invisible;
