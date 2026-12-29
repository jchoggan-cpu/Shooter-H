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
import { carryAlong, crowdOf, type Crowd } from '../escalatorMove';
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
  private readonly crowd: Crowd;
  constructor(readonly r: number, readonly height: number, x: number, y: number, z: number) {
    this.feet = { x, y: y + 0.05, z };
    const half = capsuleHalfHeight(height, r);
    this.centre = r + half;
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(half, r), this.body);
    this.controller.enableAutostep(CHARACTER.stepHeight, CHARACTER.stepMinWidth, false);
    this.controller.enableSnapToGround(CHARACTER.snapToGround);
    this.controller.setMaxSlopeClimbAngle(CHARACTER.maxClimbAngle);
    this.controller.setMinSlopeSlideAngle(CHARACTER.minSlideAngle);
    riders.push(this);
    const at = riders.length - 1;
    this.crowd = {
      isPerson: (c) => riders.some((o) => o.collider.handle === c.handle),
      touches: (px, py, pz, gap) => crowdOf(world as never, { participants: riders.map((o) => ({ feet: o.feet, height: o.height, collider: o.collider.handle })), byCollider: new Map() }, at, () => ({ radius: r, height })).touches(px, py, pz, gap),
    };
  }
  step(wx = 0, jump = false, clock = dt, speed: number = MOVE.walkSpeed, wz = 0) {
    const f = this.feet;
    this.time += dt;
    this.vel = stepHorizontal(this.vel, { x: wx, z: wz }, speed, this.grounded, dt);
    this.vertical = stepVertical(this.vertical, { grounded: this.grounded, jumpPressed: jump, hitCeiling: this.hitCeiling }, dt);
    const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    this.collider.setTranslation({ x: f.x, y: f.y + this.centre, z: f.z });
    const c = carryAlong(this.ride, all, this.controller, this.collider as never, f, this.centre, this.vertical.vy, this.grounded, clock, flags, undefined, this.crowd);
    const desired = { x: this.vel.x * dt, y: this.vertical.vy * dt, z: this.vel.z * dt };
    if (this.ride.rail && Math.sign(desired.z) === this.ride.rail) desired.z = 0;
    this.controller.computeColliderMovement(this.collider, desired, flags, undefined, this.ride.through ? (o) => !this.crowd.isPerson(o as never) : undefined);
    const m = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded() || (this.grounded && this.ride.on && this.vertical.vy <= 0);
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
        const seen: { t: number; s: number }[] = [];
        for (let k = 0; k < 60 * 11; k++) {
          const s0 = along(d, w.feet.x);
          w.step();
          const s = along(d, w.feet.x);
          expect(Math.hypot(w.vel.x, w.vel.z)).toBeLessThan(0.05); // stands: no walking legs
          if (s > 1 && s < d.run - 1) {
            seen.push({ t: w.time, s });
            expect((s - s0) * (up ? 1 : -1)).toBeGreaterThan(0.012); // never a stop
            expect(w.grounded).toBe(true);
            // A round foot hovers over a slope; against the tread as drawn at that moment it is a few cm.
            const over = w.feet.y - line(d, s) - treadOver(d, s, w.time);
            expect(over).toBeGreaterThan(-0.1);
            expect(over).toBeLessThan(0.2);
          }
        }
        const [from, to] = [seen[0], seen[seen.length - 1]];
        expect(Math.abs((to.s - from.s) / (to.t - from.t))).toBeCloseTo(ESCALATOR.speed, 1);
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

  it.each(all.map((d) => [d.id, d] as const))('%s: someone standing at the end stops nobody for long, and all can walk off', (_, d) => {
    const up = d.travel === 'up';
    const out = up ? 1 : -1;
    const at = (q: number) => (up ? d.run + q : -q);
    const block = put(d, at(0.1), r, h);
    const queue = [2, 3.4, 4.8].map((q) => put(d, at(-q), r, h));
    const past = (w: Rider) => (along(d, w.feet.x) - at(0)) * out;
    for (let k = 0; k < 60 * 14; k++) {
      for (const w of [block, ...queue]) {
        const { x, y } = w.feet;
        w.step();
        w.settle();
        if (k > 30) expect(w.grounded, `step ${k} ${[block, ...queue].map((o) => `${past(o).toFixed(2)} ${o.feet.y.toFixed(2)} ${o.grounded} ${o.ride.through} ${o.vertical.vy.toFixed(2)}`).join(' | ')}`).toBe(true); // no falling pose
        expect(Math.hypot(w.feet.x - x, w.feet.y - y)).toBeLessThan(0.15);
      }
    }
    expect(past(block)).toBeCloseTo(0.1, 0);
    for (const w of queue) expect(past(w)).toBeGreaterThan(2 * r); // clear of whoever stands there
    // Then everyone walks away sideways (the atrium's railing is straight ahead).
    for (const w of [...queue].sort((a, b) => past(b) - past(a))) {
      const from = w.feet.z;
      for (let k = 0; k < 40; k++) w.step(0, false, dt, MOVE.walkSpeed, Math.sign(d.position[2])), w.settle();
      expect(Math.abs(w.feet.z - from), JSON.stringify([w.feet, w.ride, riders.map((o) => o.feet)])).toBeGreaterThan(1.5);
    }
  });

  it('gets out along either rail, crouched too, against the steps and without a jolt', () => {
    const slow: string[] = [];
    for (const d of all)
      for (const way of [1, -1])
        for (const side of [0.5, -0.5])
          for (const v of [MOVE.crouchSpeed, MOVE.walkSpeed, MOVE.sprintSpeed]) {
            const w = put(d, way > 0 ? -0.8 : d.run + 0.8, r, h);
            const n = Math.hypot(1, side);
            let k = 0;
            let jolt = 0;
            for (; k < 60 * 20 && (way > 0 ? along(d, w.feet.x) < d.run + 0.8 : along(d, w.feet.x) > -0.8); k++) {
              const y = w.feet.y;
              w.step((way * d.dir) / n, false, dt, v, side / n);
              if (k > 10) jolt = Math.max(jolt, Math.abs(w.feet.y - y));
            }
            if (k > 60 * 17 || jolt > 0.2) slow.push(`${d.id} way ${way} side ${side} at ${v}: ${(k / 60).toFixed(1)} s, jolt ${jolt.toFixed(2)}, reached ${along(d, w.feet.x).toFixed(1)}`);
            w.free();
            riders.pop();
          }
    expect(slow).toEqual([]);
  });

  it('is thrown up and along them by a Pounce or slides on them, and lands riding', () => {
    for (const d of all)
      for (const way of [1, -1]) {
        const w = put(d, 3.8, r, h);
        for (let k = 0; k < 30; k++) w.step();
        w.vel = { x: way * d.dir * 11, z: 0 };
        w.vertical = { vy: 6, coyote: 0, buffer: 0 };
        for (let k = 0; k < 60 * 12; k++) {
          w.step();
          expect(w.feet.y).toBeGreaterThan(-0.05); // (a pounce may well clear the railing)
        }
        expect(w.grounded).toBe(true);
        expect(w.ride.vx).toBe(0); // at rest beyond an end
        w.free();
        riders.pop();
      }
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
