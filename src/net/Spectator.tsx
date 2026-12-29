import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier, type RapierCollider } from '@react-three/rapier';
import { Vector3 } from 'three';
import type { MatchRuntime } from '../game/match/matchRuntime';
import { MOVE_QUERY_GROUPS } from '../game/paint/paintGroups';
import { paintSurfaces } from '../game/paint/paintSurfaces';
import { useNetUi } from './session';

/**
 * Step 3b: the host's screen when it only runs the game (Casey hosts on the PC and plays on his iPhone). No player
 * here: the camera circles the whole map slowly, or follows one player or bot from behind (the watch bar's buttons,
 * or the arrow keys, pick who).
 */
export function Spectator({ match }: { match: MatchRuntime }) {
  const camera = useThree((s) => s.camera);
  const tmp = useMemo(() => ({ at: new Vector3(), look: new Vector3(), want: new Vector3(), lookAt: new Vector3(), dir: new Vector3(), angle: 0, started: false }), []);
  const { world, rapier } = useRapier();
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  // Walls only: never someone's capsule.
  const notABody = useMemo(() => (c: RapierCollider) => !match.byCollider.has(c.handle), [match]);

  useEffect(() => {
    const n = match.participants.length;
    const onKey = (e: KeyboardEvent) => {
      const cur = useNetUi.getState().watch;
      if (e.code === 'ArrowRight' || e.code === 'ArrowDown') useNetUi.setState({ watch: (cur + 1 + n + 1) % (n + 1) - 1 });
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') useNetUi.setState({ watch: (cur - 1 + n + 1 + 1) % (n + 1) - 1 });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [match]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const watch = useNetUi.getState().watch;
    // Hide-and-Seek: never who is still hidden (the screen may stand where the seekers see it).
    const p = watch >= 0 && !match.hidden(watch) ? match.participants[watch] : undefined;
    const size = match.map.size;
    if (p) {
      // Behind and above whoever is followed, looking where they look.
      const back = 5.5;
      tmp.want.set(p.feet.x + Math.sin(p.yaw) * back, p.feet.y + 3.2, p.feet.z + Math.cos(p.yaw) * back);
      tmp.lookAt.set(p.feet.x, p.feet.y + 1.2, p.feet.z);
      // Never behind a wall: come in front of whatever is between them and the camera.
      tmp.dir.copy(tmp.want).sub(tmp.lookAt);
      const length = tmp.dir.length();
      tmp.dir.divideScalar(length || 1);
      ray.origin.x = tmp.lookAt.x;
      ray.origin.y = tmp.lookAt.y;
      ray.origin.z = tmp.lookAt.z;
      ray.dir.x = tmp.dir.x;
      ray.dir.y = tmp.dir.y;
      ray.dir.z = tmp.dir.z;
      const hit = world.castRay(ray, length, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, MOVE_QUERY_GROUPS, undefined, undefined, notABody);
      const drawn = paintSurfaces.raycast(ray.origin, ray.dir, hit ? hit.timeOfImpact : length);
      const clear = Math.min(hit ? hit.timeOfImpact : length, drawn ? drawn.distance : length);
      if (clear < length) tmp.want.copy(tmp.lookAt).addScaledVector(tmp.dir, Math.max(0.4, clear - 0.35));
    } else {
      // The whole map, circling slowly.
      if (match.running) tmp.angle += dt * 0.06;
      const r = size * 0.55;
      tmp.want.set(Math.sin(tmp.angle) * r, size * 0.38, Math.cos(tmp.angle) * r);
      tmp.lookAt.set(0, 0, 0);
    }
    const k = tmp.started ? 1 - Math.exp(-dt * 4) : 1;
    tmp.started = true;
    tmp.at.lerp(tmp.want, k);
    tmp.look.lerp(tmp.lookAt, k);
    camera.position.copy(tmp.at);
    camera.lookAt(tmp.look);
  });
  return null;
}
