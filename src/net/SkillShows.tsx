import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { SKILL_TUNING } from '../config/constants';
import type { MatchRuntime } from '../game/match/matchRuntime';
import { makeBouncePad, makeStompRing, STOMP_TIME } from '../game/player/SkillEffects';

const RINGS = 6;
const PADS = 8;

/**
 * Step 3b: the others' skills showing in the world, on every device of a home Wi-Fi game: a Ground Stomp's ring and a
 * bounce pad lying where someone put it (`match.skillShows`, from the host's events; this device's own are drawn by
 * its Player). Bubble shields need nothing here: they are part of each body (its shield state comes with the
 * snapshots), and moves like a pounce or a slide come with each pose.
 */
export function SkillShows({ match }: { match: MatchRuntime }) {
  const parts = useMemo(() => ({ rings: Array.from({ length: RINGS }, makeStompRing), pads: Array.from({ length: PADS }, makeBouncePad) }), []);
  useEffect(
    () => () => {
      for (const r of parts.rings) r.dispose();
      for (const p of parts.pads) p.dispose();
    },
    [parts],
  );

  useFrame(() => {
    const now = match.match.elapsed;
    const list = match.skillShows;
    // Gone ones go.
    for (let k = list.length - 1; k >= 0; k--) if (now - list[k].at > list[k].life) list.splice(k, 1);
    let ri = 0;
    let pi = 0;
    for (const s of list) {
      if (s.index === match.me) continue;
      const k = (now - s.at) / (s.kind === 'stomp' ? STOMP_TIME : s.life);
      if (s.kind === 'stomp' && ri < RINGS && k < 1) {
        const r = parts.rings[ri++];
        const radius = 0.6 + (SKILL_TUNING.stompRadius - 0.6) * (1 - (1 - k) * (1 - k));
        r.ring.visible = true;
        r.ring.position.set(s.x, s.y + 0.06, s.z);
        r.ring.scale.setScalar(radius);
        r.ringMat.opacity = 0.8 * (1 - k);
      } else if (s.kind === 'pad' && pi < PADS) {
        const p = parts.pads[pi++];
        p.pad.visible = true;
        p.pad.position.set(s.x, s.y, s.z);
        // Fades away (shrinks) in its last half second, like the owner's own.
        p.pad.scale.setScalar(Math.min(1, (s.life - (now - s.at)) * 2));
      }
    }
    for (; ri < RINGS; ri++) parts.rings[ri].ring.visible = false;
    for (; pi < PADS; pi++) parts.pads[pi].pad.visible = false;
  });

  return (
    <>
      {parts.rings.map((r, i) => (
        <primitive key={`r${i}`} object={r.ring} />
      ))}
      {parts.pads.map((p, i) => (
        <primitive key={`p${i}`} object={p.pad} />
      ))}
    </>
  );
}
