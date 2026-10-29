import { useFrame } from '@react-three/fiber';

/** Converts a world size to pixels for gl_PointSize: half the drawing buffer height over tan(fov/2). */
export function usePixelScale(uniform: { value: number }) {
  useFrame(({ camera, gl }) => {
    const fov = 'fov' in camera ? (camera.fov as number) : 75;
    uniform.value = gl.domElement.height / (2 * Math.tan((fov * Math.PI) / 360));
  });
}
