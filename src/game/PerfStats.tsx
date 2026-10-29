import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

/** How often the numbers refresh, in seconds. */
const INTERVAL = 0.5;

/**
 * `?stats`: FPS, frame time, draw calls, triangles, textures, geometries and shader programs in a corner.
 * The effect chain renders several passes per frame and three.js would reset its counters on each,
 * so counting is switched to manual and reset once per frame: the numbers cover the whole frame
 * (shadow map, scene and screen effects).
 */
export function PerfStats() {
  const gl = useThree((s) => s.gl);
  const el = useMemo(() => {
    const div = document.createElement('div');
    div.className = 'perf-stats';
    return div;
  }, []);

  useEffect(() => {
    gl.info.autoReset = false;
    document.body.appendChild(el);
    return () => {
      gl.info.autoReset = true;
      el.remove();
    };
  }, [gl, el]);

  const acc = useMemo(() => ({ time: 0, frames: 0 }), []);
  // Runs before anything renders this frame, so gl.info still holds all of the previous frame.
  useFrame((_, dt) => {
    acc.time += dt;
    acc.frames++;
    if (acc.time >= INTERVAL) {
      const { render, memory, programs } = gl.info;
      el.textContent = [
        `${Math.round(acc.frames / acc.time)} fps  ${((acc.time / acc.frames) * 1000).toFixed(1)} ms`,
        `${render.calls} calls  ${(render.triangles / 1000).toFixed(0)}k tris`,
        `${memory.textures} tex  ${memory.geometries} geo  ${programs?.length ?? 0} prog`,
      ].join('\n');
      acc.time = 0;
      acc.frames = 0;
    }
    gl.info.reset();
  }, -1000);

  return null;
}
