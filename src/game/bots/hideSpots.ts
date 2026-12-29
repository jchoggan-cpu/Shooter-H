import { HIDE } from '../../config/constants';
import { DIRS, type NavGrid } from './navGrid';

/**
 * Good places to hide, worked out from the nav grid alone (pure): corners and nooks with something solid close by and
 * short views in every direction. Scored a few hundred nodes a step (`step`), then the best ones that keep
 * `HIDE.spotApart` from each other are kept. The same for a map every round, so it is cached per grid.
 */
export interface HideSpot {
  x: number;
  y: number;
  z: number;
  /** 0 (out in the open) .. 1 (tucked away). */
  score: number;
  /** A point on the most open side, to keep an eye on. */
  lookX?: number;
  lookZ?: number;
}

/**
 * Whether the way on from node `n` in direction `d` is a ledge: nothing to hide behind there, only a floor further down.
 * (The cell right on an edge has no node of its own, so the one after it is asked then.)
 */
function dropsAway(g: NavGrid, n: number, d: number): boolean {
  const c = g.cellOf[n];
  for (let k = 1; k <= 2; k++) {
    const ix = (c % g.cols) + DIRS[d][0] * k;
    const iz = Math.floor(c / g.cols) + DIRS[d][1] * k;
    if (ix < 0 || iz < 0 || ix >= g.cols || iz >= g.rows) return false;
    const cell = iz * g.cols + ix;
    if (g.cellStart[cell] === g.cellStart[cell + 1]) continue;
    let lower = false;
    for (let m = g.cellStart[cell]; m < g.cellStart[cell + 1]; m++) {
      const dy = g.y[m] - g.y[n];
      if (dy > -0.4 && dy < 2) return false; // the same floor behind something, or something to duck behind
      if (dy <= -0.4) lower = true;
    }
    return lower;
  }
  return false;
}

/** How tucked away node `n` is: short views (steps to the first thing in the way, 8 directions) and blocked sides. */
export function spotScore(g: NavGrid, n: number, look: number = HIDE.spotLook): number {
  let open = 0;
  let sides = 0;
  for (let d = 0; d < 8; d++) {
    let at = n;
    let k = 0;
    while (k < look) {
      const next = g.adj[at * 8 + d];
      if (next < 0) {
        if (dropsAway(g, at, d)) k = look; // seen from all over
        break;
      }
      at = next;
      k++;
    }
    open += k / look;
    if (k === 0) sides++;
  }
  // Up to five blocked sides is a nook; more is a dead-end slot, no better.
  return (1 - open / 8) * 0.7 + (Math.min(sides, 5) / 5) * 0.3;
}

/** The node furthest along the longest straight way out of `n` (up to a few cells). */
function openSide(g: NavGrid, n: number): number {
  let best = n;
  let bestK = 0;
  for (let d = 0; d < 8; d++) {
    let at = n;
    let k = 0;
    while (k < 6 && g.adj[at * 8 + d] >= 0) {
      at = g.adj[at * 8 + d];
      k++;
    }
    if (k > bestK) {
      bestK = k;
      best = at;
    }
  }
  return best;
}

export class HideSpotFinder {
  spots: HideSpot[] = [];
  done = false;
  private next = 0;
  private readonly nodes: number[] = [];
  private readonly scores: Float32Array;

  constructor(readonly grid: NavGrid) {
    this.scores = new Float32Array(grid.count);
  }

  /** Scores up to `count` more nodes; the last call picks the spots. Returns whether it is done. */
  step(count: number = HIDE.nodesPerStep): boolean {
    if (this.done) return true;
    const g = this.grid;
    const end = Math.min(g.count, this.next + count);
    for (; this.next < end; this.next++) {
      // (Nor on an escalator: it would carry them off.)
      if (!g.reachable[this.next] || g.belt?.[this.next]) continue;
      this.scores[this.next] = spotScore(g, this.next);
      this.nodes.push(this.next);
    }
    if (this.next < g.count) return false;
    this.nodes.sort((a, b) => this.scores[b] - this.scores[a] || a - b);
    for (const n of this.nodes) {
      if (this.spots.length >= HIDE.spots) break;
      if (this.spots.some((s) => Math.hypot(s.x - g.x[n], s.z - g.z[n], (s.y - g.y[n]) * 2) < HIDE.spotApart)) continue;
      const out = openSide(g, n);
      this.spots.push({ x: g.x[n], y: g.y[n], z: g.z[n], score: this.scores[n], lookX: g.x[out], lookZ: g.z[out] });
    }
    this.nodes.length = 0;
    this.done = true;
    return true;
  }
}

const finders = new WeakMap<NavGrid, HideSpotFinder>();
export function hideSpotFinder(g: NavGrid): HideSpotFinder {
  let f = finders.get(g);
  if (!f) finders.set(g, (f = new HideSpotFinder(g)));
  return f;
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * The spot (index) a bot at `from` goes for, or -1: tucked away, far from the `seekers` it knows of, not where another
 * bot is hiding (`taken`), within `reach` m, and never past a seeker. `share`: picks among this share of the good ones.
 */
export function chooseSpot(spots: readonly HideSpot[], from: Point, seekers: readonly Point[], taken: readonly Point[], reach: number, share: number, rand: () => number): number {
  const good: { i: number; v: number }[] = [];
  next: for (const [i, s] of spots.entries()) {
    const d = Math.hypot(s.x - from.x, s.z - from.z, s.y - from.y);
    if (d > reach || taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z, t.y - s.y) < HIDE.spotApart)) continue;
    let v = s.score;
    for (const k of seekers) {
      const away = Math.hypot(s.x - k.x, s.z - k.z, s.y - k.y);
      // Never towards them: closer to them than to here, or in their direction.
      const kd = Math.hypot(k.x - from.x, k.z - from.z) || 1;
      if (away < d || ((s.x - from.x) * (k.x - from.x) + (s.z - from.z) * (k.z - from.z)) / (kd * (d || 1)) > 0.6) continue next;
      v += Math.min(away, 40) / 80;
    }
    good.push({ i, v });
  }
  if (!good.length) return -1;
  good.sort((a, b) => b.v - a.v || a.i - b.i);
  const n = Math.max(1, Math.ceil(Math.min(good.length, 24) * share));
  return good[Math.floor(rand() * n) % n].i;
}
