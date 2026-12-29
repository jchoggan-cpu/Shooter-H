import { describe, expect, it } from 'vitest';
import { MINIMAP } from '../../config/constants';
import { MATCH_MODES } from '../../state/gameStore';
import { navGridFor } from '../match/matchRuntime';
import { NO_KEYS, wishDirection } from '../player/movementMath';
import { hasCollider, type GameMap } from '../world/mapTypes';
import { getMap, MAPS } from '../world/maps';
import { hull, levelShapes, polyArea, shapeAt, sliceSolid } from './bake';
import { isBelow, levelAt, levelHeight, levelProblems, levelsOf } from './levels';
import { cleanMiniMap, defaultMiniMap, miniMapChoices, miniMapLine } from './miniMapOptions';
import { placeDot, showsDot, toMapX, toMapY, triangleAngle, type DotSpot, type Sighting } from './miniMapView';

const forward = (yaw: number) => wishDirection({ ...NO_KEYS, forward: true }, yaw);

describe('the choice', () => {
  it('starts with maps on, team-mates shown and opponents not', () => {
    expect(defaultMiniMap()).toEqual({ on: true, mates: true, foes: false });
  });
  it('takes only true and false from a message or storage', () => {
    for (const bad of [null, undefined, 3, 'on', [], {}, { on: 'no', mates: 0, foes: 'yes' }]) expect(cleanMiniMap(bad)).toEqual(defaultMiniMap());
    expect(cleanMiniMap({ on: false, mates: false, foes: true, extra: 1 })).toEqual({ on: false, mates: false, foes: true });
  });
  it('is told to guests in words that fit the mode', () => {
    const all = { on: true, mates: true, foes: true };
    expect(miniMapLine('splat', { ...all, on: false })).toBe('Mini-map off');
    expect(miniMapLine('splat', all)).toContain('both teams');
    expect(miniMapLine('flag', defaultMiniMap())).toContain('your team');
    expect(miniMapLine('ffa', all)).toContain('everyone');
    expect(miniMapLine('ffa', defaultMiniMap())).toContain('only you');
    expect(miniMapLine('hide', all)).toContain('nobody');
    expect(miniMapChoices('ffa')).toEqual({ mates: false, foes: true });
    expect(miniMapChoices('hide')).toEqual({ mates: false, foes: false });
  });
});

describe('where things go', () => {
  it('the triangle points the way the player really walks and looks, north up', () => {
    // On screen a turn of `a` moves the tip from (0, -1) to (sin a, -cos a).
    for (let yaw = -7; yaw < 7; yaw += 0.37) {
      const f = forward(yaw);
      const a = triangleAngle(yaw);
      expect(Math.sin(a)).toBeCloseTo(toMapX(f.x, 0, 1), 9);
      expect(-Math.cos(a)).toBeCloseTo(toMapY(f.z, 0, 1), 9);
    }
    const facing = (x: number, z: number) => triangleAngle(Math.atan2(-x, -z));
    expect(Math.sin(facing(1, 0))).toBeCloseTo(1); // +x: right
    expect(Math.cos(facing(0, -1))).toBeCloseTo(1); // -z: up
    expect(Math.sin(facing(-1, 0))).toBeCloseTo(-1); // -x: left
  });
  it('someone ahead lies where the triangle points, at their distance', () => {
    const me = { x: 12, z: -7, yaw: 0.8 };
    const f = forward(me.yaw);
    const px = toMapX(me.x + f.x * 10, me.x, 3);
    const py = toMapY(me.z + f.z * 10, me.z, 3);
    expect(Math.hypot(px, py)).toBeCloseTo(30);
    expect(Math.atan2(px, -py)).toBeCloseTo(triangleAngle(me.yaw));
  });
  it('team-mates past the edge wait at the rim, the same way; opponents are left out', () => {
    const out: DotSpot = { x: 0, y: 0, pinned: false };
    expect(placeDot(10, -20, 70, true, out)).toBe(true);
    expect(out).toEqual({ x: 10, y: -20, pinned: false });
    expect(placeDot(140, -70, 70, true, out)).toBe(false);
    expect(placeDot(140, -70, 70, false, out)).toBe(true);
    expect(out).toEqual({ x: 70, y: -35, pinned: true });
  });
});

it('a dot held at the rim never sits in a rounded corner', () => {
  const out: DotSpot = { x: 0, y: 0, pinned: false };
  for (let a = 0; a < 6.3; a += 0.05) {
    placeDot(Math.cos(a) * 500, Math.sin(a) * 500, 60, false, out, 16);
    const [cx, cy] = [Math.max(0, Math.abs(out.x) - 44), Math.max(0, Math.abs(out.y) - 44)];
    expect(Math.hypot(cx, cy)).toBeCloseTo(16, 3);
    expect(Math.atan2(out.y, out.x)).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a)), 6);
  }
  expect(placeDot(55, 0, 60, true, out, 16)).toBe(true);
  expect(out.pinned).toBe(false);
});

describe('who shows', () => {
  const seen: Sighting = { rival: false, gone: false, pit: false, below: false, meBelow: false };
  it('follows the choice for each side', () => {
    for (const mode of ['splat', 'flag', 'ffa'] as const)
      for (const mates of [true, false])
        for (const foes of [true, false]) {
          expect(showsDot(mode, { on: true, mates, foes }, seen)).toBe(mates);
          expect(showsDot(mode, { on: true, mates, foes }, { ...seen, rival: true })).toBe(foes);
          expect(showsDot(mode, { on: false, mates, foes }, seen)).toBe(false);
        }
  });
  it('nobody at all in Hide-and-Seek, whatever was picked', () => {
    for (const rival of [true, false])
      for (const below of [true, false]) expect(showsDot('hide', { on: true, mates: true, foes: true }, { ...seen, rival, below, meBelow: below })).toBe(false);
  });
  it('nobody painted out or away, and nobody across the tunnels’ roof in any mode', () => {
    const all = { on: true, mates: true, foes: true };
    for (const mode of MATCH_MODES)
      for (const rival of [true, false]) {
        expect(showsDot(mode, all, { ...seen, rival, gone: true })).toBe(false);
        expect(showsDot(mode, all, { ...seen, rival, below: true })).toBe(false);
        expect(showsDot(mode, all, { ...seen, rival, meBelow: true })).toBe(false);
      }
    expect(showsDot('splat', all, { ...seen, rival: true, below: true, meBelow: true })).toBe(true);
  });
  it('an opponent hiding in a ball pit stays hidden; a team-mate there shows', () => {
    const all = { on: true, mates: true, foes: true };
    expect(showsDot('splat', all, { ...seen, rival: true, pit: true })).toBe(false);
    expect(showsDot('splat', all, { ...seen, pit: true })).toBe(true);
  });
});

describe('levels', () => {
  const mall = getMap('mall');
  const park = getMap('park');
  it('every map has good ones, and bad ones are refused', () => {
    for (const m of MAPS) expect(levelProblems(m), m.id).toEqual([]);
    const bad = (change: Partial<GameMap>) => levelProblems({ ...mall, ...change }).length;
    expect(bad({ levels: [{ from: 0, floor: 0 }] })).toBeGreaterThan(0);
    expect(bad({ levels: [{ from: 0, floor: 0 }, { from: 6, floor: 5 }] })).toBeGreaterThan(0);
    expect(bad({ levels: [{ from: 0, floor: 0 }, { from: 4, floor: 5, label: 'A far too long name' }] })).toBeGreaterThan(0);
    expect(bad({ levels: [{ from: 0, floor: 0 }, { from: 4, floor: 5, secret: true }] })).toBeGreaterThan(0);
    expect(bad({ miniMapArea: [0, 0, 5, 5] })).toBeGreaterThan(0);
    expect(levelProblems({ ...park, levels: undefined }).length).toBeGreaterThan(0);
    expect(levelProblems({ ...park, levels: park.levels!.map((l) => ({ ...l, secret: false })) }).length).toBeGreaterThan(0);
  });
  it('changes once on the way up and once, a little later, on the way down', () => {
    const l = levelsOf(mall);
    const ride = (ys: number[]) => {
      let at = levelAt(l, ys[0]);
      let changes = 0;
      for (const y of ys) {
        const next = levelAt(l, y, at);
        if (next !== at) changes++;
        at = next;
      }
      return { at, changes };
    };
    const up = Array.from({ length: 101 }, (_, i) => i * 0.05);
    expect(ride(up)).toEqual({ at: 1, changes: 1 });
    expect(ride([...up].reverse())).toEqual({ at: 0, changes: 1 });
    // Wobbling about the change-over: one change, not many.
    expect(ride([3.9, 4.05, 3.9, 4.1, 3.8, 4, 3.7]).changes).toBe(1);
    expect(levelAt(l, 10)).toBe(2);
  });
  it('a jump or a trampoline changes nothing; an elevator does', () => {
    const pad = park.bouncePads![0];
    expect(levelHeight(park, pad.position[0], 6, pad.position[2])).toBeCloseTo(0, 1);
    const lift = mall.movers![0];
    expect(levelHeight(mall, lift.x, 7.5, lift.z)).toBe(7.5);
  });
  it('standing over a secret way down is the ground; going through it is the tunnels', () => {
    const ground = levelsOf(park).findIndex((l) => l.floor === 0);
    for (const pit of park.ballPits!) {
      const [x0, z0, x1, z1] = pit.trapdoor!.rect;
      const at = [(x0 + x1) / 2, (z0 + z1) / 2] as const;
      expect(levelAt(levelsOf(park), levelHeight(park, at[0], pit.floor, at[1]), ground)).toBe(ground);
      expect(levelAt(levelsOf(park), levelHeight(park, at[0], -4.2, at[1]), ground)).toBe(0);
      expect(isBelow(park, pit.floor)).toBe(false);
      expect(isBelow(park, -4.2)).toBe(true);
    }
  });
});

describe('the pictures', () => {
  it('slices solids: a box, a turned one, a post, and only between the heights', () => {
    const box = { id: 'b', role: 'structure', material: 'm', shape: 'box', size: [4, 2, 6], position: [1, 1, 2] } as const;
    const area = (p: [number, number][]) => polyArea(p);
    expect(area(sliceSolid({ ...box, size: [4, 2, 6], position: [1, 1, 2] }, 0.5, 1.5))).toBeCloseTo(24);
    expect(area(sliceSolid({ ...box, size: [4, 2, 6], position: [1, 1, 2], rotation: [0, 0.7, 0] }, 0.5, 1.5))).toBeCloseTo(24);
    expect(sliceSolid({ ...box, size: [4, 2, 6], position: [1, 1, 2] }, 2.5, 3)).toEqual([]);
    expect(area(sliceSolid({ id: 'c', role: 'prop', material: 'm', shape: 'cylinder', radius: 1, height: 2, position: [0, 1, 0] }, 0.5, 1.5))).toBeGreaterThan(2.8);
    expect(hull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]).length).toBe(4);
  });
  for (const map of MAPS)
    it(`${map.id}: draws walls where big solids stand, and floor where people walk`, () => {
      const levels = levelsOf(map);
      const baked = levels.map((_, i) => levelShapes(map, i));
      const { grid } = navGridFor(map);
      levels.forEach((l, i) => {
        if (l.secret) return;
        const walls = map.solids.filter(
          (s) => hasCollider(s) && s.role === 'structure' && s.shape === 'box' && !s.rotation && !s.dynamic && s.position[1] - s.size[1] / 2 <= l.floor + 0.1 && s.position[1] + s.size[1] / 2 >= l.floor + 2.5 && Math.min(s.size[0], s.size[2]) >= 0.2 && Math.max(s.size[0], s.size[2]) >= 2 && Math.abs(s.position[0]) < map.size / 2 && Math.abs(s.position[2]) < map.size / 2,
        );
        if (i === 0) expect(walls.length).toBeGreaterThan(0);
        // (Stairs and ramps inside a building are drawn over what holds them up.)
        for (const w of walls) expect(['wall', 'step', 'ramp'], `${l.label}: ${w.id}`).toContain(shapeAt(baked[i], w.position[0], w.position[2])?.kind);
        // Reachable floor of this level hardly ever lies under a wall as drawn.
        let on = 0;
        let hidden = 0;
        for (let n = 0; n < grid.count; n++) {
          if (!grid.reachable[n] || Math.abs(grid.y[n] - l.floor) > 0.3) continue;
          on++;
          if (shapeAt(baked[i], grid.x[n], grid.z[n])?.kind === 'wall') hidden++;
        }
        expect(on, `${l.label}: walkable`).toBeGreaterThan(20);
        expect(hidden / on, `${l.label}: walkable drawn as wall`).toBeLessThan(0.02);
        // Cheap enough to paint in one go.
        expect(baked[i].shapes.length).toBeLessThan(1500);
      });
    });
  it('the park gives nothing of its tunnels away above ground', () => {
    const park = getMap('park');
    levelsOf(park).forEach((l, i) => {
      if (l.secret) return;
      const with_ = levelShapes(park, i);
      // The same park without anything underground, and with its lawn whole: exactly the same picture.
      const cave = new Set(park.solids.filter((s) => /cave/.test(s.id)).map((s) => s.id));
      expect(cave.size).toBeGreaterThan(5);
      const without = levelShapes({ ...park, solids: park.solids.filter((s) => !cave.has(s.id)) }, i);
      expect(with_).toEqual(without);
      const plain = (x: number, z: number) => shapeAt(with_, x, z)?.color ?? with_.base;
      for (const pit of park.ballPits!) {
        const [x0, z0, x1, z1] = pit.trapdoor!.rect;
        expect(shapeAt(with_, (x0 + x1) / 2, (z0 + z1) / 2)).toEqual(shapeAt(with_, x0 - 0.6, z0 - 0.6));
      }
      // The two ways out (climbs up from below) look like the lawn round them.
      if (l.floor !== 0) return;
      const exits = park.climbs!.filter((c) => c.position[1] < 0 && !/trapdoor/.test(c.id));
      expect(exits.length).toBe(4);
      for (const c of exits) expect(plain(c.position[0] - c.into[0] * 0.8, c.position[2] - c.into[1] * 0.8), c.id).toBe(with_.base);
    });
    expect(levelShapes(park, 0).shapes.filter((s) => s.kind === 'room').length).toBe(park.underground!.rects.length);
  });
  it('the numbers make sense', () => {
    expect(MINIMAP.rate).toBeLessThanOrEqual(20);
    expect(MINIMAP.clutter).toBeLessThan(MINIMAP.cover);
    expect(MINIMAP.cover).toBeLessThan(MINIMAP.head);
  });
});
