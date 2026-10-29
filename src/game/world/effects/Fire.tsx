import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type PointLight,
} from 'three';
import type { FireEffect } from '../mapTypes';
import { fireSeed, flicker } from './fireMath';
import { usePixelScale } from './usePixelScale';
import { ADDITIVE_FOG, effectTime, OUTPUT, NOISE2, withFog } from './glsl';

const DEFAULT_COLOR = '#ff8a2a';

const FLAME_VERTEX = /* glsl */ `
  attribute float aSeed;
  varying vec2 vUv;
  varying float vSeed;
  varying vec3 vColor;
  #include <fog_pars_vertex>
  void main() {
    // Cylindrical billboard: the quad turns about the vertical to face the camera; its base sits on the fire's origin.
    vec3 base = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
    float w = length( instanceMatrix[0].xyz );
    float h = length( instanceMatrix[1].xyz );
    vec3 toCam = cameraPosition - base;
    vec3 right = normalize( vec3( toCam.z, 0.0, -toCam.x ) + vec3( 1e-5, 0.0, 0.0 ) );
    vec3 p = base + right * position.x * w + vec3( 0.0, ( position.y + 0.5 ) * h, 0.0 );
    vUv = uv;
    vSeed = aSeed;
    vColor = instanceColor;
    vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

/**
 * A flame: a teardrop that narrows upward, its outline pushed sideways by rising noise so tongues lick
 * up, and its inside eaten by faster noise. Hot white-yellow core, the effect's colour at the edges.
 */
const FLAME_FRAGMENT = /* glsl */ `
  uniform float time;
  varying vec2 vUv;
  varying float vSeed;
  varying vec3 vColor;
  #include <fog_pars_fragment>
  ${NOISE2}
  void main() {
    vec2 uv = vUv;
    float t = time * ( 1.0 + vSeed * 0.3 ) + vSeed * 50.0;
    float lick = ( fbm2( vec2( uv.x * 2.2, uv.y * 1.6 - t * 1.7 ) + vSeed * 7.0 ) - 0.5 ) * 1.1 * uv.y;
    float x = ( uv.x - 0.5 + lick ) * 2.0;
    float body = 1.0 - smoothstep( 0.35, 1.0, abs( x ) / ( 0.95 * pow( max( 1.0 - uv.y, 0.0 ), 0.5 ) + 0.02 ) );
    float n = fbm2( vec2( uv.x * 4.0, uv.y * 3.0 - t * 2.6 ) + vSeed * 13.0 );
    float flame = body * ( 0.3 + 1.1 * n ) - pow( uv.y, 1.2 ) * 0.6;
    flame = smoothstep( 0.05, 0.7, flame ) * smoothstep( 0.0, 0.1, uv.y );
    float heat = smoothstep( 0.45, 1.0, flame * ( 1.15 - uv.y * 0.6 ) );
    vec3 col = mix( vColor * vec3( 0.75, 0.22, 0.06 ), vColor, smoothstep( 0.05, 0.45, flame ) );
    col = mix( col, vec3( 1.0, 0.86, 0.55 ), heat * 0.85 );
    gl_FragColor = vec4( col * flame * 1.9, 1.0 );
    ${ADDITIVE_FOG}
    ${OUTPUT}
  }`;

const EMBER_VERTEX = /* glsl */ `
  uniform float time;
  uniform float pixelScale;
  attribute vec4 aFire; // base xyz, flame size
  attribute float aSeed;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  #include <fog_pars_vertex>
  void main() {
    vColor = aColor;
    // Each ember loops: rises about three flame heights, drifting and swirling, fading as it goes.
    float life = fract( time * ( 0.35 + aSeed * 0.3 ) + aSeed * 7.0 );
    float s = aFire.w;
    vec3 p = aFire.xyz + vec3(
      sin( aSeed * 60.0 + time * ( 1.5 + aSeed ) ) * 0.35 * s * life,
      ( 0.3 + life * 3.0 ) * s,
      cos( aSeed * 41.0 + time * ( 1.2 + aSeed ) ) * 0.35 * s * life );
    vAlpha = ( 1.0 - life ) * smoothstep( 0.0, 0.08, life ) * ( 0.6 + 0.4 * sin( time * 20.0 + aSeed * 30.0 ) );
    vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = ( 0.025 + 0.02 * aSeed ) * s * pixelScale / -mvPosition.z;
    #include <fog_vertex>
  }`;

const EMBER_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  #include <fog_pars_fragment>
  void main() {
    float a = smoothstep( 0.5, 0.0, length( gl_PointCoord - 0.5 ) ) * vAlpha;
    gl_FragColor = vec4( vColor * a * 4.0, 1.0 );
    ${ADDITIVE_FOG}
    ${OUTPUT}
  }`;

/**
 * Every fire on the map: one instanced draw for all flames, one points draw for all embers,
 * and a point light per fire that asks for one, flickering on its own seed.
 */
export function Fires({ fires }: { fires: FireEffect[] }) {
  const flameRef = useRef<InstancedMesh>(null);
  const lights = useRef<(PointLight | null)[]>([]);
  const pixelScale = useMemo(() => ({ value: 800 }), []);
  usePixelScale(pixelScale);

  const { flameGeometry, flameMaterial, emberGeometry, emberMaterial } = useMemo(() => {
    const flameGeometry = new PlaneGeometry(1, 1);
    flameGeometry.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(fires.map((f) => fireSeed(f.position))), 1));
    const flameMaterial = new ShaderMaterial({
      uniforms: withFog({ time: effectTime }),
      vertexShader: FLAME_VERTEX,
      fragmentShader: FLAME_FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const fire: number[] = [];
    const seeds: number[] = [];
    const colors: number[] = [];
    fires.forEach((f) => {
      const base = fireSeed(f.position);
      const c = new Color(f.color ?? DEFAULT_COLOR);
      for (let i = 0; i < (f.embers ?? 0); i++) {
        fire.push(...f.position, f.size);
        seeds.push((base * 7.31 + i * 0.6180339) % 1);
        colors.push(c.r, c.g, c.b);
      }
    });
    const emberGeometry = new BufferGeometry();
    emberGeometry.setAttribute('position', new BufferAttribute(new Float32Array(seeds.length * 3), 3));
    emberGeometry.setAttribute('aFire', new BufferAttribute(new Float32Array(fire), 4));
    emberGeometry.setAttribute('aSeed', new BufferAttribute(new Float32Array(seeds), 1));
    emberGeometry.setAttribute('aColor', new BufferAttribute(new Float32Array(colors), 3));
    const emberMaterial = new ShaderMaterial({
      uniforms: withFog({ time: effectTime, pixelScale }),
      vertexShader: EMBER_VERTEX,
      fragmentShader: EMBER_FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    return { flameGeometry, flameMaterial, emberGeometry, emberMaterial };
  }, [fires, pixelScale]);

  useLayoutEffect(() => {
    const mesh = flameRef.current!;
    fires.forEach((f, i) => {
      mesh.setMatrixAt(i, new Matrix4().makeScale(f.size * 0.6, f.size, 1).setPosition(...f.position));
      mesh.setColorAt(i, new Color(f.color ?? DEFAULT_COLOR));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }, [fires]);

  useEffect(
    () => () => [flameGeometry, flameMaterial, emberGeometry, emberMaterial].forEach((o) => o.dispose()),
    [flameGeometry, flameMaterial, emberGeometry, emberMaterial],
  );

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    fires.forEach((f, i) => {
      const l = lights.current[i];
      if (l && f.light) l.intensity = f.light.intensity * flicker(t, fireSeed(f.position));
    });
  });

  return (
    <>
      {/* Billboards move in the shader, so the mesh's own bounds mean nothing: never cull it. */}
      <instancedMesh ref={flameRef} args={[flameGeometry, flameMaterial, fires.length]} frustumCulled={false} renderOrder={2} />
      {emberGeometry.attributes.aSeed.count > 0 && <points geometry={emberGeometry} material={emberMaterial} frustumCulled={false} renderOrder={2} />}
      {fires.map((f, i) =>
        f.light ? (
          <pointLight
            key={i}
            ref={(l) => void (lights.current[i] = l)}
            position={[f.position[0], f.position[1] + f.size * 0.6, f.position[2]]}
            color={f.light.color ?? f.color ?? DEFAULT_COLOR}
            intensity={f.light.intensity}
            distance={f.light.distance}
            decay={2}
          />
        ) : null,
      )}
    </>
  );
}
