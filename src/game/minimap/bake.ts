import { Euler, Quaternion, Vector3 } from 'three';
import { MINIMAP } from '../../config/constants';
import { surfaceKindOf, type SurfaceKind } from '../audio/surfaceKinds';
import { collisionShape, halfExtents } from '../world/mapGeometry';
import { hasCollider, type GameMap, type PrimitiveSolid, type Rect, type Solid } from '../world/mapTypes';
import { insideRects } from '../world/tunnels';
import { levelsOf } from './levels';

/**
 * A level of a map as flat shapes seen from above (pure): floors in the colour of what they are, ramps, ball pits,
 * waist-high cover and walls, all worked out from the map's colliding solids cut at the height of a person on that level.
 * No drawing by hand: a new map gets its mini-map for free. `paint.ts` draws them once into a bitmap.
 */
export type ShapeKind = 'floor' | 'room' | 'pit' | 'pad' | 'cover' | 'post' | 'wall' | 'step' | 'ramp';
const ORDER: readonly ShapeKind[] = ['floor', 'room', 'pit', 'pad', 'cover', 'post', 'wall', 'step', 'ramp'];
export interface MapShape {
  kind: ShapeKind;
  /** Convex outline, [x, z] in metres. */
  poly: [number, number][];
  color: string;
  /** Height of its top (m): floors are painted lowest first. */
  top: number;
  /** Ramps: the way up (unit, x / z). */
  up?: [number, number];
}
export interface LevelShapes {
  /** The play area. */
  area: Rect;
  /** The commonest floor, painted under everything (so no gap between slabs, and no secret hole, ever shows). */
  base: string;
  shapes: MapShape[];
}

/** Muted tones for each kind of ground, so the bright dots stand out on all of them. */
const TONES: Record<SurfaceKind, string> = {
  grass: '#4d7a52',
  dirt: '#7d674c',
  sand: '#b39a66',
  snow: '#93a3bd',
  rubber: '#7c5b96',
  carpet: '#755073',
  wood: '#8a6846',
  metal: '#58667c',
  concrete: '#686b7e',
  tile: '#67637f',
  water: '#3a7fb0',
  balls: '#c9a24a',
};

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
};
const hexOf = (c: Rgb) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (p: Rgb, q: Rgb, k: number) => p.map((v, i) => v + (q[i] - v) * k) as Rgb;
const lighter = (color: string, by: number) => hexOf(mix(rgb(color), [255, 255, 255], Math.max(0, Math.min(0.45, by))));

/** A floor's colour: its kind's tone, leaning towards the material's own where that is a plain one; never very light or dark. */
function toneOf(map: GameMap, material: string): string {
  const def = map.materials[material];
  const kind = surfaceKindOf(material, def, map.theme.cover);
  let c = rgb(TONES[kind]);
  if (def && (!def.texture || def.texture.reliefOnly)) c = mix(c, rgb(def.color), kind === 'carpet' ? 0.7 : 0.4);
  const light = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;
  const want = Math.max(0.3, Math.min(0.56, light));
  return hexOf(c.map((v) => v * (want / Math.max(0.02, light))) as Rgb);
}

/** Convex hull (monotone chain) of points on the ground. */
export function hull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((q, r) => q[0] - r[0] || q[1] - r[1]);
  if (p.length < 3) return [];
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const c of list) {
      while (h.length > 1) {
        const [o, q] = [h[h.length - 2], h[h.length - 1]];
        if ((q[0] - o[0]) * (c[1] - o[1]) - (q[1] - o[1]) * (c[0] - o[0]) > 1e-9) break;
        h.pop();
      }
      h.push(c);
    }
    h.pop();
    return h;
  };
  const out = [...half(p), ...half(p.reverse())];
  return out.length > 2 ? out : [];
}

export function polyArea(p: readonly [number, number][]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1];
  return Math.abs(s) / 2;
}

/** The part of a solid between two heights, seen from above ([] when none of it is there). */
export function sliceSolid(s: PrimitiveSolid, y0: number, y1: number): [number, number][] {
  const r = s.rotation ?? [0, 0, 0];
  const upright = Math.abs(r[0]) < 1e-6 && Math.abs(r[2]) < 1e-6;
  const [cx, cy, cz] = s.position;
  if (s.shape !== 'box' && (upright || s.shape === 'sphere')) {
    const h = s.shape === 'sphere' ? s.radius : s.height / 2;
    const lo = Math.max(y0, cy - h);
    const hi = Math.min(y1, cy + h);
    if (hi <= lo) return [];
    // Its widest circle between the two heights.
    const near = Math.max(lo, Math.min(hi, cy)) - cy;
    const radius = s.shape === 'sphere' ? Math.sqrt(Math.max(0, h * h - near * near)) : s.shape === 'cone' ? s.radius * (1 - (lo - (cy - h)) / (2 * h)) : s.radius;
    return Array.from({ length: 14 }, (_, i) => [cx + Math.cos((i / 14) * Math.PI * 2) * radius, cz + Math.sin((i / 14) * Math.PI * 2) * radius]);
  }
  const [hx, hy, hz] = halfExtents(s);
  const q = new Quaternion().setFromEuler(new Euler(...r));
  const v: Vector3[] = [];
  for (let i = 0; i < 8; i++) v.push(new Vector3(i & 1 ? hx : -hx, i & 2 ? hy : -hy, i & 4 ? hz : -hz).applyQuaternion(q).add(new Vector3(cx, cy, cz)));
  const points: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    if (v[i].y >= y0 - 1e-6 && v[i].y <= y1 + 1e-6) points.push([v[i].x, v[i].z]);
    for (const bit of [1, 2, 4]) {
      const j = i | bit;
      if (j === i) continue;
      for (const y of [y0, y1]) {
        const t = (y - v[i].y) / (v[j].y - v[i].y);
        if (t > 0 && t < 1) points.push([v[i].x + (v[j].x - v[i].x) * t, v[i].z + (v[j].z - v[i].z) * t]);
      }
    }
  }
  return hull(points);
}

/** Up the slope of a tilted box, and how steep; null for a level one. */
function slopeOf(s: PrimitiveSolid): { up: [number, number]; angle: number } | null {
  if (s.shape !== 'box' || !s.rotation) return null;
  const n = new Vector3(0, 1, 0).applyQuaternion(new Quaternion().setFromEuler(new Euler(...s.rotation)));
  if (n.y < 0) n.negate();
  const flat = Math.hypot(n.x, n.z);
  const angle = Math.atan2(flat, n.y);
  return angle < 0.05 ? null : { up: [-n.x / flat, -n.z / flat], angle };
}

function heights(s: PrimitiveSolid): [number, number] {
  const [hx, hy, hz] = halfExtents(s);
  if (!s.rotation) return [s.position[1] - hy, s.position[1] + hy];
  const q = new Quaternion().setFromEuler(new Euler(...s.rotation));
  const reach = [new Vector3(hx, 0, 0), new Vector3(0, hy, 0), new Vector3(0, 0, hz)].reduce((t, e) => t + Math.abs(e.applyQuaternion(q).y), 0);
  return [s.position[1] - reach, s.position[1] + reach];
}

const rectPoly = ([x0, z0, x1, z1]: Rect): [number, number][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

const inPit = (map: GameMap, x: number, z: number) => insideRects((map.ballPits ?? []).map((p) => p.rect), x, z);

/** The play area: the map's own `miniMapArea`, else all of it. */
export const areaOf = (map: GameMap): Rect => map.miniMapArea ?? [-map.size / 2, -map.size / 2, map.size / 2, map.size / 2];

/** Everything the mini-map draws of level `index` of `map`. */
export function levelShapes(map: GameMap, index: number): LevelShapes {
  const levels = levelsOf(map);
  const { floor } = levels[index];
  const next = levels[index + 1];
  const low = floor - MINIMAP.sunk;
  const knee = floor + MINIMAP.clutter;
  const head = floor + MINIMAP.head;
  /** Ramps and stairs show up to where the next level takes over. */
  const rise = next && !levels[index].secret ? next.from : head;
  const shapes: MapShape[] = [];
  const add = (kind: ShapeKind, poly: [number, number][], color: string, top: number, up?: [number, number]) => {
    if (poly.length > 2) shapes.push({ kind, poly, color, top, ...(up ? { up } : {}) });
  };
  const material = (s: Solid) => (s.shape === 'model' ? s.model : s.material);
  const area = new Map<string, number>();
  for (const solid of map.solids) {
    if (solid.role === 'decor' && !solid.invisible && !solid.rotation && solid.shape === 'box' && Math.abs(solid.position[1] + solid.size[1] / 2 - floor) < 0.12 && solid.size[0] * solid.size[2] >= MINIMAP.carpet) {
      // Paths, courts and tiles laid flat on the ground.
      const colour = toneOf(map, solid.material);
      add('floor', sliceSolid(solid, -1000, 1000), colour, floor + 0.01);
      area.set(colour, (area.get(colour) ?? 0) + solid.size[0] * solid.size[2] * 1.01);
      continue;
    }
    if (!hasCollider(solid) || solid.role === 'boundary' || solid.dynamic) continue;
    const s = collisionShape(solid);
    const [bottom, top] = heights(s);
    if (top < low || bottom > Math.max(head, rise)) continue;
    const ground = solid.role === 'ground';
    const slope = ground || solid.role === 'structure' ? slopeOf(s) : null;
    // Sunk ground (a stream bed) is darker.
    const sunk = top < floor - 0.4;
    const colour = sunk ? hexOf(mix(rgb(toneOf(map, material(solid))), [27, 20, 48], 0.3)) : toneOf(map, material(solid));
    if (ground && inPit(map, s.position[0], s.position[2]) && top < floor + MINIMAP.clutter) continue;
    if (ground && slope && slope.angle < MINIMAP.steepest) {
      // Low mounds of sand or earth are just ground; anything higher is a way up.
      const long = top - bottom > MINIMAP.rampRise;
      add(long ? 'ramp' : 'floor', sliceSolid(s, low, rise), colour, Math.min(top, rise), long ? slope.up : undefined);
      continue;
    }
    if (top <= knee) {
      // Down in the tunnels only their own rooms are drawn, never the slab under the whole map.
      if (levels[index].secret) continue;
      // Low clutter (kerb stones, planters' feet) is left out; floors, steps and paths are drawn.
      if (!ground && solid.role !== 'structure') continue;
      const poly = sliceSolid(s, bottom - 1, top + 1);
      add('floor', poly, colour, top);
      if (ground) area.set(colour, (area.get(colour) ?? 0) + polyArea(poly));
      continue;
    }
    // Stairs: every step up to the next level is a floor of its own, a little lighter than the last.
    if (ground && top <= rise && bottom < head) {
      add('step', sliceSolid(s, bottom - 1, top + 1), lighter(colour, (top - floor) * MINIMAP.heightTint), top);
      continue;
    }
    if (bottom >= head) continue;
    if (levels[index].secret && !insideRects(map.underground?.rects ?? [], s.position[0], s.position[2])) continue;
    const tall = top > floor + MINIMAP.cover;
    const poly = sliceSolid(s, knee, tall ? head : top);
    const size = polyArea(poly);
    if (size < MINIMAP.smallest) continue;
    const thin = size < MINIMAP.post && s.shape !== 'box';
    add(!tall ? 'cover' : thin ? 'post' : 'wall', poly, colour, top);
  }
  if (levels[index].secret)
    for (const [x0, z0, x1, z1] of map.underground?.rects ?? []) add('room', rectPoly([x0, z0, x1, z1]), TONES.dirt, floor);
  for (const p of map.ballPits ?? [])
    if (Math.abs(p.surface - floor) < 1.5) add('pit', rectPoly(p.rect), TONES.balls, p.surface);
  for (const p of map.bouncePads ?? [])
    if (Math.abs(p.position[1] - floor) < 1.5) add('pad', Array.from({ length: 16 }, (_, i) => [p.position[0] + Math.cos((i / 16) * Math.PI * 2) * p.radius, p.position[2] + Math.sin((i / 16) * Math.PI * 2) * p.radius]), '#f4d35e', p.position[1]);
  shapes.sort((p, q) => ORDER.indexOf(p.kind) - ORDER.indexOf(q.kind) || p.top - q.top);
  const base = [...area].sort((p, q) => q[1] - p[1])[0]?.[0] ?? TONES.concrete;
  return { area: areaOf(map), base, shapes };
}

/** Whether (x, z) is inside a convex outline. */
export function inPoly(p: readonly [number, number][], x: number, z: number): boolean {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i];
    const [x1, z1] = p[(i + 1) % p.length];
    const c = (x1 - x0) * (z - z0) - (z1 - z0) * (x - x0);
    if (Math.abs(c) < 1e-9) continue;
    if (sign && Math.sign(c) !== sign) return false;
    sign = Math.sign(c);
  }
  return true;
}

/** The last thing painted at (x, z), or null for the plain base (tests, and checks that nothing secret shows). */
export function shapeAt(l: LevelShapes, x: number, z: number): MapShape | null {
  for (let i = l.shapes.length - 1; i >= 0; i--) if (inPoly(l.shapes[i].poly, x, z)) return l.shapes[i];
  return null;
}
