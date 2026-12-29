import { Color, Vector3, type MeshStandardMaterial } from 'three';
import type { GameMap, MaterialDef } from './mapTypes';

/** Lamps one map may have (a loop in the tunnel materials' shader). */
export const MAX_LAMPS = 32;

/**
 * Makes a tunnel material glow in the light of the map's underground lamps: a warm pool round each lantern, worked out
 * in that material's own shader. A real point light would cost every pixel of the whole map, above ground too.
 */
export function lampLit(material: MeshStandardMaterial, def: MaterialDef, map: GameMap): MeshStandardMaterial {
  const lamps = map.underground?.lamps;
  if (!def.lamps || !lamps?.length || !(def.texture || def.wear)) return material;
  const n = Math.min(MAX_LAMPS, lamps.length);
  const at = lamps.slice(0, n).map((l) => new Vector3(...l.position));
  const light = lamps.slice(0, n).map((l) => new Color(l.color).multiplyScalar(l.power ?? 1));
  const reach = lamps.slice(0, n).map((l) => l.reach);
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.lampAt = { value: at };
    shader.uniforms.lampLight = { value: light };
    shader.uniforms.lampReach = { value: reach };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform vec3 lampAt[${n}];\nuniform vec3 lampLight[${n}];\nuniform float lampReach[${n}];\nvoid main() {`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 lampN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
          vec3 lampSum = vec3( 0.0 );
          for ( int i = 0; i < ${n}; i ++ ) {
            vec3 to = lampAt[i] - vBoxPos;
            float d = length( to );
            float fall = max( 0.0, 1.0 - d / lampReach[i] );
            lampSum += lampLight[i] * fall * fall * ( 0.35 + 0.65 * max( 0.0, dot( lampN, to / max( d, 0.01 ) ) ) );
          }
          totalEmissiveRadiance += diffuseColor.rgb * lampSum * 3.8;
        }`,
      );
  };
  material.customProgramCacheKey = () => `${key}-lamps${n}`;
  return material;
}
