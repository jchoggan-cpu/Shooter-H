import { UniformsLib, UniformsUtils, type IUniform } from 'three';

/** Hash-based 2D value noise and a 4-octave fbm, 0..1. Cheap, no textures. */
export const NOISE2 = /* glsl */ `
float hash2( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise2( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash2( i ), hash2( i + vec2( 1, 0 ) ), f.x ), mix( hash2( i + vec2( 0, 1 ) ), hash2( i + 1.0 ), f.x ), f.y );
}
float fbm2( vec2 p ) {
  float v = 0.0, a = 0.5;
  for ( int i = 0; i < 4; i++ ) { v += a * noise2( p ); p = p * 2.03 + 11.7; a *= 0.5; }
  return v / 0.9375;
}`;

/** 3D value noise and fbm (octaves as a parameter), 0..1, for planet surfaces. */
export const NOISE3 = /* glsl */ `
float hash3( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float noise3( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = mix( mix( hash3( i ), hash3( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 0 ) ), hash3( i + vec3( 1, 1, 0 ) ), f.x ), f.y );
  float b = mix( mix( hash3( i + vec3( 0, 0, 1 ) ), hash3( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 1 ) ), hash3( i + 1.0 ), f.x ), f.y );
  return mix( a, b, f.z );
}
float fbm3( vec3 p, int octaves ) {
  float v = 0.0, a = 0.5, total = 0.0;
  for ( int i = 0; i < 7; i++ ) {
    if ( i >= octaves ) break;
    v += a * noise3( p ); total += a; p = p * 2.02 + 7.3; a *= 0.5;
  }
  return v / total;
}`;

/**
 * Fog for additive effects: mixing toward the fog colour (three's fog_fragment) would make glows add
 * fog-coloured light, so additive effects fade out with fog instead. Needs fog_pars_fragment.
 */
export const ADDITIVE_FOG = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFade = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFade = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb *= 1.0 - fogFade;
#endif`;

/**
 * Uniforms for a ShaderMaterial with `fog: true`: fresh fog uniforms plus its own, kept by reference
 * (UniformsUtils.merge would clone shared textures and the shared clock).
 */
export const withFog = (own: Record<string, IUniform>) => ({ ...UniformsUtils.clone(UniformsLib.fog), ...own });

/** One clock for every animated effect shader (and scatter sway), advanced once per frame by MapDecorations. */
export const effectTime: IUniform<number> = { value: 0 };

/**
 * Final colour conversion every custom shader ends with, as three's built-in materials do: tone mapping
 * and sRGB output when drawing straight to the screen (?lowfx), a no-op into the effect chain's buffers.
 */
export const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>`;
