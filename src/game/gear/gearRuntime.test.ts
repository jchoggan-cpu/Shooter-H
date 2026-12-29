import { describe, expect, it } from 'vitest';
import { GEAR, PHYSICS } from '../../config/constants';
import type { Side } from '../match/teams';
import { balloonDef, blasterDef, mineDef, SHOT_KIND, shieldDef } from './gearDefs';
import { NOT_IN_LIFT } from '../world/noGear';
import { GearRuntime, type GearFx, type GearHost } from './gearRuntime';
import type { PickupSpotLike } from './pickups';
import { shieldStops } from './shields';

const dt = PHYSICS.timeStep;

/** Ten spots in a row 10 m apart, the first ones asking for each item in turn. */
const spots: PickupSpotLike[] = Array.from({ length: 10 }, (_, k) => ({
  position: [k * 10, 0, 0] as [number, number, number],
  gear: (['bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip', 'waterBalloons', 'waterBalloons', 'splatMine', 'popShield'] as const)[k],
}));

function setup(teams: Side[] = ['pink', 'teal', 'pink']) {
  const log = { spawned: [] as { kind: number; owner: number; tag: number; power: number; speed: number }[], splats: [] as [number, number][], fx: [] as GearFx[], paint: 0, pushes: 0 };
  let blocked = false;
  const host: GearHost = {
    spawn: (_o, v, owner, kind, power, tag) => void log.spawned.push({ kind, owner, tag, power, speed: Math.hypot(v.x, v.y, v.z) }),
    splat: (victim, shooter) => void log.splats.push([victim, shooter]),
    clear: () => !blocked,
    paint: () => void log.paint++,
    push: () => void log.pushes++,
    fx: (k) => void log.fx.push(k),
  };
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const g = new GearRuntime(spots, teams, host, rand);
  teams.forEach((_, i) => g.setBody(i, 500 + i * 20, 0, 500, 1.7, false));
  return { g, log, block: (b: boolean) => void (blocked = b) };
}

const itemOf = (g: GearRuntime, gear: string) => g.items.find((it) => it.gear === gear)!;
const fwd = { x: 0, y: 0, z: -1 };
const origin = { x: 0, y: 1.5, z: 0 };

describe('gear runtime: pickups, drops and respawns', () => {
  it('starts with the fixed count of every item resting on spots', () => {
    const { g } = setup();
    expect(g.items.length).toBe(Object.values(GEAR.counts).reduce((a, b) => a + b, 0));
    expect(g.items.every((it) => it.status === 'resting')).toBe(true);
  });

  it('walking over an item takes it, toasts it and selects a new blaster', () => {
    const { g, log } = setup();
    const pump = itemOf(g, 'bloopPump');
    g.setBody(0, pump.x + 0.5, 0, pump.z, 1.7, false);
    g.step(dt);
    expect(pump.status).toBe('held');
    expect(g.people[0].inv.main?.id).toBe('bloopPump');
    expect(g.people[0].inv.active).toBe('main');
    expect(g.toast.text).toBe('Got the Bloop Pump!');
    expect(log.fx).toContain('pickup');
    expect(g.people[0].walkedTakes).toBe(1);
  });

  it('a guest\'s swap request waits a moment for its body on the host to reach the item, then lapses', () => {
    const { g } = setup();
    g.give(0, 'bloopPump');
    const rapid = itemOf(g, 'rapidSplatter');
    // Asked a few steps before the body (shown a moment behind) gets there.
    g.people[0].swapLatch = GEAR.swapLatch;
    g.setBody(0, rapid.x + 4, 0, rapid.z, 1.7, false);
    for (let k = 0; k < 10; k++) g.step(dt);
    expect(rapid.status).toBe('resting');
    g.setBody(0, rapid.x, 0, rapid.z, 1.7, false);
    g.step(dt);
    expect(g.people[0].inv.main?.id).toBe('rapidSplatter');
    expect(g.people[0].swapLatch).toBe(0);
    // Asked and never got there: it lapses, and walking over later does not swap.
    const { g: h } = setup();
    h.give(0, 'bloopPump');
    const r2 = itemOf(h, 'rapidSplatter');
    h.people[0].swapLatch = GEAR.swapLatch;
    h.setBody(0, r2.x + 4, 0, r2.z, 1.7, false);
    for (let t = 0; t < GEAR.swapLatch + 0.1; t += dt) h.step(dt);
    h.setBody(0, r2.x, 0, r2.z, 1.7, false);
    h.step(dt);
    expect(h.people[0].inv.main?.id).toBe('bloopPump');
  });

  it('counts only items taken by walking over them, not gives from the test hooks', () => {
    const { g } = setup();
    g.give(0, 'waterBalloons');
    expect(g.people[0].walkedTakes).toBe(0);
  });

  it('a second main blaster is only swapped in when asked (F), dropping the first with its paint', () => {
    const { g } = setup();
    expect(g.give(0, 'bloopPump')).toBe(true);
    const rapid = itemOf(g, 'rapidSplatter');
    g.setBody(0, rapid.x, 0, rapid.z, 1.7, false);
    g.step(dt);
    expect(rapid.status).toBe('resting');
    expect(g.playerHud().swap).toBe('rapidSplatter');
    g.people[0].wantSwap = true;
    g.step(dt);
    expect(g.people[0].inv.main?.id).toBe('rapidSplatter');
    const pump = itemOf(g, 'bloopPump');
    expect(pump.status).toBe('dropped');
    expect(pump.amount).toBe(blasterDef('bloopPump').paint);
    // The one who dropped it can't take it straight back.
    g.setBody(0, pump.x, 0, pump.z, 1.7, false);
    g.step(dt);
    expect(pump.status).toBe('dropped');
  });

  it('painted out: carried gear drops where they were, with what was left, then despawns and comes back full', () => {
    const { g } = setup();
    g.give(1, 'hoseSprayer');
    g.give(1, 'waterBalloons');
    g.people[1].inv.main!.paint = 40;
    g.paintedOut(1);
    g.setBody(1, 520, 0, 500, 1.7, true);
    const hose = itemOf(g, 'hoseSprayer');
    expect(hose.status).toBe('dropped');
    expect(hose.amount).toBe(40);
    expect(Math.hypot(hose.x - 520, hose.z - 500)).toBeLessThan(1);
    expect(g.people[1].inv.main).toBeNull();
    expect(g.people[1].inv.extra).toBeNull();
    // Someone else can pick it up while it lies there, and gets what was left in it.
    g.setBody(2, hose.x, 0, hose.z, 1.7, false);
    g.step(dt);
    expect(g.people[2].inv.main).toEqual({ id: 'hoseSprayer', paint: 40, item: hose.id });
    // Painted out again and nobody takes anything: after dropLife it all goes back to spots, full.
    g.paintedOut(2);
    g.setBody(2, 900, 0, 900, 1.7, true);
    expect(hose.status).toBe('dropped');
    for (let t = 0; t < GEAR.dropLife + 0.5; t += dt) g.step(dt);
    expect(hose.status).toBe('resting');
    expect(hose.amount).toBe(blasterDef('hoseSprayer').paint);
    expect(g.items.every((it) => it.status === 'resting')).toBe(true);
  });

  it('a blaster run dry goes back to the Paint Popper and the item respawns after the delay', () => {
    const { g, log } = setup();
    g.give(0, 'bloopPump');
    const pump = itemOf(g, 'bloopPump');
    g.people[0].inv.main!.paint = 1;
    g.trigger(0, true, 0, dt, origin, fwd, null);
    expect(log.spawned.length).toBe(blasterDef('bloopPump').pellets);
    expect(g.people[0].inv.main).toBeNull();
    expect(g.people[0].inv.active).toBe('starter');
    expect(pump.status).toBe('waiting');
    for (let t = 0; t < GEAR.respawnDelay + 0.1; t += dt) g.step(dt);
    expect(pump.status).toBe('resting');
  });

  it('the last balloon thrown sends the item back to respawn; a cooldown spaces throws', () => {
    const { g, log } = setup();
    g.give(0, 'waterBalloons');
    expect(g.useExtra(0, origin, fwd, 0)).toBe(true);
    expect(g.useExtra(0, origin, fwd, 0)).toBe(false);
    for (let n = 1; n < balloonDef().count; n++) {
      for (let t = 0; t < balloonDef().cooldown + dt; t += dt) g.step(dt);
      expect(g.useExtra(0, origin, fwd, 0)).toBe(true);
    }
    expect(log.spawned.filter((s) => s.kind === SHOT_KIND.balloon).length).toBe(balloonDef().count);
    expect(g.people[0].inv.extra).toBeNull();
    expect(g.items.filter((it) => it.gear === 'waterBalloons').some((it) => it.status === 'waiting')).toBe(true);
  });
});

describe('gear runtime: hits', () => {
  it('a pump blast counts one splat for its first pellet on someone and a second at closeHits', () => {
    const { g, log } = setup();
    g.give(0, 'bloopPump');
    g.trigger(0, true, 0, dt, origin, fwd, null);
    const blast = log.spawned[0].tag;
    for (let k = 0; k < 8; k++) g.hitPerson(SHOT_KIND.pellet, 0, 1, blast, 3, 1, 0, 1, 0, 0, -1);
    expect(log.splats.length).toBe(2);
  });

  it('hose droplets soak in: about one splat per 1 / soak droplets, and push', () => {
    const { g, log } = setup();
    const soak = blasterDef('hoseSprayer').soak!;
    const n = Math.ceil(1 / soak);
    for (let k = 0; k < n; k++) g.hitPerson(SHOT_KIND.droplet, 0, 1, k, 2, 1, 0, 1, 0, 0, -1);
    expect(log.splats.length).toBe(1);
    expect(log.pushes).toBe(n);
  });

  it('a full-charge Long Drip far away counts two splats, a weak one up close one', () => {
    const { g, log } = setup();
    const def = blasterDef('longDrip');
    g.hitPerson(SHOT_KIND.drip, 0, 1, 0, def.bigRange! + 1, 1, 0, 1, 0, 0, -1);
    expect(log.splats.length).toBe(def.bigValue);
    g.hitPerson(SHOT_KIND.drip, 0, 0.3, 0, 30, 1, 0, 1, 0, 0, -1);
    expect(log.splats.length).toBe(def.bigValue! + 1);
  });

  it('a balloon splash counts once per other-team person in reach, never team-mates, and not through walls', () => {
    const { g, log, block } = setup(['pink', 'teal', 'teal', 'pink']);
    g.setBody(1, 1, 0, 0, 1.7, false);
    g.setBody(2, 0, 0, 1.5, 1.7, false);
    g.setBody(3, 0.5, 0, 0, 1.7, false);
    g.hitSurface(SHOT_KIND.balloon, 0, 1, 0, 0, 0, 0);
    expect(log.splats.map((s) => s[0]).sort()).toEqual([1, 2]);
    expect(log.paint).toBe(1);
    block(true);
    g.hitSurface(SHOT_KIND.balloon, 0, 1, 0, 0, 0, 0);
    expect(log.splats.length).toBe(2);
  });

  it('a shield blocks a splash for its own team and is worn down only by the other team', () => {
    const { g, log } = setup(['pink', 'teal']);
    g.give(1, 'popShield');
    g.setBody(1, 0, 0, 0, 1.7, false);
    // Facing -z (yaw 0): the shield opens in front at z = -distance.
    expect(g.useExtra(1, origin, fwd, 0)).toBe(true);
    const s = g.shields[0];
    expect(s.z).toBeCloseTo(-(shieldDef().distance ?? 0));
    // A balloon landing on the far side of the shield.
    g.hitSurface(SHOT_KIND.balloon, 0, 1, 0, 0, 0.5, -3.2);
    expect(log.splats.length).toBe(0);
    const health = s.health;
    expect(health).toBeLessThan(shieldDef().health!);
    g.hitShield(s, SHOT_KIND.ball, 1, 0, 1, -1.4);
    expect(s.health).toBe(health);
    for (let k = 0; k < 20 && !s.gone; k++) g.hitShield(s, SHOT_KIND.ball, 0, 0, 1, -1.4);
    expect(s.gone).toBe(true);
  });

  it('a mine arms, triggers on someone of the other team walking close, and pops a splat on them', () => {
    const { g, log } = setup(['pink', 'teal']);
    g.give(0, 'splatMine');
    g.setBody(0, 0, 0, 0, 1.7, false);
    expect(g.useExtra(0, origin, fwd, 0)).toBe(true);
    g.setBody(0, 30, 0, 0, 1.7, false);
    const def = mineDef();
    for (let t = 0; t < def.armTime! + 0.1; t += dt) g.step(dt);
    expect(g.mines[0].status).toBe('armed');
    g.setBody(1, 1, 0, 0, 1.7, false);
    for (let t = 0; t < def.popDelay! + 0.1; t += dt) g.step(dt);
    expect(g.mines[0].status).toBe('gone');
    expect(log.splats).toEqual([[1, 0]]);
  });

  it('refuses a mine or a shield over an elevator (noPlace), keeps it, and tells the local player', () => {
    const { g } = setup(['pink', 'teal']);
    g.noPlace = (x, _y, _z, margin) => (Math.abs(x) < 1 + margin ? NOT_IN_LIFT : null);
    g.give(0, 'splatMine');
    g.setBody(0, 0, 0, 0, 1.7, false);
    const toast = g.toast.serial;
    expect(g.useExtra(0, origin, fwd, 0)).toBe(false);
    expect(g.mines.length).toBe(0);
    expect(g.toast.serial).toBe(toast + 1);
    expect(g.toast.text).toBe(NOT_IN_LIFT);
    g.setBody(0, 5, 0, 0, 1.7, false);
    expect(g.useExtra(0, origin, fwd, 0)).toBe(true);
    expect(g.mines.length).toBe(1);
  });

  it('other-team paint pops a mine harmlessly; the owner team cannot', () => {
    const { g, log } = setup(['pink', 'teal']);
    g.give(0, 'splatMine');
    g.setBody(0, 0, 0, 0, 1.7, false);
    g.useExtra(0, origin, fwd, 0);
    g.hitMine(g.mines[0], SHOT_KIND.ball, 0, 0, 0, 0);
    expect(g.mines[0].status).toBe('arming');
    g.hitMine(g.mines[0], SHOT_KIND.ball, 1, 0, 0, 0);
    expect(g.mines[0].status).toBe('gone');
    expect(log.splats.length).toBe(0);
  });

  it('stream droplets leave a splat only every splatEvery-th', () => {
    const { g } = setup();
    const every = blasterDef('hoseSprayer').splatEvery;
    let left = 0;
    for (let k = 0; k < every * 10; k++) if (g.hitSurface(SHOT_KIND.droplet, 0, 1, k, 0, 0, 0) > 0) left++;
    expect(left).toBe(10);
  });

  it('heavy gear slows its holder only while firing, spinning or charging', () => {
    const { g } = setup();
    g.give(0, 'rapidSplatter');
    g.trigger(0, true, 0, dt, origin, fwd, null);
    expect(g.people[0].moveScale).toBe(blasterDef('rapidSplatter').moveScale);
    g.trigger(0, false, 0, dt, origin, fwd, null);
    expect(g.people[0].moveScale).toBe(1);
  });
});

describe('gear runtime: the Paint Popper\'s Lucky Glob', () => {
  it('makes every 8th ball of each person a Lucky Glob, and says so one ball ahead', () => {
    const { g } = setup();
    const lucky: boolean[] = [];
    for (let k = 0; k < 16; k++) {
      expect(g.luckyNext(0)).toBe((k + 1) % 8 === 0);
      lucky.push(g.starterShot(0));
    }
    expect(lucky.map((x, k) => (x ? k + 1 : 0)).filter(Boolean)).toEqual([8, 16]);
    expect(g.starterShot(1)).toBe(false); // everyone counts their own
  });

  it('splats who it hits once, and splashes the other team right next to them (not team-mates, not through walls)', () => {
    const { g, log, block } = setup(['pink', 'teal', 'teal', 'pink']);
    g.setBody(1, 0, 0, 0, 1.7, false);
    g.setBody(2, 0.9, 0, 0, 1.7, false); // close by
    g.setBody(3, -0.9, 0, 0, 1.7, false); // a team-mate of the shooter
    g.hitPerson(SHOT_KIND.lucky, 0, 1, 0, 10, 1, 0, 1, 0, 0, -1);
    expect(log.splats).toEqual([
      [1, 0],
      [2, 0],
    ]);
    expect(log.fx).toContain('lucky');
    log.splats.length = 0;
    block(true);
    g.hitPerson(SHOT_KIND.lucky, 0, 1, 0, 10, 1, 0, 1, 0, 0, -1);
    expect(log.splats).toEqual([[1, 0]]);
  });

  it('leaves a bigger splat on walls and splashes anyone right there, but not far away', () => {
    const { g, log } = setup(['pink', 'teal']);
    g.setBody(1, 0.5, 0, 0, 1.7, false);
    expect(g.hitSurface(SHOT_KIND.lucky, 0, 1, 0, 0, 0.5, 0)).toBe(blasterDef('splatShot').luckySize);
    expect(log.splats).toEqual([[1, 0]]);
    log.splats.length = 0;
    g.setBody(1, 5, 0, 0, 1.7, false);
    g.hitSurface(SHOT_KIND.lucky, 0, 1, 0, 0, 0.5, 0);
    expect(log.splats.length).toBe(0);
    expect(log.paint).toBe(0); // no ground splash of its own: one big splat
  });
});

describe('gear runtime: fixes from review', () => {
  it('a full-charge Long Drip near miss splashes only past bigRange, and not through walls or the target\'s own shield', () => {
    const { g, log, block } = setup(['pink', 'teal']);
    const d = blasterDef('longDrip');
    g.setBody(1, 0.3, 0, 0, 1.7, false);
    g.hitSurface(SHOT_KIND.drip, 0, 1, 0, 0, 0.5, 0, d.bigRange! - 1);
    expect(log.splats.length).toBe(0);
    g.hitSurface(SHOT_KIND.drip, 0, 1, 0, 0, 0.5, 0, d.bigRange! + 1);
    expect(log.splats).toEqual([[1, 0]]);
    log.splats.length = 0;
    block(true);
    g.hitSurface(SHOT_KIND.drip, 0, 1, 0, 0, 0.5, 0, d.bigRange! + 1);
    expect(log.splats.length).toBe(0);
  });

  it('cancel loses a Long Drip charge without firing', () => {
    const { g, log } = setup();
    g.give(0, 'longDrip');
    for (let k = 0; k < 40; k++) g.trigger(0, true, 0, dt, origin, fwd, null);
    expect(g.people[0].charge).toBeGreaterThan(0.5);
    g.cancel(0);
    const before = log.spawned.length;
    for (let k = 0; k < 10; k++) g.trigger(0, false, 0, dt, origin, fwd, null);
    expect(log.spawned.length).toBe(before);
    expect(g.people[0].charge).toBe(0);
  });

  it('bots fire pickup blasters at their level\'s share of the rate', () => {
    const { g, log } = setup();
    g.give(1, 'hoseSprayer');
    for (let k = 0; k < 60; k++) g.trigger(1, true, 0, dt, origin, fwd, null, 0.4);
    expect(log.spawned.length).toBeLessThanOrEqual(Math.ceil(blasterDef('hoseSprayer').fireRate * 0.4));
  });

  it('a top-up takes only what fits: the rest stays in the item where it lies', () => {
    const { g } = setup(['pink', 'teal']);
    const [a, b] = g.items.filter((it) => it.gear === 'waterBalloons');
    g.setBody(0, a.x, 0, a.z, 1.7, false);
    g.step(dt);
    g.setBody(0, 0, 0, 0, 1.7, false);
    g.step(dt);
    g.useExtra(0, origin, fwd, 0); // two left
    g.setBody(0, b.x, 0, b.z, 1.7, false);
    g.step(dt);
    expect(g.people[0].inv.extra?.count).toBe(balloonDef().count);
    expect(b.status).toBe('resting');
    expect(b.amount).toBe(balloonDef().count - 1);
    expect(g.toast.text).toBe('Topped up the Water Balloons!');
  });

  it('give() never loses an item: one already in hand is just filled up', () => {
    const { g } = setup(['pink', 'teal']);
    g.give(0, 'waterBalloons');
    g.setBody(0, 0, 0, 0, 1.7, false);
    g.useExtra(0, origin, fwd, 0);
    expect(g.give(0, 'waterBalloons')).toBe(true);
    expect(g.people[0].inv.extra?.count).toBe(balloonDef().count);
    expect(g.give(0, 'waterBalloons')).toBe(true);
    expect(g.give(0, 'waterBalloons')).toBe(true);
    checkInvariants(g);
  });

  it('takes turns on ties: two people on the same item do not always hand it to the player', () => {
    const winners = new Set<number>();
    for (let warm = 0; warm < 3; warm++) {
      const { g } = setup(['pink', 'teal']);
      for (let k = 0; k < warm; k++) g.step(dt);
      const pump = itemOf(g, 'bloopPump');
      g.setBody(0, pump.x, 0, pump.z, 1.7, false);
      g.setBody(1, pump.x, 0, pump.z, 1.7, false);
      g.step(dt);
      winners.add(pump.holder);
    }
    expect(winners).toEqual(new Set([0, 1]));
  });

  it('keeps every item exactly once (resting, held by one slot, dropped or waiting) through many random steps', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { g } = setup(['pink', 'teal', 'pink', 'teal']);
      let s = seed * 7919;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const ids = ['bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip', 'waterBalloons', 'splatMine', 'popShield'] as const;
      for (let step = 0; step < 3000; step++) {
        const who = Math.floor(rnd() * 4);
        const op = rnd();
        if (op < 0.25) {
          const it = g.items[Math.floor(rnd() * g.items.length)];
          g.setBody(who, it.x + (rnd() - 0.5), 0, it.z, 1.7, false);
        } else if (op < 0.3) g.people[who].wantSwap = true;
        else if (op < 0.34) {
          g.setBody(who, g.bodies[who].x, 0, g.bodies[who].z, 1.7, true);
          g.paintedOut(who);
          g.step(dt);
          g.setBody(who, g.bodies[who].x, 0, g.bodies[who].z, 1.7, false);
        } else if (op < 0.38) g.give(who, ids[Math.floor(rnd() * ids.length)]);
        else if (op < 0.45) g.useExtra(who, origin, fwd, rnd() * 6);
        else if (op < 0.55 && g.people[who].inv.main) g.trigger(who, true, 0, dt, origin, fwd, null);
        else if (op < 0.6) g.choose(who, rnd() < 0.5 ? 'toggle' : 'last');
        g.step(dt * (1 + rnd() * 40));
        checkInvariants(g);
      }
    }
  });
});

/** Every item is in one state; a held one is in exactly one slot of its holder; every slot is a held item. */
function checkInvariants(g: GearRuntime) {
  const counts: Record<string, number> = {};
  for (const it of g.items) counts[it.gear] = (counts[it.gear] ?? 0) + 1;
  expect(counts).toEqual(GEAR.counts);
  const inSlots = new Map<number, number>();
  g.people.forEach((p, i) => {
    for (const slot of [p.inv.main, p.inv.extra]) {
      if (!slot) continue;
      expect(inSlots.has(slot.item), `item ${slot.item} in two slots`).toBe(false);
      inSlots.set(slot.item, i);
      const it = g.items[slot.item];
      expect(it.status, `item ${slot.item} in a slot but ${it.status}`).toBe('held');
      expect(it.holder).toBe(i);
      expect(it.gear).toBe(slot.id);
    }
  });
  for (const it of g.items) if (it.status === 'held') expect(inSlots.get(it.id), `held item ${it.id} (${it.gear}) in nobody's slot`).toBe(it.holder);
}

describe('gear runtime: splash sight lines', () => {
  it('start off the surface a splash landed on, along its normal, so that wall never blocks it', () => {
    const { g } = setup(['pink', 'teal']);
    const starts: number[][] = [];
    // A wall in the plane x = 0: only a line that starts at x <= 0 is blocked by it.
    g.host = { ...g.host, clear: (ax, ay, az) => (starts.push([ax, ay, az]), ax > 0.01) };
    g.setBody(1, 1.2, 0, 0, 1.7, false);
    const splats: number[] = [];
    const splat = g.host.splat;
    g.host.splat = (v, s, ...rest) => (splats.push(v), splat(v, s, ...rest));
    // A balloon bursting on the wall's face (normal +x) reaches someone standing in front of it.
    g.hitSurface(SHOT_KIND.balloon, 0, 1, 0, 0, 1, 0, 0, { x: 1, y: 0, z: 0 });
    expect(starts[0][0]).toBeCloseTo(GEAR.splashLift, 6);
    expect(splats).toEqual([1]);
    // Without the normal (straight up) the same line starts in the wall and is blocked.
    splats.length = 0;
    g.hitSurface(SHOT_KIND.balloon, 0, 1, 0, 0, 1, 0);
    expect(splats).toEqual([]);
  });
});

describe('gear runtime: Free-for-All (everyone on their own side)', () => {
  const ffa = ['p0', 'p1', 'p2', 'p3'];

  it('a balloon splash counts on everyone else in reach, never the thrower', () => {
    const { g, log } = setup(ffa);
    g.setBody(0, 0.2, 0, 0, 1.7, false);
    g.setBody(1, 1, 0, 0, 1.7, false);
    g.setBody(2, 0, 0, 1.5, 1.7, false);
    g.setBody(3, 0.5, 0, 0, 1.7, true);
    g.hitSurface(SHOT_KIND.balloon, 0, 1, 0, 0, 0, 0);
    expect(log.splats.map((x) => x[0]).sort()).toEqual([1, 2]);
  });

  it('a mine goes off on anyone but its owner, and anyone but the owner can paint it down', () => {
    const { g, log } = setup(ffa);
    g.give(2, 'splatMine');
    g.setBody(2, 0, 0, 0, 1.7, false);
    expect(g.useExtra(2, origin, fwd, 0)).toBe(true);
    const def = mineDef();
    for (let t = 0; t < def.armTime! + 0.1; t += dt) g.step(dt);
    // The owner walking over it: nothing.
    for (let t = 0; t < def.popDelay! + 0.1; t += dt) g.step(dt);
    expect(g.mines[0].status).toBe('armed');
    g.setBody(2, 30, 0, 0, 1.7, false);
    g.setBody(0, 1, 0, 0, 1.7, false);
    for (let t = 0; t < def.popDelay! + 0.1; t += dt) g.step(dt);
    expect(g.mines[0].status).toBe('gone');
    expect(log.splats).toEqual([[0, 2]]);
    g.give(1, 'splatMine');
    g.setBody(1, 60, 0, 0, 1.7, false);
    g.useExtra(1, origin, fwd, 0);
    const m = g.mines[g.mines.length - 1];
    g.hitMine(m, SHOT_KIND.ball, 1, 0, 0, 0);
    expect(m.status).toBe('arming');
    g.hitMine(m, SHOT_KIND.ball, 3, 0, 0, 0);
    expect(m.status).toBe('gone');
  });

  it('a one-sided shield lets only its owner\'s paint through and is worn down by everyone else', () => {
    const { g } = setup(ffa);
    g.give(1, 'popShield');
    g.setBody(1, 0, 0, 0, 1.7, false);
    expect(g.useExtra(1, origin, fwd, 0)).toBe(true);
    const s = g.shields[0];
    expect(shieldStops(s, 'p1')).toBe(false);
    for (const other of ['p0', 'p2', 'p3']) expect(shieldStops(s, other)).toBe(true);
    const health = s.health;
    g.hitShield(s, SHOT_KIND.ball, 1, 0, 1, -1.4);
    expect(s.health).toBe(health);
    g.hitShield(s, SHOT_KIND.ball, 3, 0, 1, -1.4);
    expect(s.health).toBeLessThan(health);
  });
});
