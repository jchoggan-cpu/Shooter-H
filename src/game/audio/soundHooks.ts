import type { GameMap } from '../world/mapTypes';
import { renderTake, SOUND_IDS, soundDef, type SoundId } from './catalog';
import { SR } from './dsp';
import { buildBus, sounds } from './engine';
import { groundKindAt } from './ground';
import { levelGain } from './mixing';

interface Rehearsed {
  id: SoundId;
  at: number;
  gain?: number;
  take?: number;
}
/** Plays sounds at their times through the game's bus, as fast as the machine can; the samples that would be heard. */
async function perform(list: Rehearsed[], seconds: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * 44100), 44100);
  const { bus } = buildBus(ctx, ctx.destination, levelGain('full'));
  for (const { id, at, gain, take } of list) {
    const data = renderTake(id, take ?? 0);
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
  return (await ctx.startRendering()).getChannelData(0);
}
function measure(d: Float32Array) {
  let peak = 0;
  let sum = 0;
  let loud = 0;
  let low = 0;
  let lows = 0;
  let all = 0;
  const w = 2205;
  for (let i = 0; i < d.length; i++) {
    const v = d[i];
    peak = Math.max(peak, Math.abs(v));
    sum += v * v - (i >= w ? d[i - w] ** 2 : 0);
    loud = Math.max(loud, sum);
    low += (v - low) * 0.028;
    lows += low * low;
    all += v * v;
  }
  return { peak: +peak.toFixed(3), rms: +Math.sqrt(all / d.length).toFixed(3), loud: +(10 * Math.log10(loud / w + 1e-12)).toFixed(1), low: +(lows / (all + 1e-12)).toFixed(2) };
}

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
    /** The loudest sample, the loudest 50 ms (dB of full scale) and the share of energy below about 200 Hz. */
    rehearse: async (list: Rehearsed[], seconds: number) => measure(await perform(list, seconds)),
    /** All takes of one sound in a row (a loop three times round), as 16-bit samples at 44.1 kHz (base64). */
    demo: async (id: SoundId) => {
      const { takes, loop } = soundDef(id);
      const list: Rehearsed[] = [];
      let at = 0;
      for (let take = 0; take < takes; take++) {
        const length = renderTake(id, take).length / SR;
        for (let n = 0; n < (loop ? 3 : 1); n++) {
          list.push({ id, at, take });
          at += length;
        }
        at += 0.22;
      }
      const d = await perform(list, at + 0.35);
      const bytes = new Uint8Array(Int16Array.from(d, (v) => Math.round(v * 32767)).buffer);
      let text = '';
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { takes, peak: measure(d).peak, pcm: btoa(text) };
    },
  };
  (window as unknown as { __sound?: typeof hooks }).__sound = hooks;
  return () => {
    delete (window as unknown as { __sound?: typeof hooks }).__sound;
  };
}
