import type { GameMap, Rect, Solid } from './mapTypes';
import { surfaceHeightAt } from './surface';

/**
 * Building tunnels and holes in the ground, pure. A map with tunnels cuts its lawn into slabs round the holes
 * (`slabsAround`), lays a deep floor under everything, and walls in the open rectangles (`tunnelWalls`).
 */

const uniq = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);

/** Splits `outer` into rectangles covering everything but `holes`, merged into long strips. */
export function slabsAround(outer: Rect, holes: readonly Rect[]): Rect[] {
  const xs = uniq([outer[0], outer[2], ...holes.flatMap((h) => [h[0], h[2]])]).filter((x) => x >= outer[0] && x <= outer[2]);
  const zs = uniq([outer[1], outer[3], ...holes.flatMap((h) => [h[1], h[3]])]).filter((z) => z >= outer[1] && z <= outer[3]);
  const open = (x: number, z: number) => holes.some((h) => x > h[0] && x < h[2] && z > h[1] && z < h[3]);
  const out: Rect[] = [];
  let above: Rect[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    const row: Rect[] = [];
    let from = -1;
    for (let i = 0; i + 1 < xs.length; i++) {
      const hole = open((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2);
      if (!hole && from < 0) from = i;
      if (from >= 0 && (hole || i + 2 === xs.length)) {
        row.push([xs[from], zs[j], xs[hole ? i : i + 1], zs[j + 1]]);
        from = -1;
      }
    }
    // Carry a strip on down when the row above has the same width.
    const next: Rect[] = [];
    for (const r of row) {
      const same = above.find((a) => a[0] === r[0] && a[2] === r[2]);
      if (same) {
        same[3] = r[3];
        next.push(same);
      } else {
        out.push(r);
        next.push(r);
      }
    }
    above = next;
  }
  return out;
}

/** Whether (x, z) is inside any of the rectangles (edges count). */
export const insideRects = (rects: readonly Rect[], x: number, z: number, margin = 0) => rects.some((r) => x >= r[0] - margin && x <= r[2] + margin && z >= r[1] - margin && z <= r[3] + margin);

/**
 * Walls round the union of `rects` (rooms and corridors that touch or overlap), `thick` m deep outside it, from `y0` to
 * `y1`. Straight runs are one box each; along z they reach past the corners, so no corner has a gap.
 */
export function tunnelWalls(id: string, material: string, rects: readonly Rect[], y0: number, y1: number, thick = 0.4): Solid[] {
  const xs = uniq(rects.flatMap((r) => [r[0], r[2]]));
  const zs = uniq(rects.flatMap((r) => [r[1], r[3]]));
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i + 1 < xs.length && j + 1 < zs.length && insideRects(rects, (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2);
  const out: Solid[] = [];
  const box = (x0: number, z0: number, x1: number, z1: number) =>
    out.push({ id: `${id}${out.length}`, role: 'structure', shape: 'box', material, position: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0], castShadow: false });
  // Along x (walls facing north or south), then along z.
  for (let j = 0; j < zs.length; j++)
    for (const side of [0, 1]) {
      let from = -1;
      for (let i = 0; i < xs.length; i++) {
        const wall = i + 1 < xs.length && (side ? inside(i, j - 1) && !inside(i, j) : inside(i, j) && !inside(i, j - 1));
        if (wall && from < 0) from = i;
        if (!wall && from >= 0) {
          box(xs[from], side ? zs[j] : zs[j] - thick, xs[i], side ? zs[j] + thick : zs[j]);
          from = -1;
        }
      }
    }
  for (let i = 0; i < xs.length; i++)
    for (const side of [0, 1]) {
      let from = -1;
      for (let j = 0; j < zs.length; j++) {
        const wall = j + 1 < zs.length && (side ? inside(i - 1, j) && !inside(i, j) : inside(i, j) && !inside(i - 1, j));
        if (wall && from < 0) from = j;
        if (!wall && from >= 0) {
          // Past an outside corner only (never into a neighbouring corridor).
          const reach = (z: number, dir: number) => (insideRects(rects, side ? xs[i] + thick / 2 : xs[i] - thick / 2, z + (dir * thick) / 2) ? 0 : dir * thick);
          box(side ? xs[i] : xs[i] - thick, zs[from] + reach(zs[from], -1), side ? xs[i] + thick : xs[i], zs[j] + reach(zs[j], 1));
          from = -1;
        }
      }
    }
  return out;
}

/** Problems with a map's underground: every open spot has the tunnel floor, and all of it hangs together. */
export function undergroundProblems(map: GameMap): string[] {
  const u = map.underground;
  if (!u) return [];
  const out: string[] = [];
  if (!(u.floor < u.below && u.below < 0)) out.push('underground needs floor < below < 0');
  for (const [i, r] of u.rects.entries()) {
    if (!r.every(Number.isFinite) || !(r[2] - r[0] >= 1.6 && r[3] - r[1] >= 1.6)) out.push(`tunnel ${i} is narrower than 1.6 m`);
    const y = surfaceHeightAt(map, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2, u.below);
    if (y === undefined || Math.abs(y - u.floor) > 0.05) out.push(`tunnel ${i} has no floor at ${u.floor}`);
  }
  const reached = new Set([0]);
  const queue = [0];
  while (queue.length) {
    const a = u.rects[queue.pop()!];
    u.rects.forEach((b, j) => {
      const wide = Math.max(Math.min(a[2], b[2]) - Math.max(a[0], b[0]), Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      const touch = Math.min(a[2], b[2]) >= Math.max(a[0], b[0]) - 1e-6 && Math.min(a[3], b[3]) >= Math.max(a[1], b[1]) - 1e-6;
      if (!reached.has(j) && touch && wide >= 1.2) {
        reached.add(j);
        queue.push(j);
      }
    });
  }
  if (reached.size !== u.rects.length) out.push('the tunnels are not all joined up');
  return out;
}
