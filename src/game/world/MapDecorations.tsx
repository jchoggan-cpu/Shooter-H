import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Fires } from './effects/Fire';
import { effectTime } from './effects/glsl';
import { Holograms } from './effects/Hologram';
import { LightShafts } from './effects/LightShaft';
import { Screens } from './effects/Screens';
import type { EffectDef, GameMap } from './mapTypes';
import { Grass } from './Grass';
import { Scatter } from './Scatter';

type Of<K extends EffectDef['kind']> = Extract<EffectDef, { kind: K }>;
const ofKind = <K extends EffectDef['kind']>(effects: EffectDef[], kind: K) => effects.filter((e): e is Of<K> => e.kind === kind);

/**
 * Everything decorative that has no collider: scatter (foliage, clutter), procedural grass and effects (fires,
 * holograms, light shafts, screens); the bounce pads are drawn in Game.tsx, outside this Suspense. `density` thins
 * scatter and grass (the quality tier's `decorDensity`). Each part frees its own GPU
 * resources when the map unloads; scatter models are freed with the map's other models.
 */
export function MapDecorations({ map, density = 1 }: { map: GameMap; density?: number }) {
  const effects = useMemo(() => {
    const all = map.effects ?? [];
    return { fire: ofKind(all, 'fire'), hologram: ofKind(all, 'hologram'), shaft: ofKind(all, 'lightShaft'), screen: ofKind(all, 'screen') };
  }, [map]);

  useFrame((_, dt) => {
    effectTime.value += dt;
  });

  return (
    <>
      {map.scatter?.length ? <Scatter map={map} density={density} /> : null}
      {map.grass?.length ? <Grass map={map} density={density} /> : null}
      {effects.fire.length > 0 && <Fires fires={effects.fire} />}
      {effects.hologram.length > 0 && <Holograms holograms={effects.hologram} />}
      {effects.shaft.length > 0 && <LightShafts shafts={effects.shaft} map={map} />}
      {effects.screen.length > 0 && <Screens screens={effects.screen} />}
    </>
  );
}
