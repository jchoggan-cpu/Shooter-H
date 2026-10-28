import { Bloom, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { PostSettings } from './mapTypes';

export const POST_DEFAULTS: PostSettings = {
  aoIntensity: 2,
  aoRadius: 1.5,
  bloomIntensity: 0.6,
  bloomThreshold: 0.9,
  vignette: 0.35,
  saturation: 0,
};

/**
 * Screen-space effects drawn after the 3D scene: ambient occlusion, glow, filmic tone mapping,
 * vignette and anti-aliasing. `?lowfx` in the URL turns them all off for slow machines.
 */
export function MapEffects({ settings }: { settings?: Partial<PostSettings> }) {
  const s = { ...POST_DEFAULTS, ...settings };
  return (
    <EffectComposer multisampling={0}>
      {/* N8AO needs a real depth buffer, so it runs first; halfRes keeps it cheap. */}
      <N8AO intensity={s.aoIntensity} aoRadius={s.aoRadius} distanceFalloff={1} halfRes quality="medium" />
      <Bloom intensity={s.bloomIntensity} luminanceThreshold={s.bloomThreshold} luminanceSmoothing={0.2} mipmapBlur />
      <HueSaturation saturation={s.saturation} />
      <ToneMapping mode={ToneMappingMode.AGX} />
      <Vignette offset={0.3} darkness={s.vignette} />
      <SMAA />
    </EffectComposer>
  );
}
