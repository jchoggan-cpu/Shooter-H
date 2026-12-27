import { describe, expect, it } from 'vitest';
import { boundary, boxAt, groundSlab } from './mapBuilders';
import type { GameMap, MoverDef } from './mapTypes';
import { moverCycle, moverHeight, moverLegs, moverProblems, moverShaft, moverState, platformCarry } from './movers';
import { buildNavGrid, cellAt } from '../bots/navGrid';

const lift: MoverDef = {
  id: 'lift',
  kind: 'elevator',
  x: 0,
  z: 0,
  size: [2, 2],
  stops: [0, 5, 10],
  wait: 4,
  speed: 1.25,
  closed: ['e', 'w'],
  materials: { floor: 'floor', glass: 'floor', frame: 'floor' },
};

describe('mover timetable', () => {
  it('goes up through every stop and back down', () => {
    expect(moverLegs(lift).map((l) => [l.from, l.to])).toEqual([
      [0, 1],
      [1, 2],
      [2, 1],
      [1, 0],
    ]);
    expect(moverLegs({ stops: [0, 4], wait: 2, speed: 1 }).map((l) => [l.from, l.to])).toEqual([
      [0, 1],
      [1, 0],
    ]);
    // 4 legs of 4 s waiting and 5 m / 1.25 m/s = 4 s travelling.
    expect(moverCycle(lift)).toBeCloseTo(32);
  });

  it('waits at each stop, then eases between them', () => {
    expect(moverState(lift, 0)).toMatchObject({ y: 0, vy: 0, stop: 0 });
    expect(moverState(lift, 3.9)).toMatchObject({ y: 0, stop: 0 });
    expect(moverHeight(lift, 6)).toBeCloseTo(2.5); // halfway through the first ride
    expect(moverState(lift, 6).vy).toBeCloseTo((5 * Math.PI) / 8); // peak speed π/2 × 1.25
    expect(moverState(lift, 8.5)).toMatchObject({ y: 5, stop: 1 });
    expect(moverState(lift, 17)).toMatchObject({ y: 10, stop: 2 });
    expect(moverState(lift, 25)).toMatchObject({ y: 5, stop: 1 });
    expect(moverHeight(lift, 32)).toBeCloseTo(0);
  });

  it('repeats, handles negative time and an offset, and never jumps', () => {
    for (const t of [0.3, 7.7, 19, 29.9]) {
      expect(moverHeight(lift, t + 32 * 3)).toBeCloseTo(moverHeight(lift, t));
      expect(moverHeight(lift, t - 32)).toBeCloseTo(moverHeight(lift, t));
    }
    expect(moverHeight({ ...lift, offset: 8 }, 0)).toBeCloseTo(5);
    // Over a whole cycle in physics steps, each step's move matches the speed and stays small.
    let prev = moverHeight(lift, 0);
    let maxStep = 0;
    for (let t = 1 / 60; t <= 32; t += 1 / 60) {
      const y = moverHeight(lift, t);
      maxStep = Math.max(maxStep, Math.abs(y - prev));
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(10 + 1e-9);
      prev = y;
    }
    expect(maxStep).toBeLessThan(((5 * Math.PI) / 8) * (1 / 60) + 1e-6);
  });

  it('is deterministic: the same time gives the same height on every device', () => {
    const times = [0, 1.23456, 10.5, 31.999, 1234.5];
    expect(times.map((t) => moverHeight(lift, t))).toEqual(times.map((t) => moverHeight({ ...lift }, t)));
  });
});

describe('riding a mover', () => {
  const radius = 0.4;

  const gap = 0.02;
  it('carries someone standing on the floor up and down exactly, keeping the controller\'s skin gap', () => {
    const up = platformCarry({ x: 0.3, y: 2.02, z: -0.5 }, 0, radius, lift, 2, 2.04, gap)!;
    expect(up.dy).toBeCloseTo(0.04);
    expect(up.riding).toBe(true);
    const down = platformCarry({ x: 0, y: 5.02, z: 0 }, -0.2, radius, lift, 5, 4.96, gap)!;
    expect(down.dy).toBeCloseTo(-0.04);
    // Waiting at a stop: carried by nothing.
    expect(platformCarry({ x: 0, y: 5.02, z: 0 }, 0, radius, lift, 5, 5, gap)!.dy).toBeCloseTo(0);
    // Sunk into the floor by a step's rounding, or hovering a little: put back on the gap.
    expect(platformCarry({ x: 0, y: 5.0, z: 0 }, 0, radius, lift, 5, 5.03, gap)!.dy).toBeCloseTo(0.05);
    expect(platformCarry({ x: 0, y: 5.1, z: 0 }, 0, radius, lift, 5, 5, gap)!.dy).toBeCloseTo(-0.08);
  });

  it('does not hold down a jump, but catches someone the rising floor reaches', () => {
    expect(platformCarry({ x: 0, y: 2.05, z: 0 }, 4, radius, lift, 2, 2.04)).toBeNull(); // jumping, above the new top
    expect(platformCarry({ x: 0, y: 2.03, z: 0 }, 4, radius, lift, 2, 2.04)?.dy).toBeCloseTo(0.01); // still under it: lifted
    expect(platformCarry({ x: 0, y: 2.5, z: 0 }, 4, radius, lift, 2, 2.04)).toBeNull();
    expect(platformCarry({ x: 0, y: 3, z: 0 }, -3, radius, lift, 2, 2.04)).toBeNull(); // falling, still above it
    // Landing within a few centimetres of the floor counts as standing on it: put on it.
    const caught = platformCarry({ x: 0, y: 2.03, z: 0 }, -3, radius, lift, 2, 2.04)!;
    expect(caught.dy).toBeCloseTo(0.01);
  });

  it('nudges someone in the doorway out of the shaft as the cabin leaves upward, never carrying them', () => {
    // Standing on the landing at 5 m, the capsule reaching 0.3 m over the cabin's north edge (z = -1).
    const c = platformCarry({ x: 0, y: 5, z: -1.1 }, 0, radius, lift, 5, 5.03)!;
    expect(c.riding).toBe(false);
    expect(c.dy).toBe(0);
    expect(c.dx).toBeCloseTo(0);
    expect(c.dz).toBeCloseTo(-(radius - 0.1 + 0.03));
    // The cabin going down, or waiting, leaves them alone; so does being clear of it.
    expect(platformCarry({ x: 0, y: 5, z: -1.1 }, 0, radius, lift, 5, 4.97)).toBeNull();
    expect(platformCarry({ x: 0, y: 5, z: -1.1 }, 0, radius, lift, 5, 5)).toBeNull();
    expect(platformCarry({ x: 0, y: 5, z: -1.5 }, 0, radius, lift, 5, 5.03)).toBeNull();
  });

  it('lifts out anyone found inside the column', () => {
    expect(platformCarry({ x: 0, y: 1, z: 0 }, 0, radius, lift, 5, 5)).toEqual({ dx: 0, dy: 4, dz: 0, riding: true });
  });
});

/** A tiny two-storey test map: a ground floor, an upper deck at 5 m with a hole for the shaft, a lift through it. */
function liftMap(over: Partial<MoverDef> = {}, extra: GameMap['solids'] = []): GameMap {
  return {
    id: 'lift-test',
    name: 'Lift test',
    description: '',
    size: 30,
    materials: { floor: { color: '#888888' }, boundary: { color: '#000000' } },
    theme: {
      sky: '#000000',
      fog: { color: '#000000', near: 10, far: 100 },
      hemisphere: { sky: '#ffffff', ground: '#000000', intensity: 1 },
      sun: { position: [0, 10, 0], color: '#ffffff', intensity: 1 },
    },
    solids: [
      ...boundary(30),
      groundSlab('ground', 30, 'floor'),
      // Upper deck north of the shaft (z < -1), at 5 m.
      boxAt('deck', 'ground', 'floor', 0, -8, [30, 0.4, 14], 4.6),
      ...extra,
    ],
    spawnPoints: [
      { id: 'a', position: [-10, 0, 10], yaw: 0 },
      { id: 'b', position: [10, 0, 10], yaw: 0 },
    ],
    movers: [{ ...lift, stops: [0, 5], ...over }],
  };
}

describe('mover validation', () => {
  it('accepts a sound lift', () => {
    expect(moverProblems(liftMap())).toEqual([]);
  });

  it('rejects bad numbers, sides and materials', () => {
    const p = moverProblems(liftMap({ wait: 0, speed: 9, stops: [0, 1], closed: ['n', 'n'], materials: { floor: 'nope', glass: 'floor', frame: 'floor' } }));
    expect(p.join('\n')).toMatch(/wait must be/);
    expect(p.join('\n')).toMatch(/speed must be/);
    expect(p.join('\n')).toMatch(/at least 2.5 m apart/);
    expect(p.join('\n')).toMatch(/distinct sides/);
    expect(p.join('\n')).toMatch(/unknown material "nope"/);
    expect(moverProblems(liftMap({ closed: ['n', 's', 'e', 'w'] })).join('\n')).toMatch(/at least one open side/);
    expect(moverProblems(liftMap({ x: Number.NaN })).join('\n')).toMatch(/non-finite/);
  });

  it('wants a floor level with every stop beside an open side', () => {
    // With the north side closed, the 5 m stop opens only south and east/west are closed: no floor at 5 m there.
    expect(moverProblems(liftMap({ closed: ['n', 'e', 'w'] })).join('\n')).toMatch(/stop 1 \(5 m\) has no walkable floor/);
    expect(moverProblems(liftMap({ stops: [0, 4] })).join('\n')).toMatch(/stop 1/);
  });

  it('wants the shaft clear, and nothing placed in it', () => {
    const blocked = liftMap({}, [boxAt('crate', 'prop', 'floor', 0.5, 0.5, [1, 1, 1])]);
    expect(moverProblems(blocked).join('\n')).toMatch(/shaft is blocked by "crate"/);
    const m = liftMap();
    m.spawnPoints[0].position = [0.2, 0, 0.2];
    m.pickups = [{ position: [0, 5, 0.5] }];
    expect(moverProblems(m).join('\n')).toMatch(/holds spawn "a"/);
    expect(moverProblems(m).join('\n')).toMatch(/holds pickup\[0\]/);
  });

  it('caps the count', () => {
    const m = liftMap();
    m.movers = Array.from({ length: 5 }, (_, i) => ({ ...lift, stops: [0, 5], id: `l${i}` }));
    expect(moverProblems(m).join('\n')).toMatch(/5 movers exceeds 4/);
  });
});

describe('movers and the bots\' nav grid', () => {
  it('treats the shaft as solid: no node in it, on any floor', () => {
    const m = liftMap();
    const g = buildNavGrid(m);
    const shaft = moverShaft(m.movers![0]);
    for (let x = shaft.min[0] + 0.5; x < shaft.max[0]; x += 1)
      for (let z = shaft.min[2] + 0.5; z < shaft.max[2]; z += 1) {
        const c = cellAt(g, x, z);
        expect(g.cellStart[c + 1] - g.cellStart[c]).toBe(0);
      }
    // Without the mover, the ground under it is walkable.
    const bare = buildNavGrid({ ...m, movers: [] });
    const c = cellAt(bare, 0.5, 0.5);
    expect(bare.cellStart[c + 1] - bare.cellStart[c]).toBeGreaterThan(0);
  });
});
