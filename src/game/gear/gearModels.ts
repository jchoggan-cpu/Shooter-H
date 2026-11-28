import { Color, ConeGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Shapes } from '../characters/shapes';
import type { GearId } from './gearDefs';

/**
 * Original toy models for every gear item, built from simple shapes (no downloaded assets): chunky, rounded and
 * brightly coloured, with see-through paint tanks, gauges, spinning bits and dangling charms, so nothing looks like
 * a real blaster. Each is modelled in metres with its barrel along +z (as the characters hold it) and its grip at
 * the origin.
 *
 * A model comes in parts, so the first-person view can animate them: `body` (plain vertex-coloured plastic),
 * `glass` (see-through tanks), `paint` (shown in the holder's team paint, white here), `glow` (lit-up bits) and
 * named moving pieces (a gauge needle, a fan, a charm, a pump, spinning barrels, a squeezy bulb) each with its pivot.
 * In the world (pickups, dropped gear, in a character's hands) all parts are merged into one geometry with the
 * paint colour baked in: one draw per item.
 */

type V3 = readonly [number, number, number];
const PI = Math.PI;

export type MovingName = 'needle' | 'fan' | 'charm' | 'pump' | 'barrels' | 'bulb' | 'slosh' | 'drop';
export type PartMaterial = 'body' | 'glass' | 'paint' | 'glow';

export interface MovingPart {
  name: MovingName;
  /** Where it turns or slides from, in the model's frame. */
  pivot: V3;
  material: PartMaterial;
  /** Built around the pivot (the pivot is its origin). */
  geometry: BufferGeometry;
}

export interface GearParts {
  body: BufferGeometry | null;
  glass: BufferGeometry | null;
  paint: BufferGeometry | null;
  glow: BufferGeometry | null;
  moving: MovingPart[];
  /** Where paint (or a throw) leaves, in the model's frame. */
  muzzle: V3;
  /** Rough length (m), for framing in the lineup. */
  length: number;
}

/** Shift from a model's own frame to how a character holds it: puts the Paint Popper's muzzle exactly where the
 *  Step 2 blaster's was (looks.ts BLASTER_MUZZLE), and every other toy's grip in the same hand spot. */
export const HELD_OFFSET: V3 = [0, 0.015, -0.03];

/** The colour of paint in a world model nobody owns yet (pickups, dropped gear). */
export const NEUTRAL_PAINT = '#b98cff';
/** What see-through tanks look like once merged into a world model. */
const GLASS_TINT = '#d8f3ff';

/** Collects the parts while a model is being built. */
class Builder {
  readonly body = new Shapes();
  readonly glass = new Shapes();
  readonly paint = new Shapes();
  readonly glow = new Shapes();
  readonly moving: { name: MovingName; pivot: V3; material: PartMaterial; shapes: Shapes }[] = [];
  muzzle: V3 = [0, 0, 0.3];
  length = 0.4;

  part(name: MovingName, pivot: V3, material: PartMaterial, build: (s: Shapes) => void) {
    const s = new Shapes();
    build(s);
    this.moving.push({ name, pivot, material, shapes: s });
  }

  /** A grip angled back like a toy's, with a round trigger in front of it. */
  grip(color: string, at: V3 = [0, -0.085, -0.03], trigger = '#ff7a1a') {
    this.body.box(0.068, 0.15, 0.078, 0.028, color, { at, rot: [-0.32, 0, 0] });
    this.body.torus(0.022, 0.008, trigger, { at: [at[0], at[1] + 0.045, at[2] + 0.06], rot: [0, PI / 2, 0] });
    this.body.capsule(0.009, 0.02, trigger, { at: [at[0], at[1] + 0.045, at[2] + 0.055], rot: [0.4, 0, 0] });
  }

  /** A flat round sticker (a smiley or a star dot) on the side at `at`, facing +x (side 1) or -x (side -1). */
  sticker(at: V3, side: number, color: string, face = true) {
    this.body.cylinder(0.026, 0.026, 0.006, color, { at, rot: [0, 0, PI / 2] }, 16);
    if (!face) return;
    const x = at[0] + side * 0.0035;
    this.body.sphere(0.0045, '#2b2d42', { at: [x, at[1] + 0.006, at[2] - 0.009] }, [6, 4]);
    this.body.sphere(0.0045, '#2b2d42', { at: [x, at[1] + 0.006, at[2] + 0.009] }, [6, 4]);
    this.body.torus(0.011, 0.0025, '#2b2d42', { at: [x, at[1] - 0.002, at[2]], rot: [PI, PI / 2, 0] }, PI, [4, 10]);
  }
}

// ---------------------------------------------------------------------------------------------
// The models
// ---------------------------------------------------------------------------------------------

/** Paint Popper: everyone's toy blaster. Teal body, sunny trim, a see-through hopper of sloshing paint, a pressure
 *  gauge whose needle follows the tank, a pinwheel on the back, a star charm and a pump that slides on refill. */
function splatShot(b: Builder) {
  const teal = '#25b5a8';
  const sun = '#ffcc33';
  b.body.box(0.12, 0.13, 0.3, 0.045, teal, { at: [0, 0.02, 0.05] });
  b.body.box(0.05, 0.022, 0.26, 0.01, sun, { at: [0, 0.088, 0.05] });
  b.body.box(0.126, 0.03, 0.06, 0.012, '#ff4fa0', { at: [0, -0.02, -0.07] });
  b.grip(sun);
  b.body.cylinder(0.029, 0.033, 0.16, sun, { at: [0, 0.02, 0.27], rot: [PI / 2, 0, 0] });
  b.body.torus(0.034, 0.008, '#ffffff', { at: [0, 0.02, 0.23] }, PI * 2, [6, 18]);
  b.body.torus(0.034, 0.008, '#ffffff', { at: [0, 0.02, 0.3] }, PI * 2, [6, 18]);
  b.body.cylinder(0.042, 0.042, 0.045, '#ff7a1a', { at: [0, 0.02, 0.365], rot: [PI / 2, 0, 0] });
  b.body.torus(0.03, 0.009, '#ffe14d', { at: [0, 0.02, 0.388] }, PI * 2, [6, 18]);
  // Hopper: neck, glass ball, a cap; paint sloshes inside (moving).
  b.body.cylinder(0.032, 0.036, 0.04, sun, { at: [0, 0.1, 0.02] });
  b.glass.sphere(0.078, '#ffffff', { at: [0, 0.165, 0.02] }, [22, 16]);
  b.body.torus(0.05, 0.01, sun, { at: [0, 0.122, 0.02], rot: [PI / 2, 0, 0] }, PI * 2, [6, 20]);
  b.body.sphere(0.022, '#ff4fa0', { at: [0, 0.245, 0.02] }, [10, 8]);
  b.part('slosh', [0, 0.165, 0.02], 'paint', (s) => s.sphere(0.07, '#ffffff', {}, [18, 12]));
  // Pressure gauge on the left side; its needle follows the paint left.
  b.body.cylinder(0.034, 0.034, 0.014, '#ffffff', { at: [-0.066, 0.035, 0.13], rot: [0, 0, PI / 2] }, 20);
  b.body.torus(0.035, 0.007, '#2b2d42', { at: [-0.073, 0.035, 0.13], rot: [0, PI / 2, 0] }, PI * 2, [6, 20]);
  b.body.cylinder(0.026, 0.026, 0.003, '#7ee08a', { at: [-0.0745, 0.044, 0.13], rot: [0, 0, PI / 2] }, 12);
  b.part('needle', [-0.076, 0.035, 0.13], 'body', (s) => {
    s.box(0.004, 0.028, 0.006, 0.0015, '#ff3355', { at: [0, 0.013, 0] });
    s.sphere(0.006, '#2b2d42', {}, [8, 6]);
  });
  // Pinwheel on a little stalk at the back.
  b.body.cylinder(0.006, 0.006, 0.06, '#ffffff', { at: [0, 0.115, -0.085] });
  b.part('fan', [0, 0.15, -0.085], 'body', (s) => {
    const cols = ['#ff4fa0', '#ffe14d', '#3fa9ff', '#7ee08a'];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * PI * 2;
      s.box(0.05, 0.004, 0.022, 0.004, cols[k], { at: [Math.cos(a) * 0.026, 0, Math.sin(a) * 0.026], rot: [0.35, -a, 0] });
    }
    s.sphere(0.01, '#ffffff', {}, [8, 6]);
  });
  // A star charm dangling from the back.
  b.body.torus(0.01, 0.003, '#ffffff', { at: [0.05, -0.03, -0.098], rot: [0, PI / 2, 0] }, PI * 2, [4, 10]);
  b.part('charm', [0.05, -0.04, -0.098], 'body', (s) => {
    s.cylinder(0.002, 0.002, 0.045, '#ffffff', { at: [0, -0.022, 0] }, 5);
    s.star(0.022, '#ffe14d', { at: [0, -0.055, 0], scale: [1, 1, 0.45] });
    s.sphere(0.006, '#ff4fa0', { at: [0, -0.055, 0.009] }, [6, 4]);
  });
  // The refill pump under the barrel.
  b.part('pump', [0, -0.035, 0.24], 'body', (s) => {
    s.box(0.075, 0.05, 0.1, 0.022, '#ff7a1a', {});
    for (const z of [-0.03, 0, 0.03]) s.box(0.079, 0.054, 0.008, 0.003, '#ffe14d', { at: [0, 0, z] });
  });
  b.sticker([0.062, 0.03, -0.0], 1, '#ffe14d');
  b.muzzle = [0, 0.02, 0.39];
  b.length = 0.5;
}

/** Bloop Pump: a purple toy blunderbuss with a big orange trumpet bell full of paint, a fat pump handle, a glass
 *  bulb on top and a rubber duck riding on the back. */
function bloopPump(b: Builder) {
  const purple = '#a05cff';
  b.body.box(0.13, 0.14, 0.28, 0.05, purple, { at: [0, 0.02, 0.02] });
  b.body.box(0.136, 0.035, 0.05, 0.014, '#ffe14d', { at: [0, 0.02, 0.12] });
  b.grip('#ffcc33', [0, -0.09, -0.06]);
  b.body.cylinder(0.042, 0.046, 0.2, '#ffcc33', { at: [0, 0.035, 0.25], rot: [PI / 2, 0, 0] });
  b.body.cylinder(0.11, 0.045, 0.13, '#ff8a1f', { at: [0, 0.035, 0.41], rot: [PI / 2, 0, 0] }, 24, true);
  b.body.cylinder(0.104, 0.04, 0.12, '#ffb35c', { at: [0, 0.035, 0.405], rot: [PI / 2, 0, 0] }, 24, true);
  b.body.torus(0.108, 0.016, '#ffe14d', { at: [0, 0.035, 0.475] }, PI * 2, [8, 28]);
  // Paint balls waiting in the bell.
  b.paint.sphere(0.024, '#ffffff', { at: [0, 0.035, 0.43] }, [10, 8]);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * PI * 2;
    b.paint.sphere(0.02, '#ffffff', { at: [Math.cos(a) * 0.05, 0.035 + Math.sin(a) * 0.05, 0.43] }, [8, 6]);
  }
  // Glass bulb tank on top.
  b.body.cylinder(0.03, 0.034, 0.03, '#ffcc33', { at: [0, 0.105, 0.0] });
  b.glass.sphere(0.07, '#ffffff', { at: [0, 0.16, 0.0] }, [20, 14]);
  b.paint.sphere(0.06, '#ffffff', { at: [0, 0.155, 0.0] }, [16, 12]);
  // Pump handle: chunky and striped, slides back each blast.
  b.part('pump', [0, -0.045, 0.25], 'body', (s) => {
    s.capsule(0.036, 0.11, '#ff4d6d', { rot: [PI / 2, 0, 0] });
    for (const z of [-0.04, 0, 0.04]) s.torus(0.037, 0.007, '#ffffff', { at: [0, 0, z] }, PI * 2, [6, 16]);
  });
  // The duck.
  b.part('charm', [0, 0.095, -0.1], 'body', (s) => {
    s.sphere(0.034, '#ffe14d', { at: [0, 0.03, 0], scale: [1, 0.8, 1.25] }, [12, 10]);
    s.sphere(0.024, '#ffe14d', { at: [0, 0.065, 0.025] }, [12, 10]);
    s.cone(0.011, 0.025, '#ff8a1f', { at: [0, 0.062, 0.055], rot: [PI / 2, 0, 0] }, 8);
    s.sphere(0.005, '#2b2d42', { at: [0.014, 0.072, 0.04] }, [6, 4]);
    s.sphere(0.005, '#2b2d42', { at: [-0.014, 0.072, 0.04] }, [6, 4]);
    s.sphere(0.014, '#ffd000', { at: [0, 0.04, -0.035], scale: [1.2, 0.6, 1] }, [8, 6]);
  });
  b.body.star(0.024, '#ffe14d', { at: [0.068, 0.03, -0.05], scale: [0.35, 1, 1] });
  b.body.star(0.018, '#3fa9ff', { at: [-0.068, 0.04, 0.05], scale: [0.35, 1, 1] });
  b.muzzle = [0, 0.035, 0.48];
  b.length = 0.6;
}

/** Buzz Blaster: an orange toy with six rainbow barrels that spin, a carry handle and a side drum of paint, plus a
 *  bumblebee charm. */
function rapidSplatter(b: Builder) {
  const orange = '#ff8a1f';
  b.body.box(0.15, 0.15, 0.26, 0.055, orange, { at: [0, 0.02, 0.0] });
  b.body.box(0.155, 0.03, 0.2, 0.012, '#ffe14d', { at: [0, -0.04, 0.0] });
  b.grip('#ffcc33', [0, -0.1, -0.07]);
  b.body.torus(0.06, 0.016, '#3fa9ff', { at: [0, 0.1, 0.0], rot: [0, PI / 2, 0] }, PI, [8, 16]);
  // Side drum of paint.
  b.glass.cylinder(0.075, 0.075, 0.08, '#ffffff', { at: [-0.115, 0.0, 0.02], rot: [0, 0, PI / 2] }, 22);
  b.paint.cylinder(0.064, 0.064, 0.07, '#ffffff', { at: [-0.115, 0.0, 0.02], rot: [0, 0, PI / 2] }, 18);
  b.body.cylinder(0.024, 0.024, 0.1, '#ffcc33', { at: [-0.115, 0.0, 0.02], rot: [0, 0, PI / 2] }, 10);
  b.body.cylinder(0.05, 0.05, 0.03, '#a05cff', { at: [0, 0.02, 0.14], rot: [PI / 2, 0, 0] }, 20);
  b.part('barrels', [0, 0.02, 0.15], 'body', (s) => {
    const cols = ['#ff4fa0', '#ffe14d', '#3fa9ff', '#7ee08a', '#ff8a1f', '#a05cff'];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * PI * 2;
      s.cylinder(0.017, 0.017, 0.24, cols[k], { at: [Math.cos(a) * 0.042, Math.sin(a) * 0.042, 0.12], rot: [PI / 2, 0, 0] }, 10);
      s.torus(0.017, 0.005, '#ffffff', { at: [Math.cos(a) * 0.042, Math.sin(a) * 0.042, 0.245] }, PI * 2, [4, 10]);
    }
    s.cylinder(0.068, 0.068, 0.018, '#ffffff', { at: [0, 0, 0.2], rot: [PI / 2, 0, 0] }, 20);
    s.cylinder(0.02, 0.02, 0.25, '#2b2d42', { at: [0, 0, 0.12], rot: [PI / 2, 0, 0] }, 8);
  });
  // A bumblebee charm on a string from the handle.
  b.part('charm', [0.04, 0.12, 0.0], 'body', (s) => {
    s.cylinder(0.002, 0.002, 0.04, '#ffffff', { at: [0, -0.02, 0] }, 5);
    s.sphere(0.02, '#ffe14d', { at: [0, -0.05, 0], scale: [1, 0.9, 1.3] }, [10, 8]);
    s.torus(0.018, 0.005, '#2b2d42', { at: [0, -0.05, 0.003] }, PI * 2, [4, 12]);
    s.sphere(0.012, '#ffffff', { at: [0.012, -0.034, 0], scale: [1, 0.4, 1.4] }, [8, 6]);
    s.sphere(0.012, '#ffffff', { at: [-0.012, -0.034, 0], scale: [1, 0.4, 1.4] }, [8, 6]);
  });
  b.sticker([0.077, 0.03, -0.03], 1, '#7ee08a');
  b.muzzle = [0, 0.02, 0.41];
  b.length = 0.55;
}

/** Hose Sprayer: a green garden-hose toy with a long glass paint tank on top, a coiled blue hose round the nozzle and
 *  a sunflower spray head; its gauge needle shows the tank. */
function hoseSprayer(b: Builder) {
  const green = '#2ec95c';
  b.body.box(0.1, 0.1, 0.22, 0.04, green, { at: [0, 0.0, 0.03] });
  b.grip('#ffcc33', [0, -0.08, -0.04]);
  b.glass.cylinder(0.072, 0.072, 0.27, '#ffffff', { at: [0, 0.115, -0.02], rot: [PI / 2, 0, 0] }, 22);
  b.part('slosh', [0, 0.115, -0.14], 'paint', (s) => s.cylinder(0.064, 0.064, 0.25, '#ffffff', { at: [0, 0, 0.125], rot: [PI / 2, 0, 0] }, 18));
  for (const z of [-0.155, 0.115]) b.body.cylinder(0.078, 0.078, 0.03, '#7ee08a', { at: [0, 0.115, z], rot: [PI / 2, 0, 0] }, 22);
  b.body.cylinder(0.02, 0.02, 0.05, '#ffcc33', { at: [0, 0.06, 0.05] });
  b.body.cylinder(0.022, 0.03, 0.2, '#ffcc33', { at: [0, 0.0, 0.24], rot: [PI / 2, 0, 0] });
  for (const z of [0.17, 0.205, 0.24, 0.275]) b.body.torus(0.036, 0.011, '#3fa9ff', { at: [0, 0.0, z] }, PI * 2, [6, 18]);
  // Sunflower spray head.
  b.body.cylinder(0.038, 0.038, 0.03, '#8a5a2b', { at: [0, 0.0, 0.35], rot: [PI / 2, 0, 0] }, 18);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * PI * 2;
    b.body.sphere(0.024, k % 2 ? '#ffe14d' : '#ffb000', { at: [Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0.35], scale: [1.3, 0.8, 0.45], rot: [0, 0, a] }, [10, 6]);
  }
  b.glow.sphere(0.012, '#7ee08a', { at: [0, 0.0, 0.367] }, [8, 6]);
  // Gauge on the tank's front cap.
  b.body.cylinder(0.03, 0.03, 0.012, '#ffffff', { at: [0.075, 0.115, 0.06], rot: [0, 0, PI / 2] }, 18);
  b.part('needle', [0.083, 0.115, 0.06], 'body', (s) => s.box(0.004, 0.024, 0.005, 0.0015, '#ff3355', { at: [0, 0.011, 0] }));
  // Side lever pump.
  b.part('pump', [-0.055, 0.0, -0.02], 'body', (s) => {
    s.box(0.016, 0.022, 0.13, 0.008, '#ff4d6d', { at: [0, 0, 0.05] });
    s.sphere(0.02, '#ff4d6d', { at: [0, 0, 0.12] }, [10, 8]);
  });
  b.muzzle = [0, 0.0, 0.37];
  b.length = 0.55;
}

/** Long Drip: a mint eyedropper blaster: a squeezy pink bulb at the back that swells while charging, a long glass
 *  tube that fills with paint, a little yellow spyglass and a glowing drop at the tip. */
function longDrip(b: Builder) {
  const mint = '#7ee0c3';
  b.part('bulb', [0, 0.035, -0.08], 'body', (s) => {
    s.sphere(0.068, '#ff5fa2', { at: [0, 0, -0.05], scale: [1, 1, 1.15] }, [20, 14]);
    s.sphere(0.02, '#ffffff', { at: [0.03, 0.035, -0.07] }, [8, 6]);
  });
  b.body.cylinder(0.05, 0.045, 0.05, '#ffffff', { at: [0, 0.035, -0.06], rot: [PI / 2, 0, 0] }, 20);
  b.body.box(0.095, 0.105, 0.18, 0.04, mint, { at: [0, 0.01, 0.04] });
  b.body.box(0.1, 0.025, 0.12, 0.01, '#ff5fa2', { at: [0, -0.035, 0.04] });
  b.grip('#ffcc33', [0, -0.09, -0.02]);
  b.glass.cylinder(0.03, 0.03, 0.36, '#ffffff', { at: [0, 0.035, 0.31], rot: [PI / 2, 0, 0] }, 18);
  b.part('slosh', [0, 0.035, 0.135], 'paint', (s) => s.cylinder(0.022, 0.022, 0.34, '#ffffff', { at: [0, 0, 0.17], rot: [PI / 2, 0, 0] }, 12));
  for (const z of [0.2, 0.3, 0.4]) b.body.torus(0.032, 0.006, '#ffffff', { at: [0, 0.035, z] }, PI * 2, [6, 16]);
  b.body.cone(0.03, 0.07, '#ff5fa2', { at: [0, 0.035, 0.525], rot: [PI / 2, 0, 0] }, 16);
  b.part('drop', [0, 0.035, 0.57], 'glow', (s) => {
    s.sphere(0.018, '#ffffff', { scale: [1, 1, 1.3] }, [12, 8]);
  });
  // Spyglass.
  b.body.cylinder(0.008, 0.008, 0.04, '#ffcc33', { at: [0, 0.075, 0.06] });
  b.body.cylinder(0.024, 0.028, 0.15, '#ffcc33', { at: [0, 0.105, 0.07], rot: [PI / 2, 0, 0] }, 16);
  b.glow.cylinder(0.019, 0.019, 0.004, '#9be7ff', { at: [0, 0.105, 0.147], rot: [PI / 2, 0, 0] }, 14);
  b.body.torus(0.026, 0.006, '#ff5fa2', { at: [0, 0.105, 0.0] }, PI * 2, [6, 16]);
  b.sticker([-0.05, 0.015, 0.06], -1, '#ffe14d');
  b.muzzle = [0, 0.035, 0.59];
  b.length = 0.7;
}

/** Water balloons: a bunch of three on strings (the pickup); in the hand, one wobbly balloon. */
function waterBalloons(b: Builder) {
  const cols = ['#3fa9ff', '#ff4fa0', '#ffe14d'];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * PI * 2 + 0.4;
    const x = Math.cos(a) * 0.07;
    const z = Math.sin(a) * 0.07;
    b.body.sphere(0.085, cols[k], { at: [x, 0.14 + k * 0.02, z], scale: [1, 1.15, 1] }, [18, 14]);
    b.body.cone(0.016, 0.025, cols[k], { at: [x * 0.8, 0.035 + k * 0.02, z * 0.8], rot: [PI, 0, 0] }, 8);
    b.body.sphere(0.022, '#ffffff', { at: [x + 0.03, 0.18 + k * 0.02, z + 0.04] }, [8, 6]);
    b.body.cylinder(0.002, 0.002, 0.06, '#ffffff', { at: [x * 0.4, 0.0 + k * 0.01, z * 0.4], rot: [z * 4, 0, -x * 4] }, 5);
  }
  b.body.sphere(0.014, '#ffffff', { at: [0, -0.03, 0] }, [8, 6]);
  b.muzzle = [0, 0.15, 0.1];
  b.length = 0.3;
}

/** One balloon held ready to throw (first person and in flight): round, shiny, with a knot. */
function balloonOne(b: Builder) {
  b.paint.sphere(0.09, '#ffffff', { at: [0, 0.0, 0], scale: [1, 1.12, 1] }, [20, 14]);
  b.paint.cone(0.018, 0.028, '#ffffff', { at: [0, -0.108, 0], rot: [PI, 0, 0] }, 8);
  b.body.sphere(0.022, '#ffffff', { at: [0.032, 0.045, 0.06] }, [8, 6]);
  b.muzzle = [0, 0, 0];
  b.length = 0.2;
}

/** Sneaky Splat Mine: a squat toy jelly-dome on stubby feet with a smiley face and a big blinking bulb on top. */
function splatMine(b: Builder) {
  b.body.cylinder(0.17, 0.18, 0.05, '#ffcc33', { at: [0, 0.04, 0] }, 24);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * PI * 2;
    b.body.sphere(0.022, k % 2 ? '#ff4fa0' : '#3fa9ff', { at: [Math.cos(a) * 0.175, 0.04, Math.sin(a) * 0.175], scale: [1, 0.8, 1] }, [8, 6]);
  }
  b.paint.shell(0.15, '#ffffff', [0, PI * 2], [0, PI / 2], { at: [0, 0.06, 0], scale: [1, 0.75, 1] }, [24, 10]);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * PI * 2 + 0.5;
    b.body.sphere(0.035, '#ff8a1f', { at: [Math.cos(a) * 0.12, 0.012, Math.sin(a) * 0.12], scale: [1, 0.5, 1] }, [10, 6]);
  }
  // Face on the front (+z).
  b.body.sphere(0.018, '#ffffff', { at: [-0.04, 0.12, 0.12] }, [10, 8]);
  b.body.sphere(0.018, '#ffffff', { at: [0.04, 0.12, 0.12] }, [10, 8]);
  b.body.sphere(0.009, '#2b2d42', { at: [-0.04, 0.12, 0.135] }, [8, 6]);
  b.body.sphere(0.009, '#2b2d42', { at: [0.04, 0.12, 0.135] }, [8, 6]);
  b.body.torus(0.025, 0.006, '#2b2d42', { at: [0, 0.095, 0.128], rot: [-0.5, 0, PI] }, PI, [4, 12]);
  b.body.cylinder(0.03, 0.035, 0.03, '#ffffff', { at: [0, 0.18, 0] }, 14);
  b.glow.sphere(0.04, '#ffffff', { at: [0, 0.215, 0] }, [14, 10]);
  b.muzzle = [0, 0, 0];
  b.length = 0.4;
}

/** Pop-up Paint Shield (the pickup): a closed rainbow umbrella with a hooked handle. */
function popShield(b: Builder) {
  const cols = ['#ff4d6d', '#ff8a1f', '#ffe14d', '#7ee08a', '#3fa9ff', '#a05cff'];
  for (let k = 0; k < 6; k++)
    b.body.add(new ConeGeometry(0.07, 0.42, 6, 1, false, (k / 6) * PI * 2, PI / 3), cols[k], { at: [0, 0.34, 0] });
  b.body.cylinder(0.008, 0.008, 0.62, '#ffffff', { at: [0, 0.23, 0] }, 8);
  b.body.sphere(0.016, '#ffe14d', { at: [0, 0.56, 0] }, [8, 6]);
  b.body.torus(0.04, 0.012, '#ff4d6d', { at: [0.04, -0.08, 0], rot: [0, 0, PI] }, PI, [8, 14]);
  b.body.cylinder(0.012, 0.012, 0.08, '#ff4d6d', { at: [0, -0.04, 0] }, 8);
  b.body.torus(0.075, 0.008, '#ffffff', { at: [0, 0.26, 0], rot: [PI / 2, 0, 0] }, PI * 2, [4, 16]);
  b.muzzle = [0, 0.2, 0.1];
  b.length = 0.7;
}

const BUILDERS: Record<GearId | 'balloon', (b: Builder) => void> = {
  splatShot,
  bloopPump,
  rapidSplatter,
  hoseSprayer,
  longDrip,
  waterBalloons,
  splatMine,
  popShield,
  balloon: balloonOne,
};

export type ModelId = GearId | 'balloon';

const partsCache = new Map<ModelId, GearParts>();

/** A model's parts (built once, shared; never dispose them). */
export function gearParts(id: ModelId): GearParts {
  const hit = partsCache.get(id);
  if (hit) return hit;
  const b = new Builder();
  BUILDERS[id](b);
  const parts: GearParts = {
    body: b.body.build(),
    glass: b.glass.build(),
    paint: b.paint.build(),
    glow: b.glow.build(),
    moving: b.moving.map((m) => ({ name: m.name, pivot: m.pivot, material: m.material, geometry: m.shapes.build()! })),
    muzzle: b.muzzle,
    length: b.length,
  };
  partsCache.set(id, parts);
  return parts;
}

/** Recolours a white-built geometry's vertex colours (a copy). */
function tinted(g: BufferGeometry, color: string): BufferGeometry {
  const c = g.clone();
  const col = c.getAttribute('color');
  const t = new Color(color).convertSRGBToLinear();
  for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * t.r, col.getY(i) * t.g, col.getZ(i) * t.b);
  return c;
}

const worldCache = new Map<string, BufferGeometry>();

/**
 * One merged geometry for drawing the item in the world (a pickup, a dropped item, in a character's hands): every
 * part at rest, paint in `paint`, tanks as pale plastic. Cached per item and paint colour; never dispose it.
 */
export function worldGearGeometry(id: ModelId, paint = NEUTRAL_PAINT): BufferGeometry {
  const key = `${id}|${paint}`;
  const hit = worldCache.get(key);
  if (hit) return hit;
  const p = gearParts(id);
  const list: BufferGeometry[] = [];
  if (p.body) list.push(p.body.clone());
  if (p.glass) list.push(tinted(p.glass, GLASS_TINT));
  if (p.paint) list.push(tinted(p.paint, paint));
  if (p.glow) list.push(p.glow.clone());
  for (const m of p.moving) {
    const g = m.material === 'paint' ? tinted(m.geometry, paint) : m.geometry.clone();
    g.translate(m.pivot[0], m.pivot[1], m.pivot[2]);
    list.push(g);
  }
  const merged = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  if (!merged) throw new Error(`gear model ${id} did not merge`);
  merged.computeBoundingSphere();
  worldCache.set(key, merged);
  return merged;
}

/**
 * The deployed Pop-up Paint Shield: a big open rainbow umbrella canopy facing +z (its rim `radius` m), with a stick
 * from its middle down to the ground behind it. Origin at the canopy's centre. One merged geometry.
 */
let canopyCache: BufferGeometry | null = null;
export function shieldCanopyGeometry(radius: number, centreHeight: number): BufferGeometry {
  if (canopyCache) return canopyCache;
  const s = new Shapes();
  const cols = ['#ff4d6d', '#ff8a1f', '#ffe14d', '#7ee08a', '#3fa9ff', '#a05cff', '#ff5fa2', '#ffffff'];
  // A shallow cone opening towards +z: ConeGeometry's tip is at +y; turn it so the tip points back (-z).
  for (let k = 0; k < 8; k++) s.add(new ConeGeometry(radius, radius * 0.42, 8, 1, true, (k / 8) * PI * 2, PI / 4), cols[k], { rot: [-PI / 2, 0, 0], at: [0, 0, -radius * 0.21] });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * PI * 2;
    s.sphere(0.05, '#ffffff', { at: [Math.sin(a) * radius, Math.cos(a) * radius, 0.0] }, [8, 6]);
  }
  s.sphere(0.09, '#ffe14d', { at: [0, 0, -radius * 0.44] }, [10, 8]);
  // The stick, angled down to the ground behind.
  const len = Math.hypot(centreHeight, radius * 0.5);
  s.cylinder(0.035, 0.035, len, '#ffffff', { at: [0, -centreHeight / 2, -radius * 0.25 - 0.05], rot: [Math.atan2(radius * 0.5, centreHeight), 0, 0] }, 10);
  s.torus(0.12, 0.03, '#ff4d6d', { at: [0, -centreHeight + 0.15, -radius * 0.5], rot: [PI / 2, 0, 0] }, PI * 2, [6, 16]);
  canopyCache = s.build()!;
  return canopyCache;
}

/** Pickup pedestal: a round toy pad with a soft rim (origin at its foot). */
let padCache: BufferGeometry | null = null;
export function pedestalGeometry(): BufferGeometry {
  if (padCache) return padCache;
  const s = new Shapes();
  s.cylinder(0.46, 0.5, 0.1, '#ffffff', { at: [0, 0.05, 0] }, 28);
  s.cylinder(0.38, 0.42, 0.05, '#f2ecff', { at: [0, 0.12, 0] }, 28);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * PI * 2;
    s.sphere(0.035, '#ffe14d', { at: [Math.cos(a) * 0.48, 0.1, Math.sin(a) * 0.48] }, [8, 6]);
  }
  padCache = s.build()!;
  return padCache;
}
