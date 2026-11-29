import { QUALITY, type QualitySettings, type QualityTier } from '../config/constants';

export const QUALITY_TIERS: readonly QualityTier[] = ['high', 'medium', 'low'];

const isTier = (v: string | null): v is QualityTier => v !== null && (QUALITY_TIERS as readonly string[]).includes(v);

/**
 * Step 3a: the quality tier to start with. `?quality=high|medium|low` wins; then `?lowfx` (its old meaning: see
 * QUALITY.lowfx; `lowfx` is true); otherwise touch devices start at the phone tier and computers at high. `auto` is
 * true only when the tier was picked from the device on a touch device: only then may the game step it down by
 * itself when frames are slow.
 */
export function pickQuality(search: string, hints: { touch: boolean }): { tier: QualityTier; auto: boolean; lowfx: boolean } {
  const p = new URLSearchParams(search);
  const asked = p.get('quality');
  if (isTier(asked)) return { tier: asked, auto: false, lowfx: false };
  if (p.has('lowfx')) return { tier: 'low', auto: false, lowfx: true };
  return hints.touch ? { tier: QUALITY.touchDefault, auto: true, lowfx: false } : { tier: QUALITY.desktopDefault, auto: false, lowfx: false };
}

/** The next tier down, or null at the bottom. */
export function tierBelow(tier: QualityTier): QualityTier | null {
  const i = QUALITY_TIERS.indexOf(tier);
  return i >= 0 && i < QUALITY_TIERS.length - 1 ? QUALITY_TIERS[i + 1] : null;
}

/** The settings for a tier, or `?lowfx`'s own profile. */
export const tierSettings = (tier: QualityTier, lowfx = false): QualitySettings => (lowfx ? QUALITY.lowfx : QUALITY.tiers[tier]);

type AdaptTuning = { warmup: number; window: number; stepDownMs: number; ignoreAbove: number };

/**
 * Adaptive step-down: fed every frame's time (s) and whether a round is being played. Anything else (menus, the
 * pause screen, a map loading) starts it over, so load hitches never count. In play it waits `warmup` s (shaders
 * compiling, models loading), then averages frames over windows of `window` s; when a whole window averages slower
 * than `stepDownMs`, `push` returns true once (step one tier down) and the watch warms up again before judging the
 * new tier.
 */
export class FrameWatch {
  private warm = 0;
  private sum = 0;
  private frames = 0;
  constructor(private readonly t: AdaptTuning = QUALITY.adapt) {}

  push(dt: number, playing = true): boolean {
    if (!playing) {
      this.reset();
      return false;
    }
    if (!(dt > 0) || dt > this.t.ignoreAbove) return false;
    if (this.warm < this.t.warmup) {
      this.warm += dt;
      return false;
    }
    this.sum += dt;
    this.frames++;
    if (this.sum < this.t.window) return false;
    const avgMs = (this.sum / this.frames) * 1000;
    this.sum = 0;
    this.frames = 0;
    if (avgMs <= this.t.stepDownMs) return false;
    this.warm = 0;
    return true;
  }

  /** Starts over (a new tier, map or round, or not playing). */
  reset(): void {
    this.warm = this.sum = this.frames = 0;
  }
}
