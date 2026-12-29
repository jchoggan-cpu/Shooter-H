import { Mix, type Rand } from './dsp';
import { PRIORITY, type SoundDef } from './soundDef';

/**
 * Blasters (pure sample recipes). The starter is a paintball marker as you hear one on a field: the valve's sharp
 * pop of gas, a chest-high thump, the bolt slamming back and home, and the last of the air hissing out. Every pickup
 * blaster has its own size and machinery; none is a cartoon "pew", and none is a bang: it is all air, springs and paint.
 */

/** The marker's valve: gas let go in under a millisecond. `size` 1 is the starter; bigger is lower and longer. */
function pop(m: Mix, t: number, size: number, bright = 1): void {
  // The crack: a wall of noise, then the barrel's own short ring (a tube about 25 cm long).
  m.noise(t, 0.03 * size, { gain: 3 * bright, type: 'high', freq: 1500 / size, decay: 0.026 * size, attack: 0.0003 });
  m.noise(t, 0.09 * size, { gain: 3.6, freq: 1700 / size, to: 560 / size, q: 0.55, decay: 0.075 * size, attack: 0.0004 });
  m.hit(t, 0.5, [
    [345 / size, 0.055 * size, 1],
    [690 / size, 0.04 * size, 0.6],
    [1035 / size, 0.03 * size, 0.4],
  ]);
  // The body: the thump you feel.
  m.tone(t, 0.17 * size, { gain: 1.5, freq: 240 / size, to: 92 / size, glide: 0.045 * size, decay: 0.15 * size, attack: 0.0008 });
}

const starter = (own: boolean) => (r: Rand) => {
  const m = new Mix(own ? 0.27 : 0.21, r);
  const v = 0.95 + r() * 0.1;
  pop(m, 0, 1 / v, own ? 1 : 0.8);
  m.drive(2.1);
  if (own) {
    // The bolt cycles: back against its buffer, then home, with the next ball dropping in.
    m.clack(0.031 + r() * 0.003, 0.55, 1.05 * v, 0.8);
    m.clack(0.066 + r() * 0.005, 0.42, 1.32 * v, 0.6);
    m.hit(0.102 + r() * 0.012, 0.08, [[1850, 0.02, 1], [2900, 0.014, 0.6]], v);
  }
  // Leftover gas.
  m.noise(0.012, own ? 0.24 : 0.17, { gain: own ? 0.33 : 0.22, type: 'high', freq: 2400, to: 4400, decay: own ? 0.3 : 0.2, attack: 0.006 });
  return m.room(own ? 0.45 : 0.7, own ? 0.9 : 1.4).finish(0.92, 0.03);
};

/** Bloop Pump: a wide-mouthed air cannon, then the pump racked back and forward. */
const pump = (own: boolean) => (r: Rand) => {
  const m = new Mix(own ? 0.5 : 0.42, r);
  const v = 0.94 + r() * 0.1;
  pop(m, 0, 1.75 / v, 0.7);
  m.tone(0, 0.3, { gain: 1.2, freq: 128 * v, to: 46, glide: 0.09, decay: 0.27 });
  // A mouthful of paint leaving at once.
  m.noise(0.004, 0.16, { gain: 2.6, freq: 1100, to: 330, q: 0.8, decay: 0.15, attack: 0.004 });
  m.drive(2.4);
  m.drops(0.03, 0.14, 9, 0.22, 260, 900);
  if (own) {
    m.noise(0.2, 0.07, { gain: 0.17, freq: 900, to: 2100, q: 1.2, shape: [[0, 0.2], [0.6, 1], [1, 0.4]] });
    m.clack(0.262, 0.42, 0.72 * v, 1.3);
    m.noise(0.315, 0.07, { gain: 0.17, freq: 2100, to: 950, q: 1.2, shape: [[0, 0.3], [0.6, 1], [1, 0.4]] });
    m.clack(0.378, 0.5, 0.88 * v, 1.3);
  }
  return m.room(0.55, 1.4).finish(0.94, 0.04);
};

/** Buzz Blaster: a tight mechanical punch, ten a second, over a growling motor. */
const buzz = (r: Rand) => {
  const m = new Mix(0.13, r);
  const v = 0.92 + r() * 0.16;
  m.noise(0, 0.02, { gain: 2.2, type: 'high', freq: 1900, decay: 0.017, attack: 0.0003 });
  m.noise(0, 0.06, { gain: 3, freq: 1250 * v, to: 480, q: 0.7, decay: 0.05 });
  m.tone(0, 0.11, { gain: 1.25, freq: 215 * v, to: 104, glide: 0.03, decay: 0.09 });
  m.drive(2.3);
  m.clack(0.022, 0.42, 1.25 * v, 0.7);
  m.tone(0, 0.13, { gain: 0.16, freq: 118, wave: 'saw', shape: [[0, 0.6], [0.7, 1], [1, 0]] });
  return m.room(0.35, 0.8).finish(0.9, 0.02);
};

/** The barrels turning (kept going while the trigger is held; its speed follows the spin). */
const spinLoop = (r: Rand) => {
  const m = new Mix(0.72, r);
  m.tone(0, 0.72, { gain: 0.5, freq: 96, wave: 'saw', vibrato: [6, 0.006] });
  m.tone(0, 0.72, { gain: 0.3, freq: 192.6, wave: 'square' });
  m.noise(0, 0.72, { gain: 0.5, freq: 760, q: 1.4, flutter: [24, 0.8] });
  for (let k = 0; k < 17; k++) m.clack(k * 0.0417, 0.16 + r() * 0.05, 1.5, 0.4);
  return m.dull(3600).loop(0.12, 0.8);
};

/** Hose Sprayer: pressurised water, thick and a bit lumpy. */
const hoseLoop = (r: Rand) => {
  const m = new Mix(1.5, r);
  const lumps: [number, number][] = [];
  for (let k = 0; k <= 60; k++) lumps.push([k / 60, 0.62 + r() * 0.38]);
  m.noise(0, 1.5, { gain: 0.9, freq: 720, q: 0.5, shape: lumps });
  m.noise(0, 1.5, { gain: 0.42, freq: 2500, q: 0.6, shape: lumps.map(([t, v]) => [1 - t, v] as [number, number]).reverse() });
  m.noise(0, 1.5, { gain: 1.3, type: 'low', freq: 150, q: 0.8, flutter: [17, 0.5] });
  m.bubbles(0, 1.4, 34, 0.16, 210, 700);
  return m.drive(1.3).loop(0.2, 0.85);
};
const hoseStart = (r: Rand) => {
  const m = new Mix(0.26, r);
  m.clack(0, 0.35, 0.9);
  m.noise(0.008, 0.25, { gain: 1, freq: 480, to: 1500, sweep: 0.09, q: 0.6, decay: 0.26, attack: 0.02 });
  m.tone(0.008, 0.2, { gain: 0.8, freq: 150, to: 82, glide: 0.08, decay: 0.19 });
  return m.drive(1.6).finish(0.85, 0.05);
};

/** Long Drip: a long-barrelled air cannon; a full charge shakes the ground, a tap only coughs. */
const drip = (full: boolean) => (r: Rand) => {
  const m = new Mix(full ? 0.72 : 0.34, r);
  const v = 0.95 + r() * 0.1;
  pop(m, 0, (full ? 1.5 : 1.15) / v, full ? 1.35 : 0.7);
  if (full) {
    m.noise(0, 0.012, { gain: 2, type: 'high', freq: 2300, decay: 0.01, attack: 0.0002 });
    m.noise(0, 0.3, { gain: 2.6, freq: 1500, to: 300, q: 0.55, decay: 0.24 });
    m.tone(0, 0.42, { gain: 1.8, freq: 120 * v, to: 43, glide: 0.1, decay: 0.38 });
  }
  m.drive(full ? 2.8 : 2);
  // The slug of paint tearing away down the field.
  m.noise(0.02, full ? 0.6 : 0.24, { gain: full ? 0.55 : 0.35, freq: 2600, to: 620, q: 0.8, decay: full ? 0.6 : 0.24, attack: 0.02 });
  m.clack(full ? 0.13 : 0.08, 0.3, 0.8 * v, 1.1);
  return m.room(full ? 0.8 : 0.5, full ? 2 : 1.2).finish(0.95, 0.06);
};
/** Pressure building in the Long Drip's tank (its speed follows the charge). */
const chargeLoop = (r: Rand) => {
  const m = new Mix(0.95, r);
  m.tone(0, 0.95, { gain: 0.5, freq: 92, wave: 'tri', vibrato: [5, 0.01] });
  m.tone(0, 0.95, { gain: 0.4, freq: 138.4, wave: 'saw' });
  m.noise(0, 0.95, { gain: 1.3, freq: 1150, q: 1.8, flutter: [11, 0.45] });
  return m.dull(2600).loop(0.15, 0.8);
};

/** Lucky Glob: a fat wet lump leaves with the shot, and something in it glints. */
const lucky = (r: Rand) => {
  const m = new Mix(0.42, r);
  m.tone(0, 0.2, { gain: 1, freq: 190, to: 330, glide: 0.09, decay: 0.17, attack: 0.004 });
  m.noise(0, 0.1, { gain: 0.6, freq: 520, to: 1300, q: 1.4, decay: 0.09, attack: 0.003 });
  m.hit(0.035, 0.3, [[988, 0.34, 1], [1480, 0.26, 0.7], [2637, 0.2, 0.35], [3560, 0.12, 0.2]]);
  return m.room(0.4, 1).finish(0.8, 0.06);
};

/** The trigger pulled on an empty tank: a dead clack and a wheeze. */
const dry = (r: Rand) => {
  const m = new Mix(0.16, r);
  m.clack(0, 0.9, 0.85, 1.2);
  m.noise(0.01, 0.14, { gain: 0.16, freq: 1900, to: 900, q: 0.8, decay: 0.13 });
  return m.finish(0.75, 0.02);
};
/** The starter coughing while it refills. */
const sputter = (r: Rand) => {
  const m = new Mix(0.17, r);
  m.noise(0, 0.15, { gain: 1, freq: 520 + r() * 160, to: 240, q: 1.1, decay: 0.12, flutter: [38, 0.85] });
  m.tone(0, 0.12, { gain: 0.8, freq: 132, to: 88, decay: 0.1, wave: 'tri' });
  m.drops(0.02, 0.1, 4, 0.2);
  return m.drive(1.6).finish(0.75, 0.02);
};

/** Paintballs rolling about in a hopper. */
function rattle(m: Mix, t: number, length: number, count: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const u = (k + m.rand() * 0.9) / count;
    m.hit(t + u * length, gain * (0.4 + m.rand() * 0.6), [
      [620 + m.rand() * 260, 0.022, 1],
      [1380 + m.rand() * 500, 0.016, 0.6],
      [2500 + m.rand() * 900, 0.01, 0.3],
    ]);
  }
}
/** A bolt or slide drawn along its rail. */
const slide = (m: Mix, t: number, length: number, gain: number, from: number, to: number) =>
  m.noise(t, length, { gain, freq: from, to, q: 1.3, shape: [[0, 0.2], [0.25, 1], [0.85, 0.8], [1, 0.1]], flutter: [95, 0.35] });

/** The Paint Popper comes up: a shake of the hopper, the bolt pulled back, and let go home. */
const switchStarter = (r: Rand) => {
  const m = new Mix(0.5, r);
  rattle(m, 0, 0.17, 9, 0.3);
  slide(m, 0.13, 0.09, 0.3, 850, 1900);
  m.clack(0.215, 0.62, 0.86, 1.1);
  slide(m, 0.285, 0.035, 0.24, 2000, 1000);
  m.clack(0.318, 1, 0.98, 1.5);
  rattle(m, 0.335, 0.08, 3, 0.16);
  return m.drive(1.5).room(0.35, 0.8).finish(0.88, 0.04);
};
/** Bloop Pump: shuck-shuck, big and hollow. */
const switchPump = (r: Rand) => {
  const m = new Mix(0.5, r);
  slide(m, 0, 0.09, 0.5, 620, 1500);
  m.clack(0.092, 0.85, 0.66, 1.6);
  slide(m, 0.19, 0.08, 0.5, 1600, 640);
  m.clack(0.27, 1.05, 0.78, 1.9);
  m.tone(0.27, 0.16, { gain: 0.6, freq: 128, to: 96, decay: 0.14 });
  return m.drive(1.7).room(0.45, 1.2).finish(0.92, 0.05);
};
/** Buzz Blaster: the barrels ratchet round and lock. */
const switchBuzz = (r: Rand) => {
  const m = new Mix(0.56, r);
  let t = 0;
  for (let k = 0; k < 8; k++) {
    m.clack(t, 0.3 + k * 0.04, 1.35 - k * 0.03, 0.6);
    t += 0.026 + k * 0.006;
  }
  m.tone(0, 0.36, { gain: 0.25, freq: 70, to: 165, glide: 0.25, wave: 'saw', shape: [[0, 0], [0.3, 1], [1, 0]] });
  m.clack(t + 0.03, 1, 0.75, 1.6);
  return m.drive(1.5).room(0.35, 0.9).finish(0.9, 0.05);
};
/** Hose Sprayer: the valve wheel turned and the line filling up. */
const switchHose = (r: Rand) => {
  const m = new Mix(0.58, r);
  m.clack(0, 0.6, 0.9);
  m.tone(0.04, 0.15, { gain: 0.16, freq: 520, wave: 'saw', pitch: [[0, 0.9], [0.4, 1.25], [1, 1.05]], shape: [[0, 0], [0.3, 1], [1, 0]] });
  m.noise(0.14, 0.32, { gain: 0.7, freq: 300, to: 1300, q: 0.9, shape: [[0, 0], [0.75, 1], [1, 0]] });
  m.bubbles(0.16, 0.26, 7, 0.4, 150, 420);
  m.clack(0.45, 0.85, 0.7, 1.4);
  return m.drive(1.4).finish(0.85, 0.05);
};
/** Long Drip: a long bolt, slow and heavy, locked down at the end. */
const switchDrip = (r: Rand) => {
  const m = new Mix(0.72, r);
  m.clack(0, 0.55, 1.1, 0.7);
  slide(m, 0.05, 0.16, 0.42, 520, 1500);
  m.clack(0.215, 0.75, 0.68, 1.6);
  slide(m, 0.32, 0.14, 0.42, 1500, 560);
  m.clack(0.465, 1, 0.6, 1.9);
  m.clack(0.54, 0.55, 1.25, 0.8);
  m.noise(0.47, 0.2, { gain: 0.14, type: 'high', freq: 2600, decay: 0.18 });
  return m.drive(1.6).room(0.5, 1.4).finish(0.9, 0.05);
};

/** Refill: the lid flips, a pod of paintballs pours in... */
const reloadStart = (r: Rand) => {
  const m = new Mix(1, r);
  m.clack(0, 0.7, 1.15, 0.8);
  m.noise(0.05, 0.16, { gain: 0.2, freq: 1300, to: 2300, q: 1, decay: 0.16 });
  rattle(m, 0.16, 0.66, 44, 0.55);
  m.noise(0.16, 0.68, { gain: 0.2, freq: 760, q: 0.8, shape: [[0, 0], [0.15, 1], [0.8, 0.8], [1, 0]] });
  return m.drive(1.3).finish(0.8, 0.08);
};
/** ...the lid snaps shut and the bolt goes home: ready. */
const reloadDone = (r: Rand) => {
  const m = new Mix(0.34, r);
  m.clack(0, 0.75, 0.95, 1.2);
  slide(m, 0.07, 0.05, 0.26, 1100, 2000);
  m.clack(0.135, 1, 0.92, 1.6);
  m.noise(0.14, 0.12, { gain: 0.16, type: 'high', freq: 3000, decay: 0.11 });
  return m.drive(1.5).room(0.3, 0.8).finish(0.88, 0.04);
};

const shot = (takes: number, gain: number, far: number, make: SoundDef['make'], vary = 0.04): SoundDef => ({ takes, gain, priority: PRIORITY.shot, near: 3, far, vary, make });
const handling = (gain: number, make: SoundDef['make']): SoundDef => ({ takes: 2, gain, priority: PRIORITY.detail, near: 1.5, far: 16, vary: 0.03, make });

export const WEAPON_SOUNDS = {
  'shot.starter': shot(5, 0.62, 60, starter(true)),
  'shot.starter.far': shot(4, 0.7, 60, starter(false), 0.06),
  'shot.pump': shot(3, 0.82, 65, pump(true)),
  'shot.pump.far': shot(2, 0.85, 65, pump(false), 0.05),
  'shot.buzz': shot(6, 0.55, 55, buzz, 0.05),
  'shot.drip': shot(2, 0.6, 55, drip(false)),
  'shot.dripFull': shot(3, 0.95, 80, drip(true)),
  'shot.lucky': { ...shot(2, 0.34, 25, lucky), priority: PRIORITY.detail },
  'shot.hoseStart': shot(2, 0.42, 30, hoseStart),
  'loop.hose': { ...shot(1, 0.36, 32, hoseLoop, 0.02), loop: true },
  'loop.spin': { ...shot(1, 0.24, 18, spinLoop, 0), loop: true },
  'loop.charge': { ...shot(1, 0.26, 16, chargeLoop, 0), loop: true },
  'shot.dry': handling(0.34, dry),
  'shot.sputter': { ...handling(0.36, sputter), takes: 3 },
  'switch.splatShot': handling(0.5, switchStarter),
  'switch.bloopPump': handling(0.58, switchPump),
  'switch.rapidSplatter': handling(0.52, switchBuzz),
  'switch.hoseSprayer': handling(0.5, switchHose),
  'switch.longDrip': handling(0.55, switchDrip),
  'reload.start': handling(0.42, reloadStart),
  'reload.done': handling(0.5, reloadDone),
} satisfies Record<string, SoundDef>;
