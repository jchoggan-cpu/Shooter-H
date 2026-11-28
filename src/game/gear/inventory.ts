import { blasterDef, extraDef, isMainGear, type ExtraGearId, type MainGearId, type PickupGearId } from './gearDefs';

/**
 * What one player or bot carries (pure): the Paint Popper always, one pickup blaster in the main slot and one
 * throwable, trap or shield in the extra slot. 1 and 2 pick the Paint Popper or the main blaster, the mouse wheel
 * swaps between them and Q goes back to the one used last; G (or the right mouse button) uses the extra item.
 *
 * Walking over an item takes it when its slot is empty, or tops it up when it is the same item (up to a full
 * pickup: whatever does not fit stays in the item on the floor); a different item of the same slot needs a swap (F), which drops the one you had. A main blaster that runs
 * dry is used up and you are back on the Paint Popper; so is the last balloon, mine or shield.
 */
export type Slot = 'starter' | 'main';

export interface HeldMain {
  id: MainGearId;
  /** Paint (shots) left. */
  paint: number;
  /** The world item it is (pickups.ts), so the arena keeps a fixed number of each. */
  item: number;
}

export interface HeldExtra {
  id: ExtraGearId;
  count: number;
  item: number;
}

export interface Inventory {
  main: HeldMain | null;
  extra: HeldExtra | null;
  active: Slot;
  /** The other slot used before the current one (Q). */
  last: Slot;
}

export const freshInventory = (): Inventory => ({ main: null, extra: null, active: 'starter', last: 'starter' });

/** An item lying in the arena, as the inventory sees it: what it is and how much is in it (paint or uses). */
export interface ItemOffer {
  gear: PickupGearId;
  amount: number;
  item: number;
}

/** A full pickup's paint or uses. */
export const fullAmount = (gear: PickupGearId) => (isMainGear(gear) ? blasterDef(gear).paint : extraDef(gear as ExtraGearId).count);

/** What touching an item would do: take it (slot empty), top up the same item, swap (needs F), or nothing (full). */
export function offerFor(inv: Inventory, offer: ItemOffer): 'take' | 'topUp' | 'swap' | 'none' {
  const full = fullAmount(offer.gear);
  if (isMainGear(offer.gear)) {
    if (!inv.main) return 'take';
    if (inv.main.id === offer.gear) return inv.main.paint < full ? 'topUp' : 'none';
    return 'swap';
  }
  if (!inv.extra) return 'take';
  if (inv.extra.id === offer.gear) return inv.extra.count < full ? 'topUp' : 'none';
  return 'swap';
}

/** What a pickup did: the item now held, the item used up by a top-up (its paint went into yours), or the one swapped away. */
export interface TakeResult {
  action: 'take' | 'topUp' | 'swap' | 'none';
  /** A top-up takes only what fits: an item it empties is used up (it comes back later), else `left` stays in it,
   *  where it lies. A swap drops the one you had, with what was left in it. */
  usedUp: number;
  left: number;
  dropped: ItemOffer | null;
}

const result: TakeResult = { action: 'none', usedUp: -1, left: 0, dropped: null };

/** Tops `have` up from an item holding `amount`, to at most `full`: the new amount and what stays in the item. */
export function topUp(have: number, amount: number, full: number): { total: number; left: number } {
  const used = Math.max(0, Math.min(amount, full - have));
  return { total: have + used, left: amount - used };
}

/**
 * Takes an item: into an empty slot, topping up the same item, or (only when `swap` is true: F, or a bot deciding
 * to) swapping out the current one. A new main blaster is switched to at once. Returns a reused result object.
 */
export function takeItem(inv: Inventory, offer: ItemOffer, swap: boolean): TakeResult {
  result.action = 'none';
  result.usedUp = -1;
  result.left = 0;
  result.dropped = null;
  const what = offerFor(inv, offer);
  if (what === 'none' || (what === 'swap' && !swap)) return result;
  result.action = what;
  const full = fullAmount(offer.gear);
  if (isMainGear(offer.gear)) {
    if (what === 'topUp' && inv.main) {
      const t = topUp(inv.main.paint, offer.amount, full);
      inv.main.paint = t.total;
      result.left = t.left;
      if (t.left <= 0) result.usedUp = offer.item;
    } else {
      if (what === 'swap' && inv.main) result.dropped = { gear: inv.main.id, amount: inv.main.paint, item: inv.main.item };
      inv.main = { id: offer.gear, paint: Math.min(full, offer.amount), item: offer.item };
    }
    select(inv, 'main');
  } else {
    const id = offer.gear as ExtraGearId;
    if (what === 'topUp' && inv.extra) {
      const t = topUp(inv.extra.count, offer.amount, full);
      inv.extra.count = t.total;
      result.left = t.left;
      if (t.left <= 0) result.usedUp = offer.item;
    } else {
      if (what === 'swap' && inv.extra) result.dropped = { gear: inv.extra.id, amount: inv.extra.count, item: inv.extra.item };
      inv.extra = { id, count: Math.min(full, offer.amount), item: offer.item };
    }
  }
  return result;
}

/** Picks a slot (1 / 2). The main slot only when there is a main blaster. Returns whether it changed. */
export function select(inv: Inventory, slot: Slot): boolean {
  if (slot === 'main' && !inv.main) return false;
  if (inv.active === slot) return false;
  inv.last = inv.active;
  inv.active = slot;
  return true;
}

/** Mouse wheel: the other slot (when there is a main blaster). */
export const toggle = (inv: Inventory) => select(inv, inv.active === 'starter' ? 'main' : 'starter');

/** Q: back to the slot used before. */
export const quickSwitch = (inv: Inventory) => select(inv, inv.last);

/** The blaster in hand. */
export const activeGear = (inv: Inventory): 'splatShot' | MainGearId => (inv.active === 'main' && inv.main ? inv.main.id : 'splatShot');

/**
 * Uses `shots` of the main blaster's paint. Returns the item that ran dry (it is used up: back to the Paint Popper)
 * or -1.
 */
export function spendMain(inv: Inventory, shots: number): number {
  if (!inv.main || shots <= 0) return -1;
  inv.main.paint = Math.max(0, inv.main.paint - shots);
  if (inv.main.paint > 0) return -1;
  const item = inv.main.item;
  inv.main = null;
  inv.active = 'starter';
  inv.last = 'starter';
  return item;
}

/** Uses one extra item (a throw, a mine, the shield). Returns the item when that was the last one, else -1. */
export function spendExtra(inv: Inventory): number {
  if (!inv.extra) return -1;
  inv.extra.count--;
  if (inv.extra.count > 0) return -1;
  const item = inv.extra.item;
  inv.extra = null;
  return item;
}

/** Painted out: everything picked up falls to the floor (with what is left in it). Returns what to drop. */
export function dropAll(inv: Inventory): ItemOffer[] {
  const out: ItemOffer[] = [];
  if (inv.main) out.push({ gear: inv.main.id, amount: inv.main.paint, item: inv.main.item });
  if (inv.extra) out.push({ gear: inv.extra.id, amount: inv.extra.count, item: inv.extra.item });
  inv.main = null;
  inv.extra = null;
  inv.active = 'starter';
  inv.last = 'starter';
  return out;
}
