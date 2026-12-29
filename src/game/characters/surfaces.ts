import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { CHARACTER_DETAIL } from '../../config/constants';

/**
 * What a character is made of. Every vertex carries a surface kind next to its colour (the `surf` attribute: kind,
 * fur layer 0..1, fur length, and the size the part is drawn at: a big head hangs on a shrunk bone), and one shader patch draws them all: fur, painted and bare metal, cloth,
 * knitting, rubber, leather, feathers, slime, skin and denim. So a whole character with its costume stays one mesh
 * and one draw call. Patterns are laid out in the rest pose (they move with the body), from one small shared texture
 * made once. Fur also has thin shells above the skin (buildLook merges them into the same mesh), with every pixel
 * between the hairs left out.
 */
export const SURFACES = ['plastic', 'fur', 'tabby', 'metal', 'bare', 'cloth', 'knit', 'rubber', 'leather', 'feather', 'slime', 'skin', 'denim', 'wool'] as const;
export type Surface = (typeof SURFACES)[number];
export const surfaceId = (s: Surface) => SURFACES.indexOf(s);
export const isFurry = (id: number) => id === 1 || id === 2;

type Detail = (typeof CHARACTER_DETAIL)[keyof typeof CHARACTER_DETAIL];

/** Whole-number noise 0..1 that repeats every `n` cells. */
function cellNoise(x: number, y: number, n: number, seed: number): number {
  const a = ((x % n) + n) % n;
  const b = ((y % n) + n) % n;
  let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 1, 668265263) + Math.imul(seed + 1, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise 0..1 at (u, v) in 0..1, `nx` × `ny` cells across the tile, wrapping round. */
function smoothNoise(u: number, v: number, nx: number, ny: number, seed: number): number {
  const x = u * nx;
  const y = v * ny;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const f = (t: number) => t * t * (3 - 2 * t);
  const fx = f(x - x0);
  const fy = f(y - y0);
  const at = (i: number, j: number) => cellNoise((x0 + i) % nx, (y0 + j) % ny, nx * ny, seed);
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
}

/** The detail tile's pixels: R hair strands (along v), G brushed scratches (along u), B soft blotches, A grain. */
export function detailPixels(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const v = j / size;
      const o = (j * size + i) * 4;
      // Clumps of hair: thin across, long along, waving a little.
      const wave = u + 0.012 * Math.sin(v * Math.PI * 4) + 0.02 * smoothNoise(u, v, 4, 4, 1);
      const w = wave - Math.floor(wave);
      const strands = 0.5 * smoothNoise(w, v, 64, 8, 2) + 0.3 * smoothNoise(w, v, 28, 5, 3) + 0.2 * smoothNoise(w, v, 12, 4, 4);
      const brushed = 0.6 * smoothNoise(u, v, 6, 128, 5) + 0.4 * smoothNoise(u, v, 16, 64, 6);
      const soft = 0.55 * smoothNoise(u, v, 4, 4, 7) + 0.3 * smoothNoise(u, v, 9, 9, 8) + 0.15 * smoothNoise(u, v, 21, 21, 9);
      const grain = 0.6 * smoothNoise(u, v, 64, 64, 10) + 0.4 * smoothNoise(u, v, 32, 32, 11);
      out[o] = 255 * Math.min(1, Math.max(0, (strands - 0.5) * 2 + 0.5));
      out[o + 1] = 255 * Math.min(1, Math.max(0, (brushed - 0.5) * 1.8 + 0.5));
      out[o + 2] = 255 * Math.min(1, Math.max(0, (soft - 0.5) * 2 + 0.5));
      out[o + 3] = 255 * Math.min(1, Math.max(0, (grain - 0.5) * 1.8 + 0.5));
    }
  return out;
}

let tile: DataTexture | null = null;
function detailTile(): DataTexture {
  if (tile) return tile;
  const size = 256;
  tile = new DataTexture(detailPixels(size), size, size, RGBAFormat, UnsignedByteType);
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.magFilter = LinearFilter;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 4;
  tile.needsUpdate = true;
  return tile;
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 surf;
flat varying float vKind;
varying float vLayer;
varying vec3 vRest;
varying vec3 vRestN;
void main() {`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vKind = surf.x;
vLayer = surf.y;
vRest = position * surf.w;
vRestN = normal;
if ( surf.y > 0.0 ) {
  // Hair stands off the skin and hangs a little toward its tip.
  transformed += normal * surf.y * surf.z;
  transformed.y -= surf.y * surf.y * surf.z * 0.55;
}`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uDetail;
flat varying float vKind;
varying float vLayer;
varying vec3 vRest;
varying vec3 vRestN;
float sHeight;
float sRough;
float sMetal;
float sSheen;
bool sGap;
vec4 detailAt( vec3 p, vec3 w ) {
#ifdef SURFACE_BLEND
  return texture2D( uDetail, p.zy ) * w.x + texture2D( uDetail, p.xz ) * w.y + texture2D( uDetail, p.xy ) * w.z;
#else
  return texture2D( uDetail, w.x > w.y && w.x > w.z ? p.zy : w.y > w.z ? p.xz : p.xy );
#endif
}
float lineAt( float d, float halfWidth, float px ) {
  return 1.0 - smoothstep( halfWidth, halfWidth + px, abs( d ) );
}
void main() {`;

const FRAGMENT_BODY = /* glsl */ `
#include <color_fragment>
sHeight = 0.0;
sRough = roughness;
sMetal = metalness;
sSheen = 0.0;
sGap = false;
{
  int kind = int( vKind + 0.5 );
  vec3 p = vRest;
  vec3 rn = normalize( vRestN );
  vec3 w = abs( rn );
  w = w * w * w;
  w /= w.x + w.y + w.z;
  // Size of a pixel on the body (m): fine patterns fade out before they would shimmer.
  float px = max( length( dFdx( p ) ), length( dFdy( p ) ) );
  float fine = 1.0 - smoothstep( 0.002, 0.007, px );
  float mid = 1.0 - smoothstep( 0.008, 0.03, px );
  float facing = clamp( dot( normalize( vNormal ), normalize( vViewPosition ) ) * ( gl_FrontFacing ? 1.0 : - 1.0 ), 0.0, 1.0 );
  // How sharply the shape bends here (1/m): edges wear first.
  float bend = length( fwidth( rn ) ) / max( px, 1e-5 );
  vec4 d = detailAt( p * 4.0, w );
  vec4 big = detailAt( p * 1.3 + 0.37, w );
  float blotch = big.b;
  vec3 col = diffuseColor.rgb;
  if ( kind == 1 || kind == 2 ) {
    vec3 q = p * 5.0;
    q.y += vLayer * 0.07;
    vec4 h = detailAt( q, w );
#ifdef FUR_SHELLS
    if ( vLayer > 0.0 ) {
      float hair = h.a * 0.55 + h.r * 0.6 - 0.12;
      // Between the hairs: left out at the end, as nothing may be sampled or compared with its neighbours after that.
      sGap = hair < vLayer * 0.85;
    }
#endif
    if ( kind == 2 ) {
      // Tabby: wavy bands round the back and sides.
      float band = sin( p.y * 62.0 + abs( p.x ) * 26.0 + ( blotch - 0.5 ) * 5.0 );
      col = mix( col, col * vec3( 0.72, 0.36, 0.2 ), smoothstep( 0.1, 0.55, band ) * 0.85 );
    }
    float strand = mix( 0.5, h.r, 0.35 + 0.65 * mid );
    col *= mix( 0.68, 1.24, strand ) * mix( 0.86, 1.14, blotch );
    col = mix( col, col * col * 1.15, ( 1.0 - blotch ) * 0.35 );
    // Dark at the roots, light at the tips.
    col *= mix( 0.7, 1.22, vLayer );
#ifndef FUR_SHELLS
    col *= 1.2;
#endif
    sHeight = strand * 0.007;
    sRough = 0.92 - strand * 0.18;
    sSheen = 0.42;
  } else if ( kind == 3 ) {
    // Painted sheet metal: panel lines with rivets, scratches, paint worn off at the edges.
    vec2 cell = vec2( p.y + 0.035, abs( p.x ) - 0.004 ) / vec2( 0.17, 0.21 );
    vec2 to = ( fract( cell + 0.5 ) - 0.5 ) * vec2( 0.17, 0.21 );
    float seam = max( lineAt( to.x, 0.0035, px ) * ( 1.0 - w.y ), lineAt( to.y, 0.0035, px ) * ( 1.0 - w.x ) );
    vec2 rv = vec2( abs( to.x ) - 0.016, ( fract( ( abs( p.x ) + p.z ) / 0.045 ) - 0.5 ) * 0.045 );
    float rivet = ( 1.0 - smoothstep( 0.0045, 0.006 + px, length( rv ) ) ) * ( 1.0 - w.y ) * mid;
    float scratch = smoothstep( 0.72, 0.86, d.g ) * smoothstep( 0.45, 0.7, blotch ) * mid;
    float worn = smoothstep( 14.0, 38.0, bend ) * smoothstep( 0.42, 0.62, big.b * 0.6 + d.b * 0.4 ) * mid;
    float bare = clamp( max( scratch * 0.6, worn ), 0.0, 1.0 );
    col *= mix( 0.94, 1.2, blotch );
    col *= 1.0 - 0.14 * smoothstep( 0.55, 0.9, d.b ) * ( 1.0 - bare );
    col = mix( col, vec3( 0.5, 0.52, 0.56 ), bare * 0.85 );
    col *= 1.0 - seam * 0.72;
    col = mix( col, vec3( 0.62, 0.64, 0.68 ), rivet * 0.7 );
    sHeight = - seam * 0.004 + rivet * 0.004 + d.g * 0.0004 - bare * 0.0008;
    sRough = mix( 0.24 + 0.24 * blotch, 0.34, bare );
    sMetal = max( 0.08, max( bare, rivet ) * 0.85 );
  } else if ( kind == 4 ) {
    // Bare metal: brushed, with duller patches.
    float dull = smoothstep( 0.5, 0.85, blotch );
    col *= mix( 0.82, 1.12, d.g ) * ( 1.0 - dull * 0.32 );
    sHeight = d.g * 0.0009;
    sRough = 0.2 + 0.2 * d.g + 0.26 * dull;
    sMetal = 0.88;
  } else if ( kind == 5 ) {
    // Woven cloth with soft creases.
    vec2 uv = w.x > w.z && w.x > w.y ? p.zy : w.y > w.z ? p.xz : p.xy;
    float weave = sin( uv.x * 1100.0 ) * sin( uv.y * 1100.0 );
    float crease = detailAt( p * 0.9 + 0.71, w ).b;
    col *= mix( 0.76, 1.2, blotch ) * mix( 0.84, 1.14, crease ) * ( 1.0 + weave * 0.13 * fine );
    sHeight = weave * 0.0005 * fine + crease * 0.012 + d.a * 0.0008;
    sRough = 0.93;
    sSheen = 0.16;
  } else if ( kind == 12 ) {
    // Denim: a slanting twill, faded where it rubs, dark seams down the sides with two rows of pale stitching.
    vec2 uv = w.x > w.z && w.x > w.y ? p.zy : w.y > w.z ? p.xz : p.xy;
    float twill = sin( ( uv.x + uv.y ) * 330.0 ) * mid + sin( ( uv.x + uv.y ) * 900.0 ) * 0.6 * fine;
    float fade = smoothstep( 0.46, 0.74, blotch * 0.75 + d.b * 0.25 );
    float grey = dot( col, vec3( 0.3, 0.5, 0.2 ) );
    // Broad washed patches that still show across a playground.
    float wash = detailAt( p * 0.8 + 0.19, w ).b;
    col *= ( 1.0 + twill * 0.16 ) * mix( 0.8, 1.1, big.r ) * mix( 0.55, 1.4, smoothstep( 0.2, 0.8, wash ) );
    col = mix( col, mix( vec3( grey ), diffuseColor.rgb, 0.45 ) * 1.5 + 0.09, fade * 0.5 );
    float side = smoothstep( 0.62, 0.8, w.x );
    float seam = lineAt( p.z, 0.004, px ) * side;
    float thread = ( lineAt( abs( p.z ) - 0.014, 0.0022, px ) * side ) * step( 0.35, fract( p.y / 0.018 ) );
    col = mix( col, col * 0.4, seam );
    col = mix( col, vec3( 0.95, 0.62, 0.22 ), thread * mid * 0.9 );
    sHeight = twill * 0.0007 + thread * 0.0012 - seam * 0.002;
    sRough = 0.92;
    sSheen = 0.14;
  } else if ( kind == 13 ) {
    // A chunky jumper: big plaited stitches, yarn of several shades.
    vec2 uv = w.x > w.z && w.x > w.y ? p.zy : w.y > w.z ? p.xz : p.xy;
    float a = abs( fract( uv.x / 0.036 ) - 0.5 ) * 2.0;
    float row = ( uv.y + a * 0.016 ) / 0.026;
    float stitch = sin( fract( row ) * 3.14159 ) * ( 1.0 - pow( a, 5.0 ) );
    float yarn = fract( sin( dot( floor( vec2( uv.x / 0.036, row ) ), vec2( 12.99, 78.23 ) ) ) * 43758.55 );
    col *= mix( 0.92, mix( 0.5, 1.22, stitch ), mid ) * mix( 0.82, 1.16, blotch ) * mix( 1.0, mix( 0.82, 1.2, yarn ), mid );
    sHeight = stitch * 0.0032 * mid;
    sRough = 0.98;
    sSheen = 0.12;
  } else if ( kind == 6 ) {
    // Knitting: columns of little Vs, round the body.
    float u = atan( p.x, p.z + 0.02 ) * 0.3;
    float a = abs( fract( u / 0.026 ) - 0.5 ) * 2.0;
    float row = fract( ( p.y + a * 0.011 ) / 0.02 );
    float stitch = sin( row * 3.14159 ) * ( 1.0 - pow( a, 6.0 ) );
    col *= mix( 0.95, mix( 0.55, 1.14, stitch ), mid ) * mix( 0.88, 1.08, blotch );
    sHeight = stitch * 0.005 * mid;
    sRough = 0.95;
    sSheen = 0.22;
  } else if ( kind == 7 ) {
    // Wet rubber: dark creases, glossy wet patches, drops.
    float wet = smoothstep( 0.45, 0.62, blotch );
    float drop = smoothstep( 0.6, 0.85, d.a ) * mid;
    float ring = lineAt( ( fract( p.y / 0.13 + 0.25 ) - 0.5 ) * 0.13, 0.004, px ) * ( 1.0 - w.y );
    col *= mix( 1.25, 0.86, wet ) * mix( 0.9, 1.06, big.r ) * ( 1.0 - ring * 0.5 );
    sHeight = big.b * 0.008 - ring * 0.0016;
    sRough = mix( 0.5, 0.16, max( wet, drop * 0.7 ) );
  } else if ( kind == 8 ) {
    // Leather: pebbled, lighter where it is rubbed.
    float rub = smoothstep( 12.0, 40.0, bend ) * mid;
    col *= mix( 0.68, 1.12, blotch ) * mix( 0.86, 1.08, d.a );
    col = mix( col, col * 1.6 + 0.03, rub * smoothstep( 0.35, 0.65, d.b ) * 0.6 );
    sHeight = d.a * 0.0016;
    sRough = 0.46 + 0.24 * d.a;
  } else if ( kind == 9 ) {
    // Feathers: overlapping rows round the body, sleek and a little wet.
    float v = p.y / 0.042;
    float u = atan( p.x, p.z + 0.02 ) * 5.4;
    float r0 = floor( v );
    vec2 f = vec2( fract( u + mod( r0, 2.0 ) * 0.5 ) - 0.5, fract( v ) );
    float tip = f.y - 1.6 * f.x * f.x;
    float under = step( tip, 0.0 );
    float along = under > 0.5 ? tip + 1.0 : tip;
    float shade = mix( 1.35, 0.55, clamp( along, 0.0, 1.0 ) );
    float quill = lineAt( f.x * 0.055, 0.0012, px ) * fine * ( 1.0 - under );
    float rim = 1.0 - smoothstep( 0.04, 0.2, along );
    float k = 1.0 - smoothstep( 0.012, 0.045, px );
    col *= mix( 1.0, shade, k * 0.85 ) * mix( 0.8, 1.2, blotch );
    col += diffuseColor.rgb * rim * k * 0.55 + quill * 0.03;
    // An oily blue-green sheen on dark feathers.
    col += vec3( 0.01, 0.045, 0.085 ) * pow( 1.0 - facing, 1.6 ) * ( 0.5 + blotch );
    sHeight = ( 1.0 - along ) * 0.005 * k + d.r * 0.0008;
    sRough = 0.3 + 0.22 * d.r;
    sSheen = 0.1;
  } else if ( kind == 10 ) {
    // Slime: deep and dark at the core, light shining through its thin edges, bubbles hanging inside.
    vec3 eye = normalize( vViewPosition );
    vec3 bx = normalize( cross( vec3( 0.0, 1.0, 0.0 ), eye ) );
    float bubbles = 0.0;
    float glint = 0.0;
    for ( int i = 1; i <= 2; i ++ ) {
      float deep = float( i );
      vec3 g = ( p - rn * deep * 0.035 * facing ) * ( 10.5 - deep * 3.0 ) + deep * 3.7;
      vec3 id = floor( g );
      vec3 rnd = fract( sin( vec3( dot( id, vec3( 12.99, 78.23, 37.72 ) ), dot( id, vec3( 39.35, 11.14, 83.15 ) ), dot( id, vec3( 73.16, 52.24, 9.15 ) ) ) ) * 43758.55 );
      vec3 c = fract( g ) - 0.3 - rnd * 0.4;
      float r = 0.09 + 0.22 * rnd.x * rnd.y;
      float e = length( c );
      bubbles += ( smoothstep( r * 0.55, r, e ) - smoothstep( r, r * 1.18, e ) ) * step( 0.45, rnd.z ) / deep;
      glint += ( 1.0 - smoothstep( r * 0.1, r * 0.35, length( c - vec3( - 0.4, 0.45, 0.4 ) * r ) ) ) * step( 0.45, rnd.z ) / deep;
    }
    float edge = pow( 1.0 - facing, 1.7 );
    float swirl = detailAt( p * 0.9 + rn * 0.05 * facing, w ).b;
    // Dark and deep in the middle and low down, bright and greenish where it is thin.
    float thin = clamp( edge * 1.15 + 0.12 + ( swirl - 0.5 ) * 1.1 + rn.y * 0.28, 0.0, 1.0 );
    col = mix( col * vec3( 0.2, 0.4, 0.78 ), col * 1.35 + vec3( 0.0, 0.17, 0.12 ), thin );
    col += ( bubbles * 0.62 + glint * 1.0 ) * mix( vec3( 0.5, 0.85, 1.0 ), vec3( 1.0 ), 0.4 ) * mid;
    sHeight = big.b * 0.012;
    sRough = 0.07;
    sSheen = 0.5;
  } else if ( kind == 11 ) {
    // Skin: soft, warmer in places.
    vec2 fc = floor( ( w.z > 0.5 ? p.xy : p.zy ) / 0.026 );
    vec2 fr = fract( sin( vec2( dot( fc, vec2( 12.99, 78.23 ) ), dot( fc, vec2( 39.35, 11.14 ) ) ) ) * 43758.55 );
    float freckle = ( 1.0 - smoothstep( 0.0035, 0.0055 + px * 0.5, length( ( fract( ( w.z > 0.5 ? p.xy : p.zy ) / 0.026 ) - 0.25 - fr * 0.5 ) * 0.026 ) ) ) * step( 0.8, fr.x ) * mid;
    // Freckles and blushes are for warm skin only (not a blue face or paw pads).
    float warm = step( col.b * 1.6, col.r );
    freckle *= warm;
    col *= mix( mix( vec3( 0.86 ), vec3( 1.08, 0.72, 0.6 ), warm ), vec3( 1.1, 1.06, 1.02 ), smoothstep( 0.2, 0.75, blotch ) ) * mix( 0.95, 1.04, d.a );
    col = mix( col, col * vec3( 0.68, 0.5, 0.4 ), freckle * 0.6 );
    sHeight = d.a * 0.0005;
    sRough = 0.56 + 0.1 * d.a;
    sSheen = 0.12;
  } else {
    // Toy plastic: a little scuffed.
    float scuff = smoothstep( 0.7, 0.9, d.g ) * smoothstep( 0.5, 0.75, blotch ) * mid;
    col *= mix( 0.9, 1.05, blotch );
    col = mix( col, col * 0.8 + 0.1, scuff * 0.5 );
    sHeight = - scuff * 0.0006;
    sRough = clamp( roughness + ( blotch - 0.5 ) * 0.22 + scuff * 0.2, 0.05, 1.0 );
  }
  diffuseColor.rgb = col;
}`;

const NORMAL_BODY = /* glsl */ `
#include <normal_fragment_maps>
{
  // Bumps from the height (m), as three's bump maps do it.
  vec3 sx = dFdx( - vViewPosition );
  vec3 sy = dFdy( - vViewPosition );
  vec3 r1 = cross( sy, normal );
  vec3 r2 = cross( normal, sx );
  float det = dot( sx, r1 );
  vec2 slope = vec2( dFdx( sHeight ), dFdy( sHeight ) );
  vec3 grad = sign( det ) * ( slope.x * r1 + slope.y * r2 );
  // Never steep, so an edge between two patterns does not sparkle.
  float most = abs( det ) * 0.55;
  float len = length( grad );
  if ( len > most ) grad *= most / len;
  normal = normalize( abs( det ) * normal - grad );
}`;

const SHEEN_BODY = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * sSheen * pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 2.5 );`;

/**
 * Makes a standard material draw the `surf` kinds. `hair`: the geometry has hair layers, drawn with the pixels
 * between the hairs left out.
 * Call after `stylize`; geometry without the attribute shows as plastic.
 */
export function surfaced<M extends MeshStandardMaterial>(material: M, detail: Detail, opts: { hair?: boolean } = {}): M {
  const previous = material.onBeforeCompile;
  const hair = !!opts.hair;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.uDetail = { value: detailTile() };
    shader.vertexShader = shader.vertexShader.replace('void main() {', VERTEX_PARS).replace('#include <begin_vertex>', VERTEX_BODY);
    shader.fragmentShader =
      (detail.blend ? '#define SURFACE_BLEND\n' : '') +
      (hair ? '#define FUR_SHELLS\n' : '') +
      shader.fragmentShader
        .replace('void main() {', FRAGMENT_PARS)
        .replace('#include <color_fragment>', FRAGMENT_BODY)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;')
        .replace('#include <normal_fragment_maps>', NORMAL_BODY)
        .replace('#include <emissivemap_fragment>', SHEEN_BODY)
        // After the last neighbour comparison (roughness, in the physical material's set-up), before the lights' cost.
        .replace('#include <lights_fragment_begin>', 'if ( sGap ) discard;\n#include <lights_fragment_begin>');
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}:surf:${detail.blend ? 1 : 0}:${hair ? 1 : 0}`;
  return material;
}
