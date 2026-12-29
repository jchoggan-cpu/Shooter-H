import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { DirectionalLight, HemisphereLight, type Object3D } from 'three';
import { UNDERGROUND } from '../../config/constants';
import type { MatchRuntime } from '../match/matchRuntime';
import type { PlayerEye } from '../player/Player';
import { damp } from '../player/movementMath';
import { BallPits } from './BallPits';
import { Clouds } from './Clouds';
import type { GameMap } from './mapTypes';
import { Swingers } from './SwingerWorld';

/** The parts of a map that move or answer to people and paint: playground things, ball pits, clouds, tunnel light. */
export function MapPlay({ map, match, eye, density, onPaint }: { map: GameMap; match: MatchRuntime | null; eye: PlayerEye; density: number; onPaint?: (x: number, y: number, z: number, color: string) => void }) {
  return (
    <>
      {map.swingers?.length ? <Swingers map={map} match={match} eye={eye} onPaint={onPaint} shadows={density >= 0.9} /> : null}
      {map.ballPits?.length ? <BallPits map={map} match={match} eye={eye} density={density} /> : null}
      {map.clouds && <Clouds clouds={map.clouds} density={density} />}
      {map.underground && <TunnelLight map={map} />}
    </>
  );
}

/** Eyes adjusting: the sky's soft light fades for a camera under the ground, and comes back on the way up. */
function TunnelLight({ map }: { map: GameMap }) {
  const scene = useThree((s) => s.scene);
  const state = useRef({ k: 0, sky: null as HemisphereLight | null, back: null as DirectionalLight | null, backAt: 0 });
  const { below } = map.underground!;
  const { theme } = map;
  const env = theme.environment?.intensity ?? 1;
  const hemi = theme.hemisphere.intensity;
  useFrame(({ camera }, dt) => {
    const s = state.current;
    const want = camera.position.y < below + 0.4 ? 1 : 0;
    if (Math.abs(want - s.k) < 0.002 && s.k === want) return;
    s.k = damp(s.k, want, UNDERGROUND.adjust, Math.min(dt, 0.1));
    if (Math.abs(want - s.k) < 0.002) s.k = want;
    if (!s.sky?.parent) {
      s.sky = null;
      scene.traverse((o: Object3D) => {
        if (o instanceof HemisphereLight) s.sky = o;
        // The soft back light casts no shadow, so nothing would keep it out of the tunnels.
        else if (o instanceof DirectionalLight && !o.castShadow && !s.back) {
          s.back = o;
          s.backAt = o.intensity;
        }
      });
    }
    const light = 1 - s.k * (1 - UNDERGROUND.light);
    scene.environmentIntensity = env * light;
    if (s.sky) s.sky.intensity = hemi * light;
    if (s.back) s.back.intensity = s.backAt * (1 - s.k * 0.92);
  });
  // A camera left underground (a map switch) must not leave the next scene dim.
  useEffect(
    () => () => {
      scene.environmentIntensity = env;
    },
    [scene, env],
  );
  return null;
}

