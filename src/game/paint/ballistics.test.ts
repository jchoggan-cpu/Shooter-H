import { describe, expect, it } from 'vitest';
import { ProjectilePool, segmentNearSphere, spreadDirection, stepBallistic, type HitTest, type Vec3Like } from './ballistics';

const v3 = (x = 0, y = 0, z = 0): Vec3Like => ({ x, y, z });

describe('stepBallistic', () => {
  it('follows the exact constant-gravity arc whatever the step size', () => {
    const run = (steps: number) => {
      let p = v3(0, 0, 0);
      let v = v3(0, 10, -45);
      const dt = 1 / steps;
      for (let i = 0; i < steps; i++) {
        const np = v3();
        const nv = v3();
        stepBallistic(p, v, 9.81, dt, np, nv);
        p = np;
        v = nv;
      }
      return { p, v };
    };
    const coarse = run(4);
    const fine = run(240);
    // After 1 s: y = 10 - 9.81/2, z = -45, vy = 10 - 9.81.
    for (const r of [coarse, fine]) {
      expect(r.p.y).toBeCloseTo(10 - 9.81 / 2, 6);
      expect(r.p.z).toBeCloseTo(-45, 6);
      expect(r.v.y).toBeCloseTo(10 - 9.81, 6);
    }
  });

  it('drops a level 45 m/s shot about 1 m over 20 m', () => {
    const t = 20 / 45;
    const p = v3();
    stepBallistic(v3(), v3(0, 0, -45), 9.81, t, p, v3());
    expect(p.z).toBeCloseTo(-20, 6);
    expect(p.y).toBeCloseTo(-0.969, 2);
  });
});

describe('spreadDirection', () => {
  it('returns a unit vector within the spread angle of forward', () => {
    const forwards = [v3(0, 0, -1), v3(1, 0, 0), v3(0, 1, 0), v3(0.6, -0.8, 0)];
    for (const f of forwards)
      for (const [a, b] of [[0, 0], [1, 0.3], [0.5, 0.9], [0.999, 0.5]]) {
        const d = spreadDirection(f, 0.05, a, b, v3());
        expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 9);
        const angle = Math.acos(Math.min(1, d.x * f.x + d.y * f.y + d.z * f.z));
        expect(angle).toBeLessThanOrEqual(0.05 + 1e-9);
      }
  });

  it('is exactly forward with no spread', () => {
    const d = spreadDirection(v3(0, 0, -1), 0, 0.7, 0.2, v3());
    expect(d.z).toBeCloseTo(-1, 12);
  });
});

/** A wall: the plane z = wallZ, facing +z. */
const wallAt = (wallZ: number): HitTest => (from, dir, length) => {
  if (dir.z >= 0) return null;
  const d = (wallZ - from.z) / dir.z;
  return d >= 0 && d <= length ? { distance: d, normal: { x: 0, y: 0, z: 1 } } : null;
};

describe('ProjectilePool', () => {
  it('flies a ball into a wall and reports the hit point on the segment it travelled', () => {
    const pool = new ProjectilePool(4);
    pool.spawn(v3(0, 1.6, 0), v3(0, 0, -45));
    const hits: Vec3Like[] = [];
    let steps = 0;
    while (pool.count > 0 && steps < 600) {
      pool.step(1 / 60, 9.81, wallAt(-10), (_i, p) => hits.push({ ...p }));
      steps++;
    }
    expect(hits).toHaveLength(1);
    expect(hits[0].z).toBeCloseTo(-10, 6);
    // Time to the wall is 10/45 s: drop = ½·g·t².
    expect(hits[0].y).toBeCloseTo(1.6 - 0.5 * 9.81 * (10 / 45) ** 2, 3);
    expect(steps).toBe(Math.ceil((10 / 45) * 60));
  });

  it('never tunnels: a thin wall is hit even when a step jumps right over it', () => {
    const pool = new ProjectilePool(1);
    pool.spawn(v3(0, 0, -0.1), v3(0, 0, -45)); // one step moves 0.75 m
    let hit = false;
    pool.step(1 / 60, 0, wallAt(-0.5), () => (hit = true));
    expect(hit).toBe(true);
  });

  it('drops a ball once it has flown longer than maxAge (no gravity, so it never falls out)', () => {
    const pool = new ProjectilePool(1);
    pool.spawn(v3(), v3(0, 0, -45));
    for (let i = 0; i < 180; i++) pool.step(1 / 60, 0, () => null, () => {}, 3, -50);
    expect(pool.count).toBe(1); // exactly 3 s: still flying
    pool.step(1 / 60, 0, () => null, () => {}, 3, -50);
    expect(pool.count).toBe(0);
  });

  it('drops a ball that falls below minY (no age limit)', () => {
    const pool = new ProjectilePool(1);
    pool.spawn(v3(0, 0, 0), v3(0, -10, 0)); // reaches y = -1 after 0.1 s
    for (let i = 0; i < 5; i++) pool.step(1 / 60, 0, () => null, () => {}, Infinity, -1);
    expect(pool.count).toBe(1); // y = -0.83
    for (let i = 0; i < 2; i++) pool.step(1 / 60, 0, () => null, () => {}, Infinity, -1);
    expect(pool.count).toBe(0);
  });

  it('reuses slots and recycles the oldest when full, without growing', () => {
    const pool = new ProjectilePool(3);
    const slots = [0, 1, 2, 3, 4].map(() => pool.spawn(v3(), v3(0, 0, -1)));
    expect(slots).toEqual([0, 1, 2, 0, 1]);
    expect(pool.count).toBe(3);
    pool.kill(1);
    expect(pool.count).toBe(2);
    expect(pool.spawn(v3(), v3())).toBe(1);
  });

  it('keeps the previous position for render blending', () => {
    const pool = new ProjectilePool(1);
    pool.spawn(v3(0, 0, 0), v3(0, 0, -60));
    pool.step(1 / 60, 0, () => null, () => {});
    expect(pool.prev[2]).toBeCloseTo(0, 6);
    expect(pool.pos[2]).toBeCloseTo(-1, 6);
  });
});

describe('segmentNearSphere', () => {
  const dir = v3(0, 0, -1);
  it('finds spheres along the segment, not before it, after it or off to the side', () => {
    expect(segmentNearSphere(v3(), dir, 1, 0, 0, -0.5, 0.1)).toBe(true);
    expect(segmentNearSphere(v3(), dir, 1, 0.09, 0, -0.5, 0.1)).toBe(true);
    expect(segmentNearSphere(v3(), dir, 1, 0.2, 0, -0.5, 0.1)).toBe(false);
    expect(segmentNearSphere(v3(), dir, 1, 0, 0, -1.3, 0.2)).toBe(false); // beyond the end
    expect(segmentNearSphere(v3(), dir, 1, 0, 0, 0.5, 0.2)).toBe(false); // behind the start
    expect(segmentNearSphere(v3(), dir, 1, 0, 0, 0.15, 0.2)).toBe(true); // the start is inside it
  });
});

describe('gear shots in the pool (Step 2.6)', () => {
  it('keeps kind, power, tag and origin per ball, and drops short-lived pellets after their own life', () => {
    const pool = new ProjectilePool(4);
    const i = pool.spawn({ x: 0, y: 1, z: 0 }, { x: 10, y: 0, z: 0 }, 2, 3, 0.5, 42, 0.2);
    expect([pool.owner[i], pool.kind[i], pool.power[i], pool.tag[i]]).toEqual([2, 3, 0.5, 42]);
    const j = pool.spawn({ x: 0, y: 1, z: 0 }, { x: 10, y: 0, z: 0 });
    expect(pool.kind[j]).toBe(0);
    const none = () => null;
    for (let k = 0; k < 15; k++) pool.step(1 / 60, 0, none, () => {});
    expect(pool.alive[i]).toBe(0);
    expect(pool.alive[j]).toBe(1);
    expect(pool.travelled(j)).toBeCloseTo(2.5, 3);
  });
});
