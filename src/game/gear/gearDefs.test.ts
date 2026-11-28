import { describe, expect, it } from 'vitest';
import { PAINT } from '../../config/constants';
import {
  ALL_GEAR,
  balloonDef,
  mineDef,
  shieldDef,
  BALANCE_RANGES,
  blasterDef,
  chargedShot,
  dripValue,
  EXTRA_GEAR,
  extraDef,
  extraValue,
  GEAR_DEFS,
  gearBalance,
  hitChance,
  isLuckyShot,
  MAIN_GEAR,
  splatsPerShot,
} from './gearDefs';

const starter = gearBalance(blasterDef('splatShot'));

describe('gear table', () => {
  it('has a starter and at least seven pickup items with unique names, each with an upside and a downside', () => {
    expect(GEAR_DEFS.splatShot.slot).toBe('starter');
    expect(MAIN_GEAR.length + EXTRA_GEAR.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ALL_GEAR.map((id) => GEAR_DEFS[id].name)).size).toBe(ALL_GEAR.length);
    for (const id of ALL_GEAR) {
      const d = GEAR_DEFS[id];
      expect(d.id).toBe(id);
      expect(d.upside.length, id).toBeGreaterThan(5);
      expect(d.downside.length, id).toBeGreaterThan(5);
      expect(d.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const id of MAIN_GEAR) expect(GEAR_DEFS[id].slot).toBe('main');
    for (const id of EXTRA_GEAR) expect(GEAR_DEFS[id].slot).toBe('extra');
  });

  it('uses friendly toy words only', () => {
    const bad = /\b(gun|guns|weapon|weapons|kill|kills|damage|die|dies|dead|bullet|bullets|grenade|grenades|shoot to kill|ammo|blood)\b/i;
    for (const id of ALL_GEAR) {
      const d = GEAR_DEFS[id];
      for (const text of [d.name, d.blurb, d.upside, d.downside]) expect(text, `${id}: ${text}`).not.toMatch(bad);
    }
  });

  it('keeps the starter on the Step 1 numbers, plus a Lucky Glob every 8th ball', () => {
    const s = blasterDef('splatShot');
    expect(s.fireRate).toBe(PAINT.fireRate);
    expect(s.speed).toBe(PAINT.muzzleSpeed);
    expect(s.spread).toBe(PAINT.spread);
    expect(s.luckyEvery).toBe(8);
    expect(s.luckySplash).toBeGreaterThan(0.3);
    expect(s.luckySplash).toBeLessThan(1);
    expect(s.luckySize).toBeGreaterThan(1);
    // It is the yardstick: every score is relative to it.
    expect(starter.score).toBeCloseTo(1, 6);
  });

  it('makes every 8th ball (and only those) a Lucky Glob', () => {
    const s = blasterDef('splatShot');
    const lucky = Array.from({ length: 24 }, (_, k) => isLuckyShot(s, k + 1));
    expect(lucky.filter(Boolean).length).toBe(3);
    expect(lucky[7] && lucky[15] && lucky[23]).toBe(true);
    expect(isLuckyShot(s, 0)).toBe(false);
    for (const id of MAIN_GEAR) expect(isLuckyShot(blasterDef(id), 8), id).toBe(false);
  });

  it('counts the Lucky Glob in the starter\'s splats (its near misses still splash)', () => {
    const s = blasterDef('splatShot');
    const plain = { ...s, luckyEvery: undefined };
    for (const r of BALANCE_RANGES) expect(splatsPerShot(s, r), `${r} m`).toBeGreaterThan(splatsPerShot(plain, r));
  });
});

const ALL_BLASTERS = ['splatShot', ...MAIN_GEAR] as const;
const table = () => Object.fromEntries(ALL_BLASTERS.map((id) => [id, gearBalance(blasterDef(id)).bySpan])) as Record<(typeof ALL_BLASTERS)[number], number[]>;

describe('gear balance', () => {
  it('keeps every blaster within a band around the starter (none dominates)', () => {
    for (const id of MAIN_GEAR) {
      const b = gearBalance(blasterDef(id));
      expect(b.score, id).toBeGreaterThan(0.85);
      expect(b.score, id).toBeLessThan(1.2);
    }
  });

  it('makes every pickup blaster the best of all blasters (starter included) in at least one range', () => {
    const t = table();
    for (const id of MAIN_GEAR) {
      const best = BALANCE_RANGES.filter((_, i) => ALL_BLASTERS.every((o) => o === id || t[o][i] <= t[id][i] + 1e-9));
      expect(best.length, `${id} is best nowhere`).toBeGreaterThan(0);
    }
  });

  it('gives each blaster its own range: Hose 4 m, Bloop Pump across 5-8 m, Buzz Blaster 10 m, Long Drip 20 and 35 m', () => {
    const t = table();
    const bestAt = (r: number) => {
      const i = BALANCE_RANGES.indexOf(r as never);
      return ALL_BLASTERS.reduce((a, b) => (t[b][i] > t[a][i] ? b : a));
    };
    expect(bestAt(4)).toBe('hoseSprayer');
    for (const r of [5, 6, 8]) expect(bestAt(r), `${r} m`).toBe('bloopPump');
    expect(bestAt(10)).toBe('rapidSplatter');
    expect(bestAt(20)).toBe('longDrip');
    expect(bestAt(35)).toBe('longDrip');
  });

  it('never lets a pickup match or beat the starter at every range, nor beat another pickup at every range', () => {
    const t = table();
    for (const id of MAIN_GEAR)
      for (const other of ALL_BLASTERS) {
        if (other === id) continue;
        expect(BALANCE_RANGES.some((_, i) => t[id][i] < t[other][i]), `${id} is at least as good as ${other} everywhere`).toBe(true);
      }
  });

  it('keeps the Long Drip to about twice the starter far away and clearly worse at 10 m and closer', () => {
    const t = table();
    const at = (r: number) => BALANCE_RANGES.indexOf(r as never);
    const far = t.longDrip[at(35)] / t.splatShot[at(35)];
    expect(far).toBeGreaterThan(1.6);
    expect(far).toBeLessThan(2.4);
    for (const r of [4, 6, 10]) expect(t.longDrip[at(r)] / t.splatShot[at(r)], `${r} m`).toBeLessThan(0.8);
  });

  it('never lets a pickup be much faster at painting than the starter anywhere, except far away where the starter is weak', () => {
    for (const id of MAIN_GEAR) {
      const b = gearBalance(blasterDef(id));
      expect(b.peak / starter.peak, id).toBeLessThan(1.9);
    }
  });

  it('makes whatever is stronger than the starter at its best range pay for it with risk or reach', () => {
    for (const id of MAIN_GEAR) {
      const b = gearBalance(blasterDef(id));
      if (b.niche > 1.3) expect(b.risk > 0.3 || b.range < 15, id).toBe(true);
      expect(b.risk, id).toBeGreaterThanOrEqual(0);
      expect(b.risk, id).toBeLessThanOrEqual(0.8);
    }
  });

  it('limits what one pickup can deliver (paint × hits at its best range) to a band around one starter tank, and counts it in the score', () => {
    for (const id of MAIN_GEAR) {
      const b = gearBalance(blasterDef(id));
      expect(b.budget, id).toBeGreaterThan(starter.budget * 0.5);
      expect(b.budget, id).toBeLessThan(starter.budget * 1.5);
    }
    const d = blasterDef('rapidSplatter');
    expect(gearBalance({ ...d, paint: d.paint * 2 }).score).toBeGreaterThan(gearBalance(d).score);
  });

  it('keeps the extra items (balloons, mines, shield) worth a similar swing of splats per pickup', () => {
    for (const id of EXTRA_GEAR) {
      const v = extraValue(extraDef(id));
      expect(v, id).toBeGreaterThan(1);
      expect(v, id).toBeLessThan(2.5);
    }
  });

  it('works the extras\' value out from their own numbers, so a change that makes one too strong fails', () => {
    const b = balloonDef();
    expect(extraValue({ ...b, splash: 10 })).toBeGreaterThan(2.5);
    expect(extraValue({ ...b, throwSpeed: 30 })).toBeGreaterThan(extraValue(b));
    expect(extraValue({ ...b, count: 1 })).toBeLessThan(extraValue(b));
    const m = mineDef();
    expect(extraValue({ ...m, splash: 10 })).toBeGreaterThan(2.5);
    expect(extraValue({ ...m, armTime: 3 })).toBeLessThan(extraValue(m));
    expect(extraValue({ ...m, triggerRadius: 4 })).toBeLessThan(extraValue(m));
    expect(extraValue({ ...m, popDelay: 0.6 })).toBeLessThan(extraValue(m));
    const s = shieldDef();
    expect(extraValue({ ...s, duration: 1 })).toBeLessThan(extraValue(s));
    expect(extraValue({ ...s, health: 30, duration: 20 })).toBeGreaterThan(2.5);
  });
});

describe('each item\'s pros and cons', () => {
  const at = (id: Parameters<typeof blasterDef>[0], r: number) => gearBalance(blasterDef(id)).bySpan[BALANCE_RANGES.indexOf(r as never)];

  it('Bloop Pump: a strong close burst worth two splats, nothing at range, a slow pump and a small tank', () => {
    const d = blasterDef('bloopPump');
    expect(at('bloopPump', 4)).toBeGreaterThan(at('splatShot', 4));
    expect(at('bloopPump', 20)).toBe(0);
    expect(d.fireRate).toBeLessThan(2.5);
    expect(d.paint).toBeLessThan(12);
    expect(gearBalance(d).burst).toBe(2);
  });

  it('Buzz Blaster: fastest fire, but wobbly, needs to spin up, slows you down, drains fast and reaches 20 m', () => {
    const d = blasterDef('rapidSplatter');
    expect(d.fireRate).toBeGreaterThan(blasterDef('splatShot').fireRate * 1.5);
    expect(d.spread).toBeGreaterThan(blasterDef('splatShot').spread * 2.5);
    expect(gearBalance(d).range).toBeLessThanOrEqual(20);
    expect(d.spinUp).toBeGreaterThan(0.3);
    expect(d.moveScale).toBeLessThan(0.75);
    expect(d.paint / d.fireRate).toBeLessThan(8); // seconds of paint
  });

  it('Hose Sprayer: the best splats per second up close, none past 8 m, and the tank lasts a few seconds', () => {
    const d = blasterDef('hoseSprayer');
    const b = gearBalance(d);
    expect(b.peak).toBe(b.bySpan[0]);
    expect(b.peak).toBeGreaterThan(at('splatShot', 4) * 1.3);
    expect(b.range).toBeLessThan(8);
    expect(d.paint / d.fireRate).toBeLessThan(6);
    expect(d.soak).toBeGreaterThan(0);
    expect(d.soak).toBeLessThan(1);
  });

  it('Long Drip: charged shots fly fast and straight; double value only far away; weak up close; slow to charge', () => {
    const d = blasterDef('longDrip');
    const full = chargedShot(d, 1);
    const none = chargedShot(d, 0);
    expect(full.speed).toBeGreaterThan(none.speed * 2);
    expect(full.spread).toBeLessThan(none.spread / 5);
    expect(dripValue(d, 1, 30)).toBe(2);
    expect(dripValue(d, 1, 3)).toBe(1);
    expect(dripValue(d, 0.5, 30)).toBe(1);
    expect(at('longDrip', 35)).toBeGreaterThan(at('splatShot', 35) * 2);
    expect(at('longDrip', 4)).toBeLessThan(at('splatShot', 4) * 0.5);
    expect(d.chargeTime).toBeGreaterThan(0.5);
  });

  it('Water Balloons arc slowly (easy to dodge) and splash an area; mines blink and arm; the shield lasts a few seconds', () => {
    const b = balloonDef();
    expect(b.throwSpeed).toBeLessThan(blasterDef('splatShot').speed / 2);
    expect(b.splash).toBeGreaterThan(1.5);
    const m = mineDef();
    expect(m.armTime).toBeGreaterThan(0.5);
    expect(m.maxActive).toBe(2);
    expect(m.triggerRadius).toBeLessThan(m.splash!);
    const s = shieldDef();
    expect(s.duration).toBeGreaterThan(3);
    expect(s.duration).toBeLessThan(10);
    expect(s.health).toBeGreaterThan(5);
  });

  it('hit chance falls with range and spread and is zero past the reach', () => {
    expect(hitChance(0.01, 45, 3, 5)).toBeGreaterThan(hitChance(0.01, 45, 3, 20));
    expect(hitChance(0.01, 45, 3, 10)).toBeGreaterThan(hitChance(0.08, 45, 3, 10));
    expect(hitChance(0.01, 10, 0.5, 6)).toBe(0);
    expect(splatsPerShot(blasterDef('bloopPump'), 30)).toBe(0);
  });
});
