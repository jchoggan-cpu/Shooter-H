import type { PickupGearId } from './gearDefs';

/**
 * The gear in the arena (pure): a fixed number of each item, each one always somewhere: resting on a pickup spot,
 * held by someone, dropped on the floor, or waiting to come back.
 *
 * - resting → held: someone walks over it (and takes it, see inventory.ts).
 * - held → dropped: its holder is painted out (or swaps it away with F): it lies where they were, with the paint or
 *   uses left in it, for `dropLife` s, then goes straight back to a random free spot, full again.
 * - held → waiting: used up (a blaster ran dry, the last balloon was thrown): it comes back at a random free spot
 *   after `respawnDelay` s.
 * - dropped → held: someone else (or the same person after `regrabLock` s) picks it up.
 * A free spot is one with no item resting on it, preferring spots with nobody within `clearance` m, and never
 * the spot it was last taken from while another free spot exists (so a used item turns up somewhere new).
 */
export type ItemStatus = 'resting' | 'held' | 'dropped' | 'waiting';

export interface WorldItem {
  id: number;
  gear: PickupGearId;
  status: ItemStatus;
  /** Spot it rests on (resting), else -1; and the spot it was last taken from (-1 before it ever was). */
  spot: number;
  lastSpot: number;
  /** Where it is (resting: the spot; dropped: the floor where it fell). */
  x: number;
  y: number;
  z: number;
  /** Who holds it (held), else -1. */
  holder: number;
  /** Paint or uses in it (dropped keeps what was left; resting is full). */
  amount: number;
  /** Seconds left lying on the floor (dropped) or until it comes back (waiting). */
  timer: number;
  /** Who dropped it, and seconds until they may take it again. */
  lockBy: number;
  lockTimer: number;
  /** Bumped whenever it appears somewhere new (the renderer's pop-in). */
  serial: number;
}

export interface PickupSpotLike {
  position: readonly [number, number, number];
  /** The item placed here at the start, when the map says. */
  gear?: PickupGearId;
}

export interface PickupRules {
  dropLife: number;
  respawnDelay: number;
  regrabLock: number;
  spotClearance: number;
}

/** One thing that happened to an item this step (for sounds and the pop-in). */
export interface ItemEvent {
  id: number;
  kind: 'appeared' | 'despawned';
}

/**
 * The arena's items at the start: `counts` of each, on the spots that ask for one first, then on random free spots.
 */
export function createItems(spots: readonly PickupSpotLike[], counts: Readonly<Record<string, number>>, full: (g: PickupGearId) => number, rand: () => number): WorldItem[] {
  const items: WorldItem[] = [];
  const wanted: PickupGearId[] = [];
  for (const [gear, n] of Object.entries(counts)) for (let k = 0; k < n; k++) wanted.push(gear as PickupGearId);
  const used = new Set<number>();
  const make = (gear: PickupGearId, spot: number) => {
    const [x, y, z] = spots[spot].position;
    used.add(spot);
    items.push({ id: items.length, gear, status: 'resting', spot, lastSpot: -1, x, y, z, holder: -1, amount: full(gear), timer: 0, lockBy: -1, lockTimer: 0, serial: 0 });
  };
  // Spots with a preferred item first.
  for (let s = 0; s < spots.length; s++) {
    const g = spots[s].gear;
    const k = g ? wanted.indexOf(g) : -1;
    if (k >= 0) {
      make(wanted[k], s);
      wanted.splice(k, 1);
    }
  }
  for (const gear of wanted) {
    const free = spots.map((_, i) => i).filter((i) => !used.has(i));
    if (!free.length) break;
    make(gear, free[Math.floor(rand() * free.length) % free.length]);
  }
  return items;
}

/**
 * A random free spot: none with an item resting on it, preferring those with nobody within `clearance` m (feet
 * positions in `people`), and not `avoid` (the spot the item was last taken from) unless it is the only free one.
 * -1 when every spot is taken.
 */
export function pickFreeSpot(spots: readonly PickupSpotLike[], items: readonly WorldItem[], people: readonly { x: number; z: number }[], clearance: number, rand: () => number, avoid = -1): number {
  const taken = new Set<number>();
  for (const it of items) if (it.status === 'resting' && it.spot >= 0) taken.add(it.spot);
  // Never the spot it came from while another free one exists (even one with people near).
  let others = 0;
  for (let s = 0; s < spots.length; s++) if (s !== avoid && !taken.has(s)) others++;
  if (others > 0 && avoid >= 0) taken.add(avoid);
  const free: number[] = [];
  const quiet: number[] = [];
  for (let s = 0; s < spots.length; s++) {
    if (taken.has(s)) continue;
    free.push(s);
    const [x, , z] = spots[s].position;
    if (people.every((p) => Math.hypot(p.x - x, p.z - z) >= clearance)) quiet.push(s);
  }
  const list = quiet.length ? quiet : free;
  return list.length ? list[Math.floor(rand() * list.length) % list.length] : -1;
}

function restAt(item: WorldItem, spots: readonly PickupSpotLike[], spot: number, full: (g: PickupGearId) => number) {
  const [x, y, z] = spots[spot].position;
  item.status = 'resting';
  item.spot = spot;
  item.x = x;
  item.y = y;
  item.z = z;
  item.holder = -1;
  item.amount = full(item.gear);
  item.timer = 0;
  item.lockBy = -1;
  item.lockTimer = 0;
  item.serial++;
}

/**
 * One step: dropped items run out and come back, waiting items come back, regrab locks wear off. Events are
 * written into `events` (cleared first). A comeback with no free spot waits and tries again next step.
 */
export function stepItems(
  items: WorldItem[],
  spots: readonly PickupSpotLike[],
  people: readonly { x: number; z: number }[],
  rules: PickupRules,
  full: (g: PickupGearId) => number,
  dt: number,
  rand: () => number,
  events: ItemEvent[],
): void {
  events.length = 0;
  for (const it of items) {
    if (it.lockTimer > 0) it.lockTimer = Math.max(0, it.lockTimer - dt);
    if (it.status !== 'dropped' && it.status !== 'waiting') continue;
    it.timer -= dt;
    if (it.timer > 0) continue;
    if (it.status === 'dropped') {
      events.push({ id: it.id, kind: 'despawned' });
      it.status = 'waiting';
      it.timer = 0;
    }
    const spot = pickFreeSpot(spots, items, people, rules.spotClearance, rand, it.lastSpot);
    if (spot < 0) continue;
    restAt(it, spots, spot, full);
    events.push({ id: it.id, kind: 'appeared' });
  }
}

/** Whether someone with feet at (x, y, z) is touching it (resting or dropped, and not locked for them). */
export function canGrab(it: WorldItem, who: number, x: number, y: number, z: number, radius: number, height: number): boolean {
  if (it.status !== 'resting' && it.status !== 'dropped') return false;
  if (it.lockBy === who && it.lockTimer > 0) return false;
  return Math.hypot(x - it.x, z - it.z) <= radius && y > it.y - height && y < it.y + height;
}

export function holdItem(it: WorldItem, who: number): void {
  if (it.spot >= 0) it.lastSpot = it.spot;
  it.status = 'held';
  it.holder = who;
  it.spot = -1;
  it.timer = 0;
}

/** Dropped at (x, y, z) with `amount` left in it, by `who` (who can't take it straight back). */
export function dropItem(it: WorldItem, x: number, y: number, z: number, amount: number, who: number, rules: PickupRules): void {
  it.status = 'dropped';
  it.holder = -1;
  it.spot = -1;
  it.x = x;
  it.y = y;
  it.z = z;
  it.amount = amount;
  it.timer = rules.dropLife;
  it.lockBy = who;
  it.lockTimer = rules.regrabLock;
  it.serial++;
}

/** Used up (ran dry, last one used, or its paint went into a top-up): back at a free spot after `respawnDelay` s. */
export function useUpItem(it: WorldItem, rules: PickupRules): void {
  if (it.spot >= 0) it.lastSpot = it.spot;
  it.status = 'waiting';
  it.holder = -1;
  it.spot = -1;
  it.timer = rules.respawnDelay;
}

/** How many of each item exist in any state (always the starting counts). */
export function itemCounts(items: readonly WorldItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items) out[it.gear] = (out[it.gear] ?? 0) + 1;
  return out;
}
