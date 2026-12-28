import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, PAINT } from '../../config/constants';
import { balloonDef, blasterDef, blasterReach, MAIN_GEAR } from '../gear/gearDefs';
import { freshInventory, fullAmount, spendMain, takeItem } from '../gear/inventory';
import { choosePickup, GEAR_RANGES, extraUse, preferredSlot, steerAroundMines, wantsItem, type ExtraContext, type ItemSeen } from './botGear';

const ctx = (o: Partial<ExtraContext> = {}): ExtraContext => ({ x: 0, y: 0, z: 0, hand: 1, seeing: true, tx: 0, ty: 0, tz: -10, lostFor: 0, holding: false, sinceSplat: 9, ...o });
const balloon = balloonDef();

describe('bot gear choices', () => {
  it('holds the pump and hose up close, the Long Drip far away, and the Paint Popper otherwise', () => {
    expect(preferredSlot('bloopPump', 5)).toBe('main');
    expect(preferredSlot('bloopPump', 20)).toBe('starter');
    expect(preferredSlot('hoseSprayer', 9)).toBe('starter');
    expect(preferredSlot('longDrip', 4)).toBe('starter');
    expect(preferredSlot('longDrip', 30)).toBe('main');
    expect(preferredSlot('rapidSplatter', 15)).toBe('main');
    expect(preferredSlot(null, 5)).toBe('starter');
    expect(preferredSlot('longDrip', Infinity)).toBe('main');
  });

  it('wants empty slots filled, half-empty gear topped up, and swaps only a nearly dry blaster', () => {
    const inv = freshInventory();
    expect(wantsItem(inv, 'bloopPump', 8)).toBe('take');
    takeItem(inv, { gear: 'bloopPump', amount: fullAmount('bloopPump'), item: 0 }, false);
    expect(wantsItem(inv, 'bloopPump', 8)).toBe('no');
    expect(wantsItem(inv, 'longDrip', 7)).toBe('no');
    spendMain(inv, fullAmount('bloopPump') - 1);
    expect(wantsItem(inv, 'bloopPump', 8)).toBe('take');
    expect(wantsItem(inv, 'longDrip', 7)).toBe('swap');
  });

  it('walks to the nearest worthwhile item within its level\'s radius; Rookie rarely bothers', () => {
    const items: ItemSeen[] = [
      { index: 0, gear: 'waterBalloons', amount: 3, x: 8, y: 0, z: 0 },
      { index: 1, gear: 'rapidSplatter', amount: 60, x: 4, y: 0, z: 0 },
      { index: 2, gear: 'longDrip', amount: 7, x: 40, y: 0, z: 0 },
    ];
    const buddy = BOT_LEVELS.buddy;
    expect(choosePickup(buddy, freshInventory(), 0, 0, items, 3, 0.1)).toBe(1);
    expect(choosePickup(buddy, freshInventory(), 0, 0, items, 3, 0.99)).toBe(-1);
    expect(choosePickup(BOT_LEVELS.rookie, freshInventory(), 0, 0, items, 3, 0.5)).toBe(-1);
    expect(BOT_LEVELS.rookie.gearChance).toBeLessThan(0.2);
    expect(BOT_LEVELS.tricky.gearRadius).toBeGreaterThan(BOT_LEVELS.rookie.gearRadius);
  });

  it('throws balloons at someone in view at a fair range now and then, aiming the arc to land on them', () => {
    const lvl = BOT_LEVELS.tricky;
    const u = extraUse(lvl, 'waterBalloons', ctx(), balloon.throwSpeed!, PAINT.gravity, 0);
    expect(u.use).toBe(true);
    expect(u.pitch).toBeGreaterThan(0);
    expect(extraUse(lvl, 'waterBalloons', ctx(), balloon.throwSpeed!, PAINT.gravity, 0.99).use).toBe(false);
    expect(extraUse(lvl, 'waterBalloons', ctx({ tz: -3 }), balloon.throwSpeed!, PAINT.gravity, 0).use).toBe(false);
    expect(extraUse(lvl, 'waterBalloons', ctx({ tz: -30 }), balloon.throwSpeed!, PAINT.gravity, 0).use).toBe(false);
  });

  it('lobs one over cover at someone just lost from view (Buddy and Tricky only), with a high arc', () => {
    const lost = ctx({ seeing: false, lostFor: 1 });
    const seen = extraUse(BOT_LEVELS.tricky, 'waterBalloons', ctx(), balloon.throwSpeed!, PAINT.gravity, 0).pitch;
    const lob = extraUse(BOT_LEVELS.tricky, 'waterBalloons', lost, balloon.throwSpeed!, PAINT.gravity, 0);
    expect(lob.use).toBe(true);
    expect(lob.pitch).toBeGreaterThan(seen + 0.3);
    expect(extraUse(BOT_LEVELS.rookie, 'waterBalloons', lost, balloon.throwSpeed!, PAINT.gravity, 0).use).toBe(false);
    expect(extraUse(BOT_LEVELS.tricky, 'waterBalloons', ctx({ seeing: false, lostFor: 5 }), balloon.throwSpeed!, PAINT.gravity, 0).use).toBe(false);
  });

  it('drops mines only while holding a spot with nobody in sight, and opens a shield right after a splat', () => {
    const lvl = BOT_LEVELS.buddy;
    expect(extraUse(lvl, 'splatMine', ctx({ holding: true, seeing: false }), 0, 0, 0).use).toBe(true);
    expect(extraUse(lvl, 'splatMine', ctx({ holding: true, seeing: true }), 0, 0, 0).use).toBe(false);
    expect(extraUse(lvl, 'splatMine', ctx({ holding: false, seeing: false }), 0, 0, 0).use).toBe(false);
    expect(extraUse(lvl, 'popShield', ctx({ sinceSplat: 0.3 }), 0, 0, 0).use).toBe(true);
    expect(extraUse(lvl, 'popShield', ctx({ sinceSplat: 3 }), 0, 0, 0).use).toBe(false);
    expect(extraUse(lvl, null, ctx(), 0, 0, 0).use).toBe(false);
  });

  it('steers round mines it has noticed, and leaves the way alone otherwise', () => {
    const wish = { x: 1, z: 0 };
    expect(steerAroundMines(0, 0, wish, [{ x: 1.5, z: -0.3 }], 1, 3)).toBe(true);
    expect(wish.z).toBeGreaterThan(0.2); // pushed away from the mine's side
    expect(Math.hypot(wish.x, wish.z)).toBeCloseTo(1, 6);
    const far = { x: 1, z: 0 };
    expect(steerAroundMines(0, 0, far, [{ x: 10, z: 0 }], 1, 3)).toBe(false);
    expect(far).toEqual({ x: 1, z: 0 });
  });
});

describe('bot gear ranges come from the gear table', () => {
  it('never holds a blaster beyond its reach, and holds the Long Drip only where a full charge counts double', () => {
    for (const id of MAIN_GEAR) {
      const [lo, hi] = GEAR_RANGES[id];
      const d = blasterDef(id);
      if (d.mode === 'charge') {
        expect(lo).toBeGreaterThanOrEqual(d.bigRange!);
        expect(hi).toBe(Infinity);
      } else {
        expect(hi, id).toBeLessThanOrEqual(blasterReach(d));
        expect(hi, id).toBeGreaterThan(0);
      }
      expect(preferredSlot(id, hi + 0.5), id).toBe(d.mode === 'charge' ? 'main' : 'starter');
    }
  });
});
