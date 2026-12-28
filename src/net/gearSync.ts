import { blasterDef, GEAR_DEFS, SHOT_GEAR, SHOT_KIND, type GearId, type MainGearId, type ExtraGearId, type ShotKind } from '../game/gear/gearDefs';
import type { Inventory } from '../game/gear/inventory';
import type { Mine } from '../game/gear/mines';
import type { WorldItem } from '../game/gear/pickups';
import type { Shield } from '../game/gear/shields';
import type { Side } from '../game/match/teams';
import { r2, type GearWorldMsg, type InvMsg } from './protocol';

/**
 * Step 3b (pure): the arena's gear between host and guests. The host decides pickups, drops, mines and shields
 * (`GearRuntime` steps only there) and sends what is where (`worldMessage`); a guest's own `GearRuntime` is a mirror
 * (`applyWorld`, plus `stepMirror` so blinks and openings keep moving between messages) used for drawing, the HUD
 * and firing its own blaster. A guest's own inventory comes the same way (`invMessage` / `applyInv`).
 */

const STATUS = ['resting', 'held', 'dropped', 'waiting'] as const;
const MINE_STATUS = ['arming', 'armed', 'triggered'] as const;
/** A side on the wire: 0 pink, 1 teal, and in Free-for-All place k's own side ('pk') as k + 2. */
export const sideCode = (t: Side) => (t === 'teal' ? 1 : t === 'pink' ? 0 : /^p\d+$/.test(t) ? Number(t.slice(1)) + 2 : 0);
export const sideFromCode = (n: number): Side => (n === 1 ? 'teal' : n >= 2 && Number.isInteger(n) ? `p${n - 2}` : 'pink');

export interface GearWorldLike {
  items: WorldItem[];
  mines: Mine[];
  shields: Shield[];
  worldSerial: number;
}

export function worldMessage(g: GearWorldLike): GearWorldMsg {
  return {
    items: g.items.map((it) => [Math.max(0, STATUS.indexOf(it.status as (typeof STATUS)[number])), r2(it.x), r2(it.y), r2(it.z), it.amount, r2(it.timer), it.serial, it.holder]),
    mines: g.mines.filter((m) => m.status !== 'gone').map((m) => [m.id, m.owner, sideCode(m.team), r2(m.x), r2(m.y), r2(m.z), Math.max(0, MINE_STATUS.indexOf(m.status as (typeof MINE_STATUS)[number])), r2(m.t)]),
    shields: g.shields.filter((s) => !s.gone).map((s) => [s.id, s.owner, sideCode(s.team), r2(s.x), r2(s.y), r2(s.z), r2(s.yaw), r2(s.health), r2(s.t), r2(s.hitT)]),
  };
}

/** Puts the host's world into a guest's mirror; returns whether the set of mines or shields changed. */
export function applyWorld(g: GearWorldLike, w: GearWorldMsg): boolean {
  w.items.forEach(([status, x, y, z, amount, timer, serial, holder], k) => {
    const it = g.items[k];
    if (!it) return;
    it.status = STATUS[status] ?? 'resting';
    it.x = x;
    it.y = y;
    it.z = z;
    it.amount = amount;
    it.timer = timer;
    it.serial = serial;
    it.holder = holder;
  });
  const before = idsOf(g);
  // Mines and shields: keep the objects of ones still there (their timers keep running here), add new ones.
  const mines = new Map(g.mines.map((m) => [m.id, m]));
  g.mines.length = 0;
  for (const [id, owner, team, x, y, z, status, t] of w.mines) {
    const m = mines.get(id) ?? { id, owner, team: sideFromCode(team), x, y, z, status: 'arming' as Mine['status'], t, age: 0 };
    m.owner = owner;
    m.team = sideFromCode(team);
    m.x = x;
    m.y = y;
    m.z = z;
    m.status = MINE_STATUS[status] ?? 'arming';
    m.t = t;
    g.mines.push(m);
  }
  const shields = new Map(g.shields.map((s) => [s.id, s]));
  g.shields.length = 0;
  for (const [id, owner, team, x, y, z, yaw, health, t, hitT] of w.shields) {
    const s = shields.get(id) ?? { id, owner, team: sideFromCode(team), x, y, z, yaw, health, t, gone: false, hitT };
    Object.assign(s, { owner, team: sideFromCode(team), x, y, z, yaw, health, t, hitT, gone: false });
    g.shields.push(s);
  }
  const changed = before !== idsOf(g);
  if (changed) g.worldSerial++;
  return changed;
}

const idsOf = (g: GearWorldLike) => `${g.mines.map((m) => m.id).join(',')}|${g.shields.map((s) => s.id).join(',')}`;

/** Between messages, a guest's mirror keeps its timers going (drawing only: the host's next message corrects it). */
export function stepMirror(g: GearWorldLike, dt: number): void {
  for (const it of g.items) if (it.status === 'dropped' || it.status === 'waiting') it.timer = Math.max(0, it.timer - dt);
  for (const m of g.mines) m.t += dt;
  for (const s of g.shields) {
    s.t += dt;
    s.hitT += dt;
  }
}

export function invMessage(inv: Inventory, swapOffer: number): InvMsg {
  return {
    active: inv.active,
    main: inv.main ? { id: inv.main.id, paint: inv.main.paint, item: inv.main.item } : null,
    extra: inv.extra ? { id: inv.extra.id, count: inv.extra.count, item: inv.extra.item } : null,
    swap: swapOffer,
  };
}

/** One step of a small number hash (FNV-1a style, on whole numbers): signatures without making strings each step. */
const mix = (h: number, v: number) => Math.imul(h ^ (v | 0), 16777619) >>> 0;
const gearIndex = (id: GearId | undefined) => (id ? Object.keys(GEAR_DEFS).indexOf(id) + 1 : 0);

/** A signature (a number) of what someone carries: the host sends an update when it changes. */
export function invSignature(inv: Inventory, swapOffer: number): number {
  let h = 2166136261;
  h = mix(h, inv.active === 'main' ? 1 : 2);
  h = mix(h, gearIndex(inv.main?.id));
  h = mix(h, Math.round((inv.main?.paint ?? 0) * 1000));
  h = mix(h, gearIndex(inv.extra?.id));
  h = mix(h, inv.extra?.count ?? 0);
  return mix(h, swapOffer + 1);
}

/** A signature (a number) of the gear world's moments: mines or shields coming and going, items changing hands. */
export function worldSignature(g: GearWorldLike): number {
  let h = mix(2166136261, g.worldSerial);
  for (const it of g.items) {
    h = mix(h, STATUS.indexOf(it.status as (typeof STATUS)[number]) + 1);
    h = mix(h, it.serial);
    h = mix(h, it.holder + 1);
  }
  return h;
}

/**
 * The host's word on a guest's own inventory. The guest keeps the blaster it has in hand (it may have just switched,
 * and the host hears about that a moment later) unless the main blaster changed or went.
 */
export function applyInv(inv: Inventory, m: InvMsg): void {
  const before = inv.main?.id ?? null;
  inv.main = m.main ? { id: m.main.id as MainGearId, paint: m.main.paint, item: m.main.item } : null;
  inv.extra = m.extra ? { id: m.extra.id as ExtraGearId, count: m.extra.count, item: m.extra.item } : null;
  if (!inv.main) inv.active = 'starter';
  else if ((m.main?.id ?? null) !== before) inv.active = m.active;
}

/** The toast a guest's pickup shows, from what it carried before and after. */
export function pickupToast(before: Inventory, after: InvMsg): string | null {
  const name = (id: GearId) => GEAR_DEFS[id].name;
  if (after.main && after.main.id !== before.main?.id) return `Got the ${name(after.main.id)}!`;
  if (after.extra && after.extra.id !== before.extra?.id) return `Got the ${name(after.extra.id)}!`;
  if (after.main && before.main && after.main.id === before.main.id && after.main.paint > before.main.paint + 0.5) return `Topped up the ${name(after.main.id)}!`;
  if (after.extra && before.extra && after.extra.id === before.extra.id && after.extra.count > before.extra.count) return `Topped up the ${name(after.extra.id)}!`;
  return null;
}

/**
 * The splat a guest leaves where its own copy of some paint landed (only for show; the host decides what counts):
 * the same sizes `GearRuntime.hitSurface` gives, without its splashes.
 */
export function cosmeticSplatSize(kind: ShotKind, power: number, tag: number): number {
  if (kind === SHOT_KIND.balloon) return 0;
  const def = blasterDef(SHOT_GEAR[kind] as 'splatShot' | MainGearId);
  if (kind === SHOT_KIND.ball) return 1;
  if (kind === SHOT_KIND.lucky) return def.luckySize ?? 1;
  if (kind === SHOT_KIND.drip) return def.splatSize * (0.6 + 0.4 * power);
  if (kind === SHOT_KIND.droplet && def.splatEvery > 1 && tag % def.splatEvery !== 0) return 0;
  return def.splatSize;
}
