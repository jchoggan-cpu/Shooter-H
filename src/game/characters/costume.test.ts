import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TEAM_COLORS } from '../../config/constants';
import { botVariant, type BotVariant } from './botVariants';
import { characterKit, type CharacterKit } from './characterKit';
import { CHARACTERS } from './characters';
import { buildLook, restVertices, type BuiltLook, type LookSpec } from './looks';
import { botLookSpec, CHARACTER_LOOKS } from './lookSpecs';

/** Nothing worn may hover: every solid piece touches the figure, and straps and belts lie on it all the way round. */

const kitPromise = (async () => {
  const buf = readFileSync(new URL('../../../public/models/ual_mannequin.glb', import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return characterKit(await new Promise<GLTF>((res, rej) => new GLTFLoader().parse(ab, '', res, rej)));
})();

const bot = (over: Partial<BotVariant>): LookSpec => botLookSpec({ ...botVariant(3), hat: 'none', antenna: 'none', backpack: 'none', goggles: false, ...over }, TEAM_COLORS.teal);
const specs: [string, LookSpec][] = [
  ...CHARACTERS.map((c): [string, LookSpec] => [c.id, CHARACTER_LOOKS[c.id]]),
  ['bot with goggles and a tank', bot({ goggles: true, backpack: 'tank', hat: 'beanie' })],
  ['bot with a jetpack', bot({ backpack: 'jetpack', hat: 'bucket' })],
  ['bot with a party hat', bot({ hat: 'party' })],
];

interface Tris {
  v: Float32Array;
  index: number[];
  /** Per vertex: which connected piece it belongs to. */
  piece: Int32Array;
}

/** The solid figure in the rest pose (or at the start of clip `pose`), split into connected pieces; the mannequin itself is piece 0. */
function figure(kit: CharacterKit, look: BuiltLook, pose?: string): Tris {
  const v: number[] = [];
  const index: number[] = [];
  for (const [g, from, count] of [[look.body, look.hairIndexCount, look.solidIndexCount] as const, ...look.extras.filter((e) => e.material !== 'glass').map((e) => [e.geometry, 0, e.geometry.index!.count] as const)]) {
    const base = v.length / 3;
    for (const x of restVertices(kit, look, g, pose)) v.push(x);
    for (let k = from; k < from + count; k++) index.push(g.index!.getX(k) + base);
  }
  const n = v.length / 3;
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const join = (a: number, b: number) => (up[find(b)] = find(a));
  // The mannequin comes first among the solid vertices (looks.ts); its own parts count as one.
  const first = Math.min(...index.slice(0, 3000));
  for (let i = first; i < first + kit.base.getAttribute('position').count; i++) join(first, i);
  const at = new Map<string, number>();
  for (const i of new Set(index)) {
    const key = [0, 1, 2].map((k) => Math.round(v[i * 3 + k] * 5000)).join();
    const j = at.get(key);
   
    if (j === undefined) at.set(key, i);
    else join(j, i);
  }
  for (let k = 0; k < index.length; k += 3) {
    join(index[k], index[k + 1]);
    join(index[k], index[k + 2]);
  }
  const root = find(first);
  return { v: new Float32Array(v), index, piece: Int32Array.from({ length: n }, (_, i) => (find(i) === root ? -1 : find(i))) };
}

/** Points spread over every triangle, no further than `step` apart. */
function scatter(f: Tris, step: number, visit: (x: number, y: number, z: number, piece: number) => void): void {
  for (let k = 0; k < f.index.length; k += 3) {
    const [a, b, c] = [f.index[k], f.index[k + 1], f.index[k + 2]];
    const p = (i: number, j: number) => f.v[i * 3 + j];
    const long = Math.max(...[[a, b], [b, c], [c, a]].map(([i, j]) => Math.hypot(p(i, 0) - p(j, 0), p(i, 1) - p(j, 1), p(i, 2) - p(j, 2))));
    const n = Math.max(1, Math.ceil(long / step));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const u = i / n;
        const w = j / n;
        const q = 1 - u - w;
        visit(p(a, 0) * q + p(b, 0) * u + p(c, 0) * w, p(a, 1) * q + p(b, 1) * u + p(c, 1) * w, p(a, 2) * q + p(b, 2) * u + p(c, 2) * w, f.piece[a]);
      }
  }
}

const cellOf = (x: number, y: number, z: number, s: number) => (Math.floor(x / s) + 500) * 1e6 + (Math.floor(y / s) + 500) * 1e3 + (Math.floor(z / s) + 500);

/** Pieces that touch neither the body nor anything that does (within about 1 to 2 cm), with where they are. */
function hovering(f: Tris): string[] {
  const S = 0.011;
  const cells = new Map<number, Set<number>>();
  const middle = new Map<number, [number, number, number, number]>();
  scatter(f, S * 0.8, (x, y, z, piece) => {
    const c = cellOf(x, y, z, S);
    const set = cells.get(c);
    if (set) set.add(piece);
    else cells.set(c, new Set([piece]));
    const m = middle.get(piece) ?? [0, 0, 0, 0];
    middle.set(piece, [m[0] + x, m[1] + y, m[2] + z, m[3] + 1]);
  });
  const links = new Map<number, Set<number>>();
  for (const [c, set] of cells)
    for (const dx of [0, 1e6, -1e6])
      for (const dy of [0, 1e3, -1e3])
        for (const dz of [0, 1, -1]) {
          const other = cells.get(c + dx + dy + dz);
          if (other) for (const a of set) for (const b of other) if (a !== b) (links.get(a) ?? links.set(a, new Set()).get(a)!).add(b);
        }
  const ok = new Set([-1]);
  const todo = [-1];
  while (todo.length) for (const b of links.get(todo.pop()!) ?? []) if (!ok.has(b)) ok.add(b) && todo.push(b);
  return [...middle].filter(([p]) => !ok.has(p)).map(([, m]) => `a piece at ${[0, 1, 2].map((k) => (m[k as 0] / m[3]).toFixed(2)).join(', ')}`);
}

describe('costumes on the real rig', () => {
  for (const [name, spec] of specs) {
    it(`${name}: nothing hovers`, async () => {
      const kit = await kitPromise;
      expect(hovering(figure(kit, buildLook(kit, spec)))).toEqual([]);
    });

    // Standing, walking and running too: legs apart, arms down (in the rest pose the legs nearly touch, which hides a
    // band stretched between them).
    it.each(['rest', 'Idle', 'Walk', 'Sprint'])(`${name}: straps lie on the body, %s`, async (pose) => {
      const kit = await kitPromise;
      const look = buildLook(kit, spec);
      const f = figure(kit, look, pose === 'rest' ? undefined : pose);
      const strapVertex = new Set<number>();
      for (const [from, count] of look.straps) for (let i = from; i < from + count; i++) strapVertex.add(i);
      const S = 0.02;
      const near = new Map<number, number[]>();
      const rest = { ...f, index: f.index.filter((_, k) => !strapVertex.has(f.index[k - (k % 3)])) };
      scatter(rest, 0.015, (x, y, z) => {
        const c = cellOf(x, y, z, S);
        const list = near.get(c);
        if (list) list.push(x, y, z);
        else near.set(c, [x, y, z]);
      });
      let worst = 0;
      let where = '';
      for (const i of strapVertex) {
        const [x, y, z] = [f.v[i * 3], f.v[i * 3 + 1], f.v[i * 3 + 2]];
        let best = Infinity;
        for (let r = 0; r <= 5 && best > r * S; r++)
          for (let a = -r; a <= r; a++)
            for (let b = -r; b <= r; b++)
              for (let c = -r; c <= r; c++) {
                if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue;
                const l = near.get(cellOf(x + a * S, y + b * S, z + c * S, S)) ?? [];
                for (let k = 0; k < l.length; k += 3) best = Math.min(best, Math.hypot(l[k] - x, l[k + 1] - y, l[k + 2] - z));
              }
        if (best > worst) {
          worst = best;
          where = [x, y, z].map((q) => q.toFixed(2)).join(', ');
        }
      }
      // The strap's own thickness (up to 2.8 cm) and a stretch across a hollow; the hoops this caught stood 7-19 cm off.
      expect(worst, `at ${where}`).toBeLessThan(0.05);
    });
  }
});
