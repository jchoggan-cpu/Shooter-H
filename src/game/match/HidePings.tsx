import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, DoubleSide, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { HIDE, TEAM_COLORS } from '../../config/constants';
import type { MatchRuntime } from './matchRuntime';

const RINGS = 6;

/**
 * Hide-and-Seek: near the end each noise also shows the seekers, for a moment, where it came from: a ring that
 * grows and fades, facing the camera, seen through walls. Hiders never see it. A handful of plain meshes, no lights.
 */
export function HidePings({ match }: { match: MatchRuntime }) {
  const rings = useMemo(() => {
    const geometry = new RingGeometry(0.8, 1, 32);
    return Array.from({ length: RINGS }, () => {
      const m = new Mesh(geometry, new MeshBasicMaterial({ color: new Color(TEAM_COLORS.teal), transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, toneMapped: false }));
      m.renderOrder = 4;
      m.visible = false;
      return m;
    });
  }, []);
  useEffect(
    () => () => {
      rings[0].geometry.dispose();
      for (const r of rings) (r.material as MeshBasicMaterial).dispose();
    },
    [rings],
  );
  useFrame(({ camera }) => {
    const now = match.match.elapsed;
    const list = match.pings;
    while (list.length && now - list[0].at > HIDE.pingTime) list.shift();
    const show = !match.hidden(match.me);
    rings.forEach((r, i) => {
      const p = list[i];
      r.visible = !!p && show;
      if (!r.visible) return;
      const k = Math.min(1, Math.max(0, (now - p.at) / HIDE.pingTime));
      r.position.set(p.x, p.y + 1, p.z);
      r.quaternion.copy(camera.quaternion);
      // Big enough to notice from far away.
      r.scale.setScalar((0.5 + k * 2) * Math.max(1, camera.position.distanceTo(r.position) / 14));
      (r.material as MeshBasicMaterial).opacity = 0.85 * (1 - k);
    });
  });
  return (
    <>
      {rings.map((r, i) => (
        <primitive key={i} object={r} />
      ))}
    </>
  );
}
