import type { GameMap } from '../world/mapTypes';
import { renderTake, SOUND_IDS, soundDef, type SoundId } from './catalog';
import { SR } from './dsp';
import { buildBus, sounds } from './engine';
import { groundKindAt } from './ground';
import { levelGain } from './mixing';

const enabled = __SPLAT_TESTHOOKS__ && new URLSearchParams(window.location.search).has('testhooks');

/**
 * `__sound` (`?testhooks`): `state()` (audio running, sounds rendered, how often each was played), `log(n)` the latest
 * sounds asked for (id, loudness, pan, played or why not), `clear()`, `ground(x, y, z)` what is underfoot there,
 * `rehearse(list, seconds)` renders sounds at their times through the real bus and returns the loudest sample.
 */
export function exposeSoundTestHooks(map: GameMap): (() => void) | undefined {
  if (!enabled) return;
  const hooks = {
    unlock: () => sounds.unlock(),
    state: () => sounds.inspect(),
    log: (n = 50) => sounds.log.slice(-n),
    clear: () => {
      sounds.log.length = 0;
      for (const k of Object.keys(sounds.counts)) delete sounds.counts[k as SoundId];
    },
    play: (id: SoundId, x?: number, y?: number, z?: number) => sounds.play(id, { x, y, z }),
    ids: () => SOUND_IDS,
    ground: (x: number, y: number, z: number) => groundKindAt(map, x, y, z),
    rehearse: async (list: { id: SoundId; at: number; gain?: number }[], seconds: number) => {
      const ctx = new OfflineAudioContext(2, Math.ceil(seconds * 44100), 44100);
      const { bus } = buildBus(ctx, ctx.destination, levelGain('full'));
      for (const { id, at, gain } of list) {
        const data = renderTake(id, 0);
        const buffer = ctx.createBuffer(1, data.length, SR);
        buffer.getChannelData(0).set(data);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const g = ctx.createGain();
        g.gain.value = soundDef(id).gain * (gain ?? 1);
        source.connect(g);
        g.connect(bus);
        source.start(at);
      }
      const d = (await ctx.startRendering()).getChannelData(0);
      let peak = 0;
      let sum = 0;
      for (let i = 0; i < d.length; i++) {
        peak = Math.max(peak, Math.abs(d[i]));
        sum += d[i] * d[i];
      }
      return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(3) };
    },
  };
  (window as unknown as { __sound?: typeof hooks }).__sound = hooks;
  return () => {
    delete (window as unknown as { __sound?: typeof hooks }).__sound;
  };
}
