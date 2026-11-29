import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, Color, Fog, FogExp2, MathUtils, PMREMGenerator, Vector3, type DirectionalLight, type Points } from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { HDRI } from './hdri';
import { seededRandom } from './mapBuilders';
import type { MapTheme, Vec3 } from './mapTypes';
import { SkyBody } from './SkyBody';
import { Weather } from './Weather';

/** Loads the map's HDR photo, pre-filters it for lighting, and sets it as the scene's environment light. */
function ImageBasedLighting({ hdri, intensity }: NonNullable<MapTheme['environment']>) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    let cancelled = false;
    const pmrem = new PMREMGenerator(gl);
    let disposeTarget = () => {};
    HDRI[hdri]()
      .then(({ default: url }) => new EXRLoader().loadAsync(url))
      .then((texture) => {
        if (cancelled) return texture.dispose();
        const target = pmrem.fromEquirectangular(texture);
        texture.dispose();
        scene.environment = target.texture;
        disposeTarget = () => target.dispose();
      })
      .catch((e) => console.error(`Could not load environment "${hdri}"`, e));
    return () => {
      cancelled = true;
      scene.environment = null;
      disposeTarget();
      pmrem.dispose();
    };
  }, [hdri, scene, gl]);

  useLayoutEffect(() => {
    scene.environmentIntensity = intensity;
  }, [scene, intensity]);

  return null;
}

/** Physically based sky dome (Preetham model). */
function PhysicalSky({ elevation, azimuth, turbidity, rayleigh }: NonNullable<MapTheme['physicalSky']>) {
  const sky = useMemo(() => {
    const s = new Sky();
    s.scale.setScalar(450); // inside the camera's far plane
    return s;
  }, []);

  useLayoutEffect(() => {
    const u = sky.material.uniforms;
    u.turbidity.value = turbidity;
    u.rayleigh.value = rayleigh;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    const sunDir = new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - elevation), MathUtils.degToRad(azimuth));
    u.sunPosition.value.copy(sunDir);
  }, [sky, elevation, azimuth, turbidity, rayleigh]);

  useEffect(() => () => (sky.material.dispose(), sky.geometry.dispose()), [sky]);

  return <primitive object={sky} />;
}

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
  useEffect(() => () => geometry.dispose(), [geometry]);

  // Stars sit at infinity: they move with the camera, so walking never brings one closer than a sky body.
  const ref = useRef<Points>(null);
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));

  return (
    <points ref={ref} geometry={geometry} frustumCulled={false}>
      <pointsMaterial color={color} size={1.2} sizeAttenuation={false} fog={false} />
    </points>
  );
}

/** Cool back light for the painterly look: a fraction of the sun's intensity, from the opposite side. */
export const RIM_LIGHT_DEFAULT = { color: '#8eaaff', intensity: 0.3 } as const;

/**
 * Sky, fog, lights, sky body and weather for a map. `size` sizes the sun's shadow area to cover the
 * whole map; `weather` scales the weather particle count (the quality tier's share).
 */
export function MapEnvironment({
  theme,
  size,
  shadowMapSize = 4096,
  weather = 1,
}: {
  theme: MapTheme;
  size: number;
  shadowMapSize?: number;
  weather?: number;
}) {
  const { sky, fog, hemisphere, sun } = theme;
  const rim = theme.rimLight ?? RIM_LIGHT_DEFAULT;
  // Opposite the sun and lower, so it grazes the sides the sun misses and edges silhouettes.
  const rimPosition: Vec3 = [-sun.position[0], Math.abs(sun.position[1]) * 0.35, -sun.position[2]];
  // The sun's view of a square map is widest along its diagonal, so cover half the diagonal plus a margin.
  const extent = size * Math.SQRT1_2 + 5;
  const scene = useThree((s) => s.scene);

  // A quality step changes the shadow size in place: three keeps the old render target until it is freed, so free it
  // and the renderer makes one of the new size next frame (no remount, so the HDRI and sky stay as they are).
  const sunRef = useRef<DirectionalLight>(null);
  const firstSize = useRef(shadowMapSize);
  useLayoutEffect(() => {
    const shadow = sunRef.current?.shadow;
    if (!shadow || firstSize.current === shadowMapSize) return;
    firstSize.current = shadowMapSize;
    shadow.mapSize.set(shadowMapSize, shadowMapSize);
    shadow.map?.dispose();
    shadow.map = null;
  }, [shadowMapSize]);

  // Set on the scene directly: `attach="background"` would attach to the nearest parent, which may be a group.
  useLayoutEffect(() => {
    scene.background = new Color(sky);
    scene.fog = fog.density ? new FogExp2(fog.color, fog.density) : new Fog(fog.color, fog.near, fog.far);
  }, [scene, sky, fog.color, fog.near, fog.far, fog.density]);

  return (
    <>
      <hemisphereLight args={[hemisphere.sky, hemisphere.ground, hemisphere.intensity]} />
      <directionalLight
        ref={sunRef}
        position={sun.position}
        color={sun.color}
        intensity={sun.intensity}
        castShadow
        shadow-mapSize={[firstSize.current, firstSize.current]}
        shadow-radius={3}
        shadow-normalBias={0.02}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-camera-far={400}
        shadow-bias={-0.0005}
      />
      {rim.intensity > 0 && <directionalLight position={rimPosition} color={rim.color} intensity={rim.intensity * sun.intensity} />}
      {theme.pointLights?.map((l, i) => (
        <pointLight key={i} position={l.position} color={l.color} intensity={l.intensity} distance={l.distance} decay={2} />
      ))}
      {theme.stars && <Stars {...theme.stars} />}
      {theme.environment && <ImageBasedLighting {...theme.environment} />}
      {theme.physicalSky && <PhysicalSky {...theme.physicalSky} />}
      {theme.skyBody && <SkyBody body={theme.skyBody} sunPosition={sun.position} />}
      {theme.particles && <Weather particles={theme.particles} scale={weather} />}
    </>
  );
}
