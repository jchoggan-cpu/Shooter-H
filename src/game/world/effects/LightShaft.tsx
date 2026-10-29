import { useEffect, useMemo } from 'react';
import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Quaternion, ShaderMaterial, Vector3 } from 'three';
import type { GameMap, LightShaftEffect } from '../mapTypes';
import { surfaceHeightAt } from '../surface';
import { ADDITIVE_FOG, effectTime, OUTPUT, NOISE2, withFog } from './glsl';

const VERTEX = /* glsl */ `
  uniform float halfLength;
  varying float vAlong;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vAlong = position.y / ( 2.0 * halfLength ) + 0.5; // 1 at the start, 0 at the end
    vec4 world = modelMatrix * vec4( position, 1.0 );
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    vNormal = normalize( normalMatrix * normal );
    vView = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

/**
 * Soft beam: faces seen edge-on vanish (so the cone has no outline), both ends fade, it fades out over
 * the last metre above the floor under its end (an analytic stand-in for a depth fade), near the
 * camera (no flash when walking through it), and slow noise makes dust drift through it.
 */
const FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform float time;
  uniform float floorY;
  varying float vAlong;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${NOISE2}
  void main() {
    float facing = abs( dot( normalize( vNormal ), normalize( vView ) ) );
    float a = pow( facing, 2.5 ) * 0.6;
    a *= smoothstep( 1.0, 0.85, vAlong ) * smoothstep( 0.0, 0.35, vAlong );
    a *= smoothstep( floorY, floorY + 1.0, vWorld.y );
    a *= smoothstep( 0.3, 2.0, length( vView ) );
    a *= 0.75 + 0.5 * fbm2( vWorld.xz * 1.5 + vWorld.y * 0.7 + time * 0.08 );
    gl_FragColor = vec4( color * a, 1.0 );
    ${ADDITIVE_FOG}
    ${OUTPUT}
  }`;

function Shaft({ s, map }: { s: LightShaftEffect; map: GameMap }) {
  const { geometry, material, position, quaternion } = useMemo(() => {
    const from = new Vector3(...s.from);
    const to = new Vector3(...s.to);
    const length = from.distanceTo(to);
    const geometry = new CylinderGeometry(s.radius[0], s.radius[1], length, s.sides ?? 24, 1, true);
    // The floor the beam lands on: the surface under its end, or the end itself if nothing is there.
    const floorY = surfaceHeightAt(map, s.to[0], s.to[2], s.to[1] + 0.5) ?? s.to[1] - 1;
    const material = new ShaderMaterial({
      uniforms: withFog({
        color: { value: new Color(s.color ?? '#fff2d0').multiplyScalar(s.intensity ?? 0.35) },
        time: effectTime,
        halfLength: { value: length / 2 },
        floorY: { value: floorY },
      }),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: true,
    });
    const quaternion = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), from.clone().sub(to).normalize());
    return { geometry, material, position: from.add(to).multiplyScalar(0.5), quaternion };
  }, [s, map]);

  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  return <mesh geometry={geometry} material={material} position={position} quaternion={quaternion} renderOrder={3} />;
}

/** Fake volumetric light beams (one draw call each). */
export function LightShafts({ shafts, map }: { shafts: LightShaftEffect[]; map: GameMap }) {
  return (
    <>
      {shafts.map((s, i) => (
        <Shaft key={i} s={s} map={map} />
      ))}
    </>
  );
}
