import { GEAR } from '../../config/constants';
import { rivalSides, type Side } from '../match/teams';
import { spreadDirection, type Vec3Like } from '../paint/ballistics';
import {
  blasterDef,
  chargedShot,
  dripValue,
  balloonDef,
  extraDef,
  mineDef,
  shieldDef,
  GEAR_DEFS,
  isLuckyShot,
  isMainGear,
  SHOT_GEAR,
  SHOT_KIND,
  type BlasterDef,
  type ExtraGearId,
  type MainGearId,
  type PickupGearId,
  type ShotKind,
  type ThrowDef,
} from './gearDefs';
import { activeGear, dropAll, freshInventory, fullAmount, offerFor, quickSwitch, select, spendExtra, spendMain, takeItem, toggle, type Inventory, type Slot } from './inventory';
import { canPlaceMine, defuseMine, inTriggerRange, placeMine, stepMine, type Mine } from './mines';
import { pelletDirection } from './patterns';
import { canGrab, createItems, dropItem, holdItem, stepItems, useUpItem, type ItemEvent, type PickupRules, type PickupSpotLike, type WorldItem } from './pickups';
import { hitShield, openShield, shieldBlocks, stepShield, type Shield } from './shields';
import { BlastTally, drySoak, soakHit, splashVictims, type SplashPerson } from './splash';
import { cancelTrigger, freshTrigger, resetTrigger, stepTrigger, type TriggerStep } from './trigger';

import { seededRandom } from '../characters/botVariants';

/** One player's or bot's gear: what they carry, their trigger and their extra item's cooldown. */
export interface GearPerson {
  index: number;
  inv: Inventory;
  trig: ReturnType<typeof freshTrigger>;
  extraCooldown: number;
  /** Walking speed share right now (1, or the held blaster's `moveScale` while firing / spinning / charging). */
  moveScale: number;
  /** Charge of the Long Drip right now (0..1), for the zoom and the bulb. */
  charge: number;
  /** Pump blasts fired (the Bloop Pump's tally serial; the view model pumps on each). */
  blasts: number;
  /** Shots of pickup gear fired, and extra items used (the rig and view model react). */
  shots: number;
  /** Paint Popper balls fired (every `luckyEvery`-th is a Lucky Glob). */
  starterShots: number;
  /** Items taken by walking over them (not the test hooks' gives). */
  walkedTakes: number;
  uses: number;
  /** Swap the main / extra item for the one underfoot (F, or a bot deciding to) on the next step. */
  wantSwap: boolean;
  /** Step 3b: a guest's swap request (F) waits this long (s) for its body on the host to reach the item (the host
   *  shows guests a moment behind where they see themselves). */
  swapLatch: number;
  /** An item underfoot that a swap would take (-1 if none): the HUD's "F: swap" hint. */
  swapOffer: number;
  /** Bots: decides by itself whether to swap for an item walked over (botGear.ts wantsItem); null for the player. */
  swapRule: ((inv: Inventory, gear: PickupGearId, amount: number) => boolean) | null;
}

/** What the gear needs from the game around it (the paint system and the match fill this in). */
export interface GearHost {
  /** Launches a projectile (velocity in m/s) for `owner`; `offset` is the drawn muzzle offset (or null). */
  spawn(origin: Vec3Like, velocity: Vec3Like, owner: number, kind: ShotKind, power: number, tag: number, life: number, offset: Vec3Like | null): void;
  /** Counts one splat from `shooter` on `victim` at (x, y, z), the paint travelling along (dx, dz). */
  splat(victim: number, shooter: number, x: number, y: number, z: number, dx: number, dz: number): void;
  /** Whether nothing solid (walls, cover) is in the way between two points. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** Paint on the ground round a splash (size: times a normal splat). */
  paint(x: number, y: number, z: number, owner: number, size: number): void;
  /** A push (m/s) on someone (Hose Sprayer droplets). */
  push(victim: number, vx: number, vz: number): void;
  /** Sounds and effects at a point. */
  fx(kind: GearFx, x: number, y: number, z: number, owner: number): void;
}

export type GearFx = 'pickup' | 'drop' | 'appear' | 'mineArmed' | 'mineTriggered' | 'minePop' | 'mineFizzle' | 'shieldOpen' | 'shieldHit' | 'shieldPop' | 'splash' | 'lucky' | 'throw' | 'minePlace' | 'pump' | 'empty';

/** What the HUD shows about the player's gear. */
export interface GearHud {
  active: Slot;
  main: MainGearId | null;
  mainPaint: number;
  mainMax: number;
  extra: ExtraGearId | null;
  extraCount: number;
  swap: PickupGearId | null;
}

/** Straight up: the surface normal of a splash on the floor (mines, and when the host gives none). */
const UP: Vec3Like = { x: 0, y: 1, z: 0 };

const RULES: PickupRules = { dropLife: GEAR.dropLife, respawnDelay: GEAR.respawnDelay, regrabLock: GEAR.regrabLock, spotClearance: GEAR.spotClearance };

/**
 * The arena's gear while a map is played (plain mutable state, stepped by the paint system every physics step): the
 * pickup items, who carries what, mines and pop-up shields in the world, the Hose Sprayer soak and the pump tally.
 * Pure apart from the host callbacks, so the whole pickup → use → drop → respawn journey is unit-tested (see
 * gearRuntime.test.ts).
 */
export class GearRuntime {
  readonly people: GearPerson[];
  readonly items: WorldItem[];
  readonly mines: Mine[] = [];
  readonly shields: Shield[] = [];
  readonly soak: Float32Array;
  readonly tally = new BlastTally(256);
  readonly events: ItemEvent[] = [];
  /** Everyone's body (feet, team, painted out), written by the host before each step. */
  readonly bodies: SplashPerson[];
  /** Bumped whenever a mine or shield appears or goes (the world's sensors and meshes resync). */
  worldSerial = 0;
  /** Bumped whenever what the player's HUD shows may have changed. */
  hudSerial = 0;
  /** The latest pickup toast for the player ("Got the Bloop Pump!"), with a serial so the same text shows again. */
  toast = { serial: 0, text: '' };
  time = 0;
  /**
   * Step 3b: whose gear the HUD shows (this device's player: 0 on one device, the roster place in a home Wi-Fi game).
   */
  local = 0;
  /**
   * Step 3b (guests): each shot of a pickup blaster this device fires, with the seed its pellets and spread came from,
   * so the host can launch exactly the same paint.
   */
  onShoot: ((i: number, def: BlasterDef, charge: number, origin: Vec3Like, fwd: Vec3Like, seed: number) => void) | null = null;
  private nextId = 1;
  private blastSerial = 0;
  private victims: number[] = [];
  private spotPeople: { x: number; z: number }[] = [];
  private v: Vec3Like = { x: 0, y: 0, z: 0 };
  private d: Vec3Like = { x: 0, y: 0, z: 0 };
  /** Who gets first go at items each step: turns round, so a tie never always goes to the same person. */
  private touchStart = 0;
  /**
   * Where mines and shields may not be put down (set by the paint system from the map, world/noGear.ts): over an
   * elevator, whose cabin would leave them floating in the shaft, and on an escalator's moving steps. Returns why not
   * (the toast), or null where they may.
   */
  noPlace: ((x: number, y: number, z: number, margin: number) => string | null) | null = null;
  /** A short toast for the local player (shown like the pickup toast). */
  note(text: string): void {
    this.toast.serial++;
    this.toast.text = text;
    this.hudSerial++;
  }

  /** Something can't go down here: tell the local player why nothing happened. */
  private refuse(i: number, why: string): false {
    if (i === this.local) this.note(why);
    return false;
  }

  private hud: GearHud = { active: 'starter', main: null, mainPaint: 0, mainMax: 0, extra: null, extraCount: 0, swap: null };

  constructor(
    readonly spots: readonly PickupSpotLike[],
    teams: readonly Side[],
    public host: GearHost,
    private rand: () => number = Math.random,
  ) {
    this.people = teams.map((_, index) => ({
      index,
      inv: freshInventory(),
      trig: freshTrigger(),
      extraCooldown: 0,
      moveScale: 1,
      charge: 0,
      blasts: 0,
      shots: 0,
      starterShots: 0,
      walkedTakes: 0,
      uses: 0,
      wantSwap: false,
      swapLatch: 0,
      swapOffer: -1,
      swapRule: null,
    }));
    this.bodies = teams.map((team, index) => ({ index, team, x: 0, y: -1000, z: 0, height: 1.7, radius: GEAR.bodyRadius, out: true }));
    this.soak = new Float32Array(teams.length);
    this.items = spots.length ? createItems(spots, GEAR.counts, fullAmount, rand) : [];
  }

  teamOf(i: number): Side {
    return this.bodies[i]?.team ?? 'pink';
  }

  /** Writes someone's body for this step (feet, height, painted out). */
  setBody(i: number, x: number, y: number, z: number, height: number, out: boolean): void {
    const b = this.bodies[i];
    if (!b) return;
    b.x = x;
    b.y = y;
    b.z = z;
    b.height = height;
    b.out = out;
  }

  // -------------------------------------------------------------------------------------------
  // Each step
  // -------------------------------------------------------------------------------------------

  /** One physics step: items come back, people pick things up, mines arm and pop, shields close, soak dries. */
  step(dt: number): void {
    this.time += dt;
    const sp = this.spotPeople;
    sp.length = 0;
    for (const b of this.bodies) if (!b.out) sp.push(b);
    stepItems(this.items, this.spots, sp, RULES, fullAmount, dt, this.rand, this.events);
    for (const e of this.events) {
      const it = this.items[e.id];
      if (e.kind === 'appeared') this.host.fx('appear', it.x, it.y, it.z, -1);
    }
    const n = this.people.length;
    for (let k = 0; k < n; k++) {
      const p = this.people[(this.touchStart + k) % n];
      if (p.extraCooldown > 0) p.extraCooldown = Math.max(0, p.extraCooldown - dt);
      if (p.swapLatch > 0) {
        p.swapLatch = Math.max(0, p.swapLatch - dt);
        p.wantSwap = true;
      }
      this.touchItems(p);
    }
    if (n) this.touchStart = (this.touchStart + 1) % n;
    this.stepMines(dt);
    for (const s of this.shields) {
      if (s.gone) continue;
      if (stepShield(s, shieldDef(), dt) === 'expired') {
        this.worldSerial++;
        this.host.fx('shieldPop', s.x, s.y + 1, s.z, s.owner);
      }
    }
    if (this.shields.length > GEAR.pruneAt) this.prune();
    drySoak(this.soak, dt, GEAR.soakDry);
  }

  /** Walking over items: takes or tops up at once; a swap only when asked (F). */
  private touchItems(p: GearPerson): void {
    const b = this.bodies[p.index];
    const hadOffer = p.swapOffer;
    p.swapOffer = -1;
    if (!b || b.out) {
      p.wantSwap = false;
      p.swapLatch = 0;
      if (hadOffer !== -1 && p.index === this.local) this.hudSerial++;
      return;
    }
    for (const it of this.items) {
      if (!canGrab(it, p.index, b.x, b.y, b.z, GEAR.pickupRadius, GEAR.pickupHeight)) continue;
      const offer = { gear: it.gear, amount: it.amount, item: it.id };
      const what = offerFor(p.inv, offer);
      if (what === 'none') continue;
      if (what === 'swap' && !p.wantSwap && p.swapRule?.(p.inv, it.gear, it.amount)) p.wantSwap = true;
      if (what === 'swap' && !p.wantSwap) {
        p.swapOffer = it.id;
        continue;
      }
      if (!this.take(p, it, p.wantSwap)) continue;
      p.walkedTakes++;
      p.wantSwap = false;
      p.swapLatch = 0;
      this.host.fx('pickup', it.x, it.y, it.z, p.index);
    }
    p.wantSwap = false;
    if (p.index === this.local && p.swapOffer !== hadOffer) this.hudSerial++;
  }

  /**
   * Person `p` takes item `it` (walked over, or the test hooks): into an empty slot, a swap (the old one is dropped
   * at their feet) or a top-up (only what fits; an emptied item is used up, else the rest stays in it where it
   * lies). Returns whether anything happened.
   */
  private take(p: GearPerson, it: WorldItem, swap: boolean): boolean {
    const b = this.bodies[p.index];
    const r = takeItem(p.inv, { gear: it.gear, amount: it.amount, item: it.id }, swap);
    if (r.action === 'none') return false;
    if (r.action === 'topUp') {
      if (r.usedUp >= 0) useUpItem(it, RULES);
      else it.amount = r.left;
    } else {
      holdItem(it, p.index);
      if (r.dropped) dropItem(this.items[r.dropped.item], b.x, b.y, b.z, r.dropped.amount, p.index, RULES);
      if (isMainGear(it.gear)) resetTrigger(p.trig);
    }
    if (p.index === this.local) {
      this.toast.serial++;
      this.toast.text = r.action === 'topUp' ? `Topped up the ${GEAR_DEFS[it.gear].name}!` : `Got the ${GEAR_DEFS[it.gear].name}!`;
      this.hudSerial++;
    }
    return true;
  }

  private stepMines(dt: number): void {
    const def = mineDef();
    for (const m of this.mines) {
      if (m.status === 'gone') continue;
      let near = false;
      if (m.status === 'armed')
        for (const b of this.bodies)
          if (!b.out && rivalSides(b.team, m.team) && inTriggerRange(m, def, b.x, b.y, b.z)) {
            near = true;
            break;
          }
      const ev = stepMine(m, def, dt, near);
      if (ev === 'armed') this.host.fx('mineArmed', m.x, m.y, m.z, m.owner);
      else if (ev === 'triggered') this.host.fx('mineTriggered', m.x, m.y, m.z, m.owner);
      else if (ev === 'pop') {
        this.worldSerial++;
        this.splash(m.x, m.y + def.popHeight, m.z, def.splash, m.owner, def.shieldHits, 'minePop');
      } else if (ev === 'fizzle') {
        this.worldSerial++;
        this.host.fx('mineFizzle', m.x, m.y, m.z, m.owner);
      }
    }
    if (this.mines.length > GEAR.pruneAt) this.prune();
  }

  /** Forgets mines and shields that are gone (only when the lists grow; ids stay unique). */
  private prune(): void {
    for (let i = this.mines.length - 1; i >= 0; i--) if (this.mines[i].status === 'gone') this.mines.splice(i, 1);
    for (let i = this.shields.length - 1; i >= 0; i--) if (this.shields[i].gone) this.shields.splice(i, 1);
  }

  // -------------------------------------------------------------------------------------------
  // Slots
  // -------------------------------------------------------------------------------------------

  /** Slot keys: 1 / 2, the wheel, Q. Returns whether the blaster in hand changed. */
  choose(i: number, how: 'starter' | 'main' | 'toggle' | 'last'): boolean {
    const p = this.people[i];
    if (!p) return false;
    const changed = how === 'toggle' ? toggle(p.inv) : how === 'last' ? quickSwitch(p.inv) : select(p.inv, how);
    if (changed) {
      resetTrigger(p.trig);
      p.charge = 0;
      if (i === this.local) this.hudSerial++;
    }
    return changed;
  }

  /** The blaster someone holds right now. */
  held(i: number): BlasterDef {
    return blasterDef(activeGear(this.people[i].inv));
  }

  // -------------------------------------------------------------------------------------------
  // Firing pickup blasters
  // -------------------------------------------------------------------------------------------

  /**
   * One step of a pickup blaster's trigger for person `i` (only while it is in hand: the Paint Popper keeps its tank).
   * Fires along unit `fwd` from `origin` (the drawn paint starts `offset` away, at the muzzle). Returns the trigger step.
   */
  trigger(i: number, held: boolean, pulses: number, dt: number, origin: Vec3Like, fwd: Vec3Like, offset: Vec3Like | null, rate = 1): TriggerStep {
    const p = this.people[i];
    const main = p.inv.main!;
    const def = blasterDef(main.id);
    const r = stepTrigger(p.trig, def, held, pulses, main.paint, dt, rate);
    p.moveScale = r.busy || r.fired > 0 ? def.moveScale : 1;
    p.charge = p.trig.charge;
    for (let k = 0; k < r.fired; k++) this.shoot(i, def, r.charge, origin, fwd, offset);
    if (r.fired > 0) {
      const dry = spendMain(p.inv, r.fired);
      if (dry >= 0) {
        useUpItem(this.items[dry], RULES);
        resetTrigger(p.trig);
        p.moveScale = 1;
        p.charge = 0;
        this.host.fx('empty', origin.x, origin.y, origin.z, i);
      }
      if (i === this.local) this.hudSerial++;
    }
    return r;
  }

  /** Can't fire right now (painted out, knocked off balance, paused): a charge or spin-up is lost, nothing fires. */
  cancel(i: number): void {
    const p = this.people[i];
    if (!p) return;
    cancelTrigger(p.trig);
    p.charge = 0;
    p.moveScale = 1;
  }

  /** One Paint Popper ball by person `i`: counts it and says whether it is a Lucky Glob. */
  starterShot(i: number): boolean {
    const p = this.people[i];
    if (!p) return false;
    p.starterShots++;
    if (i === this.local) this.hudSerial++;
    return isLuckyShot(GEAR_DEFS.splatShot, p.starterShots);
  }

  /** Whether person `i`'s next Paint Popper ball is a Lucky Glob (the gauge and charm show it). */
  luckyNext(i: number): boolean {
    const p = this.people[i];
    return !!p && isLuckyShot(GEAR_DEFS.splatShot, p.starterShots + 1);
  }

  /**
   * Launches one shot of `def` (all its pellets) with `charge` (Long Drip). Its spread and pellets come from `seed`
   * (Step 3b: a guest's fire event carries it, so the host's copy of the shot is the very same paint).
   */
  shoot(i: number, def: BlasterDef, charge: number, origin: Vec3Like, fwd: Vec3Like, offset: Vec3Like | null, seed: number = Math.floor(this.rand() * 4294967296) >>> 0): void {
    const p = this.people[i];
    const v = this.v;
    const d = this.d;
    const rand = seededRandom(seed);
    this.onShoot?.(i, def, charge, origin, fwd, seed);
    p.shots++;
    if (def.mode === 'pump') {
      p.blasts++;
      const blast = ++this.blastSerial;
      const twist = rand() * Math.PI * 2;
      for (let k = 0; k < def.pellets; k++) {
        pelletDirection(fwd, def.spread, k, def.pellets, twist, rand(), rand(), d);
        const s = def.speed * (0.92 + rand() * 0.16);
        v.x = d.x * s;
        v.y = d.y * s;
        v.z = d.z * s;
        this.host.spawn(origin, v, i, def.shot, 1, blast, def.life, offset);
      }
      this.host.fx('pump', origin.x, origin.y, origin.z, i);
      return;
    }
    let speed = def.speed;
    let spread = def.spread;
    if (def.mode === 'charge') {
      const c = chargedShot(def, charge);
      speed = c.speed;
      spread = c.spread;
    }
    spreadDirection(fwd, spread, rand(), rand(), d);
    v.x = d.x * speed;
    v.y = d.y * speed;
    v.z = d.z * speed;
    // Streams: every droplet carries its number, so only every `splatEvery`-th leaves a splat on walls.
    this.host.spawn(origin, v, i, def.shot, def.mode === 'charge' ? charge : 1, p.shots, def.life, offset);
  }

  /**
   * Step 3b (host): a guest fired a pickup blaster shot on its own device: launch the same shot here (from `seed`)
   * and take the paint out of what the host knows they carry (running dry sends the item back as usual).
   */
  shootFor(i: number, gear: MainGearId, charge: number, origin: Vec3Like, fwd: Vec3Like, offset: Vec3Like | null, seed: number): void {
    const p = this.people[i];
    if (!p) return;
    this.shoot(i, blasterDef(gear), charge, origin, fwd, offset, seed);
    if (p.inv.main?.id !== gear) return;
    const dry = spendMain(p.inv, 1);
    if (dry >= 0) {
      useUpItem(this.items[dry], RULES);
      resetTrigger(p.trig);
      p.moveScale = 1;
      p.charge = 0;
      this.host.fx('empty', origin.x, origin.y, origin.z, i);
    }
    if (i === this.local) this.hudSerial++;
  }

  // -------------------------------------------------------------------------------------------
  // The extra slot
  // -------------------------------------------------------------------------------------------

  /**
   * Uses the extra item (G / right mouse, or a bot): throws a balloon from `origin` along `fwd` (tipped up by the
   * item's lift), drops a mine at the feet, or opens a shield in front, facing `yaw`. Returns whether it was used.
   */
  useExtra(i: number, origin: Vec3Like, fwd: Vec3Like, yaw: number, lift = -1): boolean {
    const p = this.people[i];
    const b = this.bodies[i];
    const extra = p?.inv.extra;
    if (!extra || !b || b.out || p.extraCooldown > 0) return false;
    const def = extraDef(extra.id);
    if (def.kind === 'mine' && !canPlaceMine(this.mines, i, def)) return false;
    if (def.kind === 'mine') {
      const no = this.noPlace?.(b.x, b.y, b.z, GEAR.bodyRadius);
      if (no) return this.refuse(i, no);
    }
    if (def.kind === 'shield' && this.noPlace) {
      const planted = openShield(-1, i, b.team, b.x, b.y, b.z, yaw, def);
      const no = this.noPlace(b.x, b.y, b.z, GEAR.bodyRadius) ?? this.noPlace(planted.x, b.y, planted.z, def.width / 2);
      if (no) return this.refuse(i, no);
    }
    p.extraCooldown = def.cooldown;
    p.uses++;
    if (def.kind === 'throw') this.throwBalloon(i, def, origin, fwd, lift);
    else if (def.kind === 'mine') {
      this.mines.push(placeMine(this.nextId++, i, b.team, b.x, b.y, b.z));
      this.worldSerial++;
      this.host.fx('minePlace', b.x, b.y, b.z, i);
    } else {
      this.shields.push(openShield(this.nextId++, i, b.team, b.x, b.y, b.z, yaw, def));
      this.worldSerial++;
      this.host.fx('shieldOpen', b.x, b.y + 1, b.z, i);
    }
    const last = spendExtra(p.inv);
    if (last >= 0) useUpItem(this.items[last], RULES);
    if (i === this.local) this.hudSerial++;
    return true;
  }

  private throwBalloon(i: number, def: ThrowDef, origin: Vec3Like, fwd: Vec3Like, lift: number): void {
    // Tip the aim up by the lift (or a bot's own pitch, given as `lift` >= 0 radians over level).
    const h = Math.hypot(fwd.x, fwd.z) || 1;
    let pitch = Math.atan2(fwd.y, h);
    pitch = lift >= 0 ? lift : Math.min(def.throwMaxPitch, pitch + def.throwLift);
    const s = def.throwSpeed;
    const v = this.v;
    v.x = (fwd.x / h) * Math.cos(pitch) * s;
    v.y = Math.sin(pitch) * s;
    v.z = (fwd.z / h) * Math.cos(pitch) * s;
    this.host.spawn(origin, v, i, SHOT_KIND.balloon, 1, 0, def.throwLife, null);
    this.host.fx('throw', origin.x, origin.y, origin.z, i);
  }

  // -------------------------------------------------------------------------------------------
  // Hits
  // -------------------------------------------------------------------------------------------

  /**
   * A projectile hit person `victim` (the paint system's ray filter already let team-mates' and painted-out people's
   * paint through). Counts what the gear's rules say: the pump's tally, the hose's soak (and push), the Long Drip's
   * value by charge and travel, a balloon's splash.
   */
  hitPerson(kind: ShotKind, owner: number, power: number, tag: number, travelled: number, victim: number, x: number, y: number, z: number, dx: number, dz: number, normal: Vec3Like = UP): void {
    if (kind === SHOT_KIND.balloon) {
      this.balloonSplash(x, y, z, owner, normal);
      return;
    }
    if (kind === SHOT_KIND.lucky) {
      // A Lucky Glob: the splat itself, and its little splash on anyone else right next to them.
      this.host.splat(victim, owner, x, y, z, dx, dz);
      this.luckySplash(x, y, z, owner, victim, normal);
      return;
    }
    const def = blasterDef(SHOT_GEAR[kind] as 'splatShot' | MainGearId);
    let n = 1;
    if (kind === SHOT_KIND.pellet) n = this.tally.hit(tag, victim, def.closeHits ?? 99);
    else if (kind === SHOT_KIND.droplet) {
      n = soakHit(this.soak, victim, def.soak ?? 0.5);
      this.host.push(victim, dx * GEAR.hosePush, dz * GEAR.hosePush);
    } else if (kind === SHOT_KIND.drip) n = dripValue(def, power, travelled);
    for (let k = 0; k < n; k++) this.host.splat(victim, owner, x, y, z, dx, dz);
  }

  /**
   * A projectile hit a surface (not a person). Returns the splat size (times normal) to leave there, or 0 for none:
   * balloons splash (and paint the ground themselves), a fully charged Long Drip splashes anyone right next to where
   * it lands, stream droplets only leave every `splatEvery`-th splat.
   */
  hitSurface(kind: ShotKind, owner: number, power: number, tag: number, x: number, y: number, z: number, travelled = 0, normal: Vec3Like = UP): number {
    if (kind === SHOT_KIND.balloon) {
      this.balloonSplash(x, y, z, owner, normal);
      return 0;
    }
    const def = blasterDef(SHOT_GEAR[kind] as 'splatShot' | MainGearId);
    if (kind === SHOT_KIND.lucky) {
      this.luckySplash(x, y, z, owner, -1, normal);
      return def.luckySize ?? 1;
    }
    if (kind === SHOT_KIND.drip) {
      // A full charge that flew far enough splashes anyone right next to where it lands (not through walls or
      // their own team's shield).
      if (power >= (def.bigCharge ?? 2) && travelled >= (def.bigRange ?? Infinity)) {
        const n = splashVictims(x, y, z, def.bigSplash ?? 0, this.teamOf(owner), this.bodies, this.victims, (b) => this.reaches(x, y, z, b, normal));
        for (let k = 0; k < n; k++) {
          const b = this.bodies[this.victims[k]];
          this.host.splat(b.index, owner, b.x, y, b.z, b.x - x, b.z - z);
        }
      }
      return def.splatSize * (0.6 + 0.4 * power);
    }
    if (kind === SHOT_KIND.droplet && def.splatEvery > 1 && tag % def.splatEvery !== 0) return 0;
    return def.splatSize;
  }

  /** Paint hit a shield: other-team paint wears it down by the gear's `shieldHits`. Returns whether it popped. */
  hitShield(shield: Shield, kind: ShotKind, owner: number, x: number, y: number, z: number, normal: Vec3Like = UP): boolean {
    if (kind === SHOT_KIND.balloon) {
      this.balloonSplash(x, y, z, owner, normal);
      return shield.gone;
    }
    const amount = GEAR_DEFS[SHOT_GEAR[kind]].shieldHits;
    const r = hitShield(shield, this.teamOf(owner), amount);
    if (r === 'popped') {
      this.worldSerial++;
      this.host.fx('shieldPop', shield.x, shield.y + 1, shield.z, owner);
    } else if (r === 'hit') this.host.fx('shieldHit', x, y, z, owner);
    return r === 'popped';
  }

  /** Other-team paint hit a mine: it pops harmlessly (a balloon still splashes). */
  hitMine(mine: Mine, kind: ShotKind, owner: number, x: number, y: number, z: number, normal: Vec3Like = UP): void {
    if (!rivalSides(this.teamOf(owner), mine.team)) return;
    if (kind === SHOT_KIND.balloon) this.balloonSplash(x, y, z, owner, normal);
    if (defuseMine(mine)) {
      this.worldSerial++;
      this.host.fx('mineFizzle', mine.x, mine.y, mine.z, owner);
    }
  }

  /**
   * A splash of paint (balloon, mine): one splat on everyone of the other team within `radius` who is not behind a
   * wall or a shield of their own team, other-team shields inside it lose `shieldHits`, other-team mines inside it
   * pop harmlessly, and the ground gets paint.
   */
  splash(x: number, y: number, z: number, radius: number, owner: number, shieldHits: number, fx: GearFx, except = -1, ground = true, normal: Vec3Like = UP): void {
    const team = this.teamOf(owner);
    const wet = shieldDef();
    const n = splashVictims(x, y, z, radius, team, this.bodies, this.victims, (b) => b.index !== except && this.reaches(x, y, z, b, normal));
    for (let k = 0; k < n; k++) {
      const b = this.bodies[this.victims[k]];
      this.host.splat(b.index, owner, b.x, b.y + b.height * 0.5, b.z, b.x - x, b.z - z);
    }
    for (const s of this.shields) {
      if (s.gone || !rivalSides(s.team, team)) continue;
      if (Math.hypot(s.x - x, s.z - z) > radius + wet.width / 2) continue;
      if (hitShield(s, team, shieldHits) === 'popped') {
        this.worldSerial++;
        this.host.fx('shieldPop', s.x, s.y + 1, s.z, owner);
      }
    }
    for (const m of this.mines) {
      if (m.status === 'gone' || !rivalSides(m.team, team) || Math.hypot(m.x - x, m.z - z) > radius) continue;
      defuseMine(m);
      this.worldSerial++;
    }
    if (ground) this.host.paint(x, y, z, owner, radius);
    this.host.fx(fx, x, y, z, owner);
  }

  /**
   * Whether a splash at (x, y, z) on a surface facing `normal` reaches person `b`: no wall in the way, nor a shield
   * of their own team. The sight line starts `GEAR.splashLift` m off the surface along its normal, so the wall a
   * splash landed on never blocks it.
   */
  private reaches(x: number, y: number, z: number, b: SplashPerson, normal: Vec3Like = UP): boolean {
    const wet = shieldDef();
    const by = b.y + b.height * 0.55;
    const ox = x + normal.x * GEAR.splashLift;
    const oy = y + normal.y * GEAR.splashLift;
    const oz = z + normal.z * GEAR.splashLift;
    for (const s of this.shields) if (!s.gone && !rivalSides(s.team, b.team) && shieldBlocks(s, wet, ox, oy, oz, b.x, by, b.z)) return false;
    return this.host.clear(ox, oy, oz, b.x, by, b.z);
  }

  private balloonSplash(x: number, y: number, z: number, owner: number, normal: Vec3Like): void {
    const def = balloonDef();
    this.splash(x, y, z, def.splash, owner, def.shieldHits, 'splash', -1, true, normal);
  }

  /** A Lucky Glob's small splash (no ground paint of its own: the glob leaves one big splat), sparing `except`. */
  private luckySplash(x: number, y: number, z: number, owner: number, except: number, normal: Vec3Like): void {
    const def = GEAR_DEFS.splatShot;
    this.splash(x, y, z, def.luckySplash ?? 0, owner, def.shieldHits, 'lucky', except, false, normal);
  }

  // -------------------------------------------------------------------------------------------
  // Painted out
  // -------------------------------------------------------------------------------------------

  /** Painted out: everything picked up falls where they were (with what was left in it); back to the Paint Popper. */
  paintedOut(i: number): void {
    const p = this.people[i];
    const b = this.bodies[i];
    if (!p || !b) return;
    const drops = dropAll(p.inv);
    resetTrigger(p.trig);
    p.moveScale = 1;
    p.charge = 0;
    p.swapOffer = -1;
    this.soak[i] = 0;
    drops.forEach((d, k) => {
      // Side by side, so both can be seen (and picked up one at a time).
      const a = k * 2.4 + this.rand() * 0.6;
      dropItem(this.items[d.item], b.x + Math.cos(a) * 0.45, b.y, b.z + Math.sin(a) * 0.45, d.amount, i, RULES);
      this.host.fx('drop', b.x, b.y, b.z, i);
    });
    if (i === this.local) this.hudSerial++;
  }

  // -------------------------------------------------------------------------------------------
  // Test hooks and the HUD
  // -------------------------------------------------------------------------------------------

  /**
   * Test hooks: hands person `i` an item (taking it from wherever it is, even out of someone else's hands), as if
   * they had walked over it and swapped. An item of that kind they already hold is just filled up again.
   */
  give(i: number, gear: PickupGearId): boolean {
    const p = this.people[i];
    if (!p || !this.bodies[i]) return false;
    const mine = p.inv.main?.id === gear ? p.inv.main : null;
    const extra = p.inv.extra?.id === gear ? p.inv.extra : null;
    if (mine || extra) {
      // Already in their hands: just filled up again (no other item is touched).
      if (mine) mine.paint = fullAmount(gear);
      if (extra) extra.count = fullAmount(gear);
      if (mine) select(p.inv, 'main');
      if (i === this.local) this.hudSerial++;
      return true;
    }
    const it = this.items.find((x) => x.gear === gear && x.status !== 'held') ?? this.items.find((x) => x.gear === gear);
    if (!it) return false;
    if (it.status === 'held' && it.holder >= 0) {
      // Taken out of someone else's hands: their slot empties (the item itself moves on).
      const other = this.people[it.holder].inv;
      if (other.main?.item === it.id) other.main = null;
      if (other.extra?.item === it.id) other.extra = null;
      if (other.active === 'main' && !other.main) other.active = 'starter';
      it.status = 'resting';
      it.holder = -1;
    }
    it.amount = fullAmount(gear);
    return this.take(p, it, true);
  }

  /** What the player's gear card shows (a reused object). */
  playerHud(): GearHud {
    const p = this.people[this.local];
    const h = this.hud;
    const inv = p.inv;
    h.active = inv.active;
    h.main = inv.main?.id ?? null;
    h.mainPaint = inv.main?.paint ?? 0;
    h.mainMax = inv.main ? fullAmount(inv.main.id) : 0;
    h.extra = inv.extra?.id ?? null;
    h.extraCount = inv.extra?.count ?? 0;
    h.swap = p.swapOffer >= 0 ? this.items[p.swapOffer].gear : null;
    return h;
  }

  /** Test hooks: everyone's gear, the items, mines, shields and soak, as plain data. */
  inspect() {
    return {
      people: this.people.map((p) => ({
        index: p.index,
        active: p.inv.active,
        main: p.inv.main ? { id: p.inv.main.id, paint: p.inv.main.paint } : null,
        extra: p.inv.extra ? { id: p.inv.extra.id, count: p.inv.extra.count } : null,
        charge: +p.charge.toFixed(2),
        moveScale: p.moveScale,
        shots: p.shots,
        starterShots: p.starterShots,
        walkedTakes: p.walkedTakes,
        luckyNext: this.luckyNext(p.index),
        uses: p.uses,
      })),
      items: this.items.map((it) => ({ id: it.id, gear: it.gear, status: it.status, holder: it.holder, amount: it.amount, at: [+it.x.toFixed(2), +it.y.toFixed(2), +it.z.toFixed(2)], timer: +it.timer.toFixed(2), spot: it.spot })),
      mines: this.mines.filter((m) => m.status !== 'gone').map((m) => ({ id: m.id, owner: m.owner, team: m.team, status: m.status, at: [+m.x.toFixed(2), +m.y.toFixed(2), +m.z.toFixed(2)] })),
      shields: this.shields.filter((s) => !s.gone).map((s) => ({ id: s.id, owner: s.owner, team: s.team, health: +s.health.toFixed(2), left: +((shieldDef().duration ?? 0) - s.t).toFixed(2), at: [+s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)], yaw: +s.yaw.toFixed(2) })),
      soak: Array.from(this.soak, (x) => +x.toFixed(2)),
    };
  }
}

/** Pickup gear is in the extra slot or the main slot: which one this item goes in. */
export const slotOf = (gear: PickupGearId): 'main' | 'extra' => (isMainGear(gear) ? 'main' : 'extra');
