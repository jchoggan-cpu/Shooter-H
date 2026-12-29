import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion } from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CHARACTER, ESCALATOR, MOVE, PHYSICS } from '../../../config/constants';
import { buildNavGrid, nearestNode } from '../../bots/navGrid';
import { NavSearch } from '../../bots/navPath';
import { HideSpotFinder } from '../../bots/hideSpots';
import { CHARACTERS } from '../../characters/characters';
import { capsuleHalfHeight, clipToMovement, REST_VERTICAL, stepHorizontal, stepVertical } from '../../player/movementMath';
import { treadOver, type EscalatorDef } from '../detail/escalator';
import { carryAlong } from '../escalatorMove';
import { beltSpeed, beltUnder, freshRide } from '../escalatorRide';
import { collisionShape } from '../mapGeometry';
import { hasCollider } from '../mapTypes';
import { mallMap as map } from './mall';

/** Starlight Mall's escalators ridden in the real physics engine, as Player.tsx does it: the carry, then their own move. */
const all = map.detail!.escalators!;
const dt = PHYSICS.timeStep;
let world: RAPIER.World;
beforeAll(async () => {
  await RAPIER.init();
  world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  const q = new Quaternion();
  for (const s of map.solids) {
    if (!hasCollider(s)) continue;
    const c = collisionShape(s);
    if (Math.abs(c.position[2]) > 14) continue;
    const d = c.shape === 'box' ? RAPIER.ColliderDesc.cuboid(c.size[0] / 2, c.size[1] / 2, c.size[2] / 2) : c.shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(c.height / 2, c.radius) : c.shape === 'cone' ? RAPIER.ColliderDesc.cone(c.height / 2, c.radius) : RAPIER.ColliderDesc.ball(c.radius);
    q.setFromEuler(new Euler(...(c.rotation ?? [0, 0, 0])));
    world.createCollider(d.setTranslation(...c.position).setRotation(q));
  }
  world.step();
});

class Rider {
  feet: { x: number; y: number; z: number };
  vel = { x: 0, z: 0 };
  vertical = REST_VERTICAL;
  grounded = false;
  time = 0;
  readonly ride = freshRide();
  private hitCeiling = false;
  private readonly controller = world.createCharacterController(CHARACTER.offset);
  private readonly body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  private readonly collider: RAPIER.Collider;
  private readonly centre: number;
  constructor(readonly r: number, h: number, x: number, y: number, z: number) {
    this.feet = { x, y: y + 0.05, z };
    const half = capsuleHalfHeight(h, r);
    this.centre = r + half;
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(half, r), this.body);
    this.controller.enableAutostep(CHARACTER.stepHeight, CHARACTER.stepMinWidth, false);
    this.controller.enableSnapToGround(CHARACTER.snapToGround);
    this.controller.setMaxSlopeClimbAngle(CHARACTER.maxClimbAngle);
    this.controller.setMinSlopeSlideAngle(CHARACTER.minSlideAngle);
    riders.push(this);
  }
  step(wx = 0, jump = false, clock = dt, speed: number = MOVE.walkSpeed) {
    const f = this.feet;
    this.time += dt;
    this.vel = stepHorizontal(this.vel, { x: wx, z: 0 }, speed, this.grounded, dt);
    this.vertical = stepVertical(this.vertical, { grounded: this.grounded, jumpPressed: jump, hitCeiling: this.hitCeiling }, dt);
    const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    this.collider.setTranslation({ x: f.x, y: f.y + this.centre, z: f.z });
    const c = carryAlong(this.ride, all, this.controller, this.collider as never, f, this.centre, this.vertical.vy, this.grounded, clock, flags);
    const desired = { x: this.vel.x * dt, y: this.vertical.vy * dt, z: this.vel.z * dt };
    this.controller.computeColliderMovement(this.collider, desired, flags);
    const m = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    this.hitCeiling = desired.y > 0 && m.y < desired.y - 1e-4;
    this.vel = clipToMovement(this.vel, desired, m, dt);
    f.x += m.x + (c?.x ?? 0);
    f.y += m.y + (c?.y ?? 0);
    f.z += m.z + (c?.z ?? 0);
    this.collider.setTranslation({ x: f.x, y: f.y + this.centre, z: f.z });
  }
  /** Lets the others' queries find it where it is now (as the game's physics step does). */
  settle() {
    this.body.setTranslation(this.feet, false);
    this.collider.setTranslationWrtParent({ x: 0, y: this.centre, z: 0 });
    world.step();
  }
  free() {
    world.removeCharacterController(this.controller);
    world.removeRigidBody(this.body);
  }
}
let riders: Rider[] = [];
afterEach(() => {
  riders.forEach((r) => r.free());
  riders = [];
});

const along = (d: EscalatorDef, x: number) => (x - d.position[0]) * d.dir;
const line = (d: EscalatorDef, s: number) => d.position[1] + (Math.min(d.run, Math.max(0, s)) * d.rise) / d.run;
const put = (d: EscalatorDef, s: number, r: number, h: number, side = 0) => new Rider(r, h, d.position[0] + d.dir * s, line(d, s) + 0.1, d.position[2] + side);
const sizes = Object.values(CHARACTERS).map((c) => ({ name: c.name, r: c.radius, h: c.height })).sort((a, b) => a.r - b.r);
const people = [sizes[0], sizes[sizes.length - 1]];

describe.each(people)('riding as $name', ({ r, h }) => {
  it.each(all.map((d) => [d.id, d] as const))('%s: standing still, from end to end at the drawn speed, feet on the steps, off at the end', (_, d) => {
    const up = d.travel === 'up';
    for (const crouch of [1, 0.6])
      for (const side of [0, 0.95 - r, r - 0.95]) {
        const w = put(d, up ? 0.15 : d.run - 0.15, r, h * crouch, side);
        let from: { t: number; s: number } | null = null;
        let to = from;
        for (let k = 0; k < 60 * 11; k++) {
          const s0 = along(d, w.feet.x);
          w.step();
          const s = along(d, w.feet.x);
          expect(Math.hypot(w.vel.x, w.vel.z)).toBeLessThan(0.05); // stands: no walking legs
          if (s > 1 && s < d.run - 1) {
            from ??= { t: w.time, s };
            to = { t: w.time, s };
            expect((s - s0) * (up ? 1 : -1)).toBeGreaterThan(0.012); // never a stop
            expect(w.grounded).toBe(true);
            // A round foot hovers over a slope; against the tread as drawn at that moment it is a few cm.
            const over = w.feet.y - line(d, s) - treadOver(d, s, w.time);
            expect(over).toBeGreaterThan(-0.1);
            expect(over).toBeLessThan(0.2);
          }
        }
        expect(Math.abs((to!.s - from!.s) / (to!.t - from!.t))).toBeCloseTo(ESCALATOR.speed, 1);
        const s = along(d, w.feet.x);
        expect(up ? s - d.run : -s, `${d.id} side ${side}: rolled off the end`).toBeGreaterThan(0.25);
        expect(up ? s - d.run : -s).toBeLessThan(0.7);
        expect(w.feet.y).toBeCloseTo(line(d, up ? d.run : 0) + CHARACTER.offset, 1);
        expect(w.feet.z).toBeCloseTo(d.position[2] + side, 1); // no drift
        const rest = w.feet.x;
        for (let k = 0; k < 60; k++) w.step();
        expect(w.feet.x).toBeCloseTo(rest, 3);
        w.free();
        riders.pop();
      }
  });

  it('walks with and against every one, end to end', () => {
    for (const d of all)
      for (const way of [1, -1]) {
        const w = put(d, way > 0 ? -0.8 : d.run + 0.8, r, h);
        let k = 0;
        while (k < 600 && (way > 0 ? along(d, w.feet.x) < d.run + 0.6 : along(d, w.feet.x) > -0.6)) w.step(way * d.dir), k++;
        expect(k, `${d.id} way ${way}`).toBeLessThan((60 * (d.run + 2)) / (MOVE.walkSpeed * 0.7 - ESCALATOR.speed));
        w.free();
        riders.pop();
      }
  });

  it('jumps on the way and comes down on the steps, further along', () => {
    const d = all[0];
    const w = put(d, 1, r, h);
    for (let k = 0; k < 30; k++) w.step();
    const s = along(d, w.feet.x);
    w.step(0, true);
    let top = 0;
    let air = 0;
    do {
      w.step();
      air++;
      top = Math.max(top, w.feet.y - line(d, along(d, w.feet.x)));
    } while (!w.grounded && air < 200);
    expect(top).toBeGreaterThan(0.6);
    expect(along(d, w.feet.x) - s).toBeCloseTo((air + 1) * dt * ESCALATOR.speed, 1);
    expect(beltUnder(all, w.feet.x, w.feet.y, w.feet.z)).toBe(0);
  });

  it('stands still on them while the clock does', () => {
    const w = put(all[0], 3, r, h);
    for (let k = 0; k < 30; k++) w.step();
    const x = w.feet.x;
    for (let k = 0; k < 120; k++) w.step(0, false, 0);
    expect(w.feet.x).toBeCloseTo(x, 1);
  });

  it('waits behind someone standing in the way at the end, unharmed, and can walk back out', () => {
    const d = all[0];
    const block = put(d, d.run + 0.1, r, h);
    block.step();
    block.settle();
    const w = put(d, d.run - 2.5, r, h);
    for (let k = 0; k < 60 * 6; k++) w.step();
    const gap = Math.hypot(w.feet.x - block.feet.x, w.feet.y - block.feet.y);
    expect(gap).toBeGreaterThan(2 * r - 0.05);
    expect(gap).toBeLessThan(2 * r + 0.3);
    expect(w.feet.y).toBeGreaterThan(line(d, along(d, w.feet.x)) - 0.05);
    for (let k = 0; k < 60; k++) w.step(-d.dir);
    expect(along(d, w.feet.x)).toBeLessThan(d.run - 3);
  });
});

describe('bots and the steps', () => {
  const g = buildNavGrid(map);
  it('know which way each runs, take longer paths against them, and never hide there', () => {
    const lanes = all.map((d) => {
      let n = 0;
      for (let i = 0; i < g.count; i++) if (g.reachable[i] && beltUnder([d], g.x[i], g.y[i], g.z[i]) === 0) {
        n++;
        expect(g.belt![i]).toBe(Math.sign(beltSpeed(d)));
      }
      return n;
    });
    for (const n of lanes) expect(n).toBeGreaterThan(8);
    const finder = new HideSpotFinder(g);
    finder.step(1e9);
    expect(finder.spots.length).toBeGreaterThan(20);
    for (const s of finder.spots) expect(beltUnder(all, s.x, s.y, s.z)).toBe(-1);
    // Straight down against the up escalator is still the way when it is much the shortest.
    const search = new NavSearch(g);
    const out = new Int32Array(4096);
    const n = search.find(nearestNode(g, -19.5, 5, -3.5, 2), nearestNode(g, -29.3, 0, -3.5, 2), out);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(16);
  });
});
