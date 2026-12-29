import { Box3, Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CHARACTER, DETAIL } from '../../../config/constants';
import { hasCollider } from '../mapTypes';
import { worldAabb } from '../mapGeometry';
import { MAPS } from '../maps';
import { ATLAS_SIZE, GAMES, tile, TILES, WHITE_PX } from './atlas';
import { assemble } from './assemble';
import { CAROUSEL, carouselAngle, carouselBob, carouselFence, carouselPlace, carouselProxy, carouselRider, carouselTurning, RIDERS } from './carousel';
import { escalatorKit, stepsKit, treadOver } from './escalator';
import { Kit, type DetailLevel, type Pool } from './geoKit';
import { PROPS } from './props';
import { canWrite, letter } from './strokeFont';
import { couldSee } from './seen';

const LEVELS: DetailLevel[] = [0, 1, 2];
const detailed = MAPS.filter((m) => m.detail);

/** Share of triangles whose winding agrees with their vertex normals (inside-out faces would be invisible). */
function facing(p: Pool): number {
  const at = (l: number[], i: number) => new Vector3(l[i * 3], l[i * 3 + 1], l[i * 3 + 2]);
  let good = 0;
  let all = 0;
  const index = [...p.base, ...p.fine];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    const n = at(p.pos, b).sub(at(p.pos, a)).cross(at(p.pos, c).sub(at(p.pos, a)));
    if (n.length() < 1e-9) continue;
    all++;
    if (n.dot(at(p.nor, a).add(at(p.nor, b)).add(at(p.nor, c))) > 0) good++;
  }
  return all ? good / all : 1;
}
const sound = (p: Pool) => {
  expect(p.pos.every(Number.isFinite) && p.nor.every(Number.isFinite)).toBe(true);
  expect(p.col.length / 4).toBe(p.vertices);
  expect(p.uv.length / 2).toBe(p.vertices);
  expect(p.surf.length / 4).toBe(p.vertices);
  expect(p.uv.every((v) => v >= 0 && v <= 1)).toBe(true);
  const index = [...p.base, ...p.fine];
  expect(index.every((i) => i >= 0 && i < p.vertices)).toBe(true);
};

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
      expect(facing(m.kit.solid), `${m.kind} is inside out`).toBeGreaterThan(0.93);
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
    expect(closest).toBeLessThan([20_000, 45_000, 100_000][level]);
    expect(groups.length).toBeLessThanOrEqual(66);
    expect(always).toBeLessThan([220_000, 290_000, 440_000][level]);
  });

  it('draws a bounded number of triangles from anywhere, on every tier', () => {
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
    const rows: number[][] = [];
    for (const level of LEVELS) {
      const { near, far } = DETAIL.tiers[(['low', 'medium', 'high'] as const)[level]];
      const { groups } = assemble(props, level);
      const list = groups.map((g) => {
        const box = new Box3().setFromArray(g.solid.pos);
        return { g, box, ball: box.getBoundingSphere(new Sphere()) };
      });
      const light = level ? new Map(assemble(props, (level - 1) as DetailLevel).groups.map((g) => [g.id, g.solid.base.length / 3])) : null;
      const ride = carouselTurning(level).solid.triangles + carouselFence(level).solid.triangles + RIDERS.reduce((a, _, i) => a + carouselRider(level, i).solid.triangles, 0);
      for (const [name, x, y, z, yaw, pitch] of views) {
        const cam = new PerspectiveCamera(75, 16 / 9, 0.1, 600);
        cam.position.set(x, y + 1.6, z);
        cam.rotation.set(pitch, yaw, 0, 'YXZ');
        cam.updateMatrixWorld();
        const seen = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        let n = 0;
        for (const { g, box, ball } of list) {
          const d = box.distanceToPoint(cam.position);
          if (d >= far || !seen.intersectsSphere(ball) || (map.detail!.cull && !couldSee(cam.position, box, map.detail!.cull, map.detail!.cull.rooms[g.id]))) continue;
          n += d < near || !light ? g.solid.triangles : light.get(g.id)!;
        }
        lines.push(`${level} ${name} ${Math.round(n / 1000)}k`);
        rows.push([n, level]);
        expect.soft(n, `${name} at level ${level}`).toBeLessThan([110_000, 150_000, 280_000][level]);
      }
      lines.push(`${level} carousel itself ${Math.round(ride / 1000)}k`);
    }
    console.log(lines.join('; '));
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
    const free = new Set(['floor', 'carpet', 'sheen', 'shopfront', 'rails', 'slopeRail', 'railsRound', 'fascia', 'fasciaRound', 'wallDress', 'rampSkirt', 'liftDoor', 'pitBalls', 'booth']);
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
