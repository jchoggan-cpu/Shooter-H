import { describe, expect, it } from 'vitest';
import { Euler, Quaternion, Vector3 } from 'three';
import { boundary, boxAt, groundSlab, ramp } from './mapBuilders';
import { modelCollisionBox, worldAabb } from './mapGeometry';
import { MODELS } from './assetRegistry.generated';
import type { GameMap, Solid, Vec3 } from './mapTypes';
import { pointLightCount, validateMap, walkSlope } from './mapValidation';
import { MAPS } from './maps';

const baseMap = (extra: Partial<GameMap> = {}): GameMap => ({
  id: 't',
  name: 'T',
  description: '',
  size: 20,
  materials: { m: { color: '#fff' }, boundary: { color: '#000' } },
  theme: {
    sky: '#000',
    fog: { color: '#000', near: 1, far: 2 },
    hemisphere: { sky: '#fff', ground: '#000', intensity: 1 },
    sun: { position: [1, 1, 1], color: '#fff', intensity: 1 },
  },
  solids: [groundSlab('g', 20, 'm'), ...boundary(20)],
  spawnPoints: [
    { id: 'a', position: [0, 0, 5], yaw: 0 },
    { id: 'b', position: [0, 0, -5], yaw: 0 },
  ],
  ...extra,
});

describe('validateMap', () => {
  it('accepts a minimal valid map', () => {
    expect(validateMap(baseMap())).toEqual([]);
  });

  it('checks team bases: every spawn or none has a team, four a side, far apart', () => {
    const teamed = (pinkZ: number, tealZ: number, n = 4) => [
      ...Array.from({ length: n }, (_, i) => ({ id: `p${i}`, position: [-6 + i * 3, 0, pinkZ] as Vec3, yaw: 0, team: 'pink' as const })),
      ...Array.from({ length: n }, (_, i) => ({ id: `t${i}`, position: [-6 + i * 3, 0, tealZ] as Vec3, yaw: Math.PI, team: 'teal' as const })),
    ];
    expect(validateMap(baseMap({ spawnPoints: teamed(8, -8) }))).toEqual([]);
    expect(validateMap(baseMap({ spawnPoints: teamed(8, -8, 3) })).join()).toMatch(/team pink has 3 spawn points, needs at least 4/);
    expect(validateMap(baseMap({ spawnPoints: teamed(2, -2) })).join()).toMatch(/bases are too close/);
    const mixed = [...teamed(8, -8), { id: 'x', position: [0, 0, 0] as Vec3, yaw: 0 }];
    expect(validateMap(baseMap({ spawnPoints: mixed })).join()).toMatch(/either every spawn point has a team or none does/);
  });

  it('gives every registered map Team Splat bases', () => {
    for (const m of MAPS) {
      expect(m.spawnPoints.filter((s) => s.team === 'pink').length, m.id).toBeGreaterThanOrEqual(4);
      expect(m.spawnPoints.filter((s) => s.team === 'teal').length, m.id).toBeGreaterThanOrEqual(4);
    }
  });

  it('checks capture-the-flag spots: on the ground, reachable, each in its own half', () => {
    const teamed = [
      ...Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, position: [-6 + i * 3, 0, 8] as Vec3, yaw: 0, team: 'pink' as const })),
      ...Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, position: [-6 + i * 3, 0, -8] as Vec3, yaw: Math.PI, team: 'teal' as const })),
    ];
    const ok = { pink: [0, 0, 6] as Vec3, teal: [0, 0, -6] as Vec3 };
    expect(validateMap(baseMap({ spawnPoints: teamed, flagSpots: ok }))).toEqual([]);
    const swapped = { pink: ok.teal, teal: ok.pink };
    expect(validateMap(baseMap({ spawnPoints: teamed, flagSpots: swapped })).join()).toMatch(/flagSpots.pink is not in the pink half/);
    const floating = { pink: [0, 2, 6] as Vec3, teal: ok.teal };
    expect(validateMap(baseMap({ spawnPoints: teamed, flagSpots: floating })).join()).toMatch(/flagSpots.pink is not standing on a walkable surface/);
    const outside = { pink: ok.pink, teal: [0, 0, -9.5] as Vec3 };
    expect(validateMap(baseMap({ spawnPoints: teamed, flagSpots: outside })).join()).toMatch(/flagSpots.teal is outside the playable area/);
  });

  it('catches a missing boundary side', () => {
    const m = baseMap();
    m.solids = m.solids.filter((s) => s.id !== 'boundary-east');
    expect(validateMap(m)).toContain('t: no boundary wall on the east side');
  });

  it('catches a boundary wall that floats above the ground', () => {
    const m = baseMap();
    m.solids = m.solids.map((s) => (s.id === 'boundary-west' ? { ...s, position: [s.position[0], 60, s.position[2]] } : s));
    expect(validateMap(m).join()).toMatch(/boundary walls must run from the ground/);
  });

  it('catches a floor far below the play area', () => {
    const m = baseMap();
    m.solids = m.solids.map((s) => (s.role === 'ground' ? { ...s, position: [0, -100, 0] } : s));
    expect(validateMap(m).join()).toMatch(/no ground solid covers/);
  });

  it('catches a dynamic prop starting inside a wall, but allows one resting on the floor', () => {
    const m = baseMap();
    m.solids.push(boxAt('w', 'structure', 'm', 6, 0, [2, 3, 2]));
    m.solids.push(boxAt('stuck', 'prop', 'm', 6, 0, [1, 1, 1], 0, { dynamic: true }));
    m.solids.push(boxAt('resting', 'prop', 'm', -6, 0, [1, 1, 1], 0, { dynamic: true }));
    const errs = validateMap(m).join();
    expect(errs).toMatch(/"stuck" starts inside "w"/);
    expect(errs).not.toMatch(/resting/);
  });

  it('catches two spawns on top of each other', () => {
    const m = baseMap({ spawnPoints: [{ id: 'a', position: [0, 0, 5], yaw: 0 }, { id: 'b', position: [0.3, 0, 5], yaw: 0 }] });
    expect(validateMap(m).join()).toMatch(/spawns "a" and "b" overlap/);
  });

  it('catches a missing floor', () => {
    const m = baseMap();
    m.solids = m.solids.filter((s) => s.role !== 'ground');
    expect(validateMap(m).join()).toMatch(/no ground solid/);
  });

  it('catches a spawn inside a wall', () => {
    const m = baseMap();
    m.solids.push(boxAt('w', 'structure', 'm', 0, 5, [2, 3, 2]));
    expect(validateMap(m).join()).toMatch(/spawn "a" overlaps "w"/);
  });

  it('catches a spawn floating in the air', () => {
    const m = baseMap({ spawnPoints: [{ id: 'a', position: [0, 2, 5], yaw: 0 }, { id: 'b', position: [0, 0, -5], yaw: 0 }] });
    expect(validateMap(m).join()).toMatch(/spawn "a" is not standing/);
  });

  it('accepts a spawn on top of a platform', () => {
    const m = baseMap({ spawnPoints: [{ id: 'a', position: [0, 3, 5], yaw: 0 }, { id: 'b', position: [0, 0, -5], yaw: 0 }] });
    m.solids.push(boxAt('plat', 'ground', 'm', 0, 5, [4, 3, 4]));
    expect(validateMap(m)).toEqual([]);
  });

  it('catches duplicate ids, unknown materials and bad sizes', () => {
    const m = baseMap();
    m.solids.push(boxAt('g', 'prop', 'nope', 3, 3, [0, 1, 1]));
    const errs = validateMap(m).join('\n');
    expect(errs).toMatch(/duplicate solid id "g"/);
    expect(errs).toMatch(/unknown material "nope"/);
    expect(errs).toMatch(/non-positive dimension/);
  });

  it('catches colliding geometry outside the walls, but allows decor there', () => {
    const m = baseMap();
    m.solids.push(boxAt('out', 'structure', 'm', 30, 0, [2, 2, 2]));
    m.solids.push(boxAt('mountain', 'decor', 'm', 60, 0, [20, 20, 20]));
    const errs = validateMap(m);
    expect(errs.join()).toMatch(/"out" sticks out/);
    expect(errs.join()).not.toMatch(/mountain/);
  });
});

describe('models', () => {
  const id = Object.keys(MODELS)[0] as keyof typeof MODELS;

  it('collide as their bounding box, scaled and placed at the model origin', () => {
    const b = modelCollisionBox({ id: 'm', role: 'prop', shape: 'model', model: id, position: [10, 0, 5], scale: 2 });
    const { min, max } = MODELS[id];
    expect(b.size[1]).toBeCloseTo((max[1] - min[1]) * 2);
    expect(b.position[0]).toBeCloseTo(10 + (max[0] + min[0]));
    expect(b.position[1]).toBeCloseTo(max[1] + min[1]);
  });

  it('are rejected when unknown', () => {
    const m = baseMap();
    m.solids.push({ id: 'ghost', role: 'prop', shape: 'model', model: 'no_such_model', position: [3, 0, 0] });
    expect(validateMap(m).join()).toMatch(/unknown model "no_such_model"/);
  });

  it('reject an unknown texture set', () => {
    const m = baseMap();
    m.materials.m = { color: '#fff', texture: { set: 'no_such_texture' } };
    expect(validateMap(m).join()).toMatch(/unknown texture set "no_such_texture"/);
  });
});

describe('worldAabb', () => {
  it('grows to fit a rotated box', () => {
    const s: Solid = { id: 'r', role: 'prop', shape: 'box', material: 'm', position: [0, 0, 0], size: [2, 2, 2], rotation: [0, Math.PI / 4, 0] };
    const b = worldAabb(s);
    expect(b.max[0]).toBeCloseTo(Math.SQRT2);
    expect(b.max[1]).toBeCloseTo(1);
  });
});

describe('ramp', () => {
  /** World position of a corner of the ramp's top face. */
  const topPoint = (s: Extract<Solid, { shape: 'box' }>, lx: number, lz: number) =>
    new Vector3(lx * s.size[0] / 2, s.size[1] / 2, lz * s.size[2] / 2)
      .applyQuaternion(new Quaternion().setFromEuler(new Euler(...s.rotation!)))
      .add(new Vector3(...s.position));

  it.each(['+x', '-x', '+z', '-z'] as const)('runs from base height to base+rise along %s', (dir) => {
    const s = ramp('r', 'm', 2, 3, 4, 6, 2, dir, 1) as Extract<Solid, { shape: 'box' }>;
    const sign = dir[0] === '+' ? 1 : -1;
    const alongX = dir[1] === 'x';
    // Low end and high end of the top surface, centre line.
    const low = alongX ? topPoint(s, -sign, 0) : topPoint(s, 0, -sign);
    const high = alongX ? topPoint(s, sign, 0) : topPoint(s, 0, sign);
    expect(low.y).toBeCloseTo(1);
    expect(high.y).toBeCloseTo(3);
    expect(low.x).toBeCloseTo(2);
    expect(low.z).toBeCloseTo(3);
    expect(alongX ? high.x : high.z).toBeCloseTo(alongX ? 2 + sign * 6 : 3 + sign * 6);
  });
});

describe('look fields', () => {
  it('accept a map using every new field', () => {
    const m = baseMap({
      scatter: [{ model: 'fern_02', areas: [[-5, -5, 5, 5]], count: 100, maxDistance: 30 }],
      effects: [
        { kind: 'fire', position: [3, 0, 3], size: 0.8, embers: 10, light: { intensity: 5, distance: 8 } },
        { kind: 'hologram', position: [0, 3, 0], radius: 1, coneHeight: 2 },
        { kind: 'lightShaft', from: [0, 5, 0], to: [1, 0, 1], radius: [0.5, 1.5] },
        { kind: 'screen', position: [0, 2, -9], size: [1.6, 1], variant: 'graph' },
      ],
    });
    m.solids.push({ id: 'piece', role: 'structure', shape: 'model', model: 'rock_moss_set_01#rock_moss_set_01_rock05', position: [-6, 0, 0], scale: 0.8 });
    m.theme = {
      ...m.theme,
      fog: { ...m.theme.fog, density: 0.03 },
      cover: { set: 'brick_wall_001', amount: 0.6, models: ['Barrel_01'] },
      particles: { kind: 'snow', count: 4000 },
      skyBody: { kind: 'earth', azimuth: 30, elevation: 20, angularSize: 18 },
    };
    m.materials.glow = { color: '#fff', cover: false };
    expect(validateMap(m)).toEqual([]);
  });

  it('catch a sky body light out of range', () => {
    const m = baseMap();
    m.theme = { ...m.theme, skyBody: { kind: 'earth', azimuth: 0, elevation: 10, angularSize: 10, light: { azimuth: 30, elevation: 95 } } };
    expect(validateMap(m).join('\n')).toMatch(/sky body light/);
    m.theme.skyBody!.light = { azimuth: 30, elevation: 20 };
    expect(validateMap(m)).toEqual([]);
  });

  it('catch unknown kit pieces, scatter models and cover sets', () => {
    const m = baseMap({ scatter: [{ model: ['fern_02#nope', 'no_model'], points: [[0, 0]] }] });
    m.solids.push({ id: 'p', role: 'prop', shape: 'model', model: 'rock_moss_set_01#nope', position: [3, 0, 0] });
    m.theme = { ...m.theme, cover: { set: 'nope', amount: 2 } };
    const errs = validateMap(m).join('\n');
    expect(errs).toMatch(/unknown model "rock_moss_set_01#nope"/);
    expect(errs).toMatch(/scatter\[0\] uses unknown model "fern_02#nope"/);
    expect(errs).toMatch(/scatter\[0\] uses unknown model "no_model"/);
    expect(errs).toMatch(/cover uses unknown texture set "nope"/);
    expect(errs).toMatch(/cover amount must be 0..1/);
  });

  it('catch scatter over budget and malformed areas', () => {
    const heavy = baseMap({ scatter: [{ model: 'shrub_02', areas: [[-9, -9, 9, 9]], count: 1000 }] });
    expect(validateMap(heavy).join()).toMatch(/scatter would draw ~\d+ triangles/);
    const many = baseMap({ scatter: [{ model: 'Barrel_01', areas: [[-9, -9, 9, 9]], count: 25000 }] });
    expect(validateMap(many).join()).toMatch(/25000 scatter instances exceeds/);
    const bad = baseMap({ scatter: [{ model: 'Barrel_01', areas: [[5, 0, 1, 1]], count: 3 }] });
    expect(validateMap(bad).join()).toMatch(/x0 < x1/);
  });

  it('count fire lights toward the point-light budget', () => {
    const fire = { kind: 'fire' as const, position: [0, 0, 0] as Vec3, size: 1, light: { intensity: 4, distance: 6 } };
    const m = baseMap({ effects: Array.from({ length: 5 }, () => fire) });
    m.theme.pointLights = Array.from({ length: 4 }, () => ({ position: [0, 3, 0] as Vec3, color: '#fff', intensity: 1, distance: 5 }));
    expect(pointLightCount(m)).toBe(9);
    expect(validateMap(m).join()).toMatch(/9 point lights \(theme \+ fire\) exceeds 8/);
  });

  it('catch bad particles, sky bodies, fog density and effects', () => {
    const m = baseMap({
      effects: [
        { kind: 'screen', position: [0, 1, 0], size: [1, 1], variant: 'tv' as 'console' },
        { kind: 'lightShaft', from: [0, 1, 0], to: [0, 1, 0], radius: [1, 1] },
        { kind: 'fire', position: [0, 0, 0], size: 1, color: 'orange' },
      ],
    });
    m.theme = {
      ...m.theme,
      fog: { ...m.theme.fog, density: 2 },
      particles: { kind: 'snow', count: 99999 },
      skyBody: { kind: 'earth', azimuth: 0, elevation: 0, angularSize: 0 },
    };
    const errs = validateMap(m).join('\n');
    expect(errs).toMatch(/fog density/);
    expect(errs).toMatch(/particle count/);
    expect(errs).toMatch(/angularSize/);
    expect(errs).toMatch(/effects\[0\] \(screen\) unknown variant "tv"/);
    expect(errs).toMatch(/effects\[1\] \(lightShaft\) needs distinct/);
    expect(errs).toMatch(/effects\[2\] \(fire\) colour/);
  });

  it('catch a bad scatter seed or maxHeight, and holograms too big or with fractional rings', () => {
    const m = baseMap({
      scatter: [{ model: 'Barrel_01', points: [[0, 0]], seed: 1.5, maxHeight: Number.NaN }],
      effects: [
        { kind: 'hologram', position: [0, 2, 0], radius: 50 },
        { kind: 'hologram', position: [0, 2, 0], radius: 1, rings: 2.5 },
      ],
    });
    const errs = validateMap(m).join('\n');
    expect(errs).toMatch(/scatter\[0\] seed must be a whole number/);
    expect(errs).toMatch(/scatter\[0\] maxHeight must be a finite height/);
    expect(errs).toMatch(/effects\[0\] \(hologram\) needs a finite position and a radius in \(0, 20\]/);
    expect(errs).toMatch(/effects\[1\] \(hologram\) rings must be a whole number/);
  });
});

describe('climbability checks', () => {
  const steep = (deg: number) => ramp('r', 'm', 0, 0, 2, 4, 4 * Math.tan((deg * Math.PI) / 180), '+z');

  it('measures a ramp by the slope of its top face, in either direction', () => {
    expect((walkSlope(steep(30)) * 180) / Math.PI).toBeCloseTo(30);
    expect((walkSlope(ramp('r', 'm', 0, 0, 2, 4, 2, '-x')) * 180) / Math.PI).toBeCloseTo((Math.atan(0.5) * 180) / Math.PI);
    expect(walkSlope(boxAt('b', 'ground', 'm', 0, 0, [1, 1, 1]))).toBe(0);
  });

  it('every registered map passes, and a too-steep ramp or too-tall riser is caught', () => {
    for (const m of MAPS) expect(validateMap(m).filter((e) => /ramp|stairs/.test(e))).toEqual([]);
    const base = MAPS.find((m) => m.id === 'training')!;
    const withRamp = { ...base, solids: [...base.solids, steep(60)] };
    expect(validateMap(withRamp).some((e) => e.includes('steeper than the player can climb'))).toBe(true);
    const tall = [1, 2].map((i) => boxAt(`stair-${i}`, 'ground', 'm', 5, 5 + i, [1, 0.5 * i, 1]));
    const withStairs = { ...base, solids: [...base.solids, ...tall] };
    expect(validateMap(withStairs).some((e) => e.includes('riser'))).toBe(true);
  });
});
