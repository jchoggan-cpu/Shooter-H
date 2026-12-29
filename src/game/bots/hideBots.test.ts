import { describe, expect, it } from 'vitest';
import { BOTS, HIDE } from '../../config/constants';
import { getMap, MAPS } from '../world/maps';
import { boundary, boxAt, groundSlab } from '../world/mapBuilders';
import type { GameMap, Solid } from '../world/mapTypes';
import { seededRandom } from '../characters/botVariants';
import { createMemory } from './botBrain';
import { freshFlagGoal } from './botFlag';
import { buildFfaGoals } from './botGoals';
import { buildNavGrid, nearestNode } from './navGrid';
import { NavSearch } from './navPath';
import { hideLevelOn, pitBeside, pitLooks } from './hideBots';
import { hiddenInPit } from '../world/ballPit';
import { chooseSpot, HideSpotFinder, spotScore, type HideSpot } from './hideSpots';
import { freshHider, freshSeeker, hearNoise, lookingAway, noticeTime, noticing, SearchBoard, searchGoal, thinkHider, type HiderInput } from './hideBots';

const grids = MAPS.map((map) => ({ map, grid: buildNavGrid(map) }));
const spotsOf = (g: (typeof grids)[number]['grid']) => {
  const f = new HideSpotFinder(g);
  while (!f.step()) expect(f.spots).toEqual([]);
  return f.spots;
};

describe('hiding spots', () => {
  it.each(grids.map((g) => [g.map.id, g] as const))('%s: many, spread out, walkable and more tucked away than most of the map', (_id, { map, grid }) => {
    const spots = spotsOf(grid);
    expect(spots.length).toBeGreaterThanOrEqual(12);
    const search = new NavSearch(grid);
    const path = new Int32Array(4096);
    const start = nearestNode(grid, ...map.spawnPoints[0].position);
    for (const [i, s] of spots.entries()) {
      const n = nearestNode(grid, s.x, s.y, s.z, 0);
      expect(grid.reachable[n]).toBe(1);
      expect(search.find(start, n, path)).toBeGreaterThan(0);
      // It looks out of the nook, not at the wall.
      expect(Math.hypot(s.lookX! - s.x, s.lookZ! - s.z)).toBeGreaterThanOrEqual(1);
      for (const o of spots.slice(0, i)) expect(Math.hypot(o.x - s.x, o.z - s.z, (o.y - s.y) * 2)).toBeGreaterThanOrEqual(HIDE.spotApart);
    }
    // In more than one part of the map.
    const quarters = new Set(spots.map((s) => `${s.x > 0}${s.z > 0}`));
    expect(quarters.size).toBeGreaterThanOrEqual(3);
  });

  it('are never up on an open platform: a ledge is no cover', () => {
    const base = getMap('training');
    const yard = (solids: Solid[]): GameMap => ({ ...base, size: 40, solids: [groundSlab('g', 40, 'm'), ...boundary(40), ...solids], spawnPoints: [{ id: 'a', position: [15, 0, 15], yaw: 0 }] });
    const at = (map: GameMap, x: number, y: number, z: number) => {
      const g = buildNavGrid(map);
      const n = nearestNode(g, x, y, z, 1);
      expect(g.reachable[n]).toBe(1);
      return spotScore(g, n);
    };
    const stage = at(yard([boxAt('stage', 'structure', 'm', 0, 0, [5, 0.6, 5]), boxAt('step', 'structure', 'm', 3.5, 0, [2, 0.3, 5])]), 0, 0.6, 0);
    const open = at(yard([]), 0, 0, 0);
    const nook = at(yard([boxAt('w1', 'cover', 'm', 0, -2, [5, 2, 1]), boxAt('w2', 'cover', 'm', -2, 0, [1, 2, 5])]), -0.5, 0, -0.5);
    expect(stage).toBeLessThan(0.2);
    expect(open).toBeLessThan(0.2);
    expect(nook).toBeGreaterThan(stage + 0.25);
  });

  it('are chosen away from seekers, never past one, and not where someone else hides', () => {
    const spot = (x: number, z: number, score = 0.5): HideSpot => ({ x, y: 0, z, score });
    const spots = [spot(0, -10), spot(0, 10), spot(10, 0), spot(50, 0, 1)];
    const me = { x: 0, y: 0, z: 0 };
    const seeker = [{ x: 0, y: 0, z: -4 }];
    for (let k = 0; k < 10; k++) expect(chooseSpot(spots, me, seeker, [], 20, 0.1, () => k / 10)).toBe(1);
    expect(chooseSpot(spots, me, seeker, [spots[1]], 20, 0.1, () => 0)).toBe(2);
    expect(chooseSpot(spots, me, [], [], 5, 1, () => 0)).toBe(-1);
    // Choosier with a smaller share, more varied with a bigger one.
    const picks = (share: number) => new Set(Array.from({ length: 20 }, (_, k) => chooseSpot(spots, me, [], [], 99, share, () => k / 20)));
    expect(picks(0.1).size).toBe(1);
    expect(picks(1).size).toBe(4);
  });
});

describe('seeker bots', () => {
  const board = () => {
    const b = new SearchBoard();
    b.add([0, 10, 20, 30].map((x) => ({ x, y: 0, z: 0 })));
    return b;
  };

  it('check every place before any a second time, and never head for the same one', () => {
    const b = board();
    b.add([{ x: 1, y: 0, z: 0 }]);
    expect(b.points).toHaveLength(4);
    const rand = seededRandom(3);
    const minds = [freshSeeker(4), freshSeeker(4)];
    const at = [{ x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }];
    const goal = freshFlagGoal();
    for (let t = 0; t < 60; t += 0.1) {
      minds.forEach((m, i) => {
        searchGoal(m, b, i, at[i], HIDE.bots.buddy, t, rand, goal);
        expect(goal).toMatchObject({ active: true, kind: 'search', hold: true, urgent: false });
        const d = goal.x - at[i].x;
        at[i].x += Math.sign(d) * Math.min(Math.abs(d), 0.4);
      });
      if (minds[0].place >= 0) expect(minds[0].place).not.toBe(minds[1].place);
      if (t > 25) expect(Math.min(...b.checkedAt)).toBeGreaterThan(-Infinity);
    }
  });

  it('give up on a place they cannot reach', () => {
    const b = board();
    const m = freshSeeker(2);
    const goal = freshFlagGoal();
    const stuck = { x: 14, y: 0, z: 0 };
    searchGoal(m, b, 0, stuck, HIDE.bots.rookie, 0, () => 0.5, goal);
    const first = m.place;
    searchGoal(m, b, 0, stuck, HIDE.bots.rookie, 31, () => 0.5, goal);
    expect(m.place).not.toBe(first);
  });

  it('follow a noise to about where it was, only within earshot and not every time', () => {
    const from = { x: 0, y: 0, z: 0 };
    for (const level of Object.values(HIDE.bots)) {
      const rand = seededRandom(1);
      let went = 0;
      for (let k = 0; k < 400; k++) {
        const m = freshSeeker(2);
        if (!hearNoise(m, board(), 0, from, { x: 12, y: 0, z: 5 }, level, 0, rand)) continue;
        went++;
        expect(Math.hypot(m.goal.x - 12, m.goal.z - 5)).toBeLessThanOrEqual(level.hearError + 1e-9);
      }
      expect(Math.abs(went / 400 - level.follow)).toBeLessThan(0.1);
      expect(hearNoise(freshSeeker(2), board(), 0, from, { x: level.hear + 1, y: 0, z: 0 }, level, 0, () => 0)).toBe(false);
    }
    // Then it goes back to searching.
    const m = freshSeeker(2);
    const b = board();
    const goal = freshFlagGoal();
    hearNoise(m, b, 0, from, { x: 5, y: 0, z: 0 }, HIDE.bots.tricky, 0, () => 0);
    for (let t = 0; t < 4; t += 0.1) searchGoal(m, b, 0, m.following ? { ...m.goal } : from, HIDE.bots.tricky, t, () => 0.5, goal);
    expect(m.following).toBe(false);
    expect(m.place).toBeGreaterThanOrEqual(0);
  });

  it('notice people later when far off, still or ducked, sooner on a harder level, and forget them again', () => {
    const { rookie, buddy, tricky } = HIDE.bots;
    expect(noticeTime(buddy, 15, false, false)).toBeGreaterThan(noticeTime(buddy, 5, false, false));
    expect(noticeTime(buddy, 10, false, false)).toBeGreaterThan(noticeTime(buddy, 10, true, false));
    expect(noticeTime(buddy, 10, false, true)).toBeGreaterThan(noticeTime(buddy, 10, false, false));
    expect(noticeTime(rookie, 10, false, false)).toBeGreaterThan(noticeTime(tricky, 10, false, false));
    const m = freshSeeker(2);
    let t = 0;
    while (!noticing(m, 1, true, 1, 0.1)) t += 0.1;
    expect(Math.abs(t - 1)).toBeLessThan(0.15);
    expect(noticing(m, 1, false, 1, 0.1)).toBe(false);
    for (let k = 0; k < 40; k++) noticing(m, 1, false, 1, 0.1);
    expect(m.notice[1]).toBe(0);
  });
});

describe('hider bots', () => {
  const goals = buildFfaGoals(grids[0].grid, [], { count: 8, lanes: 3, keepOut: 0 });
  const spots: HideSpot[] = [
    { x: 10, y: 0, z: 0, score: 0.9 },
    { x: -20, y: 0, z: 0, score: 0.9 },
  ];
  const input = (over: Partial<HiderInput> = {}): HiderInput => ({ x: 0, y: 0, z: 0, time: 0, dt: 0.1, speed: 4, hideLeft: 30, threats: [], spots, taken: [], ...over });

  it('walk to a spot and keep still, never aiming or firing', () => {
    const h = freshHider();
    const m = createMemory();
    thinkHider(h, m, input(), goals, HIDE.bots.tricky, () => 0);
    expect(h.spot).toMatchObject({ x: 10 });
    expect([m.goalKind, m.goalX, m.out.hold]).toEqual(['hide', 10, false]);
    const serial = m.goalSerial;
    thinkHider(h, m, input({ x: 5, time: 1 }), goals, HIDE.bots.tricky, () => 0);
    expect(m.goalSerial).toBe(serial);
    thinkHider(h, m, input({ x: 9.8, time: 2, hideLeft: 0 }), goals, HIDE.bots.tricky, () => 0);
    expect(m.out).toMatchObject({ hold: true, fire: false, hasAim: false });
  });

  it('run once a seeker has clearly seen them for a moment, and pick another spot', () => {
    const h = freshHider();
    const m = createMemory();
    thinkHider(h, m, input({ x: 10 }), goals, HIDE.bots.buddy, () => 0);
    thinkHider(h, m, input({ x: 10, time: 1, hideLeft: 0 }), goals, HIDE.bots.buddy, () => 0);
    // Looks straight at it from 6 m further along +x (yaw PI/2 looks down -x).
    const seeker = { x: 16, y: 0, z: 0, yaw: Math.PI / 2, clear: true };
    expect(lookingAway(seeker, 10, 0)).toBeCloseTo(0);
    thinkHider(h, m, input({ x: 10, time: 20, hideLeft: 0, threats: [seeker] }), goals, HIDE.bots.buddy, () => 0.999);
    expect(m.out.hold).toBe(true);
    thinkHider(h, m, input({ x: 10, time: 20.9, hideLeft: 0, threats: [seeker] }), goals, HIDE.bots.buddy, () => 0.999);
    expect([h.running, h.spot!.x, m.out.hold]).toEqual([true, -20, false]);
    // Behind a wall nobody has seen it: it stays.
    const h2 = freshHider();
    for (let t = 0; t < 5; t += 0.1) thinkHider(h2, m, input({ x: 10, time: t, hideLeft: 0, threats: [{ ...seeker, clear: false }] }), goals, HIDE.bots.buddy, () => 0.999);
    expect(h2.running).toBe(false);
  });

  it('slip away now and then while a seeker close by looks elsewhere', () => {
    const away = { x: 4, y: 0, z: 0, yaw: Math.PI / 2, clear: true };
    const moved = (slip: number) => {
      const h = freshHider();
      const m = createMemory();
      const at = { x: 10, y: 0, z: 0 };
      h.spot = { ...at };
      for (let t = 0; t < 5; t += 0.1) thinkHider(h, m, input({ ...at, time: t, hideLeft: 0 }), goals, HIDE.bots.tricky, () => 0.5);
      thinkHider(h, m, input({ ...at, time: 20, hideLeft: 0, threats: [away] }), goals, HIDE.bots.tricky, () => slip);
      return h.spot!.x !== 10;
    };
    expect(moved(0)).toBe(false); // the only other spot is past the seeker: it stays put
    spots.push({ x: 25, y: 0, z: 5, score: 0.5 });
    expect(moved(0)).toBe(true);
    expect(moved(0.9)).toBe(false);
    spots.pop();
  });

  it('that take a place over in the middle stay where the person hid', () => {
    const h = freshHider();
    const m = createMemory();
    thinkHider(h, m, input({ x: 3, z: 7, hideLeft: 0, time: 50 }), goals, HIDE.bots.rookie, () => 0);
    expect(h.spot).toEqual({ x: 3, y: 0, z: 7 });
    expect(m.out.hold).toBe(true);
  });

  it('go somewhere else when stuck on the way', () => {
    const h = freshHider();
    const m = createMemory();
    thinkHider(h, m, input(), goals, HIDE.bots.tricky, () => 0);
    m.goalKind = 'lane';
    m.goalSerial++;
    thinkHider(h, m, input({ time: 3 }), goals, HIDE.bots.tricky, () => 0.99);
    expect(m.goalKind).toBe('hide');
  });
});

describe('ball pits', () => {
  const pits = MAPS.find((m) => m.id === 'park')!.ballPits!;
  it('seeker bots know where to stand to see whoever ducked down anywhere in a pit', () => {
    const looks = pitLooks(pits);
    expect(looks).toHaveLength(pits.length * 4);
    for (const { rect: [x0, z0, x1, z1], floor } of pits)
      for (let x = x0 + 0.4; x <= x1 - 0.4; x += 0.8)
        for (let z = z0 + 0.4; z <= z1 - 0.4; z += 0.8) {
          const near = looks.some((a) => !hiddenInPit(pits, x, floor, z, true, a.x, floor + BOTS.eyeHeight, a.z));
          expect(near, `${x} ${z}`).toBe(true);
        }
  });
  it('they glance into one they walk by, and only then', () => {
    const [x0, z0] = pits[0].rect;
    expect(pitBeside(pits, { x: x0 - 1, y: 0, z: z0 + 3 })).toBe(0);
    expect(pitBeside(pits, { x: x0 + 1, y: pits[0].floor, z: z0 + 3 })).toBe(0);
    expect(pitBeside(pits, { x: x0 - 5, y: 0, z: z0 + 3 })).toBe(-1);
    expect(pitBeside(undefined, { x: 0, y: 0, z: 0 })).toBe(-1);
  });
});

describe('seeker bots on a small map', () => {
  it('take longer to notice anyone and follow fewer noises; a big map changes little', () => {
    const small = hideLevelOn('buddy', { id: 'x', size: 40 });
    const big = hideLevelOn('buddy', { id: 'x', size: 110 });
    expect(small.notice).toBeGreaterThan(big.notice * 3);
    expect(small.follow).toBeLessThan(big.follow / 2);
    expect(big.follow).toBe(HIDE.bots.buddy.follow);
    expect(big.view).toBe(small.view);
  });
});
