import { describe, expect, it } from 'vitest';
import { SHOT_KIND } from '../game/gear/gearDefs';
import { GearRuntime, type GearHost } from '../game/gear/gearRuntime';
import { freshInventory } from '../game/gear/inventory';
import { placeMine } from '../game/gear/mines';
import { getMap } from '../game/world/maps';
import { applyInv, applyWorld, cosmeticSplatSize, invMessage, invSignature, pickupToast, sideCode, sideFromCode, stepMirror, worldMessage, worldSignature } from './gearSync';

const NO_HOST: GearHost = { spawn: () => {}, splat: () => {}, clear: () => true, paint: () => {}, push: () => {}, fx: () => {} };
const teams = ['pink', 'pink', 'teal', 'teal'] as const;
const pair = () => {
  const spots = getMap('village').pickups ?? [];
  return { host: new GearRuntime(spots, teams, NO_HOST, () => 0.3), guest: new GearRuntime(spots, teams, NO_HOST, () => 0.3), spots };
};

describe('gear world', () => {
  it('the guest mirror ends up with the host items, mines and shields', () => {
    const { host, guest, spots } = pair();
    expect(spots.length).toBeGreaterThan(0);
    host.items[0].status = 'dropped';
    host.items[0].x = 3.456;
    host.items[0].timer = 9.87;
    host.items[0].serial = 5;
    host.mines.push(placeMine(7, 2, 'teal', 1, 0, 2));
    host.mines.push({ ...placeMine(8, 0, 'pink', 5, 0, 5), status: 'gone' });
    host.shields.push({ id: 3, owner: 1, team: 'pink', x: 0, y: 0, z: 4, yaw: 1, health: 0.75, t: 2, gone: false, hitT: 0.5 });
    const before = guest.worldSerial;
    const changed = applyWorld(guest, worldMessage(host));
    expect(changed).toBe(true);
    expect(guest.worldSerial).toBe(before + 1);
    expect(guest.items[0]).toMatchObject({ status: 'dropped', x: 3.46, timer: 9.87, serial: 5 });
    expect(guest.mines.map((m) => [m.id, m.team, m.status])).toEqual([[7, 'teal', 'arming']]);
    expect(guest.shields[0]).toMatchObject({ id: 3, team: 'pink', health: 0.75, gone: false });
    // The same world again changes nothing about which mines and shields there are; their objects stay.
    const mine = guest.mines[0];
    expect(applyWorld(guest, worldMessage(host))).toBe(false);
    expect(guest.mines[0]).toBe(mine);
    host.mines.length = 0;
    expect(applyWorld(guest, worldMessage(host))).toBe(true);
    expect(guest.mines.length).toBe(0);
  });
  it('between messages the mirror keeps its timers running', () => {
    const { guest } = pair();
    guest.items[0].status = 'waiting';
    guest.items[0].timer = 1;
    guest.mines.push(placeMine(1, 0, 'pink', 0, 0, 0));
    stepMirror(guest, 0.25);
    expect(guest.items[0].timer).toBeCloseTo(0.75, 9);
    expect(guest.mines[0].t).toBeCloseTo(0.25, 9);
    stepMirror(guest, 5);
    expect(guest.items[0].timer).toBe(0);
  });
});

describe('inventory', () => {
  it('round-trips and keeps the blaster in hand unless the main changed or went', () => {
    const inv = freshInventory();
    inv.main = { id: 'bloopPump', paint: 12, item: 0 };
    inv.extra = { id: 'waterBalloons', count: 2, item: 1 };
    inv.active = 'main';
    const msg = invMessage(inv, 3);
    const guestInv = freshInventory();
    applyInv(guestInv, msg);
    expect(guestInv).toMatchObject({ active: 'main', main: { id: 'bloopPump', paint: 12 }, extra: { id: 'waterBalloons', count: 2 } });
    // The guest switched to its starter a moment ago: the host's (older) word does not switch it back.
    guestInv.active = 'starter';
    applyInv(guestInv, { ...msg, main: { id: 'bloopPump', paint: 11, item: 0 } });
    expect(guestInv.active).toBe('starter');
    expect(guestInv.main?.paint).toBe(11);
    // The main went (dropped when painted out): back to the starter.
    applyInv(guestInv, { ...msg, active: 'main', main: null });
    expect(guestInv.active).toBe('starter');
  });
  it('the signature changes with what is carried, and the toast says what happened', () => {
    const a = freshInventory();
    const s0 = invSignature(a, -1);
    a.main = { id: 'longDrip', paint: 5, item: 2 };
    expect(invSignature(a, -1)).not.toBe(s0);
    expect(invSignature(a, 4)).not.toBe(invSignature(a, -1));
    expect(typeof s0).toBe('number');
    a.main = { id: 'longDrip', paint: 4, item: 2 };
    const s1 = invSignature(a, -1);
    expect(invSignature({ ...a, main: { id: 'longDrip', paint: 4, item: 2 } }, -1)).toBe(s1);
    const before = freshInventory();
    expect(pickupToast(before, invMessage(a, -1))).toBe('Got the Long Drip!');
    a.main = { id: 'longDrip', paint: 5, item: 2 };
    const fuller = { ...a, main: { ...a.main, paint: 9 } };
    expect(pickupToast(a, invMessage(fuller, -1))).toBe('Topped up the Long Drip!');
    expect(pickupToast(a, invMessage(a, -1))).toBeNull();
  });
});

describe('gear world signature', () => {
  it('changes when an item changes hands or the mines and shields change, not when nothing did', () => {
    const item = (over: object = {}) => ({ status: 'resting', serial: 1, holder: -1, ...over }) as never;
    const g = { items: [item(), item({ serial: 2 })], mines: [], shields: [], worldSerial: 3 };
    const s0 = worldSignature(g);
    expect(worldSignature(g)).toBe(s0);
    expect(worldSignature({ ...g, worldSerial: 4 })).not.toBe(s0);
    expect(worldSignature({ ...g, items: [item({ status: 'held', holder: 2 }), item({ serial: 2 })] })).not.toBe(s0);
    expect(worldSignature({ ...g, items: [item(), item({ serial: 3 })] })).not.toBe(s0);
  });
});

describe('cosmetic splats', () => {
  it('a balloon leaves none of its own; a paintball a full one; droplets only now and then', () => {
    expect(cosmeticSplatSize(SHOT_KIND.balloon, 1, 0)).toBe(0);
    expect(cosmeticSplatSize(SHOT_KIND.ball, 1, 0)).toBe(1);
    const sizes = Array.from({ length: 12 }, (_, tag) => cosmeticSplatSize(SHOT_KIND.droplet, 1, tag));
    expect(sizes.some((s) => s === 0)).toBe(true);
    expect(sizes.some((s) => s > 0)).toBe(true);
    expect(cosmeticSplatSize(SHOT_KIND.drip, 1, 0)).toBeGreaterThan(cosmeticSplatSize(SHOT_KIND.drip, 0, 0));
  });
});

describe('gear sides on the wire', () => {
  it('sends team sides as 0 / 1 and Free-for-All places as their index + 2, and reads them back', () => {
    expect([sideCode('pink'), sideCode('teal'), sideCode('p0'), sideCode('p7')]).toEqual([0, 1, 2, 9]);
    for (const s of ['pink', 'teal', 'p0', 'p3', 'p7']) expect(sideFromCode(sideCode(s))).toBe(s);
    expect(sideFromCode(-1)).toBe('pink');
    expect(sideFromCode(2.5)).toBe('pink');
  });

  it('a Free-for-All mine and shield reach the guest mirror with their owner\'s own side', () => {
    const map = getMap('training');
    const host = new GearRuntime(map.pickups ?? [], ['p0', 'p1', 'p2'], {} as GearHost);
    host.mines.push(placeMine(3, 2, 'p2', 1, 0, 2));
    const guest = new GearRuntime(map.pickups ?? [], ['p0', 'p1', 'p2'], {} as GearHost);
    applyWorld(guest, worldMessage(host));
    expect(guest.mines[0].team).toBe('p2');
  });
});
