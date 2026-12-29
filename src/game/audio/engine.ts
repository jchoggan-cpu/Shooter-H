import { SOUND } from '../../config/constants';
import { RENDER_ORDER, renderTake, soundDef, type SoundId } from './catalog';
import { SR } from './dsp';
import type { RenderedTake, RenderJob } from './renderWorker';
import { answer, ears, hear, freshEars, type SoundReport } from './soundHealth';
import { levelGain, pickSlot, pickTake, placeSound, type Listener, type Placed, type Playing, type SoundLevel } from './mixing';

/**
 * Plays the game's sounds. Nothing exists until `unlock()` runs inside a tap, click or key press (browsers allow no
 * sound before; iOS Safari counts only touchend and click, and plays nothing with the ring / silent switch on silent).
 * Then every sound is rendered once from its recipe in a background worker (or, where one can't start, a take at a time
 * between frames), the common ones first; one asked for before its turn is skipped and moved to the front. With the sound
 * Off nothing is rendered until it is turned on.
 *
 * Each sound runs through its own level, a filter that dulls it with distance and a left / right pan, into one bus
 * with a compressor and a limiter, so a whole team firing gets dense, never distorted. Only node types Safari 14.1 has.
 *
 * Phones can lose the output without a word (another app, a call, a headset, a folded screen): `watch` looks a few times a
 * second whether the audio clock moves and anything comes out (soundHealth.ts), wakes it when it can, and otherwise has
 * the next tap make a new one. The sounds already made are kept. No number that isn't one ever reaches an audio node.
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

/**
 * The safety net after the limiter: straight up to 0.8 of full scale, then bending over, never past 0.98. (A wave shaper
 * maps -1..1, so what goes in is halved first and the curve is drawn for twice that.)
 */
export function ceilingCurve(points = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const v = 2 * ((2 * i) / (points - 1) - 1);
    const a = Math.abs(v);
    curve[i] = Math.sign(v) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
  }
  return curve;
}

/**
 * The bus: everything → a little more bass → compressor (glue) → master volume → limiter → ceiling → `out`. Loud on
 * purpose: one blaster nearly fills the range, and the limiter makes room when a whole team fires.
 */
export function buildBus(ctx: BaseAudioContext, out: AudioNode, volume: number): { bus: GainNode; master: GainNode } {
  const bus = ctx.createGain();
  const weight = ctx.createBiquadFilter();
  weight.type = 'lowshelf';
  weight.frequency.value = 130;
  weight.gain.value = 3;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.knee.value = 12;
  glue.ratio.value = 2.5;
  glue.attack.value = 0.006;
  glue.release.value = 0.16;
  const master = ctx.createGain();
  master.gain.value = volume;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -3;
  limit.knee.value = 0;
  limit.ratio.value = 20;
  limit.attack.value = 0.001;
  limit.release.value = 0.09;
  // Browsers add their own make-up level to a compressor (about 1.7 dB here): taken off again, and halved for the curve.
  const trim = ctx.createGain();
  trim.gain.value = 0.85 / 2;
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve();
  bus.connect(weight);
  weight.connect(glue);
  glue.connect(master);
  master.connect(limit);
  limit.connect(trim);
  trim.connect(ceiling);
  ceiling.connect(out);
  return { bus, master };
}

/** What a round can't do without, made on the spot when the worker is slow. */
const BASICS: readonly SoundId[] = ['switch.splatShot', 'shot.starter', 'shot.starter.far', 'splat.soft', 'splat.person', 'splat.me'];

/** `v` if it is a number in the range, else the nearest one that is (`or` for no number at all). */
const sane = (v: number | undefined, or: number, min: number, max: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v!)) : or);

export class SoundEngine {
  private ctx: AudioContext | null = null;
  /** Listens at the very end, for `watch`. */
  private meter: AnalyserNode | null = null;
  private readonly ear = freshEars();
  /** (The longest there is, about 0.7 s: a slow page misses less.) */
  private readonly samples = new Float32Array(32768);
  private voices: number = SOUND.voices;
  private rebuilds = 0;
  /** Taps since the audio last ran, and when the first of them was (performance time, s). */
  private deaf = 0;
  private deafSince = 0;
  private errors = 0;
  private lastError = '';
  private bus: GainNode | null = null;
  private master: GainNode | null = null;
  private level: SoundLevel = 'full';
  private slots: Slot[] = [];
  private readonly buffers = new Map<SoundId, (AudioBuffer | undefined)[]>();
  private readonly queue: SoundId[] = [];
  /** Takes of the first queued sounds handed out so far, and the ones being made. */
  private readonly handed = new Map<SoundId, number>();
  private jobs: RenderJob[] = [];
  /** The worker; null: not tried yet, 'none': it can't run here. */
  private worker: Worker | 'none' | null = null;
  private patience: ReturnType<typeof setTimeout> | undefined;
  private slicing = false;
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
    this.voices = voices;
    if (!this.ctx) {
      // A finger going down is no gesture yet for Android's Chrome (lifting it is): audio made now would start blocked.
      const active = typeof navigator === 'undefined' ? undefined : navigator.userActivation;
      if (active && !active.hasBeenActive) return;
      if (!this.open()) return;
      this.queue.push(...RENDER_ORDER);
      this.render();
      setTimeout(() => this.makeBasics(), SOUND.basicsWithin * 1000);
      // No frames come from a hidden page to let go of a held hose: do it here.
      document.addEventListener('visibilitychange', () => (document.hidden ? this.releaseAll() : this.wake()));
      window.addEventListener('pagehide', () => this.releaseAll());
      window.addEventListener('pageshow', () => this.wake());
      window.addEventListener('focus', () => this.wake());
      // (Only on secure pages, and only some browsers tell: a headset, the other half of a folding phone.)
      if (typeof navigator !== 'undefined') navigator.mediaDevices?.addEventListener?.('devicechange', () => this.wake());
      setInterval(() => this.watch(), SOUND.watchEvery * 1000);
    }
    const t = performance.now() / 1000;
    if (this.ctx!.state === 'running') this.deaf = 0;
    else if (this.deaf++ === 0) this.deafSince = t;
    const never = this.deaf > SOUND.deafTaps && t - this.deafSince > SOUND.deafTime;
    // Look once more first: an alarm that is over must not cut sound that works.
    if (this.ear.wrong) this.watch();
    if ((this.ear.wrong || never || (this.ctx!.state as string) === 'closed') && this.rebuilds < SOUND.rebuilds) {
      this.rebuilds++;
      this.deaf = 0;
      this.open();
    }
    const ctx = this.ctx!;
    if (ctx.state !== 'running') {
      this.wake();
      // iOS unlocks for good once a sound has started inside a gesture: play one silent sample.
      const blip = ctx.createBufferSource();
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      blip.connect(ctx.destination);
      blip.start(0);
    }
  }

  /** A new output in place of any old one; the sounds already made go on being used. False: there is none to be had. */
  private open(): boolean {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return false;
    let ctx: AudioContext;
    try {
      // (After a first new one didn't help: with roomier buffers, another way through the phone's audio system.)
      ctx = this.rebuilds > 1 ? new Ctor({ latencyHint: 'playback' }) : new Ctor();
    } catch (e) {
      this.failed(e);
      return false;
    }
    const old = this.ctx;
    this.sustained.clear();
    this.ctx = ctx;
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = this.samples.length;
    this.meter.connect(ctx.destination);
    const { bus, master } = buildBus(ctx, this.meter, levelGain(this.level));
    this.bus = bus;
    this.master = master;
    this.slots = Array.from({ length: this.voices }, () => ({ active: false, priority: 0, gain: 0, started: 0, source: null, out: null, serial: 0, nodes: [] }));
    Object.assign(this.ear, freshEars());
    if (old && old.state !== 'closed') void old.close().catch(() => undefined);
    return true;
  }

  /** The page is back, or something changed about the output: carry on if the browser lets us without a tap. */
  private wake(): void {
    const ctx = this.ctx;
    // ('interrupted': iOS after a call or a while in the background, and lately Chrome when another app takes the sound.)
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined);
  }

  /** Whether sound really comes out (soundHealth.ts); see SOUND.watchEvery. */
  private watch(): void {
    const ctx = this.ctx;
    if (!ctx || !this.meter) return;
    if (document.hidden) {
      ears(this.ear);
      return;
    }
    if (ctx.state !== 'running') this.wake();
    this.meter.getFloatTimeDomainData(this.samples);
    hear(this.ear, performance.now() / 1000, ctx.state === 'running', ctx.currentTime, this.samples, this.sounding(ctx.currentTime, this.samples.length / ctx.sampleRate));
  }

  /** Whether a clearly audible sound was playing well inside the last `window` s of audio. */
  private sounding(now: number, window: number): boolean {
    if (this.level === 'off') return false;
    const from = now - window + 0.05;
    const to = now - 0.1;
    return this.slots.some((s) => s.active && s.gain > 0.1 && s.started < to && s.started + (s.source?.buffer?.duration ?? 0) / 2 > from);
  }

  private failed(e: unknown): void {
    this.errors++;
    this.lastError = String(e).slice(0, 60);
  }

  /** The worker is slow to bring the first sounds (a phone still busy with the map): the few basics are made here. */
  private makeBasics(): void {
    const id = this.level === 'off' ? undefined : BASICS.find((b) => !this.buffers.get(b)?.[0]);
    if (!id) return;
    this.keep(id, 0, renderTake(id, 0));
    setTimeout(() => this.makeBasics(), 0);
  }

  /**
   * The Test sound button (call it from the tap): a beep straight to the speaker, then a paint shot the way the game's own
   * sounds go, and after a moment what became of them.
   */
  async test(): Promise<SoundReport> {
    this.unlock(this.voices);
    const ctx = this.ctx;
    if (ctx && this.level !== 'off') {
      try {
        if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 400))]);
        const t = ctx.currentTime + 0.03;
        const loud = (0.4 * levelGain(this.level)) / levelGain('full');
        for (const [k, hz] of [660, 880].entries()) {
          const tone = ctx.createOscillator();
          const env = ctx.createGain();
          tone.frequency.value = hz;
          env.gain.setValueAtTime(0, t + k * 0.16);
          env.gain.linearRampToValueAtTime(loud, t + k * 0.16 + 0.015);
          env.gain.setValueAtTime(loud, t + k * 0.16 + 0.12);
          env.gain.linearRampToValueAtTime(0, t + k * 0.16 + 0.16);
          tone.connect(env);
          env.connect(ctx.destination);
          tone.start(t + k * 0.16);
          tone.stop(t + k * 0.16 + 0.18);
        }
        if (!this.buffers.get('shot.starter')?.[0]) this.keep('shot.starter', 0, renderTake('shot.starter', 0));
      } catch (e) {
        this.failed(e);
      }
    }
    const from = ctx?.currentTime ?? 0;
    this.ear.testPeak = 0;
    // (Three quick ones: easy to tell from the beep.)
    const shots = (after: number) => {
      for (let k = 0; k < 3; k++) this.play('shot.starter', { delay: after + k * 0.16 });
    };
    shots(SOUND.testSecond);
    const began = performance.now() / 1000;
    const moving = () => !!this.ctx && this.ctx === ctx && this.ctx.currentTime - from > 0.2;
    let again = false;
    // Its own looks, often, and a second go before calling anything stuck: a busy page misses the first.
    for (;;) {
      await new Promise((r) => setTimeout(r, 100));
      this.watch();
      const t = performance.now() / 1000 - began;
      if (t < SOUND.testAnswer) continue;
      if (this.level === 'off' || ctx?.state !== 'running' || this.ear.wrong === 'broken' || t >= SOUND.testGiveUp || (moving() && this.ear.testPeak >= 0.001)) break;
      if (!again && t >= SOUND.testGiveUp / 2) {
        again = true;
        shots(0);
      }
    }
    return this.report(moving());
  }
  private report(moving: boolean): SoundReport {
    let ready = 0;
    this.buffers.forEach((list) => (ready += list[0] ? 1 : 0));
    const now = this.ctx?.state ?? 'none';
    const r = answer({
      state: now,
      rate: this.ctx?.sampleRate ?? 0,
      ready,
      total: RENDER_ORDER.length,
      by: this.inspect().by,
      moving,
      peak: this.ear.testPeak,
      off: this.level === 'off',
      rebuilds: this.rebuilds,
      errors: this.errors,
      lastError: this.lastError,
    });
    // Stuck: the next tap makes a new output.
    if (r.dead && !this.ear.wrong) this.ear.wrong = moving ? 'silent' : 'stalled';
    return r;
  }

  /** Gets on with the queue: in the worker if there is one, else between frames. */
  private render(): void {
    if (!this.ctx || this.level === 'off' || !this.queue.length) return;
    if (this.worker === null) this.startWorker();
    if (this.worker === 'none') return this.renderSlice();
    while (this.jobs.length < SOUND.workerJobs) {
      const job = this.nextJob();
      if (!job) break;
      this.jobs.push(job);
      this.worker!.postMessage(job);
    }
    this.waitForWorker();
  }
  /** The next take nobody is making yet. */
  private nextJob(): RenderJob | null {
    for (const id of this.queue) {
      const take = this.handed.get(id) ?? 0;
      if (take >= soundDef(id).takes) continue;
      this.handed.set(id, take + 1);
      return { id, take };
    }
    return null;
  }
  private keep(id: SoundId, take: number, data: Float32Array): void {
    let list = this.buffers.get(id);
    if (!list) this.buffers.set(id, (list = []));
    // (One sample that is no number would silence the compressors for good.)
    for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) data[i] = 0;
    const buffer = this.ctx!.createBuffer(1, data.length, SR);
    buffer.getChannelData(0).set(data);
    list[take] = buffer;
    if (list.length < soundDef(id).takes || list.includes(undefined)) return;
    const at = this.queue.indexOf(id);
    if (at < 0) return; // (made here already when the worker brought it)
    this.queue.splice(at, 1);
    if (this.queue.length || typeof this.worker !== 'object') return;
    // All done: the worker's memory goes back.
    this.worker?.terminate();
  }

  private startWorker(): void {
    this.worker = 'none';
    if (typeof Worker === 'undefined') return;
    try {
      const w = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<RenderedTake>) => {
        if (this.worker !== w) return;
        const { id, take, data, ms } = e.data;
        this.renderMs += ms;
        this.jobs = this.jobs.filter((j) => j.id !== id || j.take !== take);
        this.keep(id, take, data);
        clearTimeout(this.patience);
        this.render();
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        this.dropWorker(w);
      };
      w.onmessageerror = () => this.dropWorker(w);
      this.worker = w;
    } catch {
      // Not allowed here (an old browser, a strict page): rendered between frames instead.
    }
  }
  private waitForWorker(): void {
    clearTimeout(this.patience);
    const w = this.worker;
    if (!this.jobs.length || !w || w === 'none') return;
    this.patience = setTimeout(() => this.dropWorker(w), SOUND.workerPatience * 1000);
  }
  /** The worker failed or never answered: what it was making is made here, with the rest. */
  private dropWorker(w: Worker): void {
    if (this.worker !== w) return;
    clearTimeout(this.patience);
    w.terminate();
    this.worker = 'none';
    // (Takes come back in order, so what is missing is the last ones handed out.)
    for (const j of this.jobs) this.handed.set(j.id, Math.min(j.take, this.handed.get(j.id) ?? 0));
    this.jobs = [];
    this.render();
  }

  /** Without a worker: one or a few takes between frames, until about 4 ms have gone. */
  private renderSlice(): void {
    if (this.slicing) return;
    this.slicing = true;
    setTimeout(() => {
      this.slicing = false;
      if (this.level === 'off') return;
      const t0 = performance.now();
      do {
        const job = this.nextJob();
        if (!job) break;
        this.keep(job.id, job.take, renderTake(job.id, job.take));
      } while (performance.now() - t0 < 4);
      this.renderMs += performance.now() - t0;
      this.render();
    }, 12);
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
    if (level === 'off') this.releaseAll();
    else this.render();
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(levelGain(level), this.ctx.currentTime, 0.03);
  }

  private note(id: SoundId, gain: number, pan: number, own: boolean, state: PlayedSound['state']): void {
    if (!__SPLAT_TESTHOOKS__) return;
    this.log.push({ id, t: performance.now() / 1000, gain: +gain.toFixed(3), pan: +pan.toFixed(2), own, state });
    if (this.log.length > 600) this.log.splice(0, 200);
    if (state === 'played') this.counts[id] = (this.counts[id] ?? 0) + 1;
  }

  /** Plays one sound; quietly does nothing before the first tap, with the sound off, or too far away. Never throws: a
   *  sound that can't be played must not stop the game. */
  play(id: SoundId, o?: PlayOptions): void {
    try {
      this.start(id, o);
    } catch (e) {
      this.failed(e);
    }
  }
  private start(id: SoundId, o?: PlayOptions): void {
    const own = o?.x === undefined;
    const def = soundDef(id);
    const p = this.placed;
    if (own) {
      p.gain = def.gain;
      p.pan = 0;
      p.lowpass = Infinity;
    } else placeSound(p, this.listener, o!.x!, o!.y ?? 0, o!.z ?? 0, def);
    p.gain *= sane(o?.gain, 1, 0, 4);
    const ctx = this.ctx;
    if (this.level === 'off') return this.note(id, p.gain, p.pan, own, 'off');
    if (p.gain < SOUND.silence) return this.note(id, p.gain, p.pan, own, 'far');
    if (!ctx || !this.bus || ctx.state !== 'running') return this.note(id, p.gain, p.pan, own, 'locked');
    const takes = this.buffers.get(id);
    if (!takes?.[0]) {
      const at = this.queue.indexOf(id);
      if (at > 0) this.queue.unshift(...this.queue.splice(at, 1));
      return this.note(id, p.gain, p.pan, own, 'notReady');
    }
    const k = pickSlot(this.slots, def.priority, p.gain, ctx.currentTime);
    if (k < 0) return this.note(id, p.gain, p.pan, own, 'busy');
    const slot = this.slots[k];
    if (slot.active) this.cut(slot);
    slot.nodes.length = 0;
    const take = pickTake(madeSoFar(takes), this.lastTake.get(id) ?? -1, Math.random());
    this.lastTake.set(id, take);

    const at = ctx.currentTime + sane(o?.delay, 0, 0, 5);
    const source = ctx.createBufferSource();
    source.buffer = takes[take]!;
    source.playbackRate.value = sane(o?.rate, 1, 0.1, 8) * (1 + (Math.random() * 2 - 1) * def.vary);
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
    p.gain *= sane(o?.gain, 1, 0, 4);
    let s = this.sustained.get(key);
    // (A last frame may still run just after the page was hidden: it must not start anything again.)
    if (this.level === 'off' || !ctx || !this.bus || ctx.state !== 'running' || document.hidden) return false;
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
    s.source.playbackRate.setTargetAtTime(sane(o?.rate, 1, 0.1, 8), t, 0.03);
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

  /** Lets go of every kept-going sound at once (the page hidden, the scene gone, the sound turned off). */
  releaseAll(): void {
    this.sustained.forEach((s) => this.release(s));
    this.sustained.clear();
  }

  /** For the test hooks. */
  inspect() {
    return {
      state: this.ctx?.state ?? 'none',
      ready: this.ready,
      waiting: this.queue.length,
      by: this.worker === null ? 'nothing yet' : this.worker === 'none' ? 'slices' : 'worker',
      renderMs: Math.round(this.renderMs),
      level: this.level,
      rebuilds: this.rebuilds,
      dead: !!this.ear.wrong,
      wrong: this.ear.wrong,
      peak: this.ear.peak,
      errors: this.errors,
      lastError: this.lastError,
      active: this.slots.filter((s) => s.active).length,
      sustained: [...this.sustained.entries()].map(([key, s]) => `${key}:${s.id}`),
      counts: { ...this.counts },
    };
  }
}

/** Takes ready from the first on (with two made at once a later one may be done sooner). */
function madeSoFar(takes: readonly (AudioBuffer | undefined)[]): number {
  let n = 0;
  while (n < takes.length && takes[n]) n++;
  return n;
}

export const sounds = new SoundEngine();
