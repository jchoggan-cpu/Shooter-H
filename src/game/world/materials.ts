import {
  Color,
  MeshStandardMaterial,
  RepeatWrapping,
  ShaderChunk,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector4,
  type Material,
  type Texture,
} from 'three';
import type { CoverDef, MaterialDef, TilesDef, WearDef } from './mapTypes';
import { createLifetime } from './lifetime';
import { textureSizeMetres, textureUrl } from './textures';

const loader = new TextureLoader();
/** Texture images, shared by every material that names them and freed once no mounted map holds them. */
const textures = createLifetime<Texture>((tex) => tex.dispose());
/** Which cached textures each material uses (kept out of userData, which Material.clone serialises). */
const usedTextures = new WeakMap<Material, Map<string, Texture>>();

/** Loads (once) and configures one texture image for `owner`; it fills in asynchronously. */
function loadTexture(set: string, channel: 'color' | 'normal' | 'roughness', owner: Material): Texture {
  const key = `${set}/${channel}`;
  const tex = textures.use(key, () => {
    const t = loader.load(textureUrl(set, channel));
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    if (channel === 'color') t.colorSpace = SRGBColorSpace;
    return t;
  });
  if (!usedTextures.has(owner)) usedTextures.set(owner, new Map());
  usedTextures.get(owner)!.set(key, tex);
  return tex;
}

/**
 * Holds the cached textures these materials use while they are mounted; returns the release.
 * Call it from the effect that owns the materials, and call the release before disposing them.
 */
export function holdTextures(materials: Material[]): () => void {
  const held = materials.flatMap((m) => [...(usedTextures.get(m) ?? [])]);
  for (const [key, tex] of held) textures.hold(key, tex);
  return () => held.forEach(([key]) => textures.release(key));
}

/** The uv varyings three.js's standard shader chunks sample with; all are replaced by our world-space uv. */
const UV_VARYINGS = /\b(vMapUv|vNormalMapUv|vRoughnessMapUv)\b/g;
const CHUNKS = ['normal_fragment_begin', 'normal_fragment_maps', 'map_fragment', 'roughnessmap_fragment'] as const;

/** Cover settings resolved for one material: the theme's cover with this material's amount. */
export interface CoverParams {
  def: CoverDef;
  amount: number;
}

/** The theme's cover as it applies to a material: none if absent, opted out or zero. */
export function coverFor(cover: CoverDef | undefined, override?: false | number): CoverParams | undefined {
  if (!cover || override === false) return undefined;
  const amount = override ?? cover.amount;
  return amount > 0 ? { def: cover, amount } : undefined;
}

/**
 * Transforms a normal by a rotation × scale matrix: the inverse-transpose, which for such a matrix is
 * m · (n / squared column lengths). Plain `m * n` tilts normals of non-uniformly scaled slopes the wrong
 * way (a tall narrow cone would face up like a wide flat one). The result is normalised in the fragment shader.
 */
const BOX_NORMAL_PARS = `vec3 boxNormalBy( mat3 m, vec3 n ) {
  return m * ( n / vec3( dot( m[0], m[0] ), dot( m[1], m[1] ), dot( m[2], m[2] ) ) );
}
`;

/**
 * Vertex code: world (or, for moving bodies, the mesh's own scaled) position and normal of each vertex,
 * including the instance transform, for box mapping and the cover layer.
 */
const worldVaryings = (local: boolean) => `#include <project_vertex>
  vec4 boxPos = vec4( transformed, 1.0 );
  vec3 boxN = objectNormal;
  #ifdef USE_INSTANCING
    boxPos = instanceMatrix * boxPos;
    boxN = boxNormalBy( mat3( instanceMatrix ), boxN );
  #endif
  ${
    local
      ? // Moving bodies: project in the mesh's own (scaled) space so the texture travels with it.
        `vec3 boxScale = vec3( length( modelMatrix[0].xyz ), length( modelMatrix[1].xyz ), length( modelMatrix[2].xyz ) );
         vBoxPos = boxPos.xyz * boxScale;
         vBoxNormal = boxN / boxScale;`
      : `vBoxPos = ( modelMatrix * boxPos ).xyz;
         vBoxNormal = boxNormalBy( mat3( modelMatrix ), boxN );`
  }`;

/** Value-noise fbm, shared by the cover's edge and the wear layer. */
const NOISE_PARS = `
float coverHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float coverNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( coverHash( i ), coverHash( i + vec2( 1, 0 ) ), f.x ), mix( coverHash( i + vec2( 0, 1 ) ), coverHash( i + 1.0 ), f.x ), f.y );
}
float coverFbm( vec2 p ) { return 0.5 * coverNoise( p ) + 0.3 * coverNoise( p * 2.03 + 17.0 ) + 0.2 * coverNoise( p * 4.11 + 31.0 ); }
`;

/** The cover's uniforms. */
const COVER_PARS = `
uniform sampler2D coverMap;
uniform sampler2D coverNormalMap;
uniform sampler2D coverRoughMap;
uniform vec3 coverTint;
uniform float coverAmount;
uniform float coverSharpness;
uniform float coverNoiseScale;
uniform float coverTile;
`;

/**
 * How much cover a pixel gets: surfaces facing up take it first, noise shifts the threshold so the
 * edge wanders naturally, and amount 1 reaches steep slopes and wall tops but never overhangs.
 */
const COVER_MASK = `
  // A double-sided surface seen from behind faces the other way (a leaf's underside takes no snow).
  vec3 coverGeoN = normalize( vBoxNormal );
  #ifdef DOUBLE_SIDED
    coverGeoN *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
  float coverUp = coverGeoN.y;
  float coverBreak = coverFbm( vBoxPos.xz / coverNoiseScale ) - 0.5;
  float coverT = 1.0 - coverAmount * 1.25;
  float coverW = 0.5 / coverSharpness;
  // Noise moves the edge most on flat ground and little on walls, so walls only catch cover at high amounts.
  float coverMask = smoothstep( coverT - coverW, coverT + coverW, coverUp + coverBreak * 0.8 * ( 0.35 + 0.65 * max( coverUp, 0.0 ) ) )
    * step( 0.001, coverAmount );
  vec2 coverUv = vBoxPos.xz / coverTile;
`;

/** Blends the cover over the material's own colour, roughness/metalness, normal and glow. */
function coverChunks(local: boolean): Record<string, string> {
  return {
    map_fragment: `diffuseColor.rgb = mix( diffuseColor.rgb, texture2D( coverMap, coverUv ).rgb * coverTint, coverMask );`,
    metalnessmap_fragment: `roughnessFactor = mix( roughnessFactor, texture2D( coverRoughMap, coverUv ).g, coverMask );
      metalnessFactor = mix( metalnessFactor, 0.0, coverMask );`,
    // The cover's relief, in world space (its uv runs along world x and z), turned into view space.
    // Moving bodies skip it: their projection space is their own, not the world's.
    normal_fragment_maps: local
      ? ''
      : `vec3 coverTex = texture2D( coverNormalMap, coverUv ).xyz * 2.0 - 1.0;
        vec3 coverWorldN = normalize( coverGeoN + vec3( coverTex.x, 0.0, coverTex.y ) * 0.8 );
        normal = normalize( mix( normal, normalize( ( viewMatrix * vec4( coverWorldN, 0.0 ) ).xyz ), coverMask ) );`,
    emissivemap_fragment: `totalEmissiveRadiance *= 1.0 - coverMask;`,
  };
}

const WEAR_PARS = `
uniform vec3 wearColor;
uniform float wearAmount;
uniform float wearScale;
uniform float wearStreaks;
uniform float wearGrain;
uniform float wearRough;
`;

/**
 * Share of a pixel the wear colour takes, and its speckle. The patches use a slanted slice through the world, so they
 * run on over corners and round shapes without a seam; streaks are only on walls.
 */
const WEAR_MASK = `
  float wearPatch = smoothstep( 0.38, 0.72, coverFbm( ( vBoxPos.xz + vBoxPos.y * vec2( 0.71, -0.63 ) ) / wearScale ) );
  float wearMask = wearPatch * wearAmount;
  if ( wearStreaks > 0.0 && boxA.y < 0.5 ) {
    vec2 wearWall = boxA.x > boxA.z ? vBoxPos.zy : vBoxPos.xy;
    wearMask = max( wearMask, smoothstep( 0.52, 0.85, coverNoise( vec2( wearWall.x * 2.6, wearWall.y * 0.22 ) ) ) * wearStreaks );
  }
  float wearSpeck = 0.0;
  if ( wearGrain > 0.0 ) {
    vec2 wearFine = boxUv * boxTile * 42.0;
    wearSpeck = ( coverNoise( wearFine ) - 0.5 ) * wearGrain * ( 1.0 - smoothstep( 0.3, 1.2, length( fwidth( wearFine ) ) ) );
  }
`;

const WEAR_CHUNKS: Record<string, string> = {
  map_fragment: `diffuseColor.rgb = mix( diffuseColor.rgb, wearColor, wearMask ) * ( 1.0 + wearSpeck );`,
  roughnessmap_fragment: `roughnessFactor = clamp( roughnessFactor + wearRough * wearPatch, 0.05, 1.0 );`,
};

const TILES_PARS = `
uniform vec3 tilesColor;
uniform vec3 tilesJoint;
uniform vec4 tilesShape;
`;

/** Which tile a pixel lies in, how much of a joint it is, and whether it faces up at all. */
const TILES_MASK = `
  vec2 tileAt = vBoxPos.xz / tilesShape.x;
  vec2 tileId = floor( tileAt );
  vec2 tileIn = abs( fract( tileAt ) - 0.5 );
  float tileUp = step( 0.9, normalize( vBoxNormal ).y );
  float tileSoft = max( length( fwidth( tileAt ) ), 0.004 );
  float tileJoint = smoothstep( 0.488 - tileSoft, 0.493, max( tileIn.x, tileIn.y ) ) * clamp( 0.06 / tileSoft, 0.0, 1.0 ) * tileUp;
  float tileTone = coverHash( tileId + 3.7 );
`;

const TILES_CHUNKS: Record<string, string> = {
  map_fragment: `diffuseColor.rgb = mix( diffuseColor.rgb, tilesColor * ( 0.35 + 0.65 * dot( diffuseColor.rgb, vec3( 0.333 ) ) * 3.0 ), tilesShape.y * tileUp );
    diffuseColor.rgb *= 1.0 + ( tileTone - 0.5 ) * 0.34 * tileUp;
    diffuseColor.rgb = mix( diffuseColor.rgb, tilesJoint, tileJoint );`,
  roughnessmap_fragment: `roughnessFactor = mix( roughnessFactor, clamp( tilesShape.z + ( roughnessFactor - 0.55 ) * 0.35 + tileTone * 0.1 + tileJoint * 0.5, 0.05, 1.0 ), tileUp );`,
  // Tiles never lie quite flat: a hair's tilt each breaks up the reflections.
  normal_fragment_maps: `normal = normalize( normal + ( viewMatrix * vec4( coverHash( tileId ) - 0.5, 0.0, coverHash( tileId + 9.1 ) - 0.5, 0.0 ) ).xyz * 0.035 * tileUp );`,
};

interface WorldPatch {
  /** Box-map the material's own textures with this tile size (metres). */
  tile?: number;
  local: boolean;
  cover?: CoverParams;
  wear?: WearDef;
  tiles?: TilesDef;
}

/**
 * Makes a standard material sample its textures by world position ("box mapping") and/or blends the
 * map's cover layer onto its upward-facing surfaces. Box mapping: each pixel uses the two world axes its
 * surface faces along, divided by the tile size. Our solids are unit shapes scaled per instance, so
 * ordinary uv coordinates would stretch textures; this keeps a brick the same size on a kerb and on a tower.
 * Models (own uvs, no `tile`) can take the cover alone; it is always sampled in world x/z.
 */
function applyWorldPatch(material: MeshStandardMaterial, { tile, local, cover, wear, tiles }: WorldPatch) {
  const tilesUniforms = tiles && {
    tilesColor: { value: new Color(tiles.color) },
    tilesJoint: { value: new Color(tiles.joint) },
    tilesShape: { value: new Vector4(tiles.size, tiles.amount, tiles.roughness, 0) },
  };
  const wearUniforms = wear && {
    wearColor: { value: new Color(wear.color) },
    wearAmount: { value: wear.amount },
    wearScale: { value: wear.scale ?? 2.5 },
    wearStreaks: { value: wear.streaks ?? 0 },
    wearGrain: { value: wear.grain ?? 0 },
    wearRough: { value: wear.roughness ?? 0 },
  };
  const coverUniforms = cover && {
    coverMap: { value: loadTexture(cover.def.set, 'color', material) },
    coverNormalMap: { value: loadTexture(cover.def.set, 'normal', material) },
    coverRoughMap: { value: loadTexture(cover.def.set, 'roughness', material) },
    coverTint: { value: new Color(cover.def.tint ?? '#ffffff') },
    coverAmount: { value: cover.amount },
    coverSharpness: { value: cover.def.sharpness ?? 4 },
    coverNoiseScale: { value: cover.def.noiseScale ?? 3 },
    coverTile: { value: cover.def.tile ?? textureSizeMetres(cover.def.set) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { boxTile: { value: tile ?? 1 } }, coverUniforms, wearUniforms, tilesUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `varying vec3 vBoxPos;\nvarying vec3 vBoxNormal;\n${BOX_NORMAL_PARS}void main() {`)
      .replace('#include <project_vertex>', worldVaryings(local));
    let frag = shader.fragmentShader.replace(
      'void main() {',
      `varying vec3 vBoxPos;
      varying vec3 vBoxNormal;
      uniform float boxTile;
      ${cover || wear || tiles ? NOISE_PARS : ''}
      ${cover ? COVER_PARS : ''}
      ${wear ? WEAR_PARS : ''}
      ${tiles ? TILES_PARS : ''}
      void main() {
        vec3 boxA = abs( normalize( vBoxNormal ) );
        vec2 boxUv = ( boxA.x > boxA.y && boxA.x > boxA.z ) ? vBoxPos.zy
          : ( boxA.y > boxA.z ) ? vBoxPos.xz : vBoxPos.xy;
        boxUv /= boxTile;
        ${cover ? COVER_MASK : ''}
        ${wear ? WEAR_MASK : ''}
        ${tiles ? TILES_MASK : ''}`,
    );
    // Cover code goes after each chunk's include first; box mapping then inlines those includes in place.
    if (cover) for (const [chunk, code] of Object.entries(coverChunks(local))) frag = frag.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);
    // Wear goes in after the cover's code, so it lands before it: snow or moss lies on top of the stains.
    if (wear) for (const [chunk, code] of Object.entries(WEAR_CHUNKS)) frag = frag.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);
    if (tiles) for (const [chunk, code] of Object.entries(TILES_CHUNKS)) frag = frag.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);
    if (tile !== undefined)
      for (const chunk of CHUNKS) frag = frag.replace(`#include <${chunk}>`, ShaderChunk[chunk].replace(UV_VARYINGS, 'boxUv'));
    shader.fragmentShader = frag;
  };
  // Tile size, cover and wear settings are uniforms; only these choices change the compiled program.
  material.customProgramCacheKey = () => `world-${local ? 'local' : 'world'}-${tile !== undefined ? 'box' : 'uv'}-${cover ? 'cover' : 'bare'}-${wear ? 'wear' : 'even'}-${tiles ? 'tiles' : ''}`;
}

/**
 * `local` is for dynamic (moving) solids: their texture is projected in their own space so it stays
 * attached as they tumble, instead of sliding across them as a world-space projection would.
 * `cover` is the map's cover layer as it applies to this material (see coverFor).
 */
export function makeMaterial(def: MaterialDef, local = false, cover?: CoverParams): MeshStandardMaterial {
  const transparent = (def.opacity ?? 1) < 1;
  const material = new MeshStandardMaterial({
    color: def.color,
    roughness: def.roughness ?? 0.85,
    metalness: def.metalness ?? 0,
    emissive: def.emissive ?? '#000000',
    emissiveIntensity: def.emissiveIntensity ?? 1,
    transparent,
    opacity: def.opacity ?? 1,
    depthWrite: !transparent,
  });
  let tile: number | undefined;
  if (def.texture) {
    const { set, normalScale = 1 } = def.texture;
    tile = def.texture.tile ?? textureSizeMetres(set);
    if (!def.texture.reliefOnly) material.map = loadTexture(set, 'color', material);
    material.normalMap = loadTexture(set, 'normal', material);
    material.normalScale = new Vector2(normalScale, normalScale);
    material.roughnessMap = loadTexture(set, 'roughness', material);
    // The roughness map multiplies `roughness`, so 1 lets the texture decide.
    material.roughness = def.roughness ?? 1;
  }
  if (tile !== undefined || cover || def.wear || def.tiles) applyWorldPatch(material, { tile, local, cover, wear: def.wear, tiles: def.tiles });
  return material;
}

/**
 * A copy of a loaded model's material with the cover layer added. Cached glTF materials are shared
 * with every map using the model, so they are never changed in place; the caller owns (holds the
 * textures of, and disposes) the copy. Non-standard materials are returned as they are.
 */
export function coveredCopy(material: Material, cover: CoverParams): Material {
  if (!(material instanceof MeshStandardMaterial)) return material;
  const copy = material.clone();
  applyWorldPatch(copy, { local: false, cover });
  return copy;
}
