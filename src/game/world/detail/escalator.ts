import { tile } from './atlas';
import { BELT_SPEED, FX_BELT_DOWN, FX_BELT_UP } from './detailMaterial';
import { arc, Kit, type DetailLevel, type P2, type P3 } from './geoKit';
import { STEEL } from './propTypes';
import type { Vec3 } from '../mapTypes';

/**
 * An escalator drawn over a plain ramp solid (map.detail.escalators): steps that travel, comb plates, glass-side trims
 * and moving handrails. Looks only: nobody is carried, the ramp underneath is what feet stand on, so the steps are cut
 * small enough to stay within a hand's breadth of it. The steps follow the map's shared clock.
 */
export interface EscalatorDef {
  id: string;
  /** Middle of the lower end of the walking line, on the lower floor. */
  position: Vec3;
  /** Which way along x it climbs. */
  dir: 1 | -1;
  run: number;
  rise: number;
  /** Walking width between the balustrades. */
  width: number;
  /** Which way the steps travel. */
  travel: 'up' | 'down';
}

/** Depth of a drawn step (m): real ones are 0.4; at 33° these stay within 7 cm of the ramp feet stand on. */
export const STEP_DEPTH = 0.22;
/** Treads sit this much above the ramp line on average: a character's feet hover about as far over a slope. */
export const STEP_LIFT = 0.035;

export const stepCount = (d: EscalatorDef) => Math.round(d.run / STEP_DEPTH);
/** Exact step depth and height for an escalator. */
export const stepSize = (d: EscalatorDef): [number, number] => [d.run / stepCount(d), d.rise / stepCount(d)];
/** How far the steps have travelled up along x since time 0 (m, not wrapped; negative going down). */
export const stepTravel = (d: EscalatorDef, t: number) => (d.travel === 'up' ? 1 : -1) * BELT_SPEED * t;
/** Height of the drawn tread over the ramp line at distance x along the run, at time t (tested: never far off). */
export function treadOver(d: EscalatorDef, x: number, t: number): number {
  const [dx, dy] = stepSize(d);
  const s = stepTravel(d, t);
  const i = Math.floor((x - s) / dx);
  const y = Math.max(0, Math.min(d.rise, (i + 0.5) * dy + STEP_LIFT + (s * dy) / dx));
  return y - (x * dy) / dx;
}

/**
 * The steps at rest, climbing toward +x from the origin, one step longer at both ends: the shader slides them by the
 * travel within one step and flattens whatever passes the ends into the comb plates.
 */
export function stepsKit(d: EscalatorDef, level: DetailLevel): Kit {
  const k = new Kit(level);
  const [dx, dy] = stepSize(d);
  const w = d.width / 2;
  const quad = (a: P3, b: P3, c: P3, e: P3, n: P3) => k.quad(k.v(...a, ...n, 0, 0), k.v(...b, ...n, 1, 0), k.v(...c, ...n, 1, 1), k.v(...e, ...n, 0, 1));
  for (let i = -1; i <= stepCount(d); i++) {
    const [x, y] = [i * dx, (i + 0.5) * dy + STEP_LIFT];
    const nose = 0.014;
    k.look({ c: '#ffffff', r: 0.42, m: 0.55, uv: tile('tread') });
    quad([x + nose, y, -w], [x + nose, y, w], [x + dx, y, w], [x + dx, y, -w], [0, 1, 0]);
    k.look({ c: '#e0ae22', r: 0.5 });
    quad([x, y - nose, -w], [x, y - nose, w], [x + nose, y, w], [x + nose, y, -w], [-0.7, 0.7, 0]);
    k.look({ c: '#ffffff', r: 0.5, m: 0.5, uv: tile('riser') });
    quad([x, y - dy, -w], [x, y - dy, w], [x, y - nose, w], [x, y - nose, -w], [-1, 0, 0]);
  }
  return k;
}

/** Everything that stands still, climbing toward +x from the origin. `movesPlusX`: which way world x the belts run. */
export function escalatorKit(d: EscalatorDef, level: DetailLevel): Kit {
  const k = new Kit(level);
  const { run: R, rise: H } = d;
  const m = H / R;
  const w = d.width / 2;
  const belt = (d.dir > 0) === (d.travel === 'up') ? FX_BELT_UP : FX_BELT_DOWN;
  for (const s of [-1, 1]) {
    const z = s * (w + 0.07);
    const out = s * (w + 0.19);
    // Moving handrail: along the glass top, round a newel at each end and back into the skirt.
    const r = 0.3;
    const rail: P3[] = [
      ...arc(0.02, 0.7, r, PI * 1.5, PI * 0.5, 7).map(([x, y]): P3 => [x, y, z]),
      [0.16, 1.03, z],
      [0.4, 0.4 * m + 0.99, z],
      ...[0.2, 0.4, 0.6, 0.8].map((t): P3 => [0.4 + (R - 0.8) * t, (0.4 + (R - 0.8) * t) * m + 1.0, z]),
      [R - 0.4, (R - 0.4) * m + 1.0, z],
      [R - 0.16, H + 0.96, z],
      ...arc(R - 0.02, H + 0.7, r, PI * 0.5, -PI * 0.5, 7).map(([x, y]): P3 => [x, y, z]),
    ];
    k.look({ c: '#141416', r: 0.42, fx: belt }).tube(rail, 0.045, 8);
    k.look({ c: STEEL, m: 0.8, r: 0.3 }).tube(rail.map(([x, y]): P3 => [x, y - 0.035, z]), 0.03, 5);
    // Inner skirt beside the steps with its brush line, and the outer decking.
    const line = (off: number): P2[] => [[-0.05, off], [0, off], [R, H + off], [R + 0.05, H + off]];
    const strip = (lo: number, hi: number, z0: number, z1: number) => k.extrude([...line(lo), ...line(hi).reverse()], Math.min(z0, z1), Math.max(z0, z1), false, [R / 2, H / 2 + (lo + hi) / 2]);
    k.look({ c: '#8a8e93', m: 0.7, r: 0.35 });
    strip(-0.3, 0.17, s * (w + 0.0), s * (w + 0.02));
    strip(0.15, 0.19, s * (w + 0.0), out);
    k.look({ c: '#1b1b1d', r: 0.9 });
    strip(0.09, 0.12, s * (w - 0.02), s * w);
    // Outside: a deep steel stringer with a light line, and panelled cladding down to the floor.
    k.look({ c: '#6d7176', m: 0.6, r: 0.42 });
    strip(-0.52, 0.19, s * (w + 0.12), out);
    k.look({ c: '#58a8c8', e: 2.85 }).tube(line(-0.12).slice(1, 3).map(([x, y]): P3 => [x, y, out + s * 0.005]), 0.02, 4);
    k.look({ c: STEEL, m: 0.8, r: 0.35 });
    for (const o of [0.17, -0.5]) k.tube(line(o).slice(1, 3).map(([x, y]): P3 => [x, y, out]), 0.022, 5);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x0 = 0.86 + ((R - 0.86) * i) / n + 0.02;
      const x1 = 0.86 + ((R - 0.86) * (i + 1)) / n - 0.02;
      const [y0, y1] = [x0 * m - 0.5, x1 * m - 0.5];
      if (y1 < 0.1) continue;
      k.look({ c: i % 2 ? '#4a4c50' : '#54565a', m: 0.35, r: 0.55 }).extrude([[x0, 0.0], [x1, 0.0], [x1, y1], [x0, Math.max(0.05, y0)]], Math.min(s * (w + 0.1), s * (w + 0.165)), Math.max(s * (w + 0.1), s * (w + 0.165)));
      k.fine(() => {
        k.look({ c: STEEL, m: 0.8, r: 0.4 });
        for (const [x, y] of [[x0 + 0.08, 0.1], [x1 - 0.08, 0.1], [x1 - 0.08, y1 - 0.18]]) if (y > 0.05) k.ball(0.018, 0.018, 0.008, x, y, s * (w + 0.166), 6, 4);
      });
    }
    // Floor plates under the newels.
    for (const x of [-0.12, R + 0.1]) k.look({ c: '#6d7176', m: 0.6, r: 0.4 }).block(0.44, 0.12, 0.16, x, x < 0 ? 0 : H, z, 0.03);
  }
  // The low end's closed back and the top's underside.
  k.look({ c: '#3c3e42', m: 0.4, r: 0.6 }).box(0.03, Math.max(0.1, H - 0.4), d.width + 0.3, R - 0.02, (H - 0.4) / 2, 0, 0);
  // Comb plates: the yellow teeth meet the steps at both ends.
  for (const [x, y, turn] of [[-0.3, 0, -PI / 2], [R + 0.3, H, PI / 2]] as const) {
    k.look({ c: '#ffffff', r: 0.45, m: 0.5, uv: tile('comb') }).at(x, y + 0.012, 0, () => k.flat(d.width, 0.6), 0, turn);
    k.look({ c: STEEL, m: 0.8, r: 0.35 }).box(0.03, 0.02, d.width, x + (x < 0 ? -0.3 : 0.3), y + 0.006, 0, 0);
  }
  // Newel ends: a rounded steel plate inside each loop of handrail, with a lamp that says which way it runs.
  const good = d.travel === 'up';
  for (const s of [-1, 1])
    for (const [x, y, end, ok] of [[0.02, 0.7, -1, good], [R - 0.02, H + 0.7, 1, !good]] as const) {
      const z = s * (w + 0.07);
      const half = end < 0 ? arc(x, y, 0.27, PI * 1.5, PI * 0.5, 8) : arc(x, y, 0.27, PI * 0.5, -PI * 0.5, 8);
      k.look({ c: '#7a7e83', m: 0.65, r: 0.38 }).extrude(end < 0 ? [...half].reverse() : [...half].reverse(), z - 0.03, z + 0.03, true, [x + end * 0.1, y]);
      k.look({ c: ok ? '#4ae07a' : '#e0483a', e: 3.4 }).ball(0.035, 0.035, 0.012, x + end * 0.12, y, z - s * 0.034, 8, 4);
    }
  return k;
}
const PI = Math.PI;
