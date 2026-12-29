import { describe, expect, it } from 'vitest';
import { GEAR } from '../../config/constants';
import { balloonDef, extraDef, mineDef, shieldDef, type PickupGearId } from './gearDefs';
import { activeGear, dropAll, freshInventory, fullAmount, offerFor, quickSwitch, select, spendExtra, spendMain, takeItem, toggle } from './inventory';
import { canPlaceMine, defuseMine, inTriggerRange, mineBlink, placeMine, stepMine, type Mine } from './mines';
import { canGrab, createItems, dropItem, holdItem, itemCounts, pickFreeSpot, stepItems, useUpItem, type ItemEvent, type PickupSpotLike } from './pickups';
import { hitShield, openShield, shieldBlocks, shieldStops, stepShield } from './shields';
import { BlastTally, distanceToBody, drySoak, soakHit, splashLook, splashRing, splashVictims, type SplashPerson } from './splash';

const DT = 1 / 60;
const person = (index: number, team: 'pink' | 'teal', x: number, z: number, out = false): SplashPerson => ({ index, team, x, y: 0, z, height: 1.8, radius: 0.4, out });

describe('splash (balloons and mines)', () => {
  const people = [person(0, 'pink', 0, 0), person(1, 'teal', 1.5, 0), person(2, 'teal', 4, 0), person(3, 'teal', -1, 1, true), person(4, 'pink', 0.5, 0.5)];
  it('splats every other-team person within the radius exactly once, never team-mates or anyone painted out', () => {
    const out: number[] = [];
    const n = splashVictims(0, 0.2, 0, 2.6, 'pink', people, out);
    expect(out.slice(0, n)).toEqual([1]);
    const m = splashVictims(2.5, 0.2, 0, 2.6, 'teal', people, out);
    expect(out.slice(0, m).sort()).toEqual([0, 4]);
  });

  it('measures to the body, not the feet, and lets a wall or shield veto someone', () => {
    expect(distanceToBody(0, 1, 0, person(0, 'pink', 0, 0))).toBe(0);
    expect(distanceToBody(0, 3, 0, person(0, 'pink', 0, 0))).toBeCloseTo(3 - 1.4 - 0.4, 6);
    const out: number[] = [];
    expect(splashVictims(0, 0, 0, 3, 'pink', people, out, (p) => p.index !== 1)).toBe(0);
  });
});

describe('Bloop Pump blast tally', () => {
  it('counts the first pellet on someone and the closeHits-th, never more, per blast', () => {
    const t = new BlastTally(8);
    const splats = [1, 2, 3, 4, 5, 6, 7].map(() => t.hit(1, 3, 4));
    expect(splats).toEqual([1, 0, 0, 1, 0, 0, 0]);
    expect(t.hit(1, 5, 4)).toBe(1); // someone else in the same blast
    expect(t.hit(2, 3, 4)).toBe(1); // the next blast counts again
  });
});

describe('Hose Sprayer soak', () => {
  it('needs several droplets per splat, carries the rest, and dries off', () => {
    const soak = new Float32Array(4);
    let splats = 0;
    for (let i = 0; i < 4; i++) splats += soakHit(soak, 2, 0.3);
    expect(splats).toBe(1);
    expect(soak[2]).toBeCloseTo(0.2, 5);
    drySoak(soak, 1, 0.5);
    expect(soak[2]).toBe(0);
    expect(soakHit(soak, 1, 1)).toBe(1);
  });
});

describe('Sneaky Splat Mine', () => {
  const def = mineDef();
  const step = (m: Mine, seconds: number, near: boolean) => {
    const events: string[] = [];
    for (let t = 0; t < seconds; t += DT) {
      const e = stepMine(m, def, DT, near);
      if (e !== 'none') events.push(e);
    }
    return events;
  };

  it('arms after its arm time and ignores people until then', () => {
    const m = placeMine(1, 0, 'pink', 0, 0, 0);
    expect(step(m, def.armTime! - 0.1, true)).toEqual([]);
    expect(m.status).toBe('arming');
    expect(step(m, 0.2, false)).toEqual(['armed']);
  });

  it('triggers when someone of the other team comes close, and pops after the warning delay', () => {
    const m = placeMine(1, 0, 'pink', 0, 0, 0);
    step(m, def.armTime! + 0.05, false);
    expect(step(m, 0.1, true)).toEqual(['triggered']);
    expect(step(m, def.popDelay!, false)).toEqual(['pop']);
    expect(m.status).toBe('gone');
  });

  it('checks the trigger distance horizontally and not on another floor', () => {
    const m = placeMine(1, 0, 'pink', 0, 0, 0);
    expect(inTriggerRange(m, def, 1.5, 0, 1)).toBe(true);
    expect(inTriggerRange(m, def, 2.5, 0, 0)).toBe(false);
    expect(inTriggerRange(m, def, 0, 3, 0)).toBe(false);
  });

  it('can be popped early by paint, fizzles out in the end, and each person may have only maxActive out', () => {
    const m = placeMine(1, 0, 'pink', 0, 0, 0);
    expect(defuseMine(m)).toBe(true);
    expect(defuseMine(m)).toBe(false);
    const old = placeMine(2, 0, 'pink', 0, 0, 0);
    expect(step(old, def.life! + 0.1, false)).toEqual(['armed', 'fizzle']);
    const mines = [placeMine(3, 0, 'pink', 0, 0, 0), placeMine(4, 0, 'pink', 0, 0, 0), placeMine(5, 1, 'teal', 0, 0, 0)];
    expect(canPlaceMine(mines, 0, def)).toBe(false);
    expect(canPlaceMine(mines, 1, def)).toBe(true);
    mines[0].status = 'gone';
    expect(canPlaceMine(mines, 0, def)).toBe(true);
  });

  it('blinks faster once armed and very fast when triggered (so it is fair to everyone)', () => {
    const m = placeMine(0, 0, 'pink', 0, 0, 0);
    const flips = (status: Mine['status']) => {
      m.status = status;
      let n = 0;
      let last = mineBlink(m, 0);
      for (let t = 0; t < 2; t += 0.005) {
        const b = mineBlink(m, t);
        if (b !== last) n++;
        last = b;
      }
      return n;
    };
    expect(flips('armed')).toBeGreaterThan(flips('arming'));
    expect(flips('triggered')).toBeGreaterThan(flips('armed'));
  });
});

describe('Pop-up Paint Shield', () => {
  const def = shieldDef();
  it('opens in front of you, facing your way, and blocks lines through the canopy from either side', () => {
    const s = openShield(1, 0, 'pink', 0, 0, 0, 0, def); // facing -z
    expect(s.z).toBeCloseTo(-def.distance!, 6);
    expect(shieldBlocks(s, def, 0, 1.2, -10, 0, 1.2, 5)).toBe(true);
    expect(shieldBlocks(s, def, 0, 1.2, 5, 0, 1.2, -10)).toBe(true);
    expect(shieldBlocks(s, def, 5, 1.2, -10, 5, 1.2, 5)).toBe(false); // passes beside it
    expect(shieldBlocks(s, def, 0, 1.2, 0, 3, 1.2, 0)).toBe(false); // does not cross it
  });

  it('is one-sided by team: the other team\'s paint stops on it, its own team paints straight through', () => {
    const s = openShield(1, 0, 'pink', 0, 0, 0, 0, def);
    expect(shieldStops(s, 'teal')).toBe(true);
    expect(shieldStops(s, 'pink')).toBe(false);
    hitShield(s, 'teal', def.health);
    expect(shieldStops(s, 'teal')).toBe(false); // popped
  });

  it('loses health only to other-team paint and pops when it runs out', () => {
    const s = openShield(1, 0, 'pink', 0, 0, 0, 0, def);
    expect(hitShield(s, 'pink', 5)).toBe('hit');
    expect(s.health).toBe(def.health);
    let r = 'hit';
    let hits = 0;
    while (r === 'hit') {
      r = hitShield(s, 'teal', 1);
      hits++;
    }
    expect(r).toBe('popped');
    expect(hits).toBe(def.health);
    expect(s.gone).toBe(true);
    expect(shieldBlocks(s, def, 0, 1.2, -10, 0, 1.2, 5)).toBe(false);
  });

  it('closes after its duration', () => {
    const s = openShield(1, 0, 'pink', 0, 0, 0, 0, def);
    let e = 'none';
    let t = 0;
    while (e === 'none' && t < 20) {
      e = stepShield(s, def, DT);
      t += DT;
    }
    expect(e).toBe('expired');
    expect(t).toBeCloseTo(def.duration!, 1);
  });
});

describe('inventory', () => {
  const offer = (gear: PickupGearId, item = 0, amount = fullAmount(gear)) => ({ gear, amount, item });

  it('starts with the Paint Popper only, and takes a main blaster into the empty slot and switches to it', () => {
    const inv = freshInventory();
    expect(activeGear(inv)).toBe('splatShot');
    expect(select(inv, 'main')).toBe(false); // nothing there yet
    expect(takeItem(inv, offer('bloopPump'), false).action).toBe('take');
    expect(activeGear(inv)).toBe('bloopPump');
  });

  it('switches with 1 / 2, the wheel and Q (last used)', () => {
    const inv = freshInventory();
    takeItem(inv, offer('rapidSplatter'), false);
    expect(select(inv, 'starter')).toBe(true);
    expect(activeGear(inv)).toBe('splatShot');
    expect(toggle(inv)).toBe(true);
    expect(activeGear(inv)).toBe('rapidSplatter');
    expect(quickSwitch(inv)).toBe(true);
    expect(activeGear(inv)).toBe('splatShot');
    expect(quickSwitch(inv)).toBe(true);
    expect(activeGear(inv)).toBe('rapidSplatter');
  });

  it('tops up the same item (only what fits), needs a swap for a different one, and swapping drops the old one with its paint', () => {
    const inv = freshInventory();
    takeItem(inv, offer('hoseSprayer', 1), false);
    spendMain(inv, 50);
    expect(offerFor(inv, offer('hoseSprayer', 2))).toBe('topUp');
    // A full one on the floor: 50 fit, the rest stays in it (it is not used up).
    const top = takeItem(inv, offer('hoseSprayer', 2), false);
    expect(top.usedUp).toBe(-1);
    expect(top.left).toBe(fullAmount('hoseSprayer') - 50);
    expect(inv.main!.paint).toBe(fullAmount('hoseSprayer'));
    // One that fits completely is used up.
    spendMain(inv, 30);
    const all = takeItem(inv, offer('hoseSprayer', 5, 20), false);
    expect(all.usedUp).toBe(5);
    expect(all.left).toBe(0);
    expect(inv.main!.paint).toBe(fullAmount('hoseSprayer') - 10);
    inv.main!.paint = fullAmount('hoseSprayer');
    expect(offerFor(inv, offer('hoseSprayer', 3))).toBe('none');
    expect(takeItem(inv, offer('longDrip', 4), false).action).toBe('none');
    spendMain(inv, 10);
    const sw = takeItem(inv, offer('longDrip', 4), true);
    expect(sw.action).toBe('swap');
    expect(sw.dropped).toEqual({ gear: 'hoseSprayer', amount: fullAmount('hoseSprayer') - 10, item: 1 });
    expect(inv.main!.id).toBe('longDrip');
  });

  it('runs dry: back to the Paint Popper and the item is used up; extras count down', () => {
    const inv = freshInventory();
    takeItem(inv, offer('bloopPump', 7), false);
    expect(spendMain(inv, fullAmount('bloopPump') - 1)).toBe(-1);
    expect(spendMain(inv, 1)).toBe(7);
    expect(inv.main).toBeNull();
    expect(activeGear(inv)).toBe('splatShot');
    takeItem(inv, offer('waterBalloons', 9), false);
    expect(activeGear(inv)).toBe('splatShot'); // an extra never changes the blaster in hand
    for (let left = extraDef('waterBalloons').count; left > 1; left--) expect(spendExtra(inv)).toBe(-1);
    expect(spendExtra(inv)).toBe(9);
    expect(inv.extra).toBeNull();
  });

  it('drops everything when painted out, with what is left in it', () => {
    const inv = freshInventory();
    takeItem(inv, offer('rapidSplatter', 1), false);
    takeItem(inv, offer('splatMine', 2), false);
    spendMain(inv, 20);
    spendExtra(inv);
    expect(dropAll(inv)).toEqual([
      { gear: 'rapidSplatter', amount: fullAmount('rapidSplatter') - 20, item: 1 },
      { gear: 'splatMine', amount: 1, item: 2 },
    ]);
    expect(inv.main).toBeNull();
    expect(inv.extra).toBeNull();
    expect(activeGear(inv)).toBe('splatShot');
  });
});

describe('arena items (pickup, drop, respawn)', () => {
  const spots: PickupSpotLike[] = [0, 1, 2, 3, 4, 5].map((i) => ({ position: [i * 10, 0, 0] as const }));
  spots[2] = { position: [20, 0, 0], gear: 'longDrip' };
  const counts = { bloopPump: 1, longDrip: 1, waterBalloons: 2 };
  const rules = { dropLife: GEAR.dropLife, respawnDelay: GEAR.respawnDelay, regrabLock: GEAR.regrabLock, spotClearance: GEAR.spotClearance };
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const run = (items: ReturnType<typeof createItems>, seconds: number, people: { x: number; z: number }[] = []) => {
    const events: ItemEvent[] = [];
    const all: ItemEvent[] = [];
    for (let t = 0; t < seconds; t += 0.1) {
      stepItems(items, spots, people, rules, fullAmount, 0.1, rand, events);
      all.push(...events);
    }
    return all;
  };

  it('places the fixed counts, preferred spots first, each on its own spot, full', () => {
    const items = createItems(spots, counts, fullAmount, rand);
    expect(itemCounts(items)).toEqual(counts);
    expect(items.find((i) => i.gear === 'longDrip')!.spot).toBe(2);
    expect(new Set(items.map((i) => i.spot)).size).toBe(items.length);
    for (const it of items) expect(it.amount).toBe(fullAmount(it.gear));
  });

  it('is grabbed by walking over it, not from afar or another floor', () => {
    const [it] = createItems(spots, counts, fullAmount, rand);
    expect(canGrab(it, 0, it.x + 0.5, 0, it.z, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(true);
    expect(canGrab(it, 0, it.x + 3, 0, it.z, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(false);
    expect(canGrab(it, 0, it.x, 4, it.z, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(false);
    holdItem(it, 0);
    expect(canGrab(it, 1, it.x, 0, it.z, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(false);
  });

  it('dropped gear keeps its paint, can\'t be regrabbed by the dropper at once, then goes back to a free spot full after dropLife', () => {
    const items = createItems(spots, counts, fullAmount, rand);
    const it = items[0];
    holdItem(it, 3);
    dropItem(it, 99, 0, 5, 2, 3, rules);
    expect(it.status).toBe('dropped');
    expect(canGrab(it, 3, 99, 0, 5, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(false);
    expect(canGrab(it, 4, 99, 0, 5, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(true);
    run(items, GEAR.regrabLock + 0.2);
    expect(canGrab(it, 3, 99, 0, 5, GEAR.pickupRadius, GEAR.pickupHeight)).toBe(true);
    const events = run(items, GEAR.dropLife);
    expect(events.map((e) => e.kind)).toEqual(['despawned', 'appeared']);
    expect(it.status).toBe('resting');
    expect(it.amount).toBe(fullAmount(it.gear));
    expect(items.filter((o) => o.status === 'resting').map((o) => o.spot).length).toBe(new Set(items.filter((o) => o.status === 'resting').map((o) => o.spot)).size);
  });

  it('used-up items come back after the respawn delay at a free spot away from people, keeping the counts fixed', () => {
    const items = createItems(spots, counts, fullAmount, rand);
    const it = items[1];
    holdItem(it, 0);
    useUpItem(it, rules);
    expect(run(items, GEAR.respawnDelay - 0.5)).toEqual([]);
    // Someone stands at every free spot but one: it comes back there.
    const taken = new Set(items.filter((o) => o.status === 'resting').map((o) => o.spot));
    const free = spots.map((_, i) => i).filter((i) => !taken.has(i));
    const quiet = free.filter((i) => i !== it.lastSpot).pop()!;
    const people = free.filter((i) => i !== quiet).map((i) => ({ x: spots[i].position[0], z: 0 }));
    run(items, 1, people);
    expect(it.status).toBe('resting');
    expect(it.spot).toBe(quiet);
    expect(itemCounts(items)).toEqual(counts);
  });

  it('comes back somewhere other than the spot it was taken from, when another free spot exists', () => {
    for (let trial = 0; trial < 20; trial++) {
      const items = createItems(spots, counts, fullAmount, rand);
      const it = items[0];
      const from = it.spot;
      holdItem(it, 0);
      useUpItem(it, rules);
      run(items, GEAR.respawnDelay + 0.2);
      expect(it.status).toBe('resting');
      expect(it.spot).not.toBe(from);
    }
    // The only free spot left is its own: it goes back there.
    const items = createItems(spots, { bloopPump: 6 }, fullAmount, rand);
    const from = items[3].spot;
    holdItem(items[3], 0);
    expect(pickFreeSpot(spots, items, [], 6, rand, from)).toBe(from);
  });

  it('picks only free spots, and none when all are taken', () => {
    const items = createItems(spots, { bloopPump: 6 }, fullAmount, rand);
    expect(pickFreeSpot(spots, items, [], 6, rand)).toBe(-1);
    const spot = items[4].spot;
    holdItem(items[4], 0);
    expect(pickFreeSpot(spots, items, [], 6, rand)).toBe(spot);
  });
});

describe('how a splash is drawn', () => {
  it('covers the ground it reaches: a mine as before, the bigger balloon with more and bigger splats inside its radius', () => {
    const mine = splashLook(2.6, 5, 1.6, 18);
    expect(mine).toMatchObject({ splats: 5, droplets: 18 });
    expect(mine.size).toBeCloseTo(1.6, 9);
    const balloon = splashLook(balloonDef().splash, 5, 1.6, 18);
    expect(balloon.splats).toBeGreaterThanOrEqual(9);
    expect(balloon.size).toBeGreaterThan(mine.size);
    for (const n of [5, balloon.splats]) for (let i = 0; i < n; i++) for (const r of [0, 0.999]) expect(splashRing(i, n, r)).toBeLessThanOrEqual(0.76);
  });
  it('the balloon reaches 35 to 50 % further than it used to (2.6 m)', () => {
    expect(balloonDef().splash / 2.6).toBeGreaterThanOrEqual(1.35);
    expect(balloonDef().splash / 2.6).toBeLessThanOrEqual(1.5);
  });
});
