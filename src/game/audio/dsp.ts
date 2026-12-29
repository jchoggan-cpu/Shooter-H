/**
 * Sample maths for the game's sounds (pure: numbers in, samples out, no browser audio), so every sound can be rendered
 * in Node and measured (`scripts/sound/render.mjs`, `recipes.test.ts`). A sound is built on a `Mix`: a mono buffer that
 * layers are added to (filtered noise, sweeping tones, struck resonances, wet droplets, a formant voice), then
 * saturated, given a little room and levelled. Times are in seconds, frequencies in Hz.
 */

/** Sample rate of every rendered sound: plenty for noise and voices, a third less work and memory than 48 kHz. */
export const SR = 32000;

export type Rand = () => number;
/** A value over a sound's life: [share of its length 0..1, value] points, straight lines between them. */
export type Track = readonly (readonly [number, number])[];

/** A small seeded random generator (mulberry32), so a sound renders the same everywhere and tests can repeat it. */
export function rng(seed: number): Rand {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The value of a track at `x` (0..1). */
export function at(track: Track, x: number): number {
  if (x <= track[0][0]) return track[0][1];
  for (let i = 1; i < track.length; i++) {
    const [x1, y1] = track[i];
    if (x <= x1) {
      const [x0, y0] = track[i - 1];
      return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y1;
    }
  }
  return track[track.length - 1][1];
}

/** Level falls by 60 dB over `decay` seconds. */
const fall = (decay: number) => Math.exp(-6.9078 / (Math.max(1e-4, decay) * SR));
const TAU = Math.PI * 2;
/** Filter settings are worked out again every this many samples. */
const CTRL = 16;

/** A state-variable filter (Simper's): low, band (peak gain 1) and high outputs, safe to sweep. */
export class Svf {
  private a = 0;
  private b = 0;
  private g = 0;
  private k = 1;
  private d = 1;
  low = 0;
  band = 0;
  high = 0;
  set(freq: number, q: number): void {
    this.g = Math.tan((Math.PI * Math.min(SR * 0.46, Math.max(10, freq))) / SR);
    this.k = 1 / q;
    this.d = 1 / (1 + this.g * (this.g + this.k));
  }
  run(x: number): void {
    const v3 = x - this.b;
    const v1 = this.d * (this.a + this.g * v3);
    const v2 = this.b + this.g * v1;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.band = v1 * this.k;
    this.high = x - this.k * v1 - v2;
  }
}

export interface NoiseLayer {
  gain: number;
  /** 60 dB fall time (s); omitted: holds its level to the end. */
  decay?: number;
  attack?: number;
  type?: 'low' | 'band' | 'high';
  /** Filter frequency, sweeping to `to` over `sweep` s (default: the layer's length). */
  freq: number;
  to?: number;
  sweep?: number;
  q?: number;
  /** Level over the layer's life, on top of the attack and decay. */
  shape?: Track;
  /** Wobble of the level: rate (Hz) and depth 0..1 (flutter, a propeller, a motor). */
  flutter?: readonly [number, number];
}

export interface ToneLayer {
  gain: number;
  freq: number;
  /** Frequency it settles to, reaching most of it in `glide` s. */
  to?: number;
  glide?: number;
  decay?: number;
  attack?: number;
  wave?: 'sine' | 'tri' | 'saw' | 'square';
  /** Vibrato: rate (Hz) and depth (share of the frequency). */
  vibrato?: readonly [number, number];
  /** Ring: a second tone `ratio` times the first bends its phase by `depth` radians (bells, robots, growl). */
  fm?: readonly [number, number];
  /** Pitch and level over the layer's life (pitch multiplies the frequency). */
  pitch?: Track;
  shape?: Track;
}

export interface VoiceSpec {
  gain?: number;
  /** Voice pitch over its life (Hz), its level, and the mouth's three resonances (Hz). */
  pitch: Track;
  level: Track;
  f1: Track;
  f2: Track;
  f3?: Track;
  /** How narrow the resonances are (higher: more vowel, lower: breathier). */
  focus?: number;
  /** Air mixed in with the voice 0..1; gravel: rate (Hz) and depth 0..1; random pitch wobble (share). */
  breath?: number;
  rough?: readonly [number, number];
  jitter?: number;
  vibrato?: readonly [number, number];
  /** Share of the unshaped chest tone (weight). */
  chest?: number;
}

export class Mix {
  readonly data: Float32Array;
  constructor(
    readonly seconds: number,
    readonly rand: Rand,
  ) {
    this.data = new Float32Array(Math.ceil(seconds * SR));
  }

  private span(start: number, length: number): [number, number] {
    const from = Math.max(0, Math.round(start * SR));
    return [from, Math.max(0, Math.min(this.data.length - from, Math.round(length * SR)))];
  }

  /** Filtered noise: air, hiss, cracks, splashes, scuffs. */
  noise(start: number, length: number, o: NoiseLayer): this {
    const [from, n] = this.span(start, length);
    const f = new Svf();
    const q = o.q ?? 0.7;
    const out = o.type ?? 'band';
    const sweep = o.to ? Math.log(o.to / o.freq) : 0;
    const over = (o.sweep ?? length) * SR;
    const attack = Math.max(1, (o.attack ?? 0.0004) * SR);
    const k = o.decay ? fall(o.decay) : 1;
    let env = 1;
    let shape = 1;
    for (let i = 0; i < n; i++) {
      if (i % CTRL === 0) {
        if (i === 0 || sweep) f.set(o.freq * Math.exp(sweep * Math.min(1, i / over)), q);
        shape = o.shape ? at(o.shape, i / n) : 1;
        if (o.flutter) shape *= 1 - o.flutter[1] * (0.5 + 0.5 * Math.sin((TAU * o.flutter[0] * i) / SR));
      }
      f.run(this.rand() * 2 - 1);
      const x = out === 'band' ? f.band : out === 'low' ? f.low : f.high;
      this.data[from + i] += x * o.gain * env * shape * (i < attack ? i / attack : 1);
      if (i >= attack) env *= k;
    }
    return this;
  }

  /** A tone that may slide, wobble, buzz or ring: thumps, motors, springs. */
  tone(start: number, length: number, o: ToneLayer): this {
    const [from, n] = this.span(start, length);
    const attack = Math.max(1, (o.attack ?? 0.001) * SR);
    const k = o.decay ? fall(o.decay) : 1;
    const target = o.to ?? o.freq;
    const glide = Math.exp(-3 / (Math.max(1e-3, o.glide ?? length) * SR));
    let slide = o.freq - target;
    let env = 1;
    let shape = 1;
    let pitch = 1;
    let p = 0;
    let p2 = 0;
    for (let i = 0; i < n; i++) {
      if (i % CTRL === 0) {
        shape = o.shape ? at(o.shape, i / n) : 1;
        pitch = o.pitch ? at(o.pitch, i / n) : 1;
        if (o.vibrato) pitch *= 1 + o.vibrato[1] * Math.sin((TAU * o.vibrato[0] * i) / SR);
      }
      const f = (target + slide) * pitch;
      slide *= glide;
      const dp = f / SR;
      p += dp;
      if (p >= 1) p -= Math.floor(p);
      let ph = p;
      if (o.fm) {
        p2 += dp * o.fm[0];
        ph += (o.fm[1] * Math.sin(TAU * p2)) / TAU;
        ph -= Math.floor(ph);
      }
      this.data[from + i] += osc(o.wave ?? 'sine', ph, dp) * o.gain * env * shape * (i < attack ? i / attack : 1);
      if (i >= attack) env *= k;
    }
    return this;
  }

  /** A struck thing: resonances of [frequency, 60 dB fall time, level], all starting at once. */
  hit(start: number, gain: number, modes: readonly (readonly [number, number, number])[], tune = 1): this {
    for (const [freq, decay, level] of modes) {
      const [from, n] = this.span(start, decay * 0.9);
      const w = (TAU * freq * tune) / SR;
      const k = fall(decay);
      // The two-term sine recursion: no Math.sin per sample.
      const c = 2 * Math.cos(w);
      let y1 = 0;
      let y2 = -Math.sin(w);
      let env = gain * level;
      for (let i = 0; i < n; i++) {
        const y = c * y1 - y2;
        y2 = y1;
        y1 = y;
        this.data[from + i] += y1 * env;
        env *= k;
      }
    }
    return this;
  }

  /** A hard mechanical click: a tiny crack of noise and the part's own ring. */
  clack(start: number, gain: number, tune = 1, weight = 1): this {
    this.noise(start, 0.02, { gain: gain * 1.7, freq: 2500 * tune, q: 0.55, decay: 0.016, attack: 0.0002 });
    return this.hit(start, gain * 0.42, [
      [230 * tune, 0.05, 0.75 * weight],
      [840 * tune, 0.05, 1],
      [1490 * tune, 0.04, 0.85],
      [2330 * tune, 0.028, 0.55],
      [3710 * tune, 0.018, 0.35],
    ]);
  }

  /** Paint and water drops falling: `count` short blips whose times crowd towards `start`. */
  drops(start: number, length: number, count: number, gain: number, low = 380, high = 1500): this {
    for (let i = 0; i < count; i++) {
      const u = this.rand();
      const t = start + length * u ** 1.7;
      const f = low * (high / low) ** this.rand();
      const d = 0.012 + this.rand() * 0.03;
      const g = gain * (0.35 + this.rand() * 0.65) * (1 - 0.6 * u);
      this.tone(t, d * 1.2, { gain: g * 0.6, freq: f, to: f * (1.35 + this.rand() * 0.6), glide: d, decay: d, attack: 0.0015 });
      this.noise(t, 0.014, { gain: g * 0.7, freq: 1500 + this.rand() * 2600, q: 0.8, decay: 0.012 });
    }
    return this;
  }

  /** Bubbles rising: rounder and lower than drops, spread evenly. */
  bubbles(start: number, length: number, count: number, gain: number, low = 180, high = 620): this {
    for (let i = 0; i < count; i++) {
      const t = start + (length * (i + this.rand() * 0.8)) / count;
      const f = low * (high / low) ** this.rand();
      const d = 0.035 + this.rand() * 0.05;
      this.tone(t, d * 1.3, { gain: gain * (0.5 + this.rand() * 0.5), freq: f, to: f * 2.1, glide: d * 1.6, decay: d * 1.3, attack: 0.004 });
    }
    return this;
  }

  /** A creature's voice: a buzzing throat (plus air) shaped by a mouth of three resonances. */
  voice(start: number, length: number, o: VoiceSpec): this {
    const [from, n] = this.span(start, length);
    const f = [new Svf(), new Svf(), new Svf()];
    const tilt = new Svf();
    tilt.set(2200, 0.6);
    const focus = o.focus ?? 6;
    const breath = o.breath ?? 0.12;
    const gain = o.gain ?? 1;
    let p = 0;
    let level = 0;
    let hz = 100;
    let wander = 0;
    for (let i = 0; i < n; i++) {
      if (i % CTRL === 0) {
        const x = i / n;
        const t = i / SR;
        level = at(o.level, x);
        wander = wander * 0.96 + (this.rand() * 2 - 1) * (o.jitter ?? 0.015) * 0.5;
        hz = at(o.pitch, x) * (1 + wander);
        if (o.vibrato) hz *= 1 + o.vibrato[1] * Math.sin(TAU * o.vibrato[0] * t);
        if (o.rough) level *= 1 - o.rough[1] * (Math.sin(TAU * o.rough[0] * t) > 0.1 ? 1 : 0.15);
        f[0].set(at(o.f1, x), focus);
        f[1].set(at(o.f2, x), focus * 1.3);
        f[2].set(o.f3 ? at(o.f3, x) : 2700, focus * 1.5);
      }
      const dp = hz / SR;
      p += dp;
      if (p >= 1) p -= 1;
      const throat = osc('saw', p, dp);
      tilt.run(throat * (1 - breath) + (this.rand() * 2 - 1) * breath * 1.4);
      const s = tilt.low;
      f[0].run(s);
      f[1].run(s);
      f[2].run(s);
      this.data[from + i] += (f[0].band * 1.5 + f[1].band * 1.1 + f[2].band * 0.7 + s * (o.chest ?? 0.12)) * level * gain;
    }
    return this;
  }

  /** Warm saturation: louder and thicker without a harsh edge. */
  drive(amount: number): this {
    const d = this.data;
    const norm = 1 / Math.tanh(amount);
    let peak = 1e-6;
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < d.length; i++) d[i] = Math.tanh((d[i] / peak) * amount) * norm;
    return this;
  }

  /** A few early echoes off nearby walls and ground (duller each time), so nothing sounds like it plays in a void. */
  room(amount: number, size = 1): this {
    const d = this.data;
    const dry = d.slice();
    const taps: [number, number][] = [
      [0.0071, 0.6],
      [0.0127, 0.5],
      [0.0193, 0.42],
      [0.0311, 0.34],
      [0.0457, 0.25],
      [0.0673, 0.17],
    ];
    for (const [time, level] of taps) {
      const off = Math.round(time * size * SR);
      let y = 0;
      const soft = 0.28 + 0.3 * level;
      const sign = this.rand() < 0.5 ? -1 : 1;
      for (let i = off; i < d.length; i++) {
        y += (dry[i - off] - y) * soft;
        d[i] += y * level * amount * sign;
      }
    }
    return this;
  }

  /** Low-pass over the whole mix (a far or muffled version). */
  dull(freq: number): this {
    const f = new Svf();
    f.set(freq, 0.7);
    for (let i = 0; i < this.data.length; i++) {
      f.run(this.data[i]);
      this.data[i] = f.low;
    }
    return this;
  }

  /** Takes out rumble below hearing, levels the peak to `peak` and fades the last bit so it never ends in a click. */
  finish(peak = 0.9, fade = 0.02): Float32Array {
    const d = this.data;
    const f = new Svf();
    f.set(28, 0.7);
    let max = 1e-9;
    for (let i = 0; i < d.length; i++) {
      f.run(d[i]);
      d[i] = f.high;
      max = Math.max(max, Math.abs(d[i]));
    }
    const g = peak / max;
    const tail = Math.min(d.length, Math.round(fade * SR));
    for (let i = 0; i < d.length; i++) {
      const left = d.length - 1 - i;
      d[i] *= g * (left < tail ? left / tail : 1);
    }
    return d;
  }

  /** Folds the last `overlap` s back over the start, so the sound repeats without a seam; returns the shorter loop. */
  loop(overlap: number, peak = 0.9): Float32Array {
    const d = this.finish(1, 0);
    const o = Math.round(overlap * SR);
    const n = d.length - o;
    const out = d.slice(0, n);
    for (let i = 0; i < o; i++) {
      const x = i / o;
      out[i] = d[i] * Math.sqrt(x) + d[n + i] * Math.sqrt(1 - x);
    }
    let max = 1e-9;
    for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(out[i]));
    for (let i = 0; i < n; i++) out[i] *= peak / max;
    return out;
  }
}

/**
 * How loud a sound seems (0..1): its loudest 50 ms with the lows turned down, as ears and small speakers do. Sounds are
 * levelled by this, not by their peaks, so a beep and a thud at the same `gain` seem equally loud.
 */
export function loudness(d: Float32Array): number {
  const f = new Svf();
  f.set(380, 0.6);
  const w = Math.round(0.05 * SR);
  const sq = new Float32Array(d.length);
  let sum = 0;
  let max = 0;
  for (let i = 0; i < d.length; i++) {
    f.run(d[i]);
    const x = f.high + f.low * 0.12;
    sq[i] = x * x;
    sum += sq[i] - (i >= w ? sq[i - w] : 0);
    if (sum > max) max = sum;
  }
  return Math.sqrt(max / w);
}

/** One oscillator sample at phase `p` (0..1); saw and square have their corners rounded (polyBLEP) against harshness. */
function osc(wave: 'sine' | 'tri' | 'saw' | 'square', p: number, dp: number): number {
  switch (wave) {
    case 'sine':
      return Math.sin(TAU * p);
    case 'tri':
      return 1 - 4 * Math.abs(p - 0.5);
    case 'saw':
      return 2 * p - 1 - blep(p, dp);
    case 'square': {
      const h = p < 0.5 ? p + 0.5 : p - 0.5;
      return (p < 0.5 ? 1 : -1) + blep(p, dp) - blep(h, dp);
    }
  }
}

function blep(p: number, dp: number): number {
  if (p < dp) {
    const t = p / dp;
    return t + t - t * t - 1;
  }
  if (p > 1 - dp) {
    const t = (p - 1) / dp;
    return t * t + t + t + 1;
  }
  return 0;
}
