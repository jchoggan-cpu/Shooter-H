import { PAINT } from '../../config/constants';

/**
 * Step 2.6 gear (pure data and maths): the starter Paint Popper everyone carries, and the pickup gear found in the
 * arena. Every number that makes one item stronger or weaker than another lives in this one typed table, and
 * `gearBalance` turns it into comparable numbers (effective splats per second by range, range, risk), which
 * gearDefs.test.ts keeps within a band so that no item dominates.
 *
 * Words: these are toys. Blasters, gear, splats, "painted out"; balloons and mines are water balloons and a
 * sneaky splat trap, never anything that hurts.
 */

export type MainGearId = 'bloopPump' | 'rapidSplatter' | 'hoseSprayer' | 'longDrip';
export type ExtraGearId = 'waterBalloons' | 'splatMine' | 'popShield';
export type PickupGearId = MainGearId | ExtraGearId;
export type GearId = 'splatShot' | PickupGearId;

/** How the trigger behaves (trigger.ts). */
export type FireMode = 'auto' | 'pump' | 'spin' | 'stream' | 'charge';

/** What each paintball is, for hits, splat sizes and shields (kept in the projectile pool's `kind`). */
export const SHOT_KIND = { ball: 0, pellet: 1, rapid: 2, droplet: 3, drip: 4, balloon: 5, lucky: 6 } as const;
export type ShotKind = (typeof SHOT_KIND)[keyof typeof SHOT_KIND];

interface GearBase {
  id: GearId;
  name: string;
  /** Short words for the HUD toast and the start-screen help. */
  blurb: string;
  upside: string;
  downside: string;
  /** The item's signature colour (HUD card, pickup glow, icon). */
  color: string;
}

export interface BlasterDef extends GearBase {
  slot: 'starter' | 'main';
  mode: FireMode;
  shot: ShotKind;
  /** Shots (blasts for the pump) per second while the trigger is held. */
  fireRate: number;
  /** Paint per pickup (shots; the Paint Popper's tank comes from the character and refills). */
  paint: number;
  /** Projectiles per shot. */
  pellets: number;
  /** Largest angle off the crosshair (radians); the Long Drip goes from `spread` (no charge) to `chargedSpread`. */
  spread: number;
  /** Muzzle speed (m/s); the Long Drip goes from `speed` to `chargedSpeed`. */
  speed: number;
  /** A projectile that has hit nothing after this long (s) is dropped: the item's range. */
  life: number;
  /** Splats one hit is worth (before the special rules below). */
  value: number;
  /** Walking speed while firing / spinning / charging, as a share of normal. */
  moveScale: number;
  /** Splat size on surfaces, as a share of a normal splat; and the share of shots that leave one (streams). */
  splatSize: number;
  splatEvery: number;
  /** Paint a shield loses per hit of one projectile. */
  shieldHits: number;
  /** Buzz Blaster: seconds of spin-up before the first shot. */
  spinUp?: number;
  /** Bloop Pump: pellets on the same person from one blast that make it count a second splat. */
  closeHits?: number;
  /** Hose Sprayer: share of a splat each droplet soaks into someone (a splat at 1). */
  soak?: number;
  /** Long Drip: seconds to full charge; charged speed and spread; the charge a big splat needs, the travel (m) it
   *  needs to count double, and the splats a full charge is worth there. */
  chargeTime?: number;
  chargedSpeed?: number;
  chargedSpread?: number;
  bigCharge?: number;
  bigRange?: number;
  bigValue?: number;
  /** Long Drip: a full charge that lands this close (m) to someone of the other team still counts one splat. */
  bigSplash?: number;
  /** Paint Popper: every `luckyEvery`-th ball is a sparkly Lucky Glob: a `luckySize` times bigger splat and a small
   *  `luckySplash` m splash (walls and shields stop it) that counts one splat on others of the other team nearby. */
  luckyEvery?: number;
  luckySplash?: number;
  luckySize?: number;
}

interface ExtraBase extends GearBase {
  slot: 'extra';
  /** Uses per pickup. */
  count: number;
  /** Seconds between two uses. */
  cooldown: number;
  /** Paint a shield loses when this item's splash reaches it. */
  shieldHits: number;
}

/** Water Balloons: thrown, and splash where they land. */
export interface ThrowDef extends ExtraBase {
  kind: 'throw';
  /** Launch speed (m/s), extra upward angle (radians) over the crosshair, the steepest throw (radians over level),
   *  and how long (s) a throw flies before it is dropped. */
  throwSpeed: number;
  throwLift: number;
  throwMaxPitch: number;
  throwLife: number;
  /** Splash radius (m); every other-team person inside counts one splat at most. */
  splash: number;
}

/** The Sneaky Splat Mine: placed at your feet, pops on the other team. */
export interface MineDef extends ExtraBase {
  kind: 'mine';
  splash: number;
  /** Arming time (s), trigger distance (m, horizontally), delay from trigger to pop (s), most placed per person,
   *  life (s), and the height difference (m) beyond which someone is on another floor and can't set it off. */
  armTime: number;
  triggerRadius: number;
  popDelay: number;
  maxActive: number;
  life: number;
  floorGap: number;
  /** How high (m) over the floor it pops. */
  popHeight: number;
}

/** The Pop-up Paint Shield. */
export interface ShieldDef extends ExtraBase {
  kind: 'shield';
  /** Seconds up, paint it takes before it pops, size (m) and distance in front of you (m). */
  duration: number;
  health: number;
  width: number;
  height: number;
  distance: number;
}

export type ExtraDef = ThrowDef | MineDef | ShieldDef;

export type GearDef = BlasterDef | ExtraDef;

/**
 * The starter: everyone's toy blaster (tank, fire rate and refill come from the character; these are the Step 2
 * numbers), plus the Lucky Glob every eighth ball. It is the yardstick: its balance score is 1 by definition.
 */
const splatShot: BlasterDef = {
  id: 'splatShot',
  name: 'Paint Popper',
  blurb: 'Your trusty toy blaster: never runs out, refills with R, and every 8th ball is a sparkly Lucky Glob.',
  upside: 'Accurate at any range, refills forever, Lucky Glob splashes',
  downside: 'Best nowhere in particular; sputters while it refills',
  color: '#25b5a8',
  slot: 'starter',
  mode: 'auto',
  shot: SHOT_KIND.ball,
  fireRate: PAINT.fireRate,
  paint: PAINT.tankSize,
  pellets: 1,
  spread: PAINT.spread,
  speed: PAINT.muzzleSpeed,
  life: PAINT.maxFlightTime,
  value: 1,
  moveScale: 1,
  splatSize: 1,
  splatEvery: 1,
  shieldHits: 1,
  luckyEvery: 8,
  luckySplash: 0.6,
  luckySize: 1.8,
};

export const GEAR_DEFS = {
  splatShot,
  bloopPump: {
    id: 'bloopPump',
    name: 'Bloop Pump',
    blurb: 'A wide burst of paint. Pump it, then bloop!',
    upside: 'Huge burst up close: two splats in one blast',
    downside: 'Short range, slow pump, small tank',
    color: '#a05cff',
    slot: 'main',
    mode: 'pump',
    shot: SHOT_KIND.pellet,
    fireRate: 2.1,
    paint: 8,
    pellets: 8,
    spread: 0.08,
    speed: 30,
    life: 0.3,
    value: 1,
    moveScale: 1,
    splatSize: 0.5,
    splatEvery: 1,
    shieldHits: 0.5,
    closeHits: 4,
  },
  rapidSplatter: {
    id: 'rapidSplatter',
    name: 'Buzz Blaster',
    blurb: 'Six spinning barrels of paint. Brrrrr-splat!',
    upside: 'Very fast paint once it spins up',
    downside: 'Wobbly aim, spin-up, slow walk while firing, drains fast',
    color: '#ff8a1f',
    slot: 'main',
    mode: 'spin',
    shot: SHOT_KIND.rapid,
    fireRate: 10,
    paint: 60,
    pellets: 1,
    spread: 0.035,
    speed: 40,
    life: 0.5,
    value: 1,
    moveScale: 0.62,
    splatSize: 0.7,
    splatEvery: 1,
    shieldHits: 0.7,
    spinUp: 0.5,
  },
  hoseSprayer: {
    id: 'hoseSprayer',
    name: 'Hose Sprayer',
    blurb: 'A gushing stream of paint that paints floors and pushes people back.',
    upside: 'Non-stop stream, paints the floor fast, pushes back',
    downside: 'Very short range, tank drains fast',
    color: '#2ec95c',
    slot: 'main',
    mode: 'stream',
    shot: SHOT_KIND.droplet,
    fireRate: 24,
    paint: 110,
    pellets: 1,
    spread: 0.07,
    speed: 16,
    life: 0.45,
    value: 0,
    moveScale: 0.85,
    splatSize: 0.42,
    splatEvery: 2,
    shieldHits: 0.25,
    soak: 0.5,
  },
  longDrip: {
    id: 'longDrip',
    name: 'Long Drip',
    blurb: 'Hold to charge one big, fast, super-straight drop.',
    upside: 'A full charge far away counts two splats',
    downside: 'Slow to charge, sways while zoomed, weak up close',
    color: '#ff5fa2',
    slot: 'main',
    mode: 'charge',
    shot: SHOT_KIND.drip,
    fireRate: 2.5,
    paint: 7,
    pellets: 1,
    spread: 0.03,
    speed: 30,
    life: 2.5,
    value: 1,
    moveScale: 0.6,
    splatSize: 1.5,
    splatEvery: 1,
    shieldHits: 4,
    chargeTime: 1.0,
    chargedSpeed: 80,
    chargedSpread: 0.002,
    bigCharge: 0.95,
    bigRange: 8,
    bigValue: 2,
    bigSplash: 0.6,
  },
  waterBalloons: {
    id: 'waterBalloons',
    name: 'Water Balloons',
    blurb: 'Lob a wobbly paint balloon over cover: a huge SPLOOSH!',
    upside: 'Arcs over cover, and a huge splash catches a whole group',
    downside: 'Slow and floaty, easy to dodge',
    color: '#3fa9ff',
    slot: 'extra',
    kind: 'throw',
    // Two, not three: each one reaches a lot further since the owner asked for a bigger splash (the balance test).
    count: 2,
    cooldown: 0.8,
    throwSpeed: 14,
    throwLift: 0.22,
    throwMaxPitch: 1.2,
    throwLife: 4,
    splash: 3.7,
    shieldHits: 4,
  },
  splatMine: {
    id: 'splatMine',
    name: 'Sneaky Splat Mine',
    blurb: 'Place a blinking splat trap. It pops when someone from the other team walks by.',
    upside: 'Guards a spot for you',
    downside: 'Blinks so everyone can see it, paint pops it early',
    color: '#ffcc33',
    slot: 'extra',
    kind: 'mine',
    count: 2,
    cooldown: 0.6,
    splash: 2.6,
    armTime: 1,
    triggerRadius: 2,
    popDelay: 0.15,
    maxActive: 2,
    life: 45,
    floorGap: 1.5,
    popHeight: 0.35,
    shieldHits: 4,
  },
  popShield: {
    id: 'popShield',
    name: 'Pop-up Paint Shield',
    blurb: 'Pops open a giant rainbow umbrella that stops paint.',
    upside: 'Stops the other team\'s paint for 6 s; your team paints through it',
    downside: 'Stays where you opened it; enough paint pops it',
    color: '#ff4d6d',
    slot: 'extra',
    kind: 'shield',
    count: 1,
    cooldown: 1,
    duration: 6,
    health: 10,
    width: 2.6,
    height: 2.5,
    distance: 1.4,
    shieldHits: 0,
  },
} satisfies Record<GearId, GearDef> as {
  splatShot: BlasterDef;
  bloopPump: BlasterDef;
  rapidSplatter: BlasterDef;
  hoseSprayer: BlasterDef;
  longDrip: BlasterDef;
  waterBalloons: ThrowDef;
  splatMine: MineDef;
  popShield: ShieldDef;
};

export const MAIN_GEAR: readonly MainGearId[] = ['bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip'];
export const EXTRA_GEAR: readonly ExtraGearId[] = ['waterBalloons', 'splatMine', 'popShield'];
export const PICKUP_GEAR: readonly PickupGearId[] = [...MAIN_GEAR, ...EXTRA_GEAR];
export const ALL_GEAR: readonly GearId[] = ['splatShot', ...PICKUP_GEAR];

export const isMainGear = (id: string): id is MainGearId => (MAIN_GEAR as readonly string[]).includes(id);
export const isExtraGear = (id: string): id is ExtraGearId => (EXTRA_GEAR as readonly string[]).includes(id);
export const isPickupGear = (id: string): id is PickupGearId => isMainGear(id) || isExtraGear(id);

export const blasterDef = (id: 'splatShot' | MainGearId): BlasterDef => GEAR_DEFS[id] as BlasterDef;
export const extraDef = (id: ExtraGearId): ExtraDef => GEAR_DEFS[id];
/** The one item of each extra kind, typed. */
export const balloonDef = (): ThrowDef => GEAR_DEFS.waterBalloons;
export const mineDef = (): MineDef => GEAR_DEFS.splatMine;
export const shieldDef = (): ShieldDef => GEAR_DEFS.popShield;

/** Shot kind → the gear that fires it (for hits). Balloons are thrown; a Lucky Glob is the Paint Popper's. */
export const SHOT_GEAR: Record<ShotKind, GearId> = {
  [SHOT_KIND.ball]: 'splatShot',
  [SHOT_KIND.pellet]: 'bloopPump',
  [SHOT_KIND.rapid]: 'rapidSplatter',
  [SHOT_KIND.droplet]: 'hoseSprayer',
  [SHOT_KIND.drip]: 'longDrip',
  [SHOT_KIND.balloon]: 'waterBalloons',
  [SHOT_KIND.lucky]: 'splatShot',
};

// ---------------------------------------------------------------------------------------------
// Charge (Long Drip)
// ---------------------------------------------------------------------------------------------

/** Speed and spread of a Long Drip shot at `charge` (0..1). */
export function chargedShot(def: BlasterDef, charge: number): { speed: number; spread: number } {
  const c = Math.max(0, Math.min(1, charge));
  return {
    speed: def.speed + ((def.chargedSpeed ?? def.speed) - def.speed) * c,
    spread: def.spread + ((def.chargedSpread ?? def.spread) - def.spread) * c,
  };
}

/** Splats one Long Drip hit is worth: double only for a full charge that travelled far enough; weak up close. */
export function dripValue(def: BlasterDef, charge: number, travelled: number): number {
  if (charge >= (def.bigCharge ?? 2) && travelled >= (def.bigRange ?? Infinity)) return def.bigValue ?? def.value;
  return def.value;
}

// ---------------------------------------------------------------------------------------------
// Lucky Glob (Paint Popper)
// ---------------------------------------------------------------------------------------------

/** Whether the `n`-th ball (counting from 1) of a blaster is a Lucky Glob. */
export const isLuckyShot = (def: BlasterDef, n: number): boolean => !!def.luckyEvery && n > 0 && n % def.luckyEvery === 0;

// ---------------------------------------------------------------------------------------------
// Balance
// ---------------------------------------------------------------------------------------------

/** The yardstick target: half the width of a person's chest (m), how quickly paint in flight gets dodged, a hand's
 *  aim wobble (radians; the Long Drip's zoom steadies it to `ZOOM_AIM` of that). */
const TARGET_RADIUS = 0.45;
const DODGE = 0.9;
const AIM = 0.03;
const ZOOM_AIM = 0.45;
/** How far off a strafing target the aim lags (m) at any range: why spray beats precision up close. A stream you
 *  can see lands on target sooner (`STREAM_TRACK` of that). */
const TRACK = 0.4;
const STREAM_TRACK = 0.5;
/** Share of a slow shot's drop (m) that ends up as aim error: lobbing far is guesswork. */
const DROP_GUESS = 0.15;
/** Ranges (m) the balance looks at: point blank, a close band (5, 6, 8), near, middle, far. */
export const BALANCE_RANGES = [4, 5, 6, 8, 10, 20, 35] as const;

/**
 * Chance one projectile fired at someone `range` m away hits them: the spread cone plus the hand's aim wobble against
 * their size, and a little dodging of slow paint. Nothing hits beyond the item's reach.
 */
export function hitChance(spread: number, speed: number, life: number, range: number, aim = AIM, track = TRACK, radius = TARGET_RADIUS): number {
  if (range > speed * life) return 0;
  const cone = range * (Math.tan(spread) + aim) + track + dropGuess(speed, range);
  const r2 = radius * radius;
  return (r2 / (r2 + cone * cone)) * dodgeShare(speed, range);
}

const dodgeShare = (speed: number, range: number) => 1 / (1 + DODGE * (range / speed));
const dropGuess = (speed: number, range: number) => DROP_GUESS * 0.5 * PAINT.gravity * (range / speed) ** 2;

/** P(at least k of n hit) with each hitting at chance p. */
function atLeast(n: number, k: number, p: number): number {
  let sum = 0;
  let c = 1; // n choose i
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += c * p ** i * (1 - p) ** (n - i);
    c = (c * (n - i)) / (i + 1);
  }
  return sum;
}

/** Expected splats from one shot (one blast for the pump, one charged drop for the Long Drip) at `range` m. */
export function splatsPerShot(def: BlasterDef, range: number): number {
  if (def.mode === 'charge') {
    // A direct hit counts `dripValue`; past `bigRange` a near miss within `bigSplash` still counts one splat.
    const s = chargedShot(def, 1);
    const direct = hitChance(s.spread, s.speed, def.life, range, AIM * ZOOM_AIM);
    if (range < (def.bigRange ?? Infinity)) return direct * dripValue(def, 1, range);
    const near = hitChance(s.spread, s.speed, def.life, range, AIM * ZOOM_AIM, TRACK, TARGET_RADIUS + (def.bigSplash ?? 0));
    return direct * dripValue(def, 1, range) + Math.max(0, near - direct);
  }
  if (def.mode === 'pump') {
    // Pellets share the aim: the blast lands on the person (pattern and body overlap) or not, and then each pellet
    // hits when the pattern is no wider than they are. The first pellet counts a splat, `closeHits` count a second.
    if (range > def.speed * def.life) return 0;
    const pattern = range * Math.tan(def.spread);
    const reachR = TARGET_RADIUS + pattern;
    const off = range * AIM + TRACK + dropGuess(def.speed, range);
    const on = ((reachR * reachR) / (reachR * reachR + off * off)) * dodgeShare(def.speed, range);
    const q = Math.min(1, (TARGET_RADIUS * TARGET_RADIUS) / Math.max(1e-6, pattern * pattern));
    return on * (atLeast(def.pellets, 1, q) + atLeast(def.pellets, def.closeHits ?? Infinity, q));
  }
  if (def.mode === 'stream') return hitChance(def.spread, def.speed, def.life, range, AIM, TRACK * STREAM_TRACK) * (def.soak ?? 0);
  const p = hitChance(def.spread, def.speed, def.life, range);
  let v = p * def.value * def.pellets;
  if (def.luckyEvery) {
    // A Lucky Glob that just misses still splashes someone within `luckySplash` of where it lands.
    const near = hitChance(def.spread, def.speed, def.life, range, AIM, TRACK, TARGET_RADIUS + (def.luckySplash ?? 0));
    v += Math.max(0, near - p) / def.luckyEvery;
  }
  return v;
}

/** Seconds per shot, counting the charge for the Long Drip and, for the starter, its refills (it never runs dry). */
const shotTime = (def: BlasterDef) =>
  1 / def.fireRate + (def.mode === 'charge' ? (def.chargeTime ?? 0) : 0) + (def.slot === 'starter' ? PAINT.reloadTime / def.paint : 0);

/** Expected splats per second at `range` m while firing, after any spin-up. */
export function splatsPerSecond(def: BlasterDef, range: number): number {
  return splatsPerShot(def, range) / shotTime(def);
}

export interface GearBalance {
  /** Splats per second at each of BALANCE_RANGES. */
  bySpan: number[];
  /** The best of those, and their mean. */
  peak: number;
  mean: number;
  /** How far its paint reaches (m). */
  range: number;
  /**
   * Risk, 0..1: how exposed the holder is while using it. Spin-up or charge time before the first splat, walking
   * slower while firing, and having to get close.
   */
  risk: number;
  /** Splats a whole pickup can deliver at its best range: paint × splats per shot there (the starter: one tank). */
  budget: number;
  /** Most splats one hit can count (the pump's close blast, a far full-charge drip). */
  burst: number;
  /** How much better than the starter it is at the range where it is best: the largest ratio of splats per second
   *  over BALANCE_RANGES. */
  niche: number;
  /** One number for how strong it is, 1 for the starter (see `gearBalance`). */
  score: number;
}

/** Paint that flies farther than this (m) gains nothing more: fights are rarely longer. */
const MAX_REACH = 40;
/** How far a blaster's paint reaches (m; capped at MAX_REACH): speed × life, charged speed for the Long Drip. */
export const blasterReach = (def: BlasterDef) => Math.min(MAX_REACH, (def.mode === 'charge' ? (def.chargedSpeed ?? def.speed) : def.speed) * def.life);

export function gearRisk(def: BlasterDef): number {
  const windup = (def.spinUp ?? 0) + (def.mode === 'charge' ? (def.chargeTime ?? 0) : 0);
  const slow = 1 - def.moveScale;
  const close = Math.max(0, 1 - blasterReach(def) / 25);
  return Math.min(1, 0.45 * Math.min(1, windup / 1.2) + 0.35 * slow / 0.4 + 0.45 * close);
}

/** A pickup's paint lasts this many starter tanks' worth of splats before its `budget` counts as plenty (see score). */
const BUDGET_WEIGHT = 0.1;

/**
 * A blaster's balance: splats per second at each range, its peak and mean, its reach, risk, burst and budget. The
 * `score` compares it with the starter (`base`, the Paint Popper by default): 0.3 × its niche (uncapped: the
 * balance test separately forbids being at least as good as the starter everywhere) + 0.4 × relative mean + 0.2 ×
 * relative reach + 0.1 × relative budget, plus 0.15 per extra splat one hit can count, less 0.25 × risk; the
 * weights add up so that the starter itself scores exactly 1.
 */
export function gearBalance(def: BlasterDef, base: GearBalance | null = def.id === 'splatShot' ? null : starterBalance()): GearBalance {
  const bySpan = BALANCE_RANGES.map((r) => splatsPerSecond(def, r));
  const peak = Math.max(...bySpan);
  const mean = bySpan.reduce((a, b) => a + b, 0) / bySpan.length;
  const best = BALANCE_RANGES[bySpan.indexOf(peak)];
  const risk = gearRisk(def);
  const range = blasterReach(def);
  const budget = def.paint * splatsPerShot(def, best);
  const burst = def.mode === 'pump' ? 2 : def.mode === 'charge' ? (def.bigValue ?? def.value) : Math.max(1, def.value);
  const b = base ?? { bySpan, mean, range, budget };
  const niche = Math.max(...bySpan.map((v, i) => v / b.bySpan[i]));
  const score = 0.3 * niche + 0.4 * (mean / b.mean) + 0.2 * (range / b.range) + BUDGET_WEIGHT * (budget / b.budget) + 0.15 * (burst - 1) - 0.25 * risk;
  return { bySpan, peak, mean, range, risk, burst, niche, budget, score };
}

/** The Paint Popper's balance, the yardstick for everything else (worked out from the current table each time). */
export const starterBalance = (): GearBalance => gearBalance(GEAR_DEFS.splatShot, null);

// ---------------------------------------------------------------------------------------------
// Extra items
// ---------------------------------------------------------------------------------------------

/** The yardstick fight for extra items: how far away the other team is (m), how many of them stand within a metre
 *  of each other per square metre, how fast someone runs out of a blinking trap's reach (m/s), how long a fight
 *  lasts (s) and how much paint comes at you in it (starter shots per second). */
const FIGHT_RANGE = 12;
const CROWD = 0.03;
const RUN_SPEED = 5.5;
const FIGHT_TIME = 6;
const INCOMING = 3;
/** Chance a blinking trap is seen and walked round or shot first, before it arms and once it is armed (per second
 *  of arming time, and flat). */
const SPOT_PER_ARM_SECOND = 0.12;
const SPOT_ARMED = 0.4;

/** People of the other team a splash of `radius` m catches on average (the one aimed at, plus anyone nearby). */
const caught = (radius: number) => 1 + CROWD * Math.PI * radius * radius;

/**
 * Extra-slot items: the splats a whole pickup is expected to swing (splats scored for you, or kept off you), worked
 * out from the item's own numbers.
 *
 * - Throws: as many as a fight leaves time for (`cooldown`); each lands within `splash` of someone as often as a lob
 *   at `FIGHT_RANGE` m (flight time, dodging, drop guessing) allows, and catches `caught(splash)` people.
 * - Mines: spotted more often the longer they take to arm, and flatly once armed; someone set off at
 *   `triggerRadius` runs for `popDelay` s, so only a `splash` bigger than where they get to catches them.
 * - Shields: block what comes at you for `duration` s (`INCOMING` shots a second), up to `health`, a starter
 *   shot's worth of splats each.
 */
export function extraValue(def: ExtraDef): number {
  switch (def.kind) {
    case 'throw': {
      const uses = Math.min(def.count, 1 + FIGHT_TIME / Math.max(0.1, def.cooldown));
      const hit = hitChance(0, def.throwSpeed, def.throwLife, FIGHT_RANGE, AIM, TRACK, TARGET_RADIUS + def.splash);
      return uses * hit * caught(def.splash);
    }
    case 'mine': {
      const spotted = Math.min(0.9, SPOT_PER_ARM_SECOND * def.armTime + SPOT_ARMED);
      const fled = def.triggerRadius + RUN_SPEED * def.popDelay;
      const catchShare = Math.min(1, (def.splash / Math.max(0.1, fled)) ** 2);
      const uses = Math.min(def.count, 1 + FIGHT_TIME / Math.max(0.1, def.cooldown));
      return uses * (1 - spotted) * catchShare * caught(def.splash);
    }
    case 'shield': {
      const perShot = splatsPerShot(GEAR_DEFS.splatShot, FIGHT_RANGE);
      return Math.min(def.health, def.duration * INCOMING) * perShot * def.count;
    }
  }
}
