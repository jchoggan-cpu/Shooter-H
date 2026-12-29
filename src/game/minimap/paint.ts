import { MINIMAP } from '../../config/constants';
import type { GameMap } from '../world/mapTypes';
import { areaOf, levelShapes, type LevelShapes, type MapShape } from './bake';
import { levelsOf } from './levels';

type Ctx = CanvasRenderingContext2D;

const INK = { outside: '#1b1430', wall: '#2b2145', edge: '#e6dcff', cover: 'rgba(35, 26, 58, 0.4)', post: 'rgba(35, 26, 58, 0.62)', area: '#ffffff' } as const;

function trace(c: Ctx, shapes: readonly MapShape[]) {
  c.beginPath();
  for (const { poly } of shapes) {
    poly.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
    c.closePath();
  }
}

/** Shapes as one mass: every outline first, then every inside over it, so only the outer edge of joined pieces shows. */
function drawMass(c: Ctx, shapes: readonly MapShape[], px: number, edge: string, fill?: string) {
  c.lineJoin = 'round';
  c.strokeStyle = edge;
  c.lineWidth = px * 2.4;
  for (const w of shapes) {
    trace(c, [w]);
    c.stroke();
  }
  c.lineWidth = px * 0.5;
  for (const w of shapes) {
    c.fillStyle = c.strokeStyle = fill ?? w.color;
    trace(c, [w]);
    c.fill();
    c.stroke();
  }
}

/** Draws a level in metres (the context already scaled); `px`: one drawn pixel in metres; `base`: with its ground colour. */
function drawLevel(c: Ctx, l: LevelShapes, px: number, base: boolean) {
  const [x0, z0, x1, z1] = l.area;
  if (base) {
    c.fillStyle = l.base;
    c.fillRect(x0, z0, x1 - x0, z1 - z0);
  }
  const of = (kind: MapShape['kind']) => l.shapes.filter((s) => s.kind === kind);
  const plain = (s: MapShape) => {
    trace(c, [s]);
    c.fillStyle = c.strokeStyle = s.color;
    c.fill();
    // A hairline in the same colour closes the seams between neighbouring slabs.
    c.lineWidth = px * 0.6;
    c.stroke();
  };
  of('floor').forEach(plain);
  drawMass(c, of('room'), px, INK.edge);
  for (const s of of('pit')) {
    c.save();
    plain(s);
    c.clip();
    drawBalls(c, s);
    c.restore();
  }
  for (const s of of('pad')) {
    trace(c, [s]);
    c.fillStyle = INK.cover;
    c.fill();
    c.strokeStyle = s.color;
    c.lineWidth = Math.max(0.35, px * 1.5);
    c.stroke();
  }
  c.fillStyle = INK.cover;
  for (const s of of('cover')) {
    trace(c, [s]);
    c.fill();
  }
  // Tree trunks, lamp posts and pillars: a quiet dot each.
  c.fillStyle = INK.post;
  for (const s of of('post')) {
    trace(c, [s]);
    c.fill();
  }
  drawMass(c, of('wall'), px, INK.edge, INK.wall);
  of('step').forEach(plain);
  for (const s of of('ramp')) {
    plain(s);
    if (s.up) drawSlope(c, s);
  }
}

/** Ramps: lighter towards the top, with a few cross lines like steps. */
function drawSlope(c: Ctx, s: MapShape) {
  const [ux, uz] = s.up!;
  const along = s.poly.map(([x, z]) => x * ux + z * uz);
  const [lo, hi] = [Math.min(...along), Math.max(...along)];
  const across = s.poly.map(([x, z]) => -x * uz + z * ux);
  const [l, r] = [Math.min(...across), Math.max(...across)];
  c.save();
  c.clip();
  const g = c.createLinearGradient(ux * lo, uz * lo, ux * hi, uz * hi);
  g.addColorStop(0, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, 'rgba(255,255,255,0.5)');
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = 'rgba(27, 20, 48, 0.45)';
  c.lineWidth = 0.22;
  c.beginPath();
  for (let d = lo + 0.5; d < hi; d += 1) {
    c.moveTo(ux * d - uz * l, uz * d + ux * l);
    c.lineTo(ux * d - uz * r, uz * d + ux * r);
  }
  c.stroke();
  c.restore();
}

const BALLS = ['#e2607f', '#e8c04c', '#58b98a', '#5d9fd8'];
function drawBalls(c: Ctx, s: MapShape) {
  const xs = s.poly.map((p) => p[0]);
  const zs = s.poly.map((p) => p[1]);
  let n = 7;
  for (let z = Math.min(...zs) + 0.4, row = 0; z < Math.max(...zs); z += 1.1, row++)
    for (let x = Math.min(...xs) + (row % 2) * 0.65; x < Math.max(...xs) + 0.5; x += 1.3) {
      n = (n * 73 + 41) % 257;
      c.fillStyle = BALLS[n % 4];
      c.beginPath();
      c.arc(x, z, 0.62, 0, Math.PI * 2);
      c.fill();
    }
}

export interface Baked {
  canvas: HTMLCanvasElement;
  pxPerM: number;
  /** World x / z of the bitmap's left and top edge. */
  origin: number;
}

/** Paints level `index` of `map` once, at `pxPerM`: the level below shows faintly where this one has no floor. */
export function bakeLevel(map: GameMap, index: number, pxPerM: number): Baked {
  const origin = -(map.size / 2 + MINIMAP.margin);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.ceil(-2 * origin * pxPerM);
  const c = canvas.getContext('2d')!;
  c.scale(pxPerM, pxPerM);
  c.translate(-origin, -origin);
  c.fillStyle = INK.outside;
  c.fillRect(origin, origin, -2 * origin, -2 * origin);
  const levels = levelsOf(map);
  const px = 1 / pxPerM;
  // Upstairs: the level under it, dimmed, with only this level's own floors at full strength.
  const under = index > 0 && !levels[index - 1].secret;
  const [x0, z0, x1, z1] = areaOf(map);
  c.save();
  c.beginPath();
  c.rect(x0, z0, x1 - x0, z1 - z0);
  c.clip();
  if (under) {
    drawLevel(c, levelShapes(map, index - 1), px, true);
    c.fillStyle = MINIMAP.dim;
    c.fillRect(x0, z0, x1 - x0, z1 - z0);
  }
  drawLevel(c, levelShapes(map, index), px, !under && !levels[index].secret);
  c.restore();
  c.strokeStyle = INK.area;
  c.lineJoin = 'round';
  c.lineWidth = px * 2.6;
  c.strokeRect(x0, z0, x1 - x0, z1 - z0);
  return { canvas, pxPerM, origin };
}
