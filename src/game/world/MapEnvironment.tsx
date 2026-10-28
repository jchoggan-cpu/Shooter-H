import { useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, Color, Fog } from 'three';
import { seededRandom } from './mapBuilders';
import type { MapTheme } from './mapTypes';

function Stars({ count, radius, color }: NonNullable<MapTheme['stars']>) {
  const geometry = useMemo(() => {
    const rand = seededRandom(1234);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Uniform direction on a sphere.
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      positions.set([r * Math.cos(phi) * radius, u * radius, r * Math.sin(phi) * radius], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    return g;
  }, [count, radius]);

  return (
    <points geometry={geometry}>
      <pointsMaterial color={color} size={1.2} sizeAttenuation={false} fog={false} />
    </points>
  );
}

/** Sky, fog and lights for a map. `size` sizes the sun's shadow area to cover the whole map. */
export function MapEnvironment({ theme, size }: { theme: MapTheme; size: number }) {
  const { sky, fog, hemisphere, sun } = theme;
  // The sun's view of a square map is widest along its diagonal, so cover half the diagonal plus a margin.
  const extent = size * Math.SQRT1_2 + 5;
  const scene = useThree((s) => s.scene);

  // Set on the scene directly: `attach="background"` would attach to the nearest parent, which may be a group.
  useLayoutEffect(() => {
    scene.background = new Color(sky);
    scene.fog = new Fog(fog.color, fog.near, fog.far);
  }, [scene, sky, fog.color, fog.near, fog.far]);

  return (
    <>
      <hemisphereLight args={[hemisphere.sky, hemisphere.ground, hemisphere.intensity]} />
      <directionalLight
        position={sun.position}
        color={sun.color}
        intensity={sun.intensity}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-camera-far={400}
        shadow-bias={-0.0005}
      />
      {theme.pointLights?.map((l, i) => (
        <pointLight key={i} position={l.position} color={l.color} intensity={l.intensity} distance={l.distance} decay={2} />
      ))}
      {theme.stars && <Stars {...theme.stars} />}
    </>
  );
}
