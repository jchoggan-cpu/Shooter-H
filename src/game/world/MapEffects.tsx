import { Bloom, EffectComposer, EffectGroup, HueSaturation, N8AO, SMAA, ToneMapping, Vignette, wrapEffect } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { EffectsLevel } from '../../config/constants';
import type { PostSettings } from './mapTypes';
import { PainterlyEffect } from './PainterlyEffect';

export const POST_DEFAULTS: PostSettings = {
  aoIntensity: 2,
  aoRadius: 1.5,
  bloomIntensity: 0.6,
  bloomThreshold: 0.9,
  vignette: 0.35,
  saturation: 0,
  paintStrength: 0.6,
  paintRadius: 2,
  paintTexture: 0.35,
  paintSplitTone: 0.35,
  paintInk: 0.5,
};

const Painterly = wrapEffect(PainterlyEffect);

/** `?nopaint` turns off only the painterly effect (to compare with and without it). */
const noPaint = new URLSearchParams(window.location.search).has('nopaint');

/**
 * Screen-space effects drawn after the 3D scene: ambient occlusion, glow, filmic tone mapping, the painterly
 * look, vignette and anti-aliasing. The quality tier picks the level (Game.tsx): `full`, `light` (no ambient occlusion
 * or painterly pass) or `basic` (no glow either). Every level keeps the colour look: saturation, AgX tone mapping,
 * vignette and SMAA, so a step down mid-round never shifts the colours. `?lowfx` drops the whole chain.
 *
 * Order: the painterly effect comes after tone mapping, because its brush smoothing compares colours and its
 * warm/cool split grades brightness, both of which need display-range colours rather than unbounded HDR. It
 * reads neighbouring pixels, so it sits in its own EffectGroup pass: merged into the tone-mapping pass, its
 * neighbour samples would read the scene before tone mapping. Vignette joins it (it only darkens the corners),
 * and SMAA stays last so it smooths the final edges, the ink lines included.
 */
export function MapEffects({ settings, level = 'full' }: { settings?: Partial<PostSettings>; level?: Exclude<EffectsLevel, 'none'> }) {
  const s = { ...POST_DEFAULTS, ...settings };
  const full = level === 'full';
  const bloom = level !== 'basic';
  const paint = full && !noPaint && s.paintStrength > 0;
  return (
    <EffectComposer multisampling={0}>
      {/* N8AO needs a real depth buffer, so it runs first; halfRes keeps it cheap. The phone tier ('light') drops it
          and the painterly pass, the two that read many neighbouring pixels. */}
      <>{full && <N8AO intensity={s.aoIntensity} aoRadius={s.aoRadius} distanceFalloff={1} halfRes quality="medium" />}</>
      <>{bloom && <Bloom intensity={s.bloomIntensity} luminanceThreshold={s.bloomThreshold} luminanceSmoothing={0.2} mipmapBlur />}</>
      <HueSaturation saturation={s.saturation} />
      <ToneMapping mode={ToneMappingMode.AGX} />
      {paint ? (
        <EffectGroup>
          <Painterly strength={s.paintStrength} radius={s.paintRadius} brush={s.paintTexture} splitTone={s.paintSplitTone} ink={s.paintInk} />
          <Vignette offset={0.3} darkness={s.vignette} />
        </EffectGroup>
      ) : (
        <Vignette offset={0.3} darkness={s.vignette} />
      )}
      <SMAA />
    </EffectComposer>
  );
}
