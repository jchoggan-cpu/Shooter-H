import { useEffect, useMemo } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, ShaderMaterial } from 'three';
import { effectTime, OUTPUT, withFog } from './effects/glsl';
import { usePixelScale } from './effects/usePixelScale';
import { seededRandom } from './mapBuilders';
import type { ParticlesDef } from './mapTypes';

/** Per-kind defaults: colour, sprite size (m), fall speed (m/s, negative rises), drift, flutter (m), opacity. */
const KINDS: Record<ParticlesDef['kind'], { color: string; size: number; fall: number; wind: [number, number]; flutter: number; opacity: number }> = {
  snow: { color: '#ffffff', size: 0.06, fall: 1.1, wind: [0.6, 0.2], flutter: 0.35, opacity: 0.9 },
  dust: { color: '#d9ccb0', size: 0.025, fall: 0.03, wind: [0.08, 0.03], flutter: 0.25, opacity: 0.45 },
  ash: { color: '#9d9893', size: 0.045, fall: 0.45, wind: [0.6, 0.2], flutter: 0.5, opacity: 0.8 },
  embers: { color: '#ff7a2a', size: 0.04, fall: -0.6, wind: [0.2, 0.1], flutter: 0.3, opacity: 1 },
};

/**
 * Every particle's position is a pure function of its seed and the time, wrapped into a box centred
 * on the camera: no CPU work per particle per frame, and the weather is everywhere the player goes
 * while staying fixed in the world (walking doesn't drag the snow along).
 */
const VERTEX = /* glsl */ `
  uniform float time;
  uniform float area;
  uniform float size;
  uniform float fall;
  uniform vec2 wind;
  uniform float flutter;
  uniform float pixelScale;
  attribute float aRand;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    float speed = 0.7 + 0.6 * aRand;
    vec3 p = position * area + vec3( wind.x, -fall * speed, wind.y ) * time;
    float ph = aRand * 62.83;
    p += flutter * vec3( sin( time * ( 0.9 + aRand ) + ph ), 0.3 * sin( time * 1.7 + ph * 1.3 ), cos( time * ( 0.7 + aRand * 0.8 ) + ph * 0.7 ) );
    vec3 origin = cameraPosition - area * 0.5;
    p = mod( p - origin, area ) + origin;
    // Fade near the box faces so particles never pop in or out where the box wraps.
    vec3 edge = abs( p - cameraPosition ) / ( area * 0.5 );
    vAlpha = 1.0 - smoothstep( 0.7, 1.0, max( edge.x, max( edge.y, edge.z ) ) );
    #ifdef EMBERS
      vAlpha *= 0.55 + 0.45 * sin( time * ( 6.0 + aRand * 9.0 ) + ph );
    #endif
    vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
    // Flakes right in front of the lens would be huge blurry discs: fade them and cap the sprite size.
    vAlpha *= smoothstep( 0.3, 1.2, -mvPosition.z );
    gl_PointSize = clamp( size * ( 0.6 + 0.8 * aRand ) * pixelScale / -mvPosition.z, 1.0, 24.0 );
    #include <fog_vertex>
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float a = smoothstep( 0.5, 0.1, length( gl_PointCoord - 0.5 ) ) * vAlpha * opacity;
    if ( a < 0.003 ) discard;
    #ifdef EMBERS
      gl_FragColor = vec4( color * a * 3.0, 1.0 );
      #ifdef USE_FOG
        #ifdef FOG_EXP2
          gl_FragColor.rgb *= exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
        #else
          gl_FragColor.rgb *= 1.0 - smoothstep( fogNear, fogFar, vFogDepth );
        #endif
      #endif
    #else
      gl_FragColor = vec4( color, a );
      #include <fog_fragment>
    #endif
    ${OUTPUT}
  }`;

/** Weather from theme.particles: one GPU points draw. `scale` thins the count (the quality tier's share). */
export function Weather({ particles, scale = 1 }: { particles: ParticlesDef; scale?: number }) {
  const k = KINDS[particles.kind];
  const count = Math.max(1, Math.round(particles.count * scale));
  const pixelScale = useMemo(() => ({ value: 800 }), []);
  usePixelScale(pixelScale);

  const geometry = useMemo(() => {
    const rand = seededRandom(4242);
    const pos = new Float32Array(count * 3);
    const r = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos.set([rand(), rand(), rand()], i * 3);
      r[i] = rand();
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aRand', new BufferAttribute(r, 1));
    return g;
  }, [count]);

  const material = useMemo(() => {
    const embers = particles.kind === 'embers';
    return new ShaderMaterial({
      uniforms: withFog({
        time: effectTime,
        pixelScale,
        area: { value: particles.area ?? 40 },
        size: { value: particles.size ?? k.size },
        fall: { value: k.fall * (particles.speed ?? 1) },
        wind: { value: particles.wind ?? k.wind },
        flutter: { value: k.flutter },
        color: { value: new Color(particles.color ?? k.color) },
        opacity: { value: k.opacity },
      }),
      defines: embers ? { EMBERS: '' } : {},
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      blending: embers ? AdditiveBlending : NormalBlending,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
  }, [particles, k, pixelScale]);

  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  // Positions are computed in the shader around the camera, so the geometry's bounds mean nothing.
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />;
}
