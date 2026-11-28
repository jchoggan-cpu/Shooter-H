/**
 * Splat Squad sounds, synthesised with WebAudio (no audio files): a soft "pop" when firing, a squishy "splat"
 * on impact, a rubbery "boing-pop" for balloons and a silly slide-whistle when a practice buddy is painted out.
 *
 * Browsers only allow sound after the user has interacted with the page, so nothing is created until
 * `unlockPaintAudio()` runs from a click or key press (App wires it to the first pointer/key event). Before
 * that every play function quietly does nothing.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;

/** Master volume, 0..1. Kept gentle: this is a family game. */
const VOLUME = 0.5;

export function unlockPaintAudio(): void {
  if (typeof window === 'undefined') return;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = VOLUME;
    master.connect(ctx.destination);
    // Half a second of white noise, reused by every splat.
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

const ready = () => (ctx && master && ctx.state === 'running' ? ctx : null);

/** A short envelope: quick attack to `peak`, exponential fall over `decay` seconds. */
function envelope(c: AudioContext, peak: number, decay: number, attack = 0.004): GainNode {
  const g = c.createGain();
  const t = c.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(master!);
  return g;
}

function tone(c: AudioContext, type: OscillatorType, from: number, to: number, time: number, out: AudioNode) {
  const o = c.createOscillator();
  o.type = type;
  const t = c.currentTime;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + time);
  o.connect(out);
  o.start(t);
  o.stop(t + time + 0.05);
}

function noiseBurst(c: AudioContext, filterFreq: number, q: number, time: number, out: AudioNode, sweepTo?: number) {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = q;
  const t = c.currentTime;
  f.frequency.setValueAtTime(filterFreq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + time);
  src.connect(f).connect(out);
  src.start(t, Math.random() * 0.2);
  src.stop(t + time + 0.05);
}

/** Soft air "pop" of the blaster; `distance` (m) makes a bot's shot further away quieter. */
export function playFire(distance = 0): void {
  const c = ready();
  if (!c) return;
  const level = 1 / (1 + distance / 5);
  if (level < 0.06) return;
  const g = envelope(c, 0.35 * level, 0.09);
  tone(c, 'sine', 420 + Math.random() * 40, 140, 0.08, g);
  noiseBurst(c, 1800, 0.8, 0.05, envelope(c, 0.12 * level, 0.05));
}

/** Wet "splat"; `distance` (m) from the listener makes far splats quieter. */
export function playSplat(distance = 0): void {
  const c = ready();
  if (!c) return;
  const level = 0.55 / (1 + distance / 6);
  if (level < 0.02) return;
  noiseBurst(c, 900 + Math.random() * 300, 1.6, 0.16, envelope(c, level, 0.15, 0.002), 260);
  tone(c, 'triangle', 190, 70, 0.1, envelope(c, level * 0.5, 0.09));
}

/** Rubbery "boing-pop" of a balloon. */
export function playBalloonPop(distance = 0): void {
  const c = ready();
  if (!c) return;
  const level = 0.7 / (1 + distance / 10);
  noiseBurst(c, 2600, 0.7, 0.06, envelope(c, level, 0.06, 0.001));
  tone(c, 'sine', 260, 820, 0.18, envelope(c, level * 0.5, 0.22));
}

/** Goofy descending slide whistle when a practice buddy is painted out. */
export function playPaintedOut(distance = 0): void {
  const c = ready();
  if (!c) return;
  const level = 0.4 / (1 + distance / 10);
  tone(c, 'sine', 1200, 300, 0.6, envelope(c, level, 0.6, 0.02));
}

/** Little "bloop" when the tank is refilled. */
export function playRefill(): void {
  const c = ready();
  if (!c) return;
  tone(c, 'sine', 300, 900, 0.14, envelope(c, 0.25, 0.16));
}
