import type { CharacterId } from '../characters/characters';
import { Mix, type Rand, type ToneLayer } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';

/**
 * What everyone says when paint lands on them: a short surprised noise per hit, and a longer, sillier one when painted
 * out. Every character has its own throat (a cat, a snow giant, a small child, a goldfish in a helmet, a robot, a blob
 * of slime, a penguin, and the paint-bots); all of it startled or grumpy, never hurt.
 */
export type Speaker = CharacterId | 'bot';
export const SPEAKERS: readonly Speaker[] = ['whiskers', 'bigBonk', 'pip', 'glub', 'zappy', 'bloop', 'waddles', 'bot'];

type Take = (r: Rand) => Float32Array;
/** A take `length` s long, built by `build`, with a touch of room. */
const say =
  (length: number, build: (m: Mix) => void, room = 0.25): Take =>
  (r) => {
    const m = new Mix(length, r);
    build(m);
    return m.room(room, 1).finish(0.9, Math.min(0.05, length * 0.2));
  };

// A cat: mews and trills with a wide-open mouth in the middle.
const whiskers = {
  hit: [
    say(0.3, (m) => m.voice(0, 0.28, { pitch: [[0, 430], [0.3, 640], [1, 360]], level: [[0, 0], [0.08, 1], [0.6, 0.9], [1, 0]], f1: [[0, 420], [0.35, 980], [1, 520]], f2: [[0, 2100], [0.4, 1650], [1, 1050]], breath: 0.14, focus: 5 })),
    say(0.24, (m) => m.voice(0, 0.22, { pitch: [[0, 300], [1, 560]], level: [[0, 0], [0.1, 1], [0.8, 0.9], [1, 0]], f1: [[0, 420], [1, 720]], f2: [[0, 1300], [1, 1900]], rough: [31, 0.7], breath: 0.18 })),
    // A spit: "ffst!"
    say(0.22, (m) => {
      m.noise(0, 0.2, { gain: 1, freq: 3300, to: 2100, q: 0.9, attack: 0.012, decay: 0.2 });
      m.voice(0, 0.17, { gain: 0.8, pitch: [[0, 330], [1, 240]], level: [[0, 1], [1, 0]], f1: [[0, 700], [1, 600]], f2: [[0, 1800], [1, 1500]], breath: 0.55, rough: [44, 0.5] });
    }),
    say(0.27, (m) => m.voice(0, 0.25, { pitch: [[0, 560], [0.2, 720], [1, 470]], level: [[0, 0], [0.05, 1], [1, 0]], f1: [[0, 900], [1, 780]], f2: [[0, 1750], [1, 1500]], breath: 0.2, jitter: 0.03 })),
  ],
  out: [
    // The full, outraged "mrrr-OWWW-ow".
    say(0.95, (m) => {
      m.voice(0, 0.18, { gain: 0.7, pitch: [[0, 270], [1, 340]], level: [[0, 0], [0.3, 1], [1, 0.8]], f1: [[0, 380], [1, 480]], f2: [[0, 1300], [1, 1700]], rough: [29, 0.75] });
      m.voice(0.16, 0.77, { pitch: [[0, 380], [0.22, 680], [0.6, 560], [1, 250]], level: [[0, 0.5], [0.15, 1], [0.7, 0.8], [1, 0]], f1: [[0, 480], [0.3, 1050], [0.75, 760], [1, 400]], f2: [[0, 2100], [0.35, 1650], [1, 900]], vibrato: [7, 0.03], breath: 0.13, focus: 5 });
    }),
    // A disgusted grumble that ends in a huff.
    say(0.85, (m) => {
      m.voice(0, 0.56, { pitch: [[0, 360], [0.4, 300], [1, 190]], level: [[0, 0], [0.1, 1], [0.8, 0.8], [1, 0]], f1: [[0, 640], [0.5, 820], [1, 450]], f2: [[0, 1500], [1, 1000]], rough: [26, 0.6], breath: 0.16 });
      m.noise(0.58, 0.24, { gain: 0.5, freq: 2300, to: 1200, q: 0.8, attack: 0.02, decay: 0.24 });
    }),
  ],
};

// A snow giant: chest first, mouth second.
const bigBonk = {
  hit: [
    // "Oof."
    say(0.32, (m) => {
      m.voice(0, 0.2, { pitch: [[0, 152], [1, 88]], level: [[0, 0], [0.08, 1], [0.7, 0.8], [1, 0]], f1: [[0, 560], [1, 360]], f2: [[0, 980], [1, 720]], f3: [[0, 2300]], chest: 0.6, breath: 0.2 });
      m.noise(0.15, 0.15, { gain: 0.3, freq: 1700, q: 0.6, attack: 0.03, decay: 0.15 });
    }),
    // "Hrmph!"
    say(0.33, (m) => m.voice(0, 0.31, { pitch: [[0, 96], [0.3, 124], [1, 78]], level: [[0, 0], [0.12, 1], [0.6, 0.9], [1, 0]], f1: [[0, 420], [0.4, 520], [1, 280]], f2: [[0, 1000], [1, 780]], f3: [[0, 2200]], rough: [23, 0.6], chest: 0.7, breath: 0.25 })),
    // "Grrah!"
    say(0.35, (m) => m.voice(0, 0.33, { pitch: [[0, 82], [0.5, 118], [1, 92]], level: [[0, 0.2], [0.35, 1], [1, 0]], f1: [[0, 380], [0.5, 720], [1, 560]], f2: [[0, 900], [0.5, 1180], [1, 980]], f3: [[0, 2400]], rough: [27, 0.85], jitter: 0.05, chest: 0.6, breath: 0.22 })),
    // "Hoo?"
    say(0.26, (m) => m.voice(0, 0.24, { pitch: [[0, 118], [1, 176]], level: [[0, 0], [0.15, 1], [0.7, 0.9], [1, 0]], f1: [[0, 340]], f2: [[0, 760]], f3: [[0, 2100]], chest: 0.7, breath: 0.24 })),
  ],
  out: [
    // "Awwww-hooo..." and he sits down.
    say(1.1, (m) => {
      m.voice(0, 0.82, { pitch: [[0, 128], [0.25, 168], [0.6, 120], [1, 66]], level: [[0, 0], [0.1, 1], [0.7, 0.8], [1, 0]], f1: [[0, 620], [0.45, 700], [1, 330]], f2: [[0, 1050], [1, 640]], f3: [[0, 2300]], chest: 0.6, vibrato: [5, 0.03], breath: 0.2 });
      m.tone(0.8, 0.28, { gain: 1.6, freq: 92, to: 42, decay: 0.26, attack: 0.004 });
      m.noise(0.8, 0.25, { gain: 0.6, type: 'low', freq: 700, to: 250, decay: 0.22 });
    }, 0.45),
    // A long rolling grumble.
    say(1, (m) => m.voice(0, 0.98, { pitch: [[0, 88], [0.2, 126], [0.5, 96], [0.7, 108], [1, 62]], level: [[0, 0], [0.12, 1], [0.45, 0.6], [0.6, 0.95], [1, 0]], f1: [[0, 400], [0.25, 700], [0.5, 420], [0.7, 560], [1, 300]], f2: [[0, 900], [0.3, 1150], [1, 700]], f3: [[0, 2300]], rough: [22, 0.75], jitter: 0.04, chest: 0.7, breath: 0.22 }), 0.4),
  ],
};

// A small child full of beans: quick, round vowels.
const pip = {
  hit: [
    // "Ow-wa!"
    say(0.29, (m) => m.voice(0, 0.27, { pitch: [[0, 390], [0.25, 470], [0.5, 350], [0.7, 430], [1, 340]], level: [[0, 0], [0.08, 1], [0.48, 0.35], [0.65, 0.9], [1, 0]], f1: [[0, 980], [0.45, 480], [0.7, 940], [1, 820]], f2: [[0, 1650], [0.45, 950], [0.7, 1600]], f3: [[0, 3300]], breath: 0.16 })),
    // "Oop!"
    say(0.18, (m) => {
      m.voice(0, 0.13, { pitch: [[0, 310], [1, 480]], level: [[0, 0], [0.15, 1], [0.85, 1], [1, 0]], f1: [[0, 460]], f2: [[0, 950]], f3: [[0, 3000]], breath: 0.14 });
      m.noise(0.13, 0.03, { gain: 0.45, freq: 1300, q: 0.7, decay: 0.025 });
    }),
    // "Hey!"
    say(0.27, (m) => {
      m.noise(0, 0.05, { gain: 0.35, freq: 1900, q: 0.6, attack: 0.015, decay: 0.05 });
      m.voice(0.03, 0.22, { pitch: [[0, 420], [0.3, 510], [1, 400]], level: [[0, 0], [0.12, 1], [0.7, 0.8], [1, 0]], f1: [[0, 760], [1, 440]], f2: [[0, 2150], [1, 2650]], f3: [[0, 3400]], breath: 0.17 });
    }),
    // "Whoa!"
    say(0.33, (m) => m.voice(0, 0.31, { pitch: [[0, 300], [0.45, 450], [1, 330]], level: [[0, 0], [0.2, 0.8], [0.5, 1], [1, 0]], f1: [[0, 400], [0.5, 800], [1, 900]], f2: [[0, 750], [0.5, 1150], [1, 1500]], f3: [[0, 3100]], breath: 0.15 })),
  ],
  out: [
    // "Whoaaa-oa-oa!", all the way down.
    say(0.95, (m) => m.voice(0, 0.93, { pitch: [[0, 360], [0.18, 560], [1, 215]], level: [[0, 0], [0.08, 1], [0.75, 0.8], [1, 0]], f1: [[0, 420], [0.25, 940], [1, 520]], f2: [[0, 800], [0.3, 1500], [1, 900]], f3: [[0, 3100]], vibrato: [8, 0.075], breath: 0.14 })),
    // "Aw, maaan."
    say(0.88, (m) => {
      m.voice(0, 0.26, { pitch: [[0, 400], [1, 350]], level: [[0, 0], [0.12, 1], [0.8, 0.8], [1, 0]], f1: [[0, 820], [1, 640]], f2: [[0, 1250], [1, 1050]], f3: [[0, 3000]], breath: 0.15 });
      m.voice(0.3, 0.55, { pitch: [[0, 330], [0.25, 410], [1, 235]], level: [[0, 0.3], [0.14, 0.4], [0.25, 1], [0.7, 0.8], [1, 0]], f1: [[0, 320], [0.14, 330], [0.3, 1000], [0.8, 780], [1, 330]], f2: [[0, 1200], [0.3, 1900], [1, 1600]], f3: [[0, 3100]], breath: 0.15 });
    }),
  ],
};

// A goldfish in a diving helmet: everything arrives through water.
const glub = {
  hit: [
    say(0.32, (m) => {
      m.voice(0, 0.2, { pitch: [[0, 210], [1, 130]], level: [[0, 0], [0.1, 1], [1, 0]], f1: [[0, 340], [1, 520]], f2: [[0, 760], [1, 980]], breath: 0.06, chest: 0.4 });
      m.bubbles(0.07, 0.2, 5, 0.75, 210, 520);
      m.dull(1500);
    }, 0.45),
    // A gulp.
    say(0.26, (m) => {
      m.tone(0, 0.09, { gain: 1.2, freq: 330, to: 125, glide: 0.06, decay: 0.1, attack: 0.004 });
      m.tone(0.085, 0.14, { gain: 1.2, freq: 135, to: 430, glide: 0.12, decay: 0.16, attack: 0.006 });
      m.noise(0.08, 0.05, { gain: 0.4, freq: 800, q: 0.9, decay: 0.045 });
      m.dull(1900);
    }, 0.45),
    say(0.34, (m) => {
      m.bubbles(0, 0.28, 9, 0.9, 260, 760);
      m.voice(0, 0.26, { gain: 0.6, pitch: [[0, 160], [1, 215]], level: [[0, 0], [0.2, 1], [1, 0]], f1: [[0, 420]], f2: [[0, 900]], rough: [19, 0.9], chest: 0.4 });
      m.dull(1700);
    }, 0.45),
  ],
  out: [
    // "Blub-lub-lub-lub..." going under.
    say(1.05, (m) => {
      m.voice(0, 0.75, { gain: 0.9, pitch: [[0, 235], [0.2, 260], [1, 98]], level: [[0, 0], [0.08, 1], [0.8, 0.7], [1, 0]], f1: [[0, 560], [1, 300]], f2: [[0, 1000], [1, 620]], rough: [9, 0.85], chest: 0.4, breath: 0.05 });
      m.bubbles(0.15, 0.82, 20, 0.7, 150, 620);
      m.dull(1500);
    }, 0.6),
    // One enormous bubble, and the little ones after it.
    say(0.95, (m) => {
      m.tone(0, 0.42, { gain: 1.4, freq: 98, to: 300, glide: 0.42, attack: 0.03, decay: 0.55, vibrato: [13, 0.12] });
      m.noise(0.36, 0.1, { gain: 0.5, freq: 760, q: 0.8, decay: 0.08 });
      m.bubbles(0.4, 0.5, 15, 0.6, 240, 820);
      m.dull(1900);
    }, 0.6),
  ],
};

/** One robot syllable: a hard-edged tone with some metal in it. */
const chirp = (m: Mix, t: number, length: number, freq: number, to = freq, o: Partial<ToneLayer> = {}) =>
  m.tone(t, length, { gain: 0.9, freq, to, glide: length, wave: 'square', attack: 0.004, fm: [2, 0.7], shape: [[0, 1], [0.8, 0.85], [1, 0]], ...o });

// A cheerful robot: beeps, boops, and a crackle when something shorts.
const zappy = {
  hit: [
    say(0.27, (m) => {
      chirp(m, 0, 0.09, 740);
      chirp(m, 0.115, 0.14, 415);
      m.dull(3800);
    }),
    say(0.28, (m) => {
      m.tone(0, 0.13, { gain: 0.9, freq: 118, wave: 'saw', fm: [3.01, 4], shape: [[0, 1], [1, 0.3]] });
      m.noise(0, 0.12, { gain: 0.8, type: 'high', freq: 2200, flutter: [62, 1], decay: 0.13 });
      chirp(m, 0.15, 0.11, 560, 830);
      m.dull(4600);
    }),
    say(0.31, (m) => {
      chirp(m, 0, 0.065, 523);
      chirp(m, 0.085, 0.065, 784);
      chirp(m, 0.17, 0.12, 392, 330);
      m.dull(3600);
    }),
    say(0.22, (m) => {
      chirp(m, 0, 0.2, 620, 240, { vibrato: [24, 0.1] });
      m.dull(3600);
    }),
  ],
  out: [
    // Everything switches off, one part after another.
    say(1.05, (m) => {
      [660, 587, 494, 392].forEach((f, k) => chirp(m, k * 0.105, 0.085, f));
      m.tone(0.42, 0.58, { gain: 1, freq: 330, to: 52, glide: 0.55, wave: 'saw', fm: [2, 1.2], shape: [[0, 1], [0.7, 0.8], [1, 0]] });
      m.noise(0.42, 0.55, { gain: 0.25, freq: 1600, to: 320, q: 1.1, decay: 0.6 });
      m.clack(0.98, 0.5, 0.8);
      m.dull(3400);
    }, 0.35),
    // A short circuit: crackle, a confused question, a sad boop.
    say(0.95, (m) => {
      m.noise(0, 0.3, { gain: 0.8, type: 'high', freq: 1800, flutter: [43, 1], shape: [[0, 1], [1, 0.2]] });
      m.tone(0, 0.3, { gain: 0.8, freq: 104, wave: 'saw', fm: [3.02, 5], shape: [[0, 1], [1, 0.3]] });
      chirp(m, 0.34, 0.16, 392, 700);
      chirp(m, 0.56, 0.36, 294, 165);
      m.dull(3600);
    }, 0.35),
  ],
};

// A royal blob of slime: rubber, suction and wobble.
const bloop = {
  hit: [
    // "Blorp."
    say(0.3, (m) => {
      m.tone(0, 0.27, { gain: 1.3, freq: 230, pitch: [[0, 1], [0.3, 0.5], [1, 1.35]], fm: [0.5, 1.5], attack: 0.004, shape: [[0, 1], [0.7, 0.8], [1, 0]] });
      m.noise(0, 0.1, { gain: 0.55, freq: 500, to: 1100, q: 2, decay: 0.1 });
    }),
    // "Bwub-ub!"
    say(0.33, (m) => {
      m.tone(0, 0.31, { gain: 1.2, freq: 165, wave: 'tri', vibrato: [15, 0.3], fm: [1, 1.4], shape: [[0, 0.3], [0.1, 1], [1, 0]] });
      m.bubbles(0.05, 0.2, 3, 0.4, 170, 330);
    }),
    // A wet pop of suction.
    say(0.2, (m) => {
      m.noise(0, 0.09, { gain: 0.7, freq: 380, to: 1500, q: 2.4, attack: 0.01, decay: 0.1 });
      m.tone(0.02, 0.15, { gain: 1.3, freq: 140, to: 480, glide: 0.12, attack: 0.006, decay: 0.17 });
    }),
    // "Mwuh!"
    say(0.29, (m) => m.voice(0, 0.27, { pitch: [[0, 150], [0.4, 215], [1, 135]], level: [[0, 0.3], [0.25, 0.5], [0.4, 1], [1, 0]], f1: [[0, 260], [0.3, 300], [0.5, 640], [1, 480]], f2: [[0, 700], [0.5, 1100], [1, 900]], chest: 0.5, breath: 0.06 })),
  ],
  out: [
    // Melts: "blooooorrrp-p-p".
    say(1.05, (m) => {
      m.tone(0, 0.85, { gain: 1.3, freq: 300, to: 58, glide: 0.8, vibrato: [8.5, 0.16], fm: [0.5, 1.7], shape: [[0, 0.6], [0.08, 1], [0.8, 0.8], [1, 0]] });
      m.bubbles(0.5, 0.5, 8, 0.7, 90, 260);
      m.noise(0.05, 0.8, { gain: 0.25, freq: 420, q: 2, flutter: [12, 0.9] });
    }, 0.35),
    // A royal raspberry.
    say(0.9, (m) => {
      m.voice(0, 0.3, { pitch: [[0, 190], [0.5, 270], [1, 220]], level: [[0, 0], [0.2, 1], [1, 0.4]], f1: [[0, 380], [0.6, 660], [1, 420]], f2: [[0, 800], [1, 1100]], chest: 0.5, breath: 0.06 });
      m.noise(0.3, 0.52, { gain: 1.1, freq: 420, to: 230, q: 1, flutter: [31, 0.95], shape: [[0, 1], [0.8, 0.8], [1, 0]] });
      m.tone(0.3, 0.52, { gain: 0.8, freq: 112, to: 72, wave: 'saw', shape: [[0, 1], [0.8, 0.8], [1, 0]] });
      m.dull(2600);
    }, 0.3),
  ],
};

/** A penguin's throat: narrow, brassy, and rattling. */
const squawk = (m: Mix, t: number, length: number, from: number, to: number, gain = 1) =>
  m.voice(t, length, { gain, pitch: [[0, from], [0.25, from * 1.18], [1, to]], level: [[0, 0], [0.08, 1], [0.75, 0.85], [1, 0]], f1: [[0, 780], [0.4, 1080], [1, 700]], f2: [[0, 1500], [0.4, 1850], [1, 1350]], f3: [[0, 2900]], rough: [58, 0.6], jitter: 0.05, focus: 8, breath: 0.2, chest: 0.05 });
const waddles = {
  hit: [
    say(0.2, (m) => squawk(m, 0, 0.18, 430, 330)),
    // "Wak-wak!"
    say(0.31, (m) => {
      squawk(m, 0, 0.12, 390, 340, 0.85);
      squawk(m, 0.15, 0.15, 470, 330);
    }),
    // A low, offended honk.
    say(0.3, (m) => m.voice(0, 0.28, { pitch: [[0, 235], [0.3, 262], [1, 205]], level: [[0, 0], [0.1, 1], [0.75, 0.9], [1, 0]], f1: [[0, 560], [1, 480]], f2: [[0, 1180]], f3: [[0, 2500]], rough: [37, 0.35], focus: 9, breath: 0.1, chest: 0.2 })),
    say(0.25, (m) => squawk(m, 0, 0.23, 300, 520)),
  ],
  out: [
    // "Waaaak-ak-ak-ak..." running down.
    say(1, (m) => {
      squawk(m, 0, 0.4, 460, 370);
      squawk(m, 0.44, 0.14, 360, 300, 0.9);
      squawk(m, 0.61, 0.13, 310, 260, 0.75);
      squawk(m, 0.78, 0.18, 260, 190, 0.6);
    }, 0.35),
    // A long, deflating trumpet, and a flop.
    say(1, (m) => {
      m.voice(0, 0.72, { pitch: [[0, 270], [0.15, 350], [1, 130]], level: [[0, 0], [0.08, 1], [0.8, 0.7], [1, 0]], f1: [[0, 620], [1, 380]], f2: [[0, 1350], [1, 900]], f3: [[0, 2600]], rough: [33, 0.55], focus: 8, vibrato: [6, 0.04], breath: 0.13 });
      m.noise(0.74, 0.2, { gain: 1, type: 'low', freq: 900, to: 300, decay: 0.17 });
      m.tone(0.74, 0.2, { gain: 1.1, freq: 135, to: 70, decay: 0.17 });
    }, 0.35),
  ],
};

// The paint-bots: older, rustier machinery than Zappy. Servos, relays, a two-tone honker.
const bot = {
  hit: [
    say(0.26, (m) => {
      m.clack(0, 0.7, 0.7, 1.5);
      chirp(m, 0.03, 0.09, 262);
      chirp(m, 0.135, 0.11, 196);
      m.dull(2300);
    }),
    // A servo caught out: "vwee-urp".
    say(0.29, (m) => {
      m.tone(0, 0.26, { gain: 1, freq: 190, wave: 'saw', pitch: [[0, 0.8], [0.45, 1.9], [1, 0.7]], fm: [1.5, 0.8], shape: [[0, 0.4], [0.2, 1], [1, 0]] });
      m.clack(0.2, 0.5, 0.8);
      m.dull(2500);
    }),
    say(0.24, (m) => {
      m.hit(0, 0.9, [[212, 0.2, 1], [468, 0.16, 0.8], [871, 0.1, 0.5]]);
      m.tone(0.05, 0.16, { gain: 0.7, freq: 146, wave: 'square', shape: [[0, 1], [1, 0]], vibrato: [34, 0.12] });
      m.dull(2600);
    }),
    say(0.3, (m) => {
      chirp(m, 0, 0.07, 330);
      chirp(m, 0.09, 0.07, 247);
      chirp(m, 0.18, 0.1, 311, 370);
      m.dull(2200);
    }),
  ],
  out: [
    // Powers down, and something falls off.
    say(1.05, (m) => {
      m.tone(0, 0.75, { gain: 1, freq: 300, to: 44, glide: 0.75, wave: 'saw', fm: [1.5, 0.9], shape: [[0, 0.7], [0.1, 1], [0.85, 0.7], [1, 0]] });
      m.noise(0, 0.7, { gain: 0.3, freq: 1100, to: 260, q: 1, flutter: [19, 0.6] });
      m.clack(0.76, 0.9, 0.65, 1.8);
      m.clack(0.88, 0.45, 0.85, 1);
      m.dull(2500);
    }, 0.35),
    // "Bup. Bup. Bwoooh."
    say(0.92, (m) => {
      chirp(m, 0, 0.1, 247);
      chirp(m, 0.15, 0.1, 208);
      m.tone(0.31, 0.56, { gain: 1, freq: 175, to: 74, glide: 0.5, wave: 'square', fm: [2, 0.8], vibrato: [6, 0.05], shape: [[0, 1], [0.75, 0.8], [1, 0]] });
      m.dull(2200);
    }, 0.35),
  ],
};

const TAKES: Record<Speaker, { hit: Take[]; out: Take[] }> = { whiskers, bigBonk, pip, glub, zappy, bloop, waddles, bot };

export type VoiceSound = `voice.${Speaker}.${'hit' | 'out'}`;

export const VOICE_SOUNDS = Object.fromEntries(
  SPEAKERS.flatMap((who): [VoiceSound, SoundDef][] => {
    const t = TAKES[who];
    return [
      [`voice.${who}.hit`, { takes: t.hit.length, gain: 0.58, priority: PRIORITY.voice, near: 3, far: 36, vary: 0.05, make: (r, k) => t.hit[k % t.hit.length](r) }],
      [`voice.${who}.out`, { takes: t.out.length, gain: 0.74, priority: PRIORITY.big, near: 4, far: 50, vary: 0.04, make: (r, k) => t.out[k % t.out.length](r) }],
    ];
  }),
) as Record<VoiceSound, SoundDef>;
