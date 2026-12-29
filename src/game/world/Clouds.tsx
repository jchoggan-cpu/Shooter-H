import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { seededRandom } from './mapBuilders';
import type { CloudsDef } from './mapTypes';

/** Puffs per cloud on the high / medium / low tier: a wide flat row at the bottom, fewer and rounder on top. */
const PUFFS = [22, 13, 8];

/**
 * Fluffy clouds (map.clouds): each a heap of soft round puffs that face the camera, white on the sunny side and soft
 * blue-grey underneath, all in one draw call. The whole sky turns slowly in the vertex shader. They cast no shadows, so
 * the map's long afternoon shadows stay.
 */
export function Clouds({ clouds, density = 1 }: { clouds: CloudsDef; density?: number }) {
  const puffs = PUFFS[density < 0.5 ? 2 : density < 0.9 ? 1 : 0];
  // Fewer ones are bigger, so a cloud keeps its size.
  const grow = Math.pow(PUFFS[0] / puffs, 0.3);
  const mesh = useMemo(() => {
    const rand = seededRandom(clouds.seed ?? 1);
    const n = clouds.count * puffs;
    const centre = new Float32Array(n * 3);
    const puff = new Float32Array(n * 4);
    const lift = new Float32Array(n * 2);
    const mean = (clouds.distance[0] + clouds.distance[1]) / 2;
    const between = ([a, b]: readonly [number, number]) => a + rand() * (b - a);
    const order: { d: number; at: number[]; p: number[]; l: number[] }[] = [];
    for (let i = 0; i < clouds.count; i++) {
      const t = ((i + rand() * 0.7) / clouds.count) * Math.PI * 2;
      const d = between(clouds.distance);
      const h = between(clouds.height);
      const size = between(clouds.size);
      for (let k = 0; k < puffs; k++) {
        // Bottom row, middle, top: narrower and higher.
        const level = k < puffs * 0.4 ? 0 : k < puffs * 0.77 ? 1 : 2;
        const spread = [0.5, 0.34, 0.17][level];
        const along = (rand() * 2 - 1) * spread * size;
        const deep = (rand() * 2 - 1) * spread * size * 0.45;
        const y = ([0, 0.1, 0.2][level] + rand() * 0.05) * size;
        const r = grow * size * ([0.13, 0.16, 0.15][level] + rand() * 0.05) * (1 - 0.45 * Math.min(1, Math.abs(along) / (0.5 * size)));
        const x = Math.sin(t) * (d + deep) + Math.cos(t) * along;
        const z = Math.cos(t) * (d + deep) - Math.sin(t) * along;
        order.push({ d: d + deep, at: [x, h + y + r * 0.35, z], p: [r, rand() * 6.28, rand() * 40, 0.75 + rand() * 0.25], l: [h, h + size * 0.42] });
      }
    }
    // Far ones first: they blend over each other the right way round from anywhere on the map.
    order.sort((a, b) => b.d - a.d);
    order.forEach((o, i) => {
      centre.set(o.at, i * 3);
      puff.set(o.p, i * 4);
      lift.set(o.l, i * 2);
    });
    const plane = new PlaneGeometry(2, 2);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('aCentre', new InstancedBufferAttribute(centre, 3));
    g.setAttribute('aPuff', new InstancedBufferAttribute(puff, 4));
    g.setAttribute('aLift', new InstancedBufferAttribute(lift, 2));
    g.instanceCount = n;
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTurn: { value: 0 }, uColor: { value: new Color(clouds.color) }, uShade: { value: new Color(clouds.shade) }, uSpeed: { value: clouds.drift / mean } },
      vertexShader: `
        attribute vec3 aCentre; attribute vec4 aPuff; attribute vec2 aLift;
        uniform float uTurn;
        varying vec2 vAt; varying vec4 vPuff; varying float vUp; varying float vR;
        void main() {
          float c = cos( uTurn ), s = sin( uTurn );
          vec3 p = vec3( aCentre.x * c + aCentre.z * s, aCentre.y, aCentre.z * c - aCentre.x * s );
          vec4 v = viewMatrix * vec4( p, 1.0 );
          v.xy += position.xy * aPuff.x * 1.35;
          vAt = position.xy * 1.35;
          vPuff = aPuff;
          // How high up its cloud this bit is.
          vUp = ( aCentre.y + position.y * aPuff.x - aLift.x ) / ( aLift.y - aLift.x );
          vR = aPuff.x;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: `
        uniform vec3 uColor, uShade;
        varying vec2 vAt; varying vec4 vPuff; varying float vUp; varying float vR;
        float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + 1.0 ), f.x ), f.y ); }
        void main() {
          vec2 q = vAt * 2.4 + vPuff.z;
          float wool = 0.55 * n( q ) + 0.3 * n( q * 2.1 ) + 0.15 * n( q * 4.3 );
          float d = length( vAt ) + ( wool - 0.5 ) * 0.62;
          float a = smoothstep( 1.0, 0.52, d );
          if ( a < 0.01 ) discard;
          float lit = clamp( vUp * 0.9 + 0.18 + ( wool - 0.5 ) * 0.5 + vAt.y * 0.12, 0.0, 1.0 );
          gl_FragColor = vec4( mix( uShade, uColor, smoothstep( 0.05, 0.75, lit ) ), a * vPuff.w );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const m = new Mesh(g, material);
    m.frustumCulled = false;
    m.renderOrder = -1;
    return m;
  }, [clouds, puffs, grow]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as ShaderMaterial).dispose();
    },
    [mesh],
  );
  useFrame((_, dt) => {
    const u = (mesh.material as ShaderMaterial).uniforms;
    u.uTurn.value = (u.uTurn.value + Math.min(dt, 0.1) * u.uSpeed.value) % (Math.PI * 2);
  });
  return <primitive object={mesh} dispose={null} />;
}
