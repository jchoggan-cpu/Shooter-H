import { Box3, BufferGeometry, Frustum, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Sphere, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CHARACTER } from '../../../config/constants';
import { hasCollider, type GameMap, type Solid } from '../mapTypes';
import { worldAabb } from '../mapGeometry';
import { MAPS } from '../maps';
import { ATLAS_SIZE, GAMES, tile, TILES, WHITE_PX } from './atlas';
import { assemble, placeMatrix } from './assemble';
import { CAROUSEL, carouselAngle, carouselBob, carouselFence, carouselPlace, carouselProxy, carouselRider, carouselTurning, RIDERS } from './carousel';
import { escalatorKit, stepsKit, treadOver } from './escalator';
import { pickStep, startDetail } from './detailBuild';
import { Kit, Pool, type DetailLevel } from './geoKit';
import { PROPS } from './props';
import { canWrite, letter } from './strokeFont';
import { couldSee } from './seen';

const LEVELS: DetailLevel[] = [-1, 0, 1, 2];
const detailed = MAPS.filter((m) => m.detail);

/** Share of triangles whose winding agrees with their vertex normals (inside-out faces would be invisible). */
function facing(p: Pool): number {
  const at = (l: ArrayLike<number>, i: number, n = 3) => new Vector3(l[i * n], l[i * n + 1], l[i * n + 2]);
  let good = 0;
  let all = 0;
  const index = [...p.base, ...p.fine];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    const n = at(p.pos, b).sub(at(p.pos, a)).cross(at(p.pos, c).sub(at(p.pos, a)));
    if (n.length() < 1e-9) continue;
    all++;
    if (n.dot(at(p.nor, a, 4).add(at(p.nor, b, 4)).add(at(p.nor, c, 4))) > 0) good++;
  }
  return all ? good / all : 1;
}
const sound = (p: Pool) => {
  expect(p.pos.every(Number.isFinite)).toBe(true);
  expect(p.pos.length / 3).toBe(p.vertices);
  expect(p.nor.length / 4).toBe(p.vertices);
  expect(p.col.length / 4).toBe(p.vertices);
  expect(p.uv.length / 2).toBe(p.vertices);
  expect(p.surf.length / 4).toBe(p.vertices);
  const index = [...p.base, ...p.fine, ...p.distant];
  expect(index.every((i) => i >= 0 && i < p.vertices)).toBe(true);
};

/** Everything drawn (low tier's models, so nothing hides behind close-up parts), as meshes to look down on. */
const drawnCache = new Map<string, { mesh: Mesh; box: Box3 }[]>();
function drawnOf(map: GameMap): { mesh: Mesh; box: Box3 }[] {
  let list = drawnCache.get(map.id);
  if (list) return list;
  list = [];
  const put = (p: Pool, m: Matrix4) => {
    if (!p.base.length) return;
    const g = new Pool().appended(p, m).proxy();
    g.computeBoundingBox();
    list!.push({ mesh: new Mesh(g, new MeshBasicMaterial()), box: g.boundingBox! });
  };
  for (const m of assemble(map.detail!.props, 0).models) for (const at of m.matrices) (put(m.kit.solid, at), put(m.kit.glass, at));
  for (const e of map.detail!.escalators ?? []) {
    const at = placeMatrix(e.position, e.dir > 0 ? 0 : Math.PI);
    put(escalatorKit(e, 0).solid, at);
    put(stepsKit(e, 0).solid, at);
  }
  for (const c of map.detail!.carousels ?? []) put(carouselTurning(0).solid, placeMatrix(c.position));
  drawnCache.set(map.id, list);
  return list;
}
/**
 * How well what is drawn shows a collider: the best share, over a look from above and from each side (6 x 6 rays each),
 * of rays that meet something drawn near that face, and how far short of the collider's top everything drawn stays.
 */
function shown(s: Solid, drawn: { mesh: Mesh; box: Box3 }[]): { share: number; short: number } {
  const b = worldAabb(s);
  const lo = new Vector3(...b.min);
  const hi = new Vector3(...b.max);
  const size = hi.clone().sub(lo);
  const near = drawn.filter(({ box }) => box.min.x < hi.x && box.max.x > lo.x && box.min.z < hi.z && box.max.z > lo.z && box.min.y < hi.y && box.max.y > lo.y).map((d) => d.mesh);
  const ray = new Raycaster();
  let [share, top] = [0, -Infinity];
  for (const [axis, way] of [['y', -1], ['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
    const [p, q] = (['x', 'y', 'z'] as const).filter((a) => a !== axis);
    let hit = 0;
    for (let i = 0; i < 36; i++) {
      const from = lo.clone();
      from[p] += (((i % 6) + 0.5) / 6) * size[p];
      from[q] += ((Math.floor(i / 6) + 0.5) / 6) * size[q];
      from[axis] = way > 0 ? lo[axis] - 0.3 : hi[axis] + 0.3;
      ray.set(from, new Vector3().setComponent('xyz'.indexOf(axis), way));
      ray.far = 0.3 + Math.max(0.3, size[axis] / 2);
      const h = ray.intersectObjects(near, false)[0];
      if (h) hit++;
      if (axis === 'y' && h) top = Math.max(top, h.point.y);
      else if (h) top = Math.max(top, Math.min(hi.y, h.point.y + size.y / 12));
    }
    share = Math.max(share, hit / 36);
  }
  return { share, short: hi.y - top };
}

describe('picture sheet', () => {
  it('fits every tile on the sheet, none overlapping another or the white corner', () => {
    const list = Object.entries(TILES);
    for (const [id, [x, y, w, h]] of list) {
      expect(x + w, id).toBeLessThanOrEqual(ATLAS_SIZE);
      expect(y + h, id).toBeLessThanOrEqual(ATLAS_SIZE - WHITE_PX);
      for (const [other, [a, b, c, d]] of list) if (other !== id) expect(x < a + c && a < x + w && y < b + d && b < y + h, `${id} over ${other}`).toBe(false);
    }
    expect(() => tile('nothing')).toThrow();
  });
});

describe('modelling kit', () => {
  it('makes every shape face outwards', () => {
    const shapes: Record<string, (k: Kit) => void> = {
      box: (k) => k.box(1, 2, 3, 0.1, 0.2, 0.3, 0.1),
      plainBox: (k) => k.box(1, 1, 1, 0, 0, 0, 0),
      lathe: (k) => k.lathe([[0, 0], [1, 0], [1, 0], [0.6, 1], [0, 1.4]]),
      cyl: (k) => k.cyl(1, 0.5, 2),
      ball: (k) => k.ball(1, 2, 0.5),
      tube: (k) => k.tube([[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]], 0.1),
      ring: (k) => k.ring(1, 0.1),
      extrude: (k) => k.extrude([[-1, -1], [1, -1], [1, 1], [-1, 1]], -1, 1, true),
      panel: (k) => k.panel(1, 1),
      flat: (k) => k.flat(1, 1),
      sheet: (k) => k.sheet([[[0, 0, 0], [1, 0, 0]], [[0, 1, 0], [1, 1, 0]]]),
    };
    for (const [name, draw] of Object.entries(shapes)) {
      const k = new Kit(2);
      draw(k);
      sound(k.solid);
      expect(facing(k.solid), name).toBeGreaterThan(0.999);
    }
  });

  it('leaves close-up parts out on the low tier and never draws them as base elsewhere', () => {
    for (const l of LEVELS) {
      const k = new Kit(l);
      k.fine(() => k.box(1, 1, 1));
      expect(k.solid.base.length).toBe(0);
      expect(k.solid.fine.length > 0).toBe(l > 0);
    }
  });
});

describe('sign lettering', () => {
  it('writes words left to right within their width', () => {
    for (const script of [false, true]) {
      const w = letter('Loose Threads', 0.6, script);
      const xs = w.strokes.flat().map((p) => p[0]);
      expect(Math.min(...xs)).toBeGreaterThan(-0.2);
      expect(Math.max(...xs)).toBeLessThan(w.width + 0.25);
    }
    expect(canWrite('Scoop Loop', true)).toBe(true);
    expect(canWrite('Ünique', false)).toBe(false);
  });
});

describe.each(detailed.map((m) => [m.id, m] as const))('detail props of %s', (_, map) => {
  const props = map.detail!.props;

  it('uses known props, inside the map, with letters the signs can draw', () => {
    for (const p of props) {
      expect(PROPS[p.kind], p.kind).toBeDefined();
      expect(p.position.every(Number.isFinite)).toBe(true);
      expect(Math.max(Math.abs(p.position[0]), Math.abs(p.position[2]))).toBeLessThan(map.size / 2);
      if (p.kind === 'sign') expect(canWrite(p.text!, p.style === 'script'), p.text).toBe(true);
    }
  });

  it.each(LEVELS)('builds sound meshes at level %i, faces outwards, within budget', (level) => {
    const { groups, models } = assemble(props, level);
    for (const m of models) {
      sound(m.kit.solid);
      sound(m.kit.glass);
      expect(facing(m.kit.solid), `${m.kind} is inside out`).toBeGreaterThan(level < 0 ? 0.9 : 0.93);
      // Paint is tested against these triangle by triangle.
      expect(m.kit.solid.base.length / 3, `${m.kind} is too fine to test paint against`).toBeLessThan(12_500);
    }
    const total = groups.reduce((a, g) => a + g.solid.triangles + g.glass.triangles, 0);
    const closest = Math.max(...groups.map((g) => g.solid.triangles));
    const always = groups.reduce((a, g) => a + (g.solid.base.length + g.glass.base.length) / 3, 0);
    console.log(map.id, 'level', level, 'groups', groups.length, 'models', models.length, 'triangles', Math.round(total), 'always', Math.round(always), 'biggest group', closest);
    const by = new Map<string, number>();
    for (const m of models) by.set(m.kind, (by.get(m.kind) ?? 0) + (m.kit.solid.base.length / 3) * m.matrices.length);
    console.log([...by].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => `${k} ${n}`).join(', '));
    console.log(groups.map((g) => `${g.id} ${Math.round(g.solid.base.length / 3)}+${Math.round(g.solid.fine.length / 3)}`).join(', '));
    // The busiest shop with all its goods, seen from inside it.
    expect(closest).toBeLessThan([12_000, 20_000, 45_000, 100_000][level + 1]);
    expect(groups.length).toBeLessThanOrEqual(90);
    expect(always).toBeLessThan([120_000, 220_000, 290_000, 440_000][level + 1]);
  });

  it('draws a bounded number of triangles from anywhere, on every tier', { timeout: 60_000 }, () => {
    // Feet and yaw (0 looks along -z, π/2 along -x): the atrium's long views, walkways, shops, stores.
    const views: [string, number, number, number, number, number][] = [
      ['atrium', -19, 0, 9, -1.57, 0.12],
      ['carousel', -6.2, 0, 6.6, -0.85, 0.1],
      ['escalator foot', -29.4, 0, -3.2, -1.57, 0.25],
      ['floor 2 rail', -10, 5, 8, -0.8, -0.2],
      ['floor 3 rail', 0, 10, 8, 0, -0.5],
      ['bridge', 0, 5, 5, 0, 0],
      ['shoe shop', 20, 0, -12.6, 0, 0],
      ['arcade', -20, 10, -12.6, -0.1, 0],
      ['store', -31.5, 0, 0, -1.57, 0],
    ];
    const lines: string[] = [];
    const camera = new Vector3();
    const kept: number[] = [];
    for (const tier of ['low', 'medium', 'high'] as const) {
      const { out, build } = startDetail(map.detail!, tier, new Texture(), () => () => {}, () => camera);
      for (const _ of build);
      for (const [name, x, y, z, yaw, pitch] of views) {
        const cam = new PerspectiveCamera(75, 16 / 9, 0.1, 600);
        cam.position.set(x, y + 1.6, z);
        cam.rotation.set(pitch, yaw, 0, 'YXZ');
        cam.updateMatrixWorld();
        const seen = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        let n = 0;
        for (const c of out.chunks) {
          if (!seen.intersectsSphere(c.box.getBoundingSphere(new Sphere())) || (map.detail!.cull && !couldSee(cam.position, c.box, map.detail!.cull, c.room))) continue;
          const at = pickStep(c.meshes, c.to, c.box.distanceToPoint(cam.position));
          if (at >= 0) n += c.meshes[at]!.geometry.index!.count / 3;
        }
        lines.push(`${tier} ${name} ${Math.round(n / 1000)}k`);
        expect.soft(n, `${name} on ${tier}`).toBeLessThan({ low: 70_000, medium: 105_000, high: 310_000 }[tier]);
      }
      let bytes = 0;
      out.root.traverse((o) => {
        const g = (o as Mesh).geometry as BufferGeometry | undefined;
        if (g) bytes += Object.values(g.attributes).reduce((a, b) => a + b.array.byteLength, g.index!.array.byteLength);
      });
      kept.push(bytes / 1e6);
      out.dispose();
    }
    lines.push(`geometry kept, MB: ${kept.map((b) => b.toFixed(1)).join(' / ')}`);
    console.log(lines.join('; '));
  });

  it('builds bit by bit: no long freeze, and it ends up with every group and surface once', { timeout: 60_000 }, () => {
    const seen: number[] = [];
    let [added, removed] = [0, 0];
    const { out, build } = startDetail(map.detail!, 'medium', new Texture(), () => (added++, () => void removed++), () => new Vector3());
    let t = performance.now();
    let plain: { ms: number; surfaces: number } | null = null;
    for (const _ of build) {
      seen.push(performance.now() - t);
      if (out.standing && !plain) {
        // Everything is drawn and met by paint and sight before anything finer is built (a round waits for this).
        plain = { ms: seen.reduce((x, y) => x + y), surfaces: added };
        for (const c of out.chunks) expect(c.meshes.some(Boolean), c.id).toBe(true);
        expect(removed).toBe(0);
        console.log('plain versions stand after', plain.ms.toFixed(0), 'ms,', added, 'surfaces');
      }
      t = performance.now();
    }
    expect(seen.length).toBeGreaterThan(500);
    // About 1 ms each here; one slow one may be the machine's doing, a few would be the code's.
    expect(seen.filter((ms) => ms > 50).length).toBeLessThan(3);
    for (const c of out.chunks) expect(c.meshes.every(Boolean), c.id).toBe(true);
    // The finer shapes took the plain ones' places: as many in use at the end, give or take glass left off afar.
    expect(plain!.surfaces).toBeGreaterThan(200);
    expect(added - removed).toBeGreaterThanOrEqual(plain!.surfaces);
    out.dispose();
    expect(removed).toBe(added);
  });

  it('draws the plainer version while the finer one is not built yet, and nothing past the last step', () => {
    const [a, b, c] = ['a', 'b', 'c'];
    expect(pickStep([a, b, c], [5, 17, 34], 3)).toBe(0);
    expect(pickStep([undefined, b, c], [5, 17, 34], 3)).toBe(1);
    expect(pickStep([undefined, undefined, c], [5, 17, 34], 3)).toBe(2);
    expect(pickStep([a, undefined, undefined], [5, 17, 34], 20)).toBe(0);
    expect(pickStep([a, b, c], [5, 17, 34], 40)).toBe(-1);
  });

  it('hides only what floors and shop fronts really hide', () => {
    const cull = map.detail!.cull;
    if (!cull) return;
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
    const room = { z: -12, dir: -1 as const, floor: 0 };
    const shop = box(-10, 10, 0, 4, -21, -12);
    expect(couldSee({ x: 0, y: 1.6, z: -9 }, shop, cull, room), 'from the walkway').toBe(true);
    expect(couldSee({ x: 0, y: 1.6, z: -18 }, shop, cull, room), 'from inside').toBe(true);
    expect(couldSee({ x: 20, y: 1.6, z: -18 }, shop, cull, room), 'from the shop next door').toBe(false);
    expect(couldSee({ x: 0, y: 6.6, z: 6 }, shop, cull, room), 'down through the atrium').toBe(true);
    expect(couldSee({ x: 0, y: 6.6, z: -11 }, shop, cull, room), 'through a floor').toBe(false);
  });

  /** Drawn things people could walk into have a collider: nothing solid-looking sticks out of the solids by much. */
  it('matches its colliders: nothing below head height sticks far out of a solid', () => {
    const boxes = map.solids.filter((s) => hasCollider(s)).map((s) => worldAabb(s));
    // Flat things on floors and walls, thin trims, things hung overhead; balls to wade through and curtains to brush past.
    const free = new Set(['floor', 'carpet', 'sheen', 'shopfront', 'rails', 'railsRound', 'fascia', 'fasciaRound', 'wallDress', 'liftDoor', 'pitBalls', 'booth']);
    const bad: string[] = [];
    for (const p of props) {
      if (free.has(p.kind)) continue;
      const { groups } = assemble([p], 1);
      const pos = groups[0].solid.pos;
      const base = groups[0].solid.base;
      const floor = map.id === 'mall' ? [0, 5, 10].filter((f) => f <= p.position[1] + 0.1).pop()! : 0;
      let worst = 0;
      for (const i of base) {
        const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
        if (y > floor + 1.9 || y < floor + 0.15) continue;
        let best = Infinity;
        for (const b of boxes) {
          if (b.max[1] < y - 1 || b.min[1] > y + 0.3) continue;
          best = Math.min(best, Math.hypot(Math.max(b.min[0] - x, 0, x - b.max[0]), Math.max(b.min[2] - z, 0, z - b.max[2])));
          if (best === 0) break;
        }
        worst = Math.max(worst, best);
      }
      if (worst > 0.35) bad.push(`${p.kind} at (${p.position.map((v) => v.toFixed(1))}): ${worst.toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  });

  /** ...and the other way round: whatever blocks people unseen is under something drawn, about as tall. */
  it('draws something over every hidden collider, no lower than it blocks, on both halves', { timeout: 60_000 }, () => {
    const bad = map.solids.filter((s) => s.invisible && hasCollider(s) && s.shape !== 'model').flatMap((s) => {
      const { share, short } = shown(s, drawnOf(map));
      return share < 0.2 || short > 0.2 ? [`${s.id}: ${Math.round(share * 100)} % seen, ${short.toFixed(2)} m short`] : [];
    });
    expect(bad).toEqual([]);
  });

  it('keeps the drawn escalator steps close to the ramp feet stand on, at any time', () => {
    for (const d of map.detail!.escalators ?? []) {
      const ramp = map.solids.find((s) => s.id === d.id)!;
      expect(ramp, `${d.id} has its ramp`).toBeDefined();
      let [low, high] = [0, 0];
      for (let t = 0; t < 1.2; t += 0.05)
        for (let x = 0.05; x < d.run - 0.05; x += 0.03) {
          const o = treadOver(d, x, t);
          low = Math.min(low, o);
          high = Math.max(high, o);
        }
      expect(low).toBeGreaterThan(-0.09);
      expect(high).toBeLessThan(0.12);
      expect(high + CHARACTER.offset).toBeLessThan(0.15);
      for (const level of LEVELS) {
        sound(stepsKit(d, level).solid);
        const k = escalatorKit(d, level).solid;
        sound(k);
        expect(facing(k)).toBeGreaterThan(0.97);
      }
    }
  });
});

describe('carousel', () => {
  it('turns and lifts its riders from the clock alone, without a jump at the end of a turn', () => {
    expect(carouselAngle(0)).toBe(0);
    expect(carouselAngle(CAROUSEL.turn / 2)).toBeCloseTo(Math.PI, 9);
    const wrap = carouselAngle(CAROUSEL.turn - 1e-4);
    expect(Math.cos(wrap)).toBeCloseTo(1, 5);
    for (let i = 0; i < RIDERS.length; i++) for (let t = 0; t < 10; t += 0.3) expect(Math.abs(carouselBob(t, i))).toBeLessThanOrEqual(CAROUSEL.bobBy);
    // Neighbours are never level all the time.
    expect(Math.abs(carouselBob(1, 0) - carouselBob(1, 1))).toBeGreaterThan(0.02);
  });

  it('carries a splat round with the animal it landed on', () => {
    const at: [number, number, number] = [0, 0, 1.2];
    const [t0, t1] = [3, 9.5];
    // A spot on rider 2's flank, in the platform's own frame.
    const spot = new Vector3(Math.cos(RIDERS[2].a) * 3.1, 1.2, Math.sin(RIDERS[2].a) * 3.1);
    const landed = spot.clone().applyMatrix4(carouselPlace(new Matrix4(), at, t0, 2));
    const ride = carouselPlace(new Matrix4(), at, t1, 2).multiply(carouselPlace(new Matrix4(), at, t0, 2).invert());
    expect(landed.clone().applyMatrix4(ride).distanceTo(spot.clone().applyMatrix4(carouselPlace(new Matrix4(), at, t1, 2)))).toBeLessThan(1e-6);
    expect(landed.distanceTo(landed.clone().applyMatrix4(ride))).toBeGreaterThan(3);
  });

  it('carries at least three kinds of animals, clear of the deck, the roof and the fence', () => {
    expect(new Set(RIDERS.map((r) => r.kind)).size).toBeGreaterThanOrEqual(3);
    RIDERS.forEach((_, i) => {
      const p = carouselRider(1, i).solid;
      sound(p);
      expect(facing(p)).toBeGreaterThan(0.95);
      let [low, high, out] = [Infinity, -Infinity, 0];
      for (let v = 0; v < p.pos.length; v += 3) {
        low = Math.min(low, p.pos[v + 1]);
        high = Math.max(high, p.pos[v + 1]);
        out = Math.max(out, Math.hypot(p.pos[v], p.pos[v + 2]));
      }
      expect(low - CAROUSEL.bobBy).toBeGreaterThan(CAROUSEL.deckTop);
      expect(high + CAROUSEL.bobBy).toBeLessThan(3.0);
      expect(out).toBeLessThan(CAROUSEL.deckRadius);
    });
  });

  it('stays under its height, and its paint stand-in is light', { timeout: 30000 }, () => {
    for (const level of LEVELS) {
      for (const p of [carouselTurning(level).solid, carouselFence(level).solid, carouselProxy(level).solid]) {
        sound(p);
        expect(facing(p)).toBeGreaterThan(0.95);
        expect(p.pos.reduce((a, y, i) => (i % 3 === 1 ? Math.max(a, y) : a), 0)).toBeLessThanOrEqual(CAROUSEL.height + 0.03);
      }
      expect(carouselProxy(level).solid.triangles).toBeLessThan(2500);
      console.log('carousel', level, carouselTurning(level).solid.triangles, 'fence', carouselFence(level).solid.triangles, 'riders', RIDERS.map((_, i) => carouselRider(level, i).solid.triangles).join(' '));
    }
  });

  it('has a game for every screen', () => {
    for (const g of GAMES) expect(TILES[`game-${g}`]).toBeDefined();
  });
});
