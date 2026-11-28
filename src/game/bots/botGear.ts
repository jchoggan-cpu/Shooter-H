import { GEAR, type BotLevel } from '../../config/constants';
import { blasterDef, blasterReach, isMainGear, MAIN_GEAR, type ExtraGearId, type MainGearId, type PickupGearId } from '../gear/gearDefs';
import { fullAmount, offerFor, type Inventory } from '../gear/inventory';
import { throwPitch } from '../gear/patterns';

/**
 * How paint-bots use gear (pure): which blaster to hold for the range they are fighting at, which items lying around
 * are worth walking to, when to throw a water balloon (now and then at someone in view; Buddy and Tricky also lob
 * one over cover at someone who just ducked out of sight), when to drop a mine or open a shield, steering round mines
 * they have noticed, and whether to paint down an enemy shield or mine. Rookie rarely bothers with gear at all.
 */

/**
 * Ranges (m) each blaster is held at, worked out from the gear table: out to `GEAR.botReachShare` of its reach (the
 * pump and hose up close, the Buzz Blaster in between), and the Long Drip only from `GEAR.botDripFrom` × its
 * `bigRange` out (where a full charge counts double).
 */
export const GEAR_RANGES = Object.fromEntries(
  MAIN_GEAR.map((id) => {
    const d = blasterDef(id);
    return [id, d.mode === 'charge' ? [(d.bigRange ?? 0) * GEAR.botDripFrom, Infinity] : [0, blasterReach(d) * GEAR.botReachShare]];
  }),
) as unknown as Record<MainGearId, readonly [number, number]>;

/** Which blaster to hold with a target `distance` m away (Infinity: nobody in sight, keep the pickup ready). */
export function preferredSlot(main: MainGearId | null, distance: number): 'starter' | 'main' {
  if (!main) return 'starter';
  if (!Number.isFinite(distance)) return 'main';
  const [lo, hi] = GEAR_RANGES[main];
  return distance >= lo && distance <= hi ? 'main' : 'starter';
}

/** Whether a bot wants an item: an empty slot, a top-up of something half empty, or a swap for a nearly dry one. */
export function wantsItem(inv: Inventory, gear: PickupGearId, amount: number): 'take' | 'swap' | 'no' {
  const what = offerFor(inv, { gear, amount, item: -1 });
  if (what === 'take') return 'take';
  if (what === 'topUp') {
    const have = isMainGear(gear) ? inv.main!.paint : inv.extra!.count;
    return have < fullAmount(gear) * GEAR.botTopUpBelow ? 'take' : 'no';
  }
  if (what === 'swap') {
    if (isMainGear(gear)) return inv.main && inv.main.paint < fullAmount(inv.main.id) * GEAR.botSwapBelow ? 'swap' : 'no';
    return 'no';
  }
  return 'no';
}

export interface ItemSeen {
  index: number;
  gear: PickupGearId;
  amount: number;
  x: number;
  y: number;
  z: number;
}

/**
 * The item to walk to (index into `items`, or -1): the nearest one within the level's `gearRadius` that is worth
 * having. `roll` is a random number drawn once per item noticed: the level's `gearChance` decides whether it bothers.
 */
export function choosePickup(level: BotLevel, inv: Inventory, x: number, z: number, items: readonly ItemSeen[], count: number, roll: number): number {
  if (roll >= level.gearChance) return -1;
  let best = -1;
  let bestD: number = level.gearRadius;
  for (let k = 0; k < count; k++) {
    const it = items[k];
    const d = Math.hypot(it.x - x, it.z - z);
    if (d > bestD) continue;
    if (wantsItem(inv, it.gear, it.amount) === 'no') continue;
    best = k;
    bestD = d;
  }
  return best;
}

/** What to do with the extra slot this decision. */
export interface ExtraUse {
  use: boolean;
  /** Throws: where to aim (the target or where it was last seen) and the launch pitch (radians). */
  x: number;
  y: number;
  z: number;
  pitch: number;
}

const use: ExtraUse = { use: false, x: 0, y: 0, z: 0, pitch: 0 };

export interface ExtraContext {
  /** The bot's feet and hand height (m above feet) it throws from. */
  x: number;
  y: number;
  z: number;
  hand: number;
  /** Its target right now (in sight) or -1, and where; the last place one was seen and how long ago (s). */
  seeing: boolean;
  tx: number;
  ty: number;
  tz: number;
  lostFor: number;
  /** Holding a spot (guard or attack point), and seconds since it was last splatted. */
  holding: boolean;
  sinceSplat: number;
}

/**
 * Whether to use the extra item now (`roll`: a random number in [0, 1)). Water balloons: at someone in view
 * `GEAR.botThrowMin`–`botThrowMax` m away now and then (low arc), or lobbed high over cover at where someone was seen
 * `botLobAfter`–`botLobWithin` s ago (Buddy, Tricky).
 * Mines: now and then while holding a spot with nobody in sight. Shield: just after being splatted while trading paint.
 */
export function extraUse(level: BotLevel, extra: ExtraGearId | null, c: ExtraContext, throwSpeed: number, gravity: number, roll: number): ExtraUse {
  use.use = false;
  if (!extra) return use;
  if (extra === 'waterBalloons') {
    const lob = !c.seeing && level.lobs && c.lostFor > GEAR.botLobAfter && c.lostFor < GEAR.botLobWithin;
    if (!c.seeing && !lob) return use;
    if (c.seeing && roll >= level.throwChance) return use;
    if (lob && roll >= level.throwChance * 2) return use;
    const dist = Math.hypot(c.tx - c.x, c.tz - c.z);
    if (dist < GEAR.botThrowMin || dist > GEAR.botThrowMax) return use;
    const pitch = throwPitch(dist, c.ty + GEAR.botThrowAimLift - (c.y + c.hand), throwSpeed, gravity, lob);
    if (pitch === null) return use;
    use.use = true;
    use.x = c.tx;
    use.y = c.ty;
    use.z = c.tz;
    use.pitch = pitch;
    return use;
  }
  if (extra === 'splatMine') {
    use.use = c.holding && !c.seeing && roll < level.mineChance;
    use.x = c.x;
    use.y = c.y;
    use.z = c.z;
    return use;
  }
  // Shield: right after a splat, facing whoever is being fought.
  use.use = c.seeing && c.sinceSplat < 1 && roll < level.shieldChance;
  use.x = c.tx;
  use.y = c.ty;
  use.z = c.tz;
  return use;
}

/**
 * Steers a walking direction (wx, wz; unit or zero) away from noticed mines within `radius` m: adds a push straight
 * away from each, stronger closer, and normalises again. Returns whether it changed anything.
 */
export function steerAroundMines(x: number, z: number, wish: { x: number; z: number }, mines: readonly { x: number; z: number }[], count: number, radius: number): boolean {
  let px = 0;
  let pz = 0;
  for (let k = 0; k < count; k++) {
    const dx = x - mines[k].x;
    const dz = z - mines[k].z;
    const d = Math.hypot(dx, dz);
    if (d >= radius || d < 1e-6) continue;
    const w = (1 - d / radius) * 2;
    px += (dx / d) * w;
    pz += (dz / d) * w;
  }
  if (px === 0 && pz === 0) return false;
  const nx = wish.x + px;
  const nz = wish.z + pz;
  const l = Math.hypot(nx, nz) || 1;
  wish.x = nx / l;
  wish.z = nz / l;
  return true;
}
