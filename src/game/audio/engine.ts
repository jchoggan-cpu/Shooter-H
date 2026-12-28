import { SOUND } from '../../config/constants';
import { renderTake, SOUND_IDS, soundDef, type SoundId } from './catalog';
import { SR } from './dsp';
import { levelGain, pickSlot, pickTake, placeSound, type Listener, type Placed, type Playing, type SoundLevel } from './mixing';

/**
 * Plays the game's sounds. Nothing exists until `unlock()` runs inside a tap, click or key press (browsers allow no
 * sound before; iOS Safari counts only touchend and click, and plays nothing with the ring / silent switch on silent).
 * Then every sound is rendered once from its recipe, a few milliseconds at a time between frames; one asked for before
 * its turn is skipped and moved to the front.
 *
 * Each sound runs through its own level, a filter that dulls it with distance and a left / right pan, into one bus
 * with a compressor and a limiter, so a whole team firing gets dense, never distorted. Only node types Safari 14.1 has.
 */

interface Slot extends Playing {
  source: AudioBufferSourceNode | null;
  out: GainNode | null;
  /** Bumped whenever the slot is reused, so a stopped sound's late `onended` can't free its successor. */
  serial: number;
  nodes: AudioNode[];
}

/** A sound kept going (the hose, spinning barrels, a charge building). */
interface Sustained {
  id: SoundId;
  source: AudioBufferSourceNode;
  out: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode | null;
  /** When it was last asked for (audio time), and whether it is already fading out. */
  kept: number;
}

export interface PlayOptions {
  /** Where it is; left out: right here, in both ears (the player's own). */
  x?: number;
  y?: number;
  z?: number;
  /** Extra loudness and pitch (1: as in the table). */
  gain?: number;
  rate?: number;
  /** Start this much later (s). */
  delay?: number;
}

/** One sound played, for the test hooks. */
export interface PlayedSound {
  id: SoundId;
  /** When (performance.now() / 1000), how loud, how far to the side; `state` 'played', or why not. */
  t: number;
  gain: number;
  pan: number;
  own: boolean;
  state: 'played' | 'far' | 'busy' | 'notReady' | 'locked' | 'off';
}

/** The bus: everything → compressor (glue) → master volume → limiter → `out`. */
export function buildBus(ctx: BaseAudioContext, out: AudioNode, volume: number): { bus: GainNode; master: GainNode } {
  const bus = ctx.createGain();
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -16;
  glue.knee.value = 12;
  glue.ratio.value = 3;
  glue.attack.value = 0.004;
  glue.release.value = 0.16;
  const master = ctx.createGain();
  master.gain.value = volume;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -5;
  limit.knee.value = 0;
  limit.ratio.value = 20;
  limit.attack.value = 0.001;
  limit.release.value = 0.09;
  // Browsers add their own make-up level to a compressor (about 2.8 dB here): taken off again, with a little room.
  const trim = ctx.createGain();
  trim.gain.value = 0.7;
  bus.connect(glue);
  glue.connect(master);
  master.connect(limit);
  limit.connect(trim);
  trim.connect(out);
  return { bus, master };
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private master: GainNode | null = null;
  private level: SoundLevel = 'full';
  private slots: Slot[] = [];
  private readonly buffers = new Map<SoundId, (AudioBuffer | undefined)[]>();
  private readonly queue: SoundId[] = [];
  private rendering = false;
  private readonly lastTake = new Map<SoundId, number>();
  private readonly sustained = new Map<string, Sustained>();
  private readonly placed: Placed = { gain: 0, pan: 0, lowpass: Infinity };
  readonly listener: Listener = { x: 0, y: 0, z: 0, yaw: 0 };
  /** Test hooks: what was asked for lately, and how often each sound was really played. */
  readonly log: PlayedSound[] = [];
  readonly counts: Partial<Record<SoundId, number>> = {};
  renderMs = 0;

  /** Starts (or wakes) the audio; call from a user gesture, as often as you like. */
  unlock(voices: number = SOUND.voices): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return; // no audio device
      }
      const { bus, master } = buildBus(this.ctx, this.ctx.destination, levelGain(this.level));
      this.bus = bus;
      this.master = master;
      this.slots = Array.from({ length: voices }, () => ({ active: false, priority: 0, gain: 0, started: 0, source: null, out: null, serial: 0, nodes: [] }));
      this.queue.push(...SOUND_IDS);
      this.renderSoon();
    }
    const ctx = this.ctx;
    // 'interrupted' is iOS Safari's state after a phone call or the app going to the background.
    const state = ctx.state as AudioContextState | 'interrupted';
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => undefined);
      // iOS unlocks for good once a sound has started inside a gesture: play one silent sample.
      const blip = ctx.createBufferSource();
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      blip.connect(ctx.destination);
      blip.start(0);
    }
  }

  /** Renders queued sounds between frames: at most a few milliseconds at a time. */
  private renderSoon(): void {
    if (this.rendering || !this.queue.length) return;
    this.rendering = true;
    setTimeout(() => {
      this.rendering = false;
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 4) this.renderNext();
      this.renderMs += performance.now() - t0;
      this.renderSoon();
    }, 12);
  }
  private renderNext(): void {
    const id = this.queue[0];
    let list = this.buffers.get(id);
    if (!list) this.buffers.set(id, (list = []));
    const def = soundDef(id);
    if (list.length < def.takes) {
      const data = renderTake(id, list.length);
      const buffer = this.ctx!.createBuffer(1, data.length, SR);
      buffer.getChannelData(0).set(data);
      list.push(buffer);
    }
    if (list.length >= def.takes) this.queue.shift();
  }

  /** Whether every sound is rendered. */
  get ready(): boolean {
    return !!this.ctx && !this.queue.length;
  }
  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  setLevel(level: SoundLevel): void {
    this.level = level;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(levelGain(level), this.ctx.currentTime, 0.03);
  }

  private note(id: SoundId, gain: number, pan: number, own: boolean, state: PlayedSound['state']): void {
    if (!__SPLAT_TESTHOOKS__) return;
    this.log.push({ id, t: performance.now() / 1000, gain: +gain.toFixed(3), pan: +pan.toFixed(2), own, state });
    if (this.log.length > 600) this.log.splice(0, 200);
    if (state === 'played') this.counts[id] = (this.counts[id] ?? 0) + 1;
  }

  /** Plays one sound; quietly does nothing before the first tap, with the sound off, or too far away. */
  play(id: SoundId, o?: PlayOptions): void {
    const own = o?.x === undefined;
    const def = soundDef(id);
    const p = this.placed;
    if (own) {
      p.gain = def.gain;
      p.pan = 0;
      p.lowpass = Infinity;
    } else placeSound(p, this.listener, o!.x!, o!.y ?? 0, o!.z ?? 0, def);
    p.gain *= o?.gain ?? 1;
    const ctx = this.ctx;
    if (this.level === 'off') return this.note(id, p.gain, p.pan, own, 'off');
    if (p.gain < SOUND.silence) return this.note(id, p.gain, p.pan, own, 'far');
    if (!ctx || !this.bus || ctx.state !== 'running') return this.note(id, p.gain, p.pan, own, 'locked');
    const takes = this.buffers.get(id);
    if (!takes?.length) {
      const at = this.queue.indexOf(id);
      if (at > 0) this.queue.unshift(...this.queue.splice(at, 1));
      return this.note(id, p.gain, p.pan, own, 'notReady');
    }
    const k = pickSlot(this.slots, def.priority, p.gain, ctx.currentTime);
    if (k < 0) return this.note(id, p.gain, p.pan, own, 'busy');
    const slot = this.slots[k];
    if (slot.active) this.cut(slot);
    const take = pickTake(takes.length, this.lastTake.get(id) ?? -1, Math.random());
    this.lastTake.set(id, take);

    const at = ctx.currentTime + (o?.delay ?? 0);
    const source = ctx.createBufferSource();
    source.buffer = takes[take]!;
    source.playbackRate.value = (o?.rate ?? 1) * (1 + (Math.random() * 2 - 1) * def.vary);
    const out = ctx.createGain();
    // A touch of random loudness too: no two alike.
    out.gain.value = p.gain * (0.92 + Math.random() * 0.16);
    slot.nodes.push(source, out);
    let head: AudioNode = source;
    if (p.lowpass !== Infinity) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = p.lowpass;
      f.Q.value = 0.5;
      head.connect(f);
      slot.nodes.push(f);
      head = f;
    }
    head.connect(out);
    if (Math.abs(p.pan) > 0.02 && ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = p.pan;
      out.connect(pan);
      pan.connect(this.bus);
      slot.nodes.push(pan);
    } else out.connect(this.bus);
    slot.active = true;
    slot.priority = def.priority;
    slot.gain = p.gain;
    slot.started = at;
    slot.source = source;
    slot.out = out;
    const serial = ++slot.serial;
    source.onended = () => {
      if (slot.serial === serial) this.free(slot);
    };
    source.start(at);
    this.note(id, p.gain, p.pan, own, 'played');
  }

  private free(slot: Slot): void {
    for (const n of slot.nodes) n.disconnect();
    slot.nodes.length = 0;
    slot.source = slot.out = null;
    slot.active = false;
    slot.serial++;
  }
  /** Cuts a sound short to reuse its slot: a few ms of fade so it doesn't click. */
  private cut(slot: Slot): void {
    const { source, out, nodes } = slot;
    const t = this.ctx!.currentTime;
    const old = nodes.splice(0);
    slot.source = slot.out = null;
    slot.active = false;
    slot.serial++;
    if (!source || !out) return;
    out.gain.setTargetAtTime(0, t, 0.006);
    source.onended = () => old.forEach((n) => n.disconnect());
    source.stop(t + 0.04);
  }

  /**
   * Keeps a looping sound going (call it again every step or shot): `key` tells one from another (whose hose), `rate`
   * its speed and pitch. It fades out by itself once nobody asks for it (`tick`). Returns whether it just began.
   */
  sustain(key: string, id: SoundId, o?: PlayOptions): boolean {
    const ctx = this.ctx;
    const def = soundDef(id);
    const own = o?.x === undefined;
    const p = this.placed;
    if (own) {
      p.gain = def.gain;
      p.pan = 0;
      p.lowpass = Infinity;
    } else placeSound(p, this.listener, o!.x!, o!.y ?? 0, o!.z ?? 0, def);
    p.gain *= o?.gain ?? 1;
    let s = this.sustained.get(key);
    if (this.level === 'off' || !ctx || !this.bus || ctx.state !== 'running') return false;
    const t = ctx.currentTime;
    if (s && s.id !== id) {
      this.release(s);
      this.sustained.delete(key);
      s = undefined;
    }
    const fresh = !s;
    if (!s) {
      const buffer = this.buffers.get(id)?.[0];
      if (!buffer || p.gain < SOUND.silence) return false;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = Math.min(15000, p.lowpass);
      filter.Q.value = 0.5;
      const out = ctx.createGain();
      out.gain.value = 0;
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      source.connect(filter);
      filter.connect(out);
      if (pan) {
        out.connect(pan);
        pan.connect(this.bus);
      } else out.connect(this.bus);
      source.start(t, Math.random() * buffer.duration);
      s = { id, source, out, filter, pan, kept: t };
      this.sustained.set(key, s);
      this.note(id, p.gain, p.pan, own, 'played');
    }
    s.kept = t;
    s.out.gain.setTargetAtTime(p.gain, t, 0.03);
    s.source.playbackRate.setTargetAtTime(o?.rate ?? 1, t, 0.03);
    s.filter.frequency.setTargetAtTime(Math.min(15000, p.lowpass), t, 0.05);
    s.pan?.pan.setTargetAtTime(p.pan, t, 0.05);
    return fresh;
  }
  private release(s: Sustained): void {
    const t = this.ctx!.currentTime;
    s.out.gain.setTargetAtTime(0, t, 0.045);
    s.source.onended = () => {
      s.source.disconnect();
      s.filter.disconnect();
      s.out.disconnect();
      s.pan?.disconnect();
    };
    s.source.stop(t + 0.3);
  }

  /** Once a frame: lets go of kept-going sounds nobody asked for lately. */
  tick(): void {
    if (!this.sustained.size || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.sustained.forEach((s, key) => {
      if (t - s.kept < SOUND.sustainHold) return;
      this.release(s);
      this.sustained.delete(key);
    });
  }

  /** For the test hooks. */
  inspect() {
    return {
      state: this.ctx?.state ?? 'none',
      ready: this.ready,
      waiting: this.queue.length,
      renderMs: Math.round(this.renderMs),
      level: this.level,
      active: this.slots.filter((s) => s.active).length,
      sustained: [...this.sustained.entries()].map(([key, s]) => `${key}:${s.id}`),
      counts: { ...this.counts },
    };
  }
}

export const sounds = new SoundEngine();
