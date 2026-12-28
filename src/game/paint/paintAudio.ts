/**
 * Splat Squad sounds, synthesised with WebAudio (no audio files): a soft "pop" when firing, a squishy "splat"
 * on impact, a rubbery "boing-pop" for balloons and a silly slide-whistle when a practice buddy is painted out.
 *
 * Browsers only allow sound after the user has interacted with the page, so nothing is created until
 * `unlockPaintAudio()` runs from a click, tap or key press (App wires it to every gesture until the sound runs; iOS
 * Safari only counts touchend and click, and plays nothing with the ring/silent switch on silent). Before that every
 * play function quietly does nothing.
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

// ---------------------------------------------------------------------------------------------
// Step 2.6 gear sounds (all synthesised; `distance` in m from the listener makes far ones quieter)
// ---------------------------------------------------------------------------------------------

const near = (distance: number, peak: number, falloff = 6) => peak / (1 + distance / falloff);

/** A shot of each pickup blaster: the pump's chunky "bloomp", the spinner's quick "tik", the hose's hiss, the drip's
 *  "ploink" (higher with more charge). The hose is thinned out so 24 droplets a second stay a soft hiss. */
let hoseNext = 0;
export function playGearShot(gear: string, distance = 0, charge = 1): void {
  const c = ready();
  if (!c) return;
  if (gear === 'bloopPump') {
    const l = near(distance, 0.5, 6);
    if (l < 0.04) return;
    tone(c, 'sine', 160, 70, 0.14, envelope(c, l, 0.16));
    noiseBurst(c, 700, 0.9, 0.12, envelope(c, l * 0.5, 0.12), 300);
  } else if (gear === 'rapidSplatter') {
    const l = near(distance, 0.2, 5);
    if (l < 0.03) return;
    tone(c, 'square', 900 + Math.random() * 120, 500, 0.03, envelope(c, l * 0.5, 0.035));
  } else if (gear === 'hoseSprayer') {
    if (c.currentTime < hoseNext) return;
    hoseNext = c.currentTime + 0.11;
    const l = near(distance, 0.16, 5);
    if (l < 0.03) return;
    noiseBurst(c, 3200, 0.6, 0.13, envelope(c, l, 0.13, 0.01), 2400);
  } else if (gear === 'longDrip') {
    const l = near(distance, 0.45, 8);
    if (l < 0.04) return;
    tone(c, 'sine', 500 + charge * 600, 180, 0.2, envelope(c, l, 0.22));
  } else playFire(distance);
}

/** The Long Drip charging (called now and then while held): a rising whine. */
export function playCharge(charge: number): void {
  const c = ready();
  if (!c) return;
  tone(c, 'triangle', 300 + charge * 700, 340 + charge * 760, 0.08, envelope(c, 0.06 + charge * 0.06, 0.08));
}

/** Gear moments: pickups, throws, splashes, mines and shields. */
export function playGearFx(kind: string, distance = 0): void {
  const c = ready();
  if (!c) return;
  switch (kind) {
    case 'pickup': {
      // A bright two-note chime.
      const l = near(distance, 0.35, 4);
      tone(c, 'sine', 660, 680, 0.08, envelope(c, l, 0.1));
      setTimeout(() => {
        const c2 = ready();
        if (c2) tone(c2, 'sine', 990, 1010, 0.12, envelope(c2, l, 0.16));
      }, 80);
      break;
    }
    case 'appear':
      tone(c, 'sine', 400, 1200, 0.25, envelope(c, near(distance, 0.18, 6), 0.25));
      break;
    case 'drop':
      tone(c, 'triangle', 500, 200, 0.18, envelope(c, near(distance, 0.25, 6), 0.2));
      break;
    case 'throw':
      noiseBurst(c, 1200, 0.7, 0.14, envelope(c, near(distance, 0.25, 5), 0.14), 500);
      break;
    case 'splash':
    case 'minePop': {
      const l = near(distance, 0.8, 10);
      noiseBurst(c, 1400, 0.6, 0.3, envelope(c, l, 0.3, 0.002), 220);
      tone(c, 'sine', 240, 80, 0.25, envelope(c, l * 0.5, 0.25));
      break;
    }
    case 'mineArmed':
    case 'mineTriggered':
      tone(c, 'square', kind === 'mineArmed' ? 1100 : 1500, kind === 'mineArmed' ? 1100 : 1500, 0.05, envelope(c, near(distance, 0.12, 5), 0.06));
      break;
    case 'mineFizzle':
      tone(c, 'sine', 700, 200, 0.3, envelope(c, near(distance, 0.2, 6), 0.3));
      break;
    case 'shieldOpen':
      tone(c, 'sine', 200, 700, 0.2, envelope(c, near(distance, 0.35, 6), 0.22));
      noiseBurst(c, 2200, 0.8, 0.12, envelope(c, near(distance, 0.15, 6), 0.12));
      break;
    case 'shieldHit':
      tone(c, 'triangle', 520 + Math.random() * 80, 380, 0.06, envelope(c, near(distance, 0.12, 6), 0.07));
      break;
    case 'shieldPop':
      tone(c, 'sine', 900, 250, 0.3, envelope(c, near(distance, 0.4, 8), 0.3));
      break;
    case 'empty':
      tone(c, 'triangle', 300, 150, 0.12, envelope(c, 0.2, 0.12));
      break;
    case 'lucky': {
      // A Lucky Glob: a sparkly rising twinkle over the usual pop.
      const l = near(distance, 0.3, 6);
      tone(c, 'sine', 1300, 2100, 0.09, envelope(c, l, 0.1));
      setTimeout(() => {
        const c2 = ready();
        if (c2) tone(c2, 'sine', 1760, 2640, 0.1, envelope(c2, l * 0.8, 0.12));
      }, 60);
      break;
    }
    case 'sputter':
      // The Paint Popper coughing while it refills: a wet little blurt.
      noiseBurst(c, 500 + Math.random() * 250, 1.4, 0.07, envelope(c, 0.16, 0.07, 0.002), 180);
      tone(c, 'triangle', 180, 110, 0.06, envelope(c, 0.08, 0.06));
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// Capture the Flag (heard by everyone, wherever it happens: they are the round's big moments)
// ---------------------------------------------------------------------------------------------

/** A note of `freq` Hz starting `delay` s from now. */
function note(c: AudioContext, freq: number, delay: number, length: number, peak: number, type: OscillatorType = 'triangle') {
  const g = c.createGain();
  const t = c.currentTime + delay;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  g.connect(master!);
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.connect(g);
  o.start(t);
  o.stop(t + length + 0.05);
}

/** A flag moment: grabbed (a rising pair), captured (a happy run up), returned or gone home (a soft fall), dropped (a plonk). */
export function playFlag(kind: 'grab' | 'capture' | 'return' | 'home' | 'drop'): void {
  const c = ready();
  if (!c) return;
  if (kind === 'grab') {
    note(c, 523, 0, 0.16, 0.22);
    note(c, 784, 0.1, 0.22, 0.22);
  } else if (kind === 'capture') {
    [523, 659, 784, 1047].forEach((f, i) => note(c, f, i * 0.09, 0.3, 0.24));
  } else if (kind === 'drop') {
    tone(c, 'sine', 380, 120, 0.25, envelope(c, 0.3, 0.25));
  } else {
    note(c, 784, 0, 0.18, 0.18, 'sine');
    note(c, 523, 0.12, 0.26, 0.18, 'sine');
  }
}
