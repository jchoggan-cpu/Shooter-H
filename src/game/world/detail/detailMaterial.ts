import { MeshStandardMaterial, type Texture } from 'three';
import { ESCALATOR } from '../../../config/constants';
import { ATLAS_SIZE, FRAME_W } from './atlas';
import { FX } from './geoKit';

/**
 * The one look every detail prop is drawn with: colour, roughness, metalness and glow come from each vertex, pictures
 * from the shared sheet, and a layer of grime from world-space noise, so new props sit in the run-down mall instead of
 * shining like new plastic. Animated parts (FX in geoKit.ts) read the shared clock.
 */
export const detailUniforms = {
  /** Seconds on the map's shared clock (MoverRuntime.time): the same on every device in a round. */
  detailTime: { value: 0 },
};

/** Codes above FX's own: a part riding up and down (carousel animals) and a travelling handrail. */
export const FX_BOB = 60;
export const FX_BOB_STEPS = 32;
export const FX_BELT_UP = 100;
export const FX_BELT_DOWN = 101;

const VERTEX_PARS = `
attribute vec4 aSurf;
varying vec4 vSurf;
varying vec3 vWorldAt;
uniform float detailTime;
`;

const FRAGMENT_PARS = `
varying vec4 vSurf;
varying vec3 vWorldAt;
uniform float detailTime;
uniform float detailGrime;
float detailHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float detailNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( detailHash( i ), detailHash( i + vec2( 1, 0 ) ), f.x ), mix( detailHash( i + vec2( 0, 1 ) ), detailHash( i + 1.0 ), f.x ), f.y );
}
`;

export interface DetailMaterialOptions {
  glass?: boolean;
  /** Strength of the grime, 0..1. */
  grime?: number;
  /** Extra vertex code run on \`transformed\` (carousel bob, escalator travel), with its uniforms. */
  vertex?: { key: string; pars: string; code: string; uniforms?: Record<string, { value: unknown }> };
}

export function detailMaterial(map: Texture, { glass = false, grime = 0.4, vertex }: DetailMaterialOptions = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ map, vertexColors: true, transparent: glass, depthWrite: !glass, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, detailUniforms, { detailGrime: { value: grime } }, vertex?.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${VERTEX_PARS}${vertex?.pars ?? ''}\nvoid main() {`)
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vSurf = aSurf;
        if ( aSurf.w == ${FX.strip}.0 ) vMapUv.x += floor( mod( detailTime * 3.0, 4.0 ) ) * ${(FRAME_W / ATLAS_SIZE).toFixed(8)};`,
      )
      // Colours are stored as square roots, so dark ones keep their shade in 8 bits.
      .replace('#include <color_vertex>', '#include <color_vertex>\n  vColor.rgb *= vColor.rgb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex?.code ?? ''}`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 detailAt = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          detailAt = instanceMatrix * detailAt;
        #endif
        vWorldAt = ( modelMatrix * detailAt ).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT_PARS}\nvoid main() {`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float detailGlow = vSurf.z / 31.875;
        float fx = floor( vSurf.w + 0.5 );
        if ( fx == ${FX.flicker}.0 ) {
          float q = detailNoise( vec2( floor( detailTime * 11.0 ), floor( vWorldAt.x * 0.2 ) + 7.0 ) );
          detailGlow *= q > 0.8 ? 0.25 : 1.0;
        } else if ( fx >= ${FX.chase}.0 && fx < ${FX.chase + FX.chaseSteps}.0 ) {
          float at = fract( ( fx - ${FX.chase}.0 ) / 4.0 - detailTime * 0.7 );
          detailGlow *= 0.45 + 0.75 * smoothstep( 0.35, 0.0, abs( at - 0.5 ) );
        } else if ( fx == ${FX_BELT_UP}.0 || fx == ${FX_BELT_DOWN}.0 ) {
          // A moulded mark every 0.9 m shows the handrail travelling.
          float run = vWorldAt.x + ( fx == ${FX_BELT_UP}.0 ? -1.0 : 1.0 ) * detailTime * DETAIL_BELT;
          float mark = smoothstep( 0.07, 0.03, abs( fract( run / 0.9 ) - 0.5 ) * 0.9 );
          diffuseColor.rgb += mark * 0.16;
        }
        // Grime: brown patches, thicker near the floor, none on lit parts.
        vec2 gp = vWorldAt.xz + vWorldAt.y * vec2( 0.71, -0.63 );
        float dirt = smoothstep( 0.35, 0.8, 0.6 * detailNoise( gp * 1.9 ) + 0.4 * detailNoise( gp * 7.3 + 9.0 ) );
        dirt *= detailGrime * ( 1.0 - min( 1.0, detailGlow * 1.5 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.34, 0.28, 0.23 ), dirt );`,
      )
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp( vSurf.x / 255.0 + dirt * 0.3, 0.04, 1.0 );`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = vSurf.y / 255.0;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  // Strong lights shine in a deeper shade of their colour, so tone mapping leaves them coloured instead of white.
  vec3 detailShine = mix( diffuseColor.rgb, pow( diffuseColor.rgb, vec3( 1.7 ) ), clamp( detailGlow - 1.2, 0.0, 1.0 ) );
  totalEmissiveRadiance += detailShine * detailGlow;
  // ...and a lit tube shows its light, not the lamps falling on it.
  diffuseColor.rgb *= 1.0 - 0.75 * clamp( detailGlow - 0.8, 0.0, 1.0 );`)
      .replaceAll('DETAIL_BELT', BELT_SPEED.toFixed(4));
  };
  m.customProgramCacheKey = () => `detail-${glass ? 'glass' : 'solid'}-${vertex?.key ?? ''}`;
  return m;
}

/** Horizontal speed of the escalators' steps and handrails (m/s): what is drawn is what carries people. */
export const BELT_SPEED = ESCALATOR.speed;
