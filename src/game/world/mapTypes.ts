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
  /** Key into the map's `materials` table. */
  material: string;
  /** Pushed around by physics (crates, barrels). Default false. */
  dynamic?: boolean;
  /** Override whether it blocks movement. Default: true for every role except 'decor' and 'boundary' is always solid. */
  collider?: boolean;
  /** Override shadow casting. Default true except for decor. */
  castShadow?: boolean;
}

export type Solid =
  | (SolidBase & { shape: 'box'; size: Vec3 })
  | (SolidBase & { shape: 'cylinder'; radius: number; height: number })
  | (SolidBase & { shape: 'cone'; radius: number; height: number })
  | (SolidBase & { shape: 'sphere'; radius: number });

export interface MaterialDef {
  color: string;
  roughness?: number; // 0..1, default 0.85
  metalness?: number; // 0..1, default 0
  emissive?: string;
  emissiveIntensity?: number;
  /** < 1 makes the material transparent (glass, holograms). */
  opacity?: number;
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
