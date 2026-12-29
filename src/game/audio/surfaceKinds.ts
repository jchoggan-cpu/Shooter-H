import type { MaterialDef, SolidRole } from '../world/mapTypes';

/** What a surface sounds like underfoot, and under paint. */
export type SurfaceKind = 'grass' | 'dirt' | 'sand' | 'snow' | 'rubber' | 'carpet' | 'wood' | 'metal' | 'concrete' | 'tile' | 'water' | 'balls';
export const SURFACE_KINDS: readonly SurfaceKind[] = ['grass', 'dirt', 'sand', 'snow', 'rubber', 'carpet', 'wood', 'metal', 'concrete', 'tile', 'water', 'balls'];

/** What each photo texture shows. */
const BY_TEXTURE: Record<string, SurfaceKind> = {
  anti_skid_tiles: 'metal',
  asphalt_02: 'concrete',
  blue_metal_plate: 'metal',
  box_profile_metal_sheet: 'metal',
  brick_wall_001: 'concrete',
  brick_wall_10: 'concrete',
  concrete_moss: 'concrete',
  concrete_pavement: 'concrete',
  concrete_wall_006: 'concrete',
  dirty_concrete: 'concrete',
  forrest_ground_01: 'grass',
  green_metal_rust: 'metal',
  medieval_wall_01: 'concrete',
  metal_plate: 'metal',
  moon_01: 'sand',
  moon_dusted_02: 'sand',
  moon_footprints_01: 'sand',
  mossy_brick: 'concrete',
  painted_brick: 'concrete',
  rectangular_facade_tiles: 'tile',
  river_small_rocks: 'dirt',
  rock_wall_02: 'concrete',
  roof_planks: 'wood',
  rubble: 'dirt',
  rusty_metal_02: 'metal',
  rusty_painted_metal: 'metal',
  snow_02: 'snow',
  snow_field_aerial: 'snow',
  stony_dirt_path: 'dirt',
  thatch_roof_angled: 'grass',
  tree_bark_03: 'wood',
  weathered_planks: 'wood',
  wooden_rough_planks: 'wood',
  worn_mossy_plasterwall: 'concrete',
  yellow_bricks: 'concrete',
};

/**
 * Words in a material's (or model's) name that say what it is, whatever its texture: many props borrow a photo's relief
 * for something else (the park's sand uses a snowfield's, its rubber an asphalt's). First match wins. New materials
 * only need a telling name.
 */
const BY_NAME: readonly (readonly [RegExp, SurfaceKind])[] = [
  [/ball ?pit|pitball|^balls?$/i, 'balls'],
  [/water|pond|puddle|pool/i, 'water'],
  [/sand|dune/i, 'sand'],
  [/rubber|trampoline|foam|tyre|tire|bounce|cushion/i, 'rubber'],
  [/carpet|rug|sofa|fabric|cloth|outfit|awning|tarp|(^|[^a-z])fur$|hay|mattress/i, 'carpet'],
  [/lawn|turf|hedge|moss$/i, 'grass'],
  [/tread|escStep|escalator|grate|grille|steel|metal|chrome|barrel_?0|propane|utility|shelves|car(_|$)|bus$|pipe/i, 'metal'],
  [/floorTile|tile|marble|glass|counterTop|tableTop/i, 'tile'],
  [/plank|wood|timber|deck(?![A-Z])|crate|barrel|bench|(^|[^a-z])log$|piano|trunk|ladder|pallet|stage/i, 'wood'],
  [/tunnel|cobble|stone|concrete|brick|asphalt|rock/i, 'concrete'],
  [/mud|dirt|gravel|soil/i, 'dirt'],
  [/slide|plastic/i, 'metal'],
];

/** Flat ground this covered by the theme's snow or dust sounds like it (CoverDef.amount: 0.15 covers 94 % of it). */
const COVERED = 0.15;

/**
 * The kind of ground a material is. The theme's snow or moon dust lying on it counts first (`cover`: its texture set and
 * amount; a material may opt out or have its own amount), then the material's name, its texture, and failing all of
 * those its shine.
 */
export function surfaceKindOf(name: string, def?: MaterialDef, cover?: { set: string; amount: number }): SurfaceKind {
  if (cover && def?.cover !== false) {
    const amount = def?.cover ?? cover.amount;
    const on = BY_TEXTURE[cover.set];
    if (amount >= COVERED && (on === 'snow' || on === 'sand')) return on;
  }
  // A snowfield photo in its own colours is snow; only its relief, tinted, is something else.
  if (def?.texture && !def.texture.reliefOnly && BY_TEXTURE[def.texture.set] === 'snow') return 'snow';
  for (const [word, kind] of BY_NAME) if (word.test(name)) return kind;
  const set = def?.texture?.set;
  if (set && BY_TEXTURE[set]) return BY_TEXTURE[set];
  return (def?.metalness ?? 0) >= 0.4 ? 'metal' : 'concrete';
}

/** Textures without a sound of their own (the test keeps this empty). */
export const unknownTexture = (set: string): boolean => !(set in BY_TEXTURE);

/** Which paint-hit sound a surface makes. */
export function splatSoundFor(kind: SurfaceKind, glassy = false): 'splat.hard' | 'splat.wood' | 'splat.metal' | 'splat.soft' | 'splat.glass' {
  if (glassy) return 'splat.glass';
  switch (kind) {
    case 'wood':
      return 'splat.wood';
    case 'metal':
      return 'splat.metal';
    case 'concrete':
    case 'tile':
      return 'splat.hard';
    default:
      return 'splat.soft';
  }
}

/** Roles whose tops people stand on (everything solid but the invisible edge walls). */
export const standable = (role: SolidRole): boolean => role !== 'boundary' && role !== 'decor';
