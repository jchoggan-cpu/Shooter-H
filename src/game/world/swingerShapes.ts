import { BufferAttribute, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SwingerDef, SwingerKind } from './mapTypes';
import { ShapeBuilder } from './shapeBuilder';

const RAINBOW = ['#e04444', '#e68a2e', '#ecd04a', '#52b252', '#3a93dc', '#9150e0'];

/** The moving part of each playground thing, about its pivot at the origin (frames and posts are ordinary map solids). */
const SHAPES: Record<SwingerKind, (variant: number) => BufferGeometry> = {
  swing: (v) => {
    const b = new ShapeBuilder();
    const seat = ['#2f6fd0', '#e2543c', '#f0b52e'][v % 3];
    for (const x of [-0.27, 0.27]) {
      // Chain links, alternately turned.
      for (let i = 0; i < 9; i++) b.ring(0.055, 0.015, i % 2 ? '#c9ced6' : '#9aa1ab', [x, -0.1 - i * 0.22, 0], i % 2 ? [0, Math.PI / 2, 0] : [0, 0, 0], undefined, 5, 3);
      b.bar([x, 0, 0], [x, -2.02, 0], 0.01, '#8f959e', undefined, 4);
      b.bar([x, -1.05, 0], [x, -1.5, 0], 0.03, seat, undefined, 7);
    }
    b.ball([0.33, 0.045, 0.16], seat, [0, -2.08, 0], undefined, 10).box([0.6, 0.03, 0.06], '#f6efe0', [0, -2.05, 0.11]).box([0.6, 0.03, 0.06], '#f6efe0', [0, -2.05, -0.11]);
    return b.build();
  },
  tyre: () => {
    const b = new ShapeBuilder();
    b.ring(0.45, 0.17, '#33363d', [0, -1.7, 0], [Math.PI / 2, 0, 0], undefined, 18, 7).ring(0.45, 0.172, '#f2ead8', [0, -1.7, 0], [Math.PI / 2, 0, 0], undefined, 20, 3);
    for (let i = 0; i < 18; i++) {
      const t = (i / 18) * Math.PI * 2;
      b.box([0.05, 0.2, 0.09], '#24262b', [Math.cos(t) * 0.6, -1.7, Math.sin(t) * 0.6], [0, -t, 0]);
    }
    for (let i = 0; i < 3; i++) {
      const t = (i / 3) * Math.PI * 2;
      b.bar([0, -0.05, 0], [Math.cos(t) * 0.45, -1.56, Math.sin(t) * 0.45], 0.022, '#e8c27a', undefined, 6).ball(0.06, '#c79a4e', [Math.cos(t) * 0.45, -1.52, Math.sin(t) * 0.45], undefined, 8);
    }
    return b.build();
  },
  rope: (v) => {
    const b = new ShapeBuilder();
    b.bar([0, 0, 0], [0, -2.1, 0], 0.03, '#e8c27a', undefined, 7);
    for (let i = 0; i < 4; i++) b.ball([0.075, 0.06, 0.075], '#c79a4e', [0, -0.5 - i * 0.42, 0], undefined, 8);
    const c = RAINBOW[v % 6];
    b.ball(0.24, c, [0, -2.2, 0], undefined, 10).ring(0.24, 0.02, '#fff6e4', [0, -2.2, 0], [Math.PI / 2, 0, 0], undefined, 14, 4);
    return b.build();
  },
  bell: () => {
    const b = new ShapeBuilder();
    b.cyl(0.05, 0.05, 0.12, '#8a5a34', [0, -0.03, 0]).ball([0.17, 0.12, 0.17], '#ffd45a', [0, -0.16, 0], undefined, 10);
    b.cyl(0.21, 0.165, 0.2, '#ffc93a', [0, -0.26, 0], undefined, 14).cyl(0.31, 0.21, 0.13, '#ffd45a', [0, -0.42, 0], undefined, 14).ring(0.3, 0.025, '#fff0b0', [0, -0.48, 0], [Math.PI / 2, 0, 0], undefined, 16, 4);
    return b.bar([0, -0.3, 0], [0, -0.62, 0], 0.018, '#8a5a34').ball(0.07, '#d9583a', [0, -0.62, 0], undefined, 8).build();
  },
  seesaw: (v) => {
    const b = new ShapeBuilder();
    const c = v % 2 ? '#8a5be0' : '#1fae9f';
    b.box([4.1, 0.09, 0.32], c, [0, 0.05, 0]).box([4.0, 0.02, 0.08], '#fff2c8', [0, 0.105, 0]);
    b.cyl(0.15, 0.15, 0.44, '#d9583a', [0, -0.02, 0], [Math.PI / 2, 0, 0], 14);
    for (const s of [-1, 1]) {
      b.ball([0.3, 0.07, 0.2], '#f0b52e', [s * 1.75, 0.13, 0], undefined, 10);
      b.bar([s * 1.35, 0.08, 0], [s * 1.35, 0.5, 0], 0.03, '#d9583a').bar([s * 1.35, 0.48, -0.2], [s * 1.35, 0.48, 0.2], 0.035, '#fff2c8');
      b.ring(0.14, 0.05, '#33363d', [s * 1.98, -0.06, 0], [Math.PI / 2, 0, 0], undefined, 12, 6);
    }
    return b.build();
  },
  merry: () => {
    const b = new ShapeBuilder();
    // Eight painted wedges on the deck, bent rails to hold, a domed middle.
    for (let i = 0; i < 8; i++) {
      const t = ((i + 0.5) / 8) * Math.PI * 2;
      b.box([1.72, 0.02, 0.62], RAINBOW[i % 6], [Math.cos(t) * 1.12, 0.03, Math.sin(t) * 1.12], [0, -t, 0]);
    }
    b.ring(2.08, 0.05, '#fff2c8', [0, 0.02, 0], [Math.PI / 2, 0, 0], undefined, 28, 4);
    b.cyl(0.32, 0.16, 0.3, '#fff2c8', [0, 0.16, 0], undefined, 10).cyl(0.09, 0.09, 1, '#f0b52e', [0, 0.6, 0]).ball(0.2, '#e04444', [0, 1.14, 0]);
    for (let i = 0; i < 4; i++) {
      const t = (i / 4) * Math.PI * 2;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      const tone = i % 2 ? '#f0b52e' : '#fff6e4';
      b.bar([c * 1.85, 0.02, s * 1.85], [c * 1.85, 0.85, s * 1.85], 0.04, tone).bar([c * 1.85, 0.85, s * 1.85], [c * 1.6, 1.02, s * 1.6], 0.04, tone).bar([c * 1.6, 1.02, s * 1.6], [0, 1.02, 0], 0.04, tone).ball(0.05, tone, [c * 1.85, 0.85, s * 1.85], undefined, 8).ball(0.05, tone, [c * 1.6, 1.02, s * 1.6], undefined, 8);
    }
    return b.build();
  },
  wheel: () => {
    const b = new ShapeBuilder();
    b.ring(0.52, 0.05, '#b8783c', [0, 0, 0], undefined, undefined, 20, 5).ring(0.52, 0.054, '#ffd45a', [0, 0, 0], undefined, undefined, 24, 3).ring(0.27, 0.03, '#8a5a34', [0, 0, 0], undefined, undefined, 16, 4);
    b.cyl(0.12, 0.12, 0.16, '#ffd45a', [0, 0, 0], [Math.PI / 2, 0, 0], 14);
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      b.bar([c * 0.08, s * 0.08, 0], [c * 0.58, s * 0.58, 0], 0.028, '#a86a34', undefined, 5).bar([c * 0.56, s * 0.56, 0], [c * 0.76, s * 0.76, 0], 0.036, i === 2 ? '#e04444' : '#c98a4a', 0.025, 5);
    }
    return b.build();
  },
  rider: (v) => {
    const b = new ShapeBuilder();
    for (let i = 0; i < 5; i++) b.ring(0.13, 0.032, '#d9dde3', [0, 0.05 + i * 0.08, 0], [Math.PI / 2, 0.14, 0], undefined, 10, 4);
    b.bar([0, 0.72, 0.1], [0, 1.02, 0.12], 0.03, '#fff2c8').bar([-0.25, 1.0, 0.12], [0.25, 1.0, 0.12], 0.035, '#fff2c8');
    if (v % 2 === 0) {
      // A snail: soft body, spiral shell for a seat back, eyes on stalks.
      b.ball([0.2, 0.17, 0.62], '#ffb45a', [0, 0.5, 0.08], undefined, 10).ball([0.19, 0.22, 0.2], '#ffb45a', [0, 0.68, 0.62], undefined, 10);
      b.cyl(0.36, 0.36, 0.26, '#e2543c', [0, 0.78, -0.3], [0, 0, Math.PI / 2], 20);
      for (const s of [-1, 1]) {
        b.ring(0.27, 0.045, '#fff2c8', [s * 0.135, 0.78, -0.3], [0, Math.PI / 2, 0], 4.6, 12, 4).ring(0.13, 0.04, '#fff2c8', [s * 0.14, 0.78, -0.3], [0, Math.PI / 2, 0], 4.6, 9, 4);
        b.bar([s * 0.08, 0.85, 0.66], [s * 0.13, 1.08, 0.72], 0.025, '#ffb45a').ball(0.065, '#ffffff', [s * 0.13, 1.1, 0.72], undefined, 8).ball(0.035, '#26304a', [s * 0.13, 1.11, 0.775], undefined, 6);
      }
    } else {
      // A little whale.
      b.ball([0.33, 0.3, 0.62], '#4aa3e0', [0, 0.62, 0], undefined, 10).ball([0.27, 0.2, 0.5], '#eaf6ff', [0, 0.52, 0.1], undefined, 10);
      b.bar([0, 0.68, -0.5], [0, 0.98, -0.82], 0.12, '#4aa3e0', 0.07, 8);
      for (const s of [-1, 1]) b.ball([0.24, 0.05, 0.13], '#3a8cc8', [s * 0.18, 1.02, -0.86], [0, 0, s * 0.35], 10).ball(0.055, '#26304a', [s * 0.27, 0.72, 0.42], undefined, 7).ball([0.22, 0.04, 0.12], '#3a8cc8', [s * 0.38, 0.5, 0.1], [0, 0, s * -0.5], 8);
    }
    return b.build();
  },
  pinwheel: (v) => {
    const b = new ShapeBuilder();
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2;
      b.ball([0.3, 0.17, 0.045], RAINBOW[(i + v) % 6], [Math.cos(t) * 0.37, Math.sin(t) * 0.37, 0], [0.5, 0, t], 8);
    }
    return b.ball([0.14, 0.14, 0.1], '#fff2c8', [0, 0, 0.03], undefined, 10).build();
  },
  spinner: (v) => {
    // A striped drum with raised dots, one of a stack on a pole.
    const b = new ShapeBuilder();
    const c = RAINBOW[v % 6];
    b.cyl(0.32, 0.32, 0.44, c, [0, 0, 0], undefined, 14).ring(0.32, 0.035, '#fff2c8', [0, 0.2, 0], [Math.PI / 2, 0, 0], undefined, 16, 4).ring(0.32, 0.035, '#fff2c8', [0, -0.2, 0], [Math.PI / 2, 0, 0], undefined, 16, 4);
    for (let i = 0; i < 5; i++) {
      const t = (i / 5) * Math.PI * 2;
      b.ball(0.09, RAINBOW[(v + 2 + i) % 6], [Math.cos(t) * 0.31, 0, Math.sin(t) * 0.31], undefined, 10);
    }
    return b.build();
  },
};

/** Every thing's shape in one geometry, each vertex tied to its thing (`skinIndex`): one draw call moves them all. */
export function swingersGeometry(defs: readonly SwingerDef[]): BufferGeometry {
  const parts = defs.map((d, i) => {
    const g = swingerGeometry(d.kind, d.variant ?? 0).clone();
    const n = g.getAttribute('position').count;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      index[k * 4] = i;
      weight[k * 4] = 1;
    }
    g.setAttribute('skinIndex', new BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new BufferAttribute(weight, 4));
    return g;
  });
  const out = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return out;
}

const cache = new Map<string, BufferGeometry>();
export function swingerGeometry(kind: SwingerKind, variant = 0): BufferGeometry {
  const key = `${kind}:${variant}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = SHAPES[kind](variant)));
  return g;
}
