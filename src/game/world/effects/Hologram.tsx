import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import type { HologramEffect } from '../mapTypes';
import { ADDITIVE_FOG, effectTime, OUTPUT, withFog } from './glsl';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vY = position.y;
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    vNormal = normalize( normalMatrix * normal );
    vView = normalize( -mvPosition.xyz );
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

/** Shared head of the hologram fragment shaders: colour, clock, and a flicker that every part follows. */
const FRAGMENT_HEAD = /* glsl */ `
  uniform vec3 color;
  uniform float time;
  uniform float height;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  #include <fog_pars_fragment>
  float holoFlicker() { return 0.9 + 0.1 * sin( time * 37.0 ) * sin( time * 3.1 ); }`;

/** The globe: bright fresnel rim, latitude/longitude grid lines, and a scan band sweeping up. */
const GLOBE_FRAGMENT = /* glsl */ `${FRAGMENT_HEAD}
  float gridLine( float v, float width ) { float f = abs( fract( v ) - 0.5 ); return smoothstep( width, 0.0, 0.5 - f ); }
  void main() {
    float facing = abs( dot( normalize( vNormal ), normalize( vView ) ) );
    float rim = pow( 1.0 - facing, 2.5 );
    float lines = max( gridLine( vUv.x * 24.0, 0.06 ), gridLine( vUv.y * 12.0, 0.06 ) );
    float scan = smoothstep( 0.06, 0.0, abs( fract( vUv.y - time * 0.15 ) - 0.5 ) - 0.44 );
    float a = rim * 0.9 + lines * 0.35 + scan * 0.2 + 0.02;
    gl_FragColor = vec4( color * a * holoFlicker(), 1.0 );
    ${ADDITIVE_FOG}
    ${OUTPUT}
  }`;

/** The projector beam: brightest where it faces you and at its base, soft at its edges and fading upward. */
const CONE_FRAGMENT = /* glsl */ `${FRAGMENT_HEAD}
  void main() {
    float facing = abs( dot( normalize( vNormal ), normalize( vView ) ) );
    float up = clamp( vY / height + 0.5, 0.0, 1.0 );
    float a = pow( facing, 2.0 ) * ( 1.0 - up ) * 0.35 * ( 0.85 + 0.15 * sin( vY * 40.0 - time * 6.0 ) );
    gl_FragColor = vec4( color * a * holoFlicker(), 1.0 );
    ${ADDITIVE_FOG}
    ${OUTPUT}
  }`;

/** Flat parts (rings, the projector pad glow): solid colour, the pad fading out radially. */
const FLAT_FRAGMENT = /* glsl */ `${FRAGMENT_HEAD}
  uniform float radial;
  void main() {
    float a = mix( 1.0, smoothstep( 0.5, 0.0, length( vUv - 0.5 ) ), radial );
    gl_FragColor = vec4( color * a * holoFlicker() * 1.5, 1.0 );
    ${ADDITIVE_FOG}
    ${OUTPUT}
  }`;

function holoMaterial(fragmentShader: string, color: Color, extra: Record<string, { value: number }> = {}) {
  return new ShaderMaterial({
    uniforms: withFog({ color: { value: color }, time: effectTime, height: { value: 1 }, radial: { value: 0 }, ...extra }),
    vertexShader: VERTEX,
    fragmentShader,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    fog: true,
  });
}

/** Ring tilts (radians about x and z) and orbit speeds, so rings never line up. */
const RINGS = [
  { tilt: [1.2, 0.3], speed: 0.6, scale: 1.35 },
  { tilt: [-0.9, 0.8], speed: -0.45, scale: 1.5 },
  { tilt: [0.25, -1.1], speed: 0.35, scale: 1.25 },
  { tilt: [1.57, 0], speed: -0.25, scale: 1.65 },
];

function Hologram({ h }: { h: HologramEffect }) {
  const r = h.radius;
  const cone = h.coneHeight ?? 0;
  const ringCount = Math.min(h.rings ?? 3, RINGS.length);
  const globe = useRef<Group>(null);
  const orbits = useRef<(Group | null)[]>([]);

  const parts = useMemo(() => {
    const color = new Color(h.color ?? '#3ad8ff');
    const coneMaterial = holoMaterial(CONE_FRAGMENT, color);
    coneMaterial.uniforms.height.value = cone;
    return {
      globeGeometry: new SphereGeometry(r, 40, 24),
      globeMaterial: holoMaterial(GLOBE_FRAGMENT, color),
      ringGeometry: new TorusGeometry(1, 0.008, 6, 128),
      moonGeometry: new SphereGeometry(0.06, 12, 8),
      flatMaterial: holoMaterial(FLAT_FRAGMENT, color),
      // Wide at the globe, narrow at the projector: radiusTop, radiusBottom.
      coneGeometry: new CylinderGeometry(r * 0.85, r * 0.12, Math.max(cone, 0.01), 32, 1, true),
      coneMaterial,
      padGeometry: new CircleGeometry(r * 0.5, 32),
      padMaterial: holoMaterial(FLAT_FRAGMENT, color, { radial: { value: 1 } }),
    };
  }, [h.color, r, cone]);

  useEffect(() => () => Object.values(parts).forEach((p) => p.dispose()), [parts]);

  useFrame((_, dt) => {
    if (globe.current) globe.current.rotation.y += dt * 0.3;
    orbits.current.forEach((o, i) => o && (o.rotation.y += dt * RINGS[i].speed));
  });

  return (
    <group position={h.position} renderOrder={2}>
      <group ref={globe}>
        <mesh geometry={parts.globeGeometry} material={parts.globeMaterial} />
      </group>
      {RINGS.slice(0, ringCount).map((ring, i) => (
        <group key={i} rotation={[ring.tilt[0], 0, ring.tilt[1]]}>
          <group ref={(g) => void (orbits.current[i] = g)} scale={r * ring.scale}>
            <mesh geometry={parts.ringGeometry} material={parts.flatMaterial} rotation={[Math.PI / 2, 0, 0]} />
            <mesh geometry={parts.moonGeometry} material={parts.flatMaterial} position={[1, 0, 0]} />
          </group>
        </group>
      ))}
      {cone > 0 && (
        <>
          <mesh geometry={parts.coneGeometry} material={parts.coneMaterial} position={[0, -cone / 2, 0]} />
          <mesh geometry={parts.padGeometry} material={parts.padMaterial} position={[0, -cone + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        </>
      )}
    </group>
  );
}

/** Every hologram on the map (a handful of draw calls each). */
export function Holograms({ holograms }: { holograms: HologramEffect[] }) {
  return (
    <>
      {holograms.map((h, i) => (
        <Hologram key={i} h={h} />
      ))}
    </>
  );
}
