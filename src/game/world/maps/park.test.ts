import { describe, expect, it } from 'vitest';
import { BOUNCE_PADS, NET } from '../../../config/constants';
import { validateMap } from '../mapValidation';
import { navOf } from '../pickupPlacement';
import { nearestNode } from '../../bots/navGrid';
import { flagDropSpot } from '../flagPlacement';
import { surfaceHeightAt } from '../surface';
import { insideRects } from '../tunnels';
import { edgeDistance } from '../grassMath';
import { throughTrapdoor } from '../ballPit';
import { worldAabb } from '../mapGeometry';
import { hasCollider } from '../mapTypes';
import { MAX_LAMPS } from '../lamps';
import { parkMap as map } from './park';

const nav = navOf(map);

describe('Rainbow Park', () => {
  it('is valid', () => expect(validateMap(map)).toEqual([]));

  it('every tree has a trunk with a collider under its crown, and the tree line stands on the meadow', () => {
    const crowns = map.kit!.filter((p) => p.kind.startsWith('crown'));
    expect(crowns.length).toBeGreaterThan(20);
    for (const c of crowns) {
      expect(map.kit!.some((p) => p.kind.startsWith('trunk') && p.position[0] === c.position[0] && p.position[2] === c.position[2])).toBe(true);
      expect(map.solids.some((s) => s.id.includes('-trunk') && hasCollider(s) && Math.hypot(s.position[0] - c.position[0], s.position[2] - c.position[2]) < 0.01)).toBe(true);
    }
    for (const t of map.kit!.filter((p) => p.kind.startsWith('farTree'))) expect(t.position[1]).toBeLessThanOrEqual(0);
  });

  it('is the same for both teams: climbs, pits, holes and moving things mirror across z = 0', () => {
    for (const c of map.climbs!) expect(map.climbs!.some((o) => o.position[0] === c.position[0] && Math.abs(o.position[2] + c.position[2]) < 1e-6 && o.height === c.height), c.id).toBe(true);
    for (const p of map.ballPits!) expect(map.ballPits!.some((o) => o.rect[0] === p.rect[0] && o.rect[1] === -p.rect[3])).toBe(true);
    for (const s of map.swingers!) expect(map.swingers!.some((o) => o.kind === s.kind && o.position[0] === s.position[0] && Math.abs(o.position[2] + s.position[2]) < 1e-6), s.id).toBe(true);
    for (const r of map.underground!.rects) expect(map.underground!.rects.some((o) => o[0] === r[0] && Math.abs(o[1] + r[3]) < 1e-6)).toBe(true);
  });

  it('keeps bots above ground: no nav node in the tunnels, but the pits can be walked in and out of', () => {
    for (let n = 0; n < nav.count; n++) expect(nav.y[n]).toBeGreaterThan(map.underground!.below);
    for (const p of map.ballPits!) {
      const n = nearestNode(nav, p.rect[0] + 2, p.floor, (p.rect[1] + p.rect[3]) / 2, 1);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(nav.y[n]).toBeCloseTo(p.floor, 1);
    }
  });

  it('has a reachable path near anyone in a tunnel (a bot is put back, a dropped flag comes up)', () => {
    for (const [x0, z0, x1, z1] of map.underground!.rects) {
      const spot = flagDropSpot(nav, (x0 + x1) / 2, map.underground!.floor, (z0 + z1) / 2, map);
      expect(spot).not.toBeNull();
      expect(spot![1]).toBeGreaterThan(-1.2);
    }
  });

  it('a flag dropped from a nest lands on the deck below, from a tunnel by a way out, from a pit beside it: never in a pit', () => {
    const inPit = (x: number, z: number) => map.ballPits!.some((p) => x > p.rect[0] - 0.4 && x < p.rect[2] + 0.4 && z > p.rect[1] - 0.4 && z < p.rect[3] + 0.4);
    for (const c of map.climbs!.filter((k) => /net/.test(k.id)))
      for (const [dx, dz] of [[0.8, 0.8], [-0.8, 0.8], [0.8, -0.8], [-0.8, -0.8]]) {
        const [x, z] = [c.position[0] + dx, dz];
        const at = flagDropSpot(nav, x, c.position[1] + c.height, z, map)!;
        expect(Math.hypot(at[0] - x, at[2] - z), c.id).toBeLessThan(2.5);
        expect(at[1]).toBeCloseTo(3, 1);
      }
    const outs = map.climbs!.filter((k) => /stump|house/.test(k.id)).map((k) => k.position);
    for (const [x0, z0, x1, z1] of map.underground!.rects)
      for (let x = x0 + 0.5; x < x1; x += 1)
        for (let z = z0 + 0.5; z < z1; z += 1) {
          const at = flagDropSpot(nav, x, map.underground!.floor, z, map)!;
          expect(inPit(at[0], at[2]), `${x}, ${z} -> ${at}`).toBe(false);
          expect(at[1]).toBeGreaterThan(-0.1);
          expect(Math.min(...outs.map((o) => Math.hypot(o[0] - at[0], o[2] - at[2])))).toBeLessThan(4);
        }
    for (const p of map.ballPits!)
      for (let x = p.rect[0] + 0.5; x < p.rect[2]; x += 1)
        for (let z = p.rect[1] + 0.5; z < p.rect[3]; z += 1) {
          const at = flagDropSpot(nav, x, p.floor, z, map)!;
          expect(inPit(at[0], at[2]), `${x}, ${z} -> ${at}`).toBe(false);
          expect(Math.hypot(at[0] - x, at[2] - z)).toBeLessThan(7);
        }
  });

  it('the garden houses have no open slot over the door', () => {
    for (const s of [1, -1])
      for (let z = -0.7; z <= 0.7; z += 0.1)
        for (let y = 2.1; y < 2.35; y += 0.05)
          expect(map.solids.some((o) => {
            if (/roof/.test(o.id)) return false; // tilted: its box says nothing
            const b = worldAabb(o);
            return b.min[0] < 11.45 && b.max[0] > 11.45 && b.min[1] <= y && b.max[1] >= y && b.min[2] <= s * 20 + z && b.max[2] >= s * 20 + z;
          }), `${y.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
  });

  it('tunnels are closed: solid lawn or a lid over every spot but the shafts, and walls all round', () => {
    const holes = map.climbs!.filter((c) => /stump|house/.test(c.id)).map((c) => c.position);
    for (const [x0, z0, x1, z1] of map.underground!.rects)
      for (let x = x0 + 0.25; x < x1; x += 0.5)
        for (let z = z0 + 0.25; z < z1; z += 0.5) {
          const top = surfaceHeightAt(map, x, z, 1)!;
          const lid = map.ballPits!.some((p) => throughTrapdoor(p, x, p.floor - 1, z));
          const shaft = holes.some((h) => Math.abs(x - h[0] + 0.84) < 1.05 && Math.abs(z - h[2]) < 1.05);
          if (!lid && !shaft) expect(top, `roof over ${x}, ${z}`).toBeGreaterThan(-1.2);
        }
  });

  it('the six ways up come out inside the map, away from every team spawn and flag', () => {
    for (const c of map.climbs!.filter((k) => /stump|house|trapdoor/.test(k.id))) {
      expect(insideRects(map.underground!.rects, c.position[0] - 0.5, c.position[2])).toBe(true);
      for (const sp of map.spawnPoints) expect(Math.hypot(sp.position[0] - c.position[0], sp.position[2] - c.position[2])).toBeGreaterThan(14);
      for (const f of Object.values(map.flags!)) expect(Math.hypot(f[0] - c.position[0], f[2] - c.position[2])).toBeGreaterThan(18);
      // Room to step out for the biggest body (Big Bonk, 0.52 m).
      const [ex, ez] = [c.position[0] + c.into[0] * 1.0, c.position[2]];
      const y = c.position[1] + c.height;
      for (const s of map.solids.filter(hasCollider)) {
        const b = worldAabb(s);
        const hit = b.min[0] < ex + 0.52 && b.max[0] > ex - 0.52 && b.min[2] < ez + 0.52 && b.max[2] > ez - 0.52 && b.min[1] < y + 2 && b.max[1] > y + 0.41;
        expect(hit, `${s.id} in the way of ${c.id}`).toBe(false);
      }
    }
  });

  it('grows no thicker grass along the joins of the lawn slabs', () => {
    const near = edgeDistance(map, 0.5);
    const slabs = map.solids.filter((s) => s.id.startsWith('lawn')).map(worldAabb);
    const open = map.solids.filter((s) => hasCollider(s) && !s.id.startsWith('lawn') && s.id !== 'cave-floor').map(worldAabb);
    let joins = 0;
    for (const b of slabs)
      for (let x = -40; x < 40; x += 1.7) {
        const z = b.max[2];
        if (x < b.min[0] || x > b.max[0] || open.some((o) => o.max[1] > -0.05 && o.min[0] < x + 0.6 && o.max[0] > x - 0.6 && o.min[2] < z + 0.6 && o.max[2] > z - 0.6)) continue;
        joins++;
        expect(near(x, 0, z), `${x}, ${z}`).toBe(Infinity);
      }
    expect(joins).toBeGreaterThan(20);
  });

  it('fits the budgets and the network position range', () => {
    expect(map.solids.length).toBeLessThan(1480);
    expect(map.underground!.lamps!.length).toBeLessThanOrEqual(MAX_LAMPS);
    for (const p of map.bouncePads!) expect(p.launch).toBeLessThanOrEqual(BOUNCE_PADS.maxLaunch);
    expect(map.underground!.floor).toBeGreaterThan(-60); // the pose guard's lowest height (session.ts)
    expect(NET.teleport).toBeGreaterThan(4.2); // falling through a trapdoor is a fall, never a jump the host refuses
  });
});
