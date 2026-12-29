import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BALL_PIT, CHARACTER, MOVE, PHYSICS, PLAYER } from '../../../config/constants';
import { CHARACTERS } from '../../characters/characters';
import { capsuleHalfHeight, clipToMovement, REST_VERTICAL, stepHorizontal, stepVertical } from '../../player/movementMath';
import { freshTrap, pitAt, stepTrapdoor } from '../ballPit';
import { freshClimb, stepClimb } from '../climb';
import { collisionShape } from '../mapGeometry';
import { hasCollider } from '../mapTypes';
import { parkMap as map } from './park';

/**
 * Rainbow Park walked in the real physics engine (Rapier, the map's own colliders, the character controller set up as in
 * Player.tsx, the same movement, climbing and trapdoor rules), without a browser: both masts from both sides, every
 * tunnel end to end both ways, in and out of the ball pits, for the smallest, the middle and the biggest character.
 */
let world: RAPIER.World;
let lids: number[];

beforeAll(async () => {
  await RAPIER.init();
  world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  const q = new Quaternion();
  for (const s of map.solids) {
    if (!hasCollider(s)) continue;
    const c = collisionShape(s);
    const d =
      c.shape === 'box' ? RAPIER.ColliderDesc.cuboid(c.size[0] / 2, c.size[1] / 2, c.size[2] / 2)
      : c.shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(c.height / 2, c.radius)
      : c.shape === 'cone' ? RAPIER.ColliderDesc.cone(c.height / 2, c.radius)
      : RAPIER.ColliderDesc.ball(c.radius);
    q.setFromEuler(new Euler(...(c.rotation ?? [0, 0, 0])));
    world.createCollider(d.setTranslation(...c.position).setRotation(q));
  }
  lids = map.ballPits!.map((p) => {
    const [x0, z0, x1, z1] = p.trapdoor!.rect;
    return world.createCollider(RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, 0.06, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, p.floor - 0.06, (z0 + z1) / 2)).handle;
  });
  world.step();
});

class Walker {
  feet = { x: 0, y: 0, z: 0 };
  vel = { x: 0, z: 0 };
  vertical = REST_VERTICAL;
  grounded = false;
  crouched = false;
  time = 0;
  private hitCeiling = false;
  private readonly climb = freshClimb();
  readonly trap = freshTrap();
  private readonly controller = world.createCharacterController(CHARACTER.offset);
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly half: number;

  constructor(readonly radius: number, readonly height: number, x: number, y: number, z: number) {
    this.feet = { x, y: y + 0.05, z };
    this.half = capsuleHalfHeight(height, radius);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(this.half, radius), this.body);
    this.controller.enableAutostep(CHARACTER.stepHeight, CHARACTER.stepMinWidth, false);
    this.controller.enableSnapToGround(CHARACTER.snapToGround);
    this.controller.setMaxSlopeClimbAngle(CHARACTER.maxClimbAngle);
    this.controller.setMinSlopeSlideAngle(CHARACTER.minSlideAngle);
  }

  step(wx: number, wz: number, jump = false) {
    const dt = PHYSICS.timeStep;
    const f = this.feet;
    this.time += dt;
    const wading = pitAt(map.ballPits, f.x, f.y, f.z) >= 0;
    const speed = MOVE.walkSpeed * (wading ? BALL_PIT.speedScale : 1);
    this.vel = stepHorizontal(this.vel, { x: wx, z: wz }, speed, this.grounded, dt);
    this.vertical = stepVertical(this.vertical, { grounded: this.grounded, jumpPressed: jump, hitCeiling: this.hitCeiling }, dt, PHYSICS.gravity[1], wading ? { ...MOVE, jumpHeight: MOVE.jumpHeight * BALL_PIT.jumpScale } : MOVE);
    const l = Math.hypot(wx, wz) || 1;
    const c = stepClimb(this.climb, map.climbs, { ...f, radius: this.radius, wishX: wx, wishZ: wz, faceX: wx / l, faceZ: wz / l, vy: this.vertical.vy, grounded: this.grounded, jump, blocked: false, scale: 1, dt });
    if (c.moved) {
      this.vel = { x: c.vx, z: c.vz };
      this.vertical = { vy: c.vy, coyote: 0, buffer: 0 };
    }
    let lid = -1;
    map.ballPits!.forEach((p, k) => {
      if (f.x < p.rect[0] || f.x > p.rect[2] || f.z < p.rect[1] || f.z > p.rect[3]) return;
      if (stepTrapdoor(this.trap, p, f.x, f.y, f.z, this.radius, this.grounded, this.crouched, Math.hypot(this.vel.x, this.vel.z), dt, c.on >= 0 || c.moved)) lid = lids[k];
      if (this.trap.pullX || this.trap.pullZ) this.vel = { x: this.trap.pullX, z: this.trap.pullZ };
    });
    const desired = { x: this.vel.x * dt, y: this.vertical.vy * dt, z: this.vel.z * dt };
    this.collider.setTranslation({ x: f.x, y: f.y + this.radius + this.half, z: f.z });
    this.controller.computeColliderMovement(this.collider, desired, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (o) => o.handle !== lid && o.handle !== this.collider.handle);
    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    this.hitCeiling = desired.y > 0 && moved.y < desired.y - 1e-4;
    this.vel = clipToMovement(this.vel, desired, moved, dt);
    f.x += moved.x;
    f.y += moved.y;
    f.z += moved.z;
  }
  /** Walks straight at (x, z) until within `near` m; false after `limit` s. */
  to(x: number, z: number, near = 0.5, limit = 14): boolean {
    for (const end = this.time + limit; this.time < end; ) {
      const [dx, dz] = [x - this.feet.x, z - this.feet.z];
      const d = Math.hypot(dx, dz);
      if (d < near) return true;
      this.step(dx / d, dz / d);
    }
    return false;
  }
  /** Keeps pushing one way (or none) until `done`, at most `limit` s. */
  push(wx: number, wz: number, done: () => boolean, limit = 8): boolean {
    for (const end = this.time + limit; this.time < end; ) {
      if (done()) return true;
      this.step(wx, wz);
    }
    return done();
  }
  where = () => `${this.feet.x.toFixed(2)}, ${this.feet.y.toFixed(2)}, ${this.feet.z.toFixed(2)}`;
  free() {
    world.removeCharacterController(this.controller);
    world.removeRigidBody(this.body);
  }
}

const sizes = [...Object.values(CHARACTERS)].map((c) => ({ name: c.name, r: c.radius, h: c.height })).sort((a, b) => a.r - b.r);
const people = [sizes[0], { name: 'middle', r: PLAYER.radius, h: PLAYER.height }, sizes[sizes.length - 1]];

describe.each(sizes)('the trapdoor and $name', ({ r, h }) => {
  it.each([true, false])('drops them from every spot it opens at (crouched: %s)', (crouched) => {
    let opened = 0;
    for (const p of map.ballPits!) {
      const [x0, z0, x1, z1] = p.trapdoor!.rect;
      for (let i = 0; i <= 10; i++)
        for (let k = 0; k <= 10; k++) {
          const w = new Walker(r, h, x0 + ((x1 - x0) * i) / 10, p.floor, z0 + ((z1 - z0) * k) / 10);
          w.crouched = crouched;
          let opens = 0;
          const start = w.where();
          for (let t = 0, end = 180; t < end && w.feet.y > -3; t++) {
            const was = w.trap.open;
            w.step(0, 0);
            if (was <= 0 && w.trap.open > 0) {
              opens++;
              end = t + 120;
            }
          }
          if (opens) {
            opened++;
            expect(w.feet.y, `opened at ${start} but no drop`).toBeLessThan(-3);
            expect(opens).toBe(1);
          }
          w.free();
        }
    }
    expect(opened).toBeGreaterThan(80); // a fair part of the 242 spots
  });
});

describe.each(sizes)('down and straight back up: $name', ({ r, h }) => {
  it.each([[0, 1], [1, 1], [0, -1], [1, -1]])('drops in, then climbs out at the first try holding forward (pit %s, from side %s)', (k, side) => {
    const p = map.ballPits![k];
    const [x0, z0, x1, z1] = p.trapdoor!.rect;
    const w = new Walker(r, h, (x0 + x1) / 2 + side * 0.5, p.floor, (z0 + z1) / 2);
    w.crouched = true;
    expect(w.push(0, 0, () => w.feet.y < p.floor - 0.4, 3), w.where()).toBe(true);
    w.crouched = false;
    // Forward held from here on, never let go: down to the floor at most once, up the ladder, out on to the pit's floor.
    let falls = 0;
    let rising = false;
    const out = w.push(1, 0, () => {
      if (w.vertical.vy > 1) rising = true;
      else if (rising && w.feet.y < p.floor - 0.6 && w.vertical.vy < -1) {
        falls++;
        rising = false;
      }
      return w.grounded && w.feet.y > p.floor - 0.1 && w.feet.x > x1;
    }, 6);
    const where = w.where();
    w.free();
    expect(out, where).toBe(true);
    expect(falls).toBe(0);
  });
});

describe('cover', () => {
  it('nobody standing on a team spawn is in view from the other side\'s (or their own) crow\'s nests', () => {
    const eyes = sizes.map((c) => c.h);
    const open: string[] = [];
    for (const c of map.climbs!.filter((k) => /net-s/.test(k.id)))
      for (const dx of [-1, 0, 1])
        for (const dz of [-1.1, 0, 1.1])
          for (const h of [Math.min(...eyes) * 0.9, 1.7, Math.max(...eyes)])
            for (const sp of map.spawnPoints)
              for (const up of [0.3, 1, 1.9])
                for (const side of [-0.35, 0.35]) {
                  const o = { x: c.position[0] + dx, y: c.position[1] + c.height + h, z: dz };
                  const d = { x: sp.position[0] + side - o.x, y: sp.position[1] + up - o.y, z: sp.position[2] - o.z };
                  const l = Math.hypot(d.x, d.y, d.z);
                  const hit = world.castRay(new RAPIER.Ray(o, { x: d.x / l, y: d.y / l, z: d.z / l }), l, true);
                  if (!hit) open.push(`${c.id} ${dx},${dz} +${h.toFixed(1)} -> ${sp.id} +${up}`);
                }
    expect(open).toEqual([]);
  });
});

describe.each(people)('$name in Rainbow Park', ({ r, h }) => {
  const walk = (x: number, y: number, z: number, run: (w: Walker) => void) => {
    const w = new Walker(r, h, x, y, z);
    for (let i = 0; i < 20; i++) w.step(0, 0);
    try {
      run(w);
    } finally {
      w.free();
    }
  };
  describe.each([['south', 1], ['north', -1]] as const)('from the %s', (_, s) => {
    it.each(map.climbs!.filter((c) => /net/.test(c.id) && Math.sign(c.position[2]) === s).map((c) => [c.id, c] as const))('climbs %s into its nest, and drops off the other side to the deck', (_id, c) => {
      walk(c.position[0], 3, s * 3, (w) => {
        const top = c.position[1] + c.height;
        expect(w.push(0, -s, () => w.feet.y > top - 0.05 && w.grounded, 6), w.where()).toBe(true);
        expect(Math.abs(w.feet.z)).toBeLessThan(1.3 + r);
        // Round the mast and out over the other net's gap.
        expect(w.to(c.position[0] + 0.8, 0, 0.3) && w.to(c.position[0], -s * 0.95, 0.15), w.where()).toBe(true);
        expect(w.push(0, -s, () => w.feet.y < 3.3, 5), w.where()).toBe(true);
      });
    });

    const pitZ = s * 18.05;
    const open = (w: Walker, crouched: boolean) => {
      w.crouched = crouched;
      expect(w.push(0, 0, () => w.feet.y < -4, 4), w.where()).toBe(true);
      w.crouched = false;
    };
    it('wades in by the ramp, through the trapdoor, by the crystal cave and up out of the far stump', () => {
      walk(31, 0, s * 25, (w) => {
        expect(w.to(31, s * 19, 0.4) && w.to(34.65, pitZ, 0.25), w.where()).toBe(true);
        expect(w.feet.y).toBeCloseTo(-1.1, 1);
        open(w, false);
        for (const [x, z] of [[33, s * 16], [33, 0], [40, 0], [40, -s * 26]]) expect(w.to(x, z), `${x}, ${z}: ${w.where()}`).toBe(true);
        expect(w.push(1, 0, () => w.feet.y > -0.05 && w.feet.x > 41.3, 6), w.where()).toBe(true);
        expect(w.to(43, -s * 28), w.where()).toBe(true);
        expect(w.feet.y).toBeGreaterThan(-0.1);
      });
    });
    it('by the mushroom cave and up out of the far garden house', () => {
      walk(34.65, -1.1, pitZ, (w) => {
        open(w, true);
        for (const [x, z] of [[31, s * 18], [22, s * 18], [22, 0], [10, 0], [10, -s * 20]]) expect(w.to(x, z), `${x}, ${z}: ${w.where()}`).toBe(true);
        expect(w.push(1, 0, () => w.feet.y > -0.05 && w.feet.x > 11.9, 6), w.where()).toBe(true);
      });
    });
    it('and back: into the house or the stump from above, home under the ground, up the trapdoor and out of the pit', () => {
      walk(13, 0, s * 20, (w) => {
        expect(w.push(-1, 0, () => w.feet.y < -4, 5), w.where()).toBe(true);
        for (const [x, z] of [[10, 0], [22, 0], [22, s * 18], [33.2, pitZ]]) expect(w.to(x, z), `${x}, ${z}: ${w.where()}`).toBe(true);
        expect(w.push(1, 0, () => w.feet.y > -1.15 && w.grounded, 5), w.where()).toBe(true);
        expect(w.to(33, s * 15.6) && w.to(31, s * 16) && w.to(31, s * 12.5), w.where()).toBe(true);
        expect(w.feet.y).toBeGreaterThan(-0.1);
      });
      walk(43, 0, s * 26, (w) => expect(w.push(-1, 0, () => w.feet.y < -4, 5), w.where()).toBe(true));
    });
    it('finds the ladders from beside them', () => {
      for (const [x, z] of [[40, s * 26], [10, s * 20], [34.6, pitZ]])
        for (const off of [-0.8, 0.8])
          walk(x, -4.2, z + off, (w) => expect(w.push(1, 0, () => w.feet.y > -1.15 && w.grounded, 6), w.where()).toBe(true));
    });
    it('gets on to the ship by the gangplank and up the stairs to the helm', () => {
      walk(6, 0, s * 12, (w) => {
        expect(w.to(6, s * 2.4) && w.to(-3.4, s * 2.1) && w.to(-9, s * 2.1), w.where()).toBe(true);
        expect(w.feet.y).toBeCloseTo(5.4, 1);
      });
    });
  });
});
