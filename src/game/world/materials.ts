import {
  MeshStandardMaterial,
  RepeatWrapping,
  ShaderChunk,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  type Texture,
} from 'three';
import type { MaterialDef } from './mapTypes';
import { textureSizeMetres, textureUrl } from './textures';

const loader = new TextureLoader();
const cache = new Map<string, Texture>();

/** Loads (once) and configures one texture image; it fills in asynchronously. */
function loadTexture(set: string, channel: 'color' | 'normal' | 'roughness'): Texture {
  const key = `${set}/${channel}`;
  let tex = cache.get(key);
  if (!tex) {
    tex = loader.load(textureUrl(set, channel));
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.anisotropy = 8;
    if (channel === 'color') tex.colorSpace = SRGBColorSpace;
    cache.set(key, tex);
  }
  return tex;
}

/** The uv varyings three.js's standard shader chunks sample with; all are replaced by our world-space uv. */
const UV_VARYINGS = /\b(vMapUv|vNormalMapUv|vRoughnessMapUv)\b/g;
const CHUNKS = ['normal_fragment_begin', 'normal_fragment_maps', 'map_fragment', 'roughnessmap_fragment'] as const;

/**
 * Makes a standard material sample its textures by world position ("box mapping"): each pixel uses
 * the two world axes its surface faces along, divided by the tile size. Our solids are unit shapes
 * scaled per instance, so ordinary uv coordinates would stretch textures; this keeps a brick the
 * same size on a kerb and on a tower.
 */
function applyBoxMapping(material: MeshStandardMaterial, tile: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.boxTile = { value: tile };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vBoxPos;\nvarying vec3 vBoxNormal;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 boxPos = vec4( transformed, 1.0 );
        vec3 boxN = objectNormal;
        #ifdef USE_INSTANCING
          boxPos = instanceMatrix * boxPos;
          boxN = mat3( instanceMatrix ) * boxN;
        #endif
        vBoxPos = ( modelMatrix * boxPos ).xyz;
        vBoxNormal = mat3( modelMatrix ) * boxN;`,
      );
    let frag = shader.fragmentShader.replace(
      'void main() {',
      `varying vec3 vBoxPos;
      varying vec3 vBoxNormal;
      uniform float boxTile;
      void main() {
        vec3 boxA = abs( normalize( vBoxNormal ) );
        vec2 boxUv = ( boxA.x > boxA.y && boxA.x > boxA.z ) ? vBoxPos.zy
          : ( boxA.y > boxA.z ) ? vBoxPos.xz : vBoxPos.xy;
        boxUv /= boxTile;`,
    );
    for (const chunk of CHUNKS) frag = frag.replace(`#include <${chunk}>`, ShaderChunk[chunk].replace(UV_VARYINGS, 'boxUv'));
    shader.fragmentShader = frag;
  };
  // Materials with different tile sizes compile to the same source; key the program cache on it.
  material.customProgramCacheKey = () => `box-${tile}`;
}

export function makeMaterial(def: MaterialDef): MeshStandardMaterial {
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
  if (def.texture) {
    const { set, tile = textureSizeMetres(def.texture.set), normalScale = 1 } = def.texture;
    material.map = loadTexture(set, 'color');
    material.normalMap = loadTexture(set, 'normal');
    material.normalScale = new Vector2(normalScale, normalScale);
    material.roughnessMap = loadTexture(set, 'roughness');
    // The roughness map multiplies `roughness`, so 1 lets the texture decide.
    material.roughness = def.roughness ?? 1;
    applyBoxMapping(material, tile);
  }
  return material;
}
