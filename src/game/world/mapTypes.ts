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
  };
}

export interface PointLightDef {
  position: Vec3;
  color: string;
  intensity: number;
  distance: number;
}

export interface MapTheme {
  /** Background colour. */
  sky: string;
  fog: { color: string; near: number; far: number };
  hemisphere: { sky: string; ground: string; intensity: number };
  /** The single shadow-casting light (sun, moon, or station key light). */
  sun: { position: Vec3; color: string; intensity: number };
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
}

export interface SpawnPoint {
  id: string;
  /** Feet position; must stand on a ground or structure surface. */
  position: Vec3;
  /** Facing in radians; 0 looks down -Z, PI/2 looks down -X. */
  yaw: number;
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
}

export const hasCollider = (s: Solid) => s.role === 'boundary' || (s.collider ?? s.role !== 'decor');
export const castsShadow = (s: Solid) => s.role !== 'boundary' && (s.castShadow ?? s.role !== 'decor');
export const isVisible = (s: Solid) => s.role !== 'boundary' && !s.invisible;
