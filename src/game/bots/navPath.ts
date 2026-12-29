import { ESCALATOR, NAV } from '../../config/constants';
import { cellAt, DIRS, type NavGrid } from './navGrid';

/**
 * Path-finding on the nav grid (pure): A* over the 8-connected nodes, then string-pulling so bots walk straight
 * lines instead of a staircase of cell centres. All scratch memory is allocated once per grid and reused, so a
 * search allocates nothing.
 */

const SQRT2 = Math.SQRT2;

export class NavSearch {
  private readonly g: Float32Array;
  private readonly parent: Int32Array;
  /** Search generation a node was last touched / closed in (so nothing needs clearing between searches). */
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private heapNode: Int32Array;
  private heapF: Float32Array;
  private gen = 0;
  private size = 0;
  /** Nodes expanded by the latest search (for tests and timing). */
  expanded = 0;

  constructor(private readonly grid: NavGrid) {
    const n = grid.count;
    this.g = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heapNode = new Int32Array(Math.max(64, n * 2));
    this.heapF = new Float32Array(this.heapNode.length);
  }

  private h(a: number, b: number): number {
    const gr = this.grid;
    const dx = Math.abs(gr.x[a] - gr.x[b]);
    const dz = Math.abs(gr.z[a] - gr.z[b]);
    return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz) + Math.abs(gr.y[a] - gr.y[b]);
  }

  private push(node: number, f: number) {
    if (this.size >= this.heapNode.length) {
      const nn = new Int32Array(this.heapNode.length * 2);
      nn.set(this.heapNode);
      const nf = new Float32Array(nn.length);
      nf.set(this.heapF);
      this.heapNode = nn;
      this.heapF = nf;
    }
    let i = this.size++;
    const hn = this.heapNode;
    const hf = this.heapF;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= f) break;
      hn[i] = hn[p];
      hf[i] = hf[p];
      i = p;
    }
    hn[i] = node;
    hf[i] = f;
  }

  private pop(): number {
    const hn = this.heapNode;
    const hf = this.heapF;
    const top = hn[0];
    const size = --this.size;
    if (size > 0) {
      const node = hn[size];
      const f = hf[size];
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= size) break;
        if (c + 1 < size && hf[c + 1] < hf[c]) c++;
        if (hf[c] >= f) break;
        hn[i] = hn[c];
        hf[i] = hf[c];
        i = c;
      }
      hn[i] = node;
      hf[i] = f;
    }
    return top;
  }

  /**
   * Shortest walk from node `start` to node `goal`; writes the nodes (start first) into `out` and returns how many,
   * or 0 when there is no path (or it would not fit in `out`, or the search exceeds `maxExpansions`).
   */
  find(start: number, goal: number, out: Int32Array, maxExpansions: number = NAV.maxExpansions): number {
    const gr = this.grid;
    this.expanded = 0;
    if (start < 0 || goal < 0 || !gr.reachable[start] || !gr.reachable[goal]) return 0;
    if (start === goal) {
      out[0] = start;
      return 1;
    }
    const gen = ++this.gen;
    this.size = 0;
    this.g[start] = 0;
    this.parent[start] = -1;
    this.seen[start] = gen;
    this.push(start, this.h(start, goal));
    while (this.size > 0) {
      const a = this.pop();
      if (this.closed[a] === gen) continue;
      this.closed[a] = gen;
      if (a === goal) break;
      if (++this.expanded > maxExpansions) return 0;
      const ga = this.g[a];
      for (let d = 0; d < 8; d++) {
        const b = gr.adj[a * 8 + d];
        if (b < 0 || this.closed[b] === gen) continue;
        let step = (d & 1 ? SQRT2 : 1) * gr.cell + Math.abs(gr.y[b] - gr.y[a]);
        // Against an escalator's steps takes longer (with them counts as plain ground, so `h` never overestimates).
        if (gr.belt && gr.belt[a] && gr.belt[a] * DIRS[d][0] < 0) step *= ESCALATOR.againstCost;
        const gb = ga + step;
        if (this.seen[b] === gen && gb >= this.g[b]) continue;
        this.seen[b] = gen;
        this.g[b] = gb;
        this.parent[b] = a;
        this.push(b, gb + this.h(b, goal));
      }
    }
    if (this.closed[goal] !== gen) return 0;
    let n = 0;
    for (let v = goal; v >= 0; v = this.parent[v]) n++;
    if (n > out.length) return 0;
    let i = n;
    for (let v = goal; v >= 0; v = this.parent[v]) out[--i] = v;
    return n;
  }
}

/**
 * Whether a bot can walk the straight line between nodes a and b: the line (and two parallel lines `halfWidth`
 * either side of it, for the bot's shoulders) is stepped through in short samples, and every move from one cell
 * into the next must follow a grid link, so the line never leaves walkable floor, jumps a ledge or crosses a wall.
 */
export function clearLine(g: NavGrid, a: number, b: number, halfWidth = 0.25): boolean {
  const ax = g.x[a];
  const az = g.z[a];
  const bx = g.x[b];
  const bz = g.z[b];
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 1e-6) return true;
  const px = -(bz - az) / len;
  const pz = (bx - ax) / len;
  for (const off of [0, -halfWidth, halfWidth]) {
    const end = walkLine(g, a, ax, az, ax + px * off, az + pz * off);
    if (end < 0) return false;
    const reached = walkLine(g, end, ax + px * off, az + pz * off, bx + px * off, bz + pz * off);
    if (reached < 0) return false;
    if (off === 0 && reached !== b) return false;
  }
  return true;
}

/** Steps from node `from` (standing at (x0, z0)) to (x1, z1) along grid links; returns the node it ends on, or -1. */
function walkLine(g: NavGrid, from: number, x0: number, z0: number, x1: number, z1: number): number {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const steps = Math.max(1, Math.ceil(len / (g.cell * 0.25)));
  let cur = from;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const c = cellAt(g, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
    if (c < 0) return -1;
    const cc = g.cellOf[cur];
    if (c === cc) continue;
    const dx = (c % g.cols) - (cc % g.cols);
    const dz = Math.floor(c / g.cols) - Math.floor(cc / g.cols);
    if (Math.abs(dx) > 1 || Math.abs(dz) > 1) return -1;
    let next = -1;
    for (let d = 0; d < 8; d++)
      if (DIRS[d][0] === dx && DIRS[d][1] === dz) {
        next = g.adj[cur * 8 + d];
        break;
      }
    if (next < 0) return -1;
    cur = next;
  }
  return cur;
}

/**
 * String-pulls a node path into waypoints: from each kept point, skip ahead to the farthest node (up to `lookahead`
 * nodes on) still in a clear straight line. Writes x, y, z per waypoint into `out` (the start node is left out:
 * the bot is already there) and returns the number of waypoints.
 */
export function smoothPath(g: NavGrid, nodes: Int32Array, n: number, out: Float32Array, lookahead = 24): number {
  let count = 0;
  const max = Math.floor(out.length / 3);
  let anchor = 0;
  while (anchor < n - 1 && count < max) {
    let j = anchor + 1;
    const limit = Math.min(n - 1, anchor + lookahead);
    while (j < limit && clearLine(g, nodes[anchor], nodes[j + 1])) j++;
    const v = nodes[j];
    out[count * 3] = g.x[v];
    out[count * 3 + 1] = g.y[v];
    out[count * 3 + 2] = g.z[v];
    count++;
    anchor = j;
  }
  return count;
}
