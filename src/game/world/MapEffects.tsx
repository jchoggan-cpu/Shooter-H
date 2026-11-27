import { Bloom, EffectComposer, EffectGroup, HueSaturation, N8AO, SMAA, ToneMapping, Vignette, wrapEffect } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { PostSettings } from './mapTypes';
import { PainterlyEffect } from './PainterlyEffect';

export const POST_DEFAULTS: PostSettings = {
  aoIntensity: 2,
  aoRadius: 1.5,
  bloomIntensity: 0.6,
  bloomThreshold: 0.9,
  vignette: 0.35,
  saturation: 0,
  paintStrength: 0.85,
  paintRadius: 3.5,
  paintTexture: 0.35,
  paintSplitTone: 0.35,
  paintInk: 0.5,
};

const Painterly = wrapEffect(PainterlyEffect);

/** `?nopaint` turns off only the painterly effect (to compare with and without it). */
const noPaint = new URLSearchParams(window.location.search).has('nopaint');

/**
 * Screen-space effects drawn after the 3D scene: ambient occlusion, glow, filmic tone mapping, the painterly
 * look, vignette and anti-aliasing. `?lowfx` in the URL turns them all off for slow machines (Game.tsx).
 *
 * Order: the painterly effect comes after tone mapping, because its brush smoothing compares colours and its
 * warm/cool split grades brightness, both of which need display-range colours rather than unbounded HDR. It
 * reads neighbouring pixels, so it sits in its own EffectGroup pass: merged into the tone-mapping pass, its
 * neighbour samples would read the scene before tone mapping. Vignette joins it (it only darkens the corners),
 * and SMAA stays last so it smooths the final edges, the ink lines included.
 */
export function MapEffects({ settings }: { settings?: Partial<PostSettings> }) {
  const s = { ...POST_DEFAULTS, ...settings };
  const paint = !noPaint && s.paintStrength > 0;
  return (
    <EffectComposer multisampling={0}>
      {/* N8AO needs a real depth buffer, so it runs first; halfRes keeps it cheap. */}
      <N8AO intensity={s.aoIntensity} aoRadius={s.aoRadius} distanceFalloff={1} halfRes quality="medium" />
      <Bloom intensity={s.bloomIntensity} luminanceThreshold={s.bloomThreshold} luminanceSmoothing={0.2} mipmapBlur />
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
