import { boundary, boxAt, coneAt, cylinderAt, groundSlab, prefixIds, ramp } from '../mapBuilders';
import { moverCycle } from '../movers';
import type { EffectDef, GameMap, MaterialDef, MoverDef, PickupSpot, PointLightDef, Rect, Solid, SpawnPoint, TargetDef, Vec3 } from '../mapTypes';

/**
 * Starlight Mall: a run-down three-floor indoor mall after dark, mirrored left / right between the teams. The pink
 * department store fills the west end (x < -30), the teal one the east end; each team spawns on its store's ground
 * floor, keeps its flag on floor 2 inside it, and has a private switchback ramp linking all three floors in the
 * store's north corner.
 *
 * Between the stores, along both long sides of each floor, shops with storefronts (a wide door and two waist-high
 * window gaps to paint through) and interiors full of close-range cover. In the middle, one tall rounded atrium
 * (36 x 14 m) runs through all three floors under a glass skylight, ringed by waist-high glass railings on floors 2
 * and 3, so you can paint people on the floors below. Floor 2 has one wide bridge across it in the middle, floor 3 two
 * narrow ones. Crossing escalators at each end of the atrium link floors 1-2 and 2-3. Two glass elevators (map.movers),
 * one per team side in the atrium gap between the floor-2 bridge and the floor-3 bridges, ride glass shafts between
 * all three floors on a fixed timetable half a cycle apart; bots never use them.
 *
 * Floor 1: carousel and fountains in the atrium, kiosks in the walkways, a staff-only back hallway behind the south
 * shops from one store to the other with a door in the middle. Floor 2: toy store with a giant teddy, sports, music,
 * clothes with fitting rooms, gadgets, bakery. Floor 3: arcade, cinema lobby with a popcorn machine, ball pit and a
 * food court along the whole south side.
 *
 * The building is 80 x 44 m inside an 84 m square map; the space outside its walls is just ground nobody can reach.
 */
const SIZE = 84;

/**
 * Shop names: placeholders (the family may rename them; one edit here). Nothing in the game draws text, so a name
 * shapes its shop's sign instead: one "letter" block per letter, some burnt out, (4 to 9) with heights taken from the letters,
 * and it names the shop's solids (ids). Each row runs west (pink) to east (teal); `theme` picks the interior.
 */
const SHOPS = {
  f1North: [
    { name: 'Pet Shop', theme: 'pets', neon: 'neonBlue' },
    { name: 'Ice Cream', theme: 'icecream', neon: 'neonPink' },
    { name: 'Shoes', theme: 'shoes', neon: 'neonOrange' },
  ],
  f1South: [
    { name: 'Candy Shop', theme: 'candy', neon: 'neonPink' },
    { name: 'Books', theme: 'books', neon: 'neonGreen' },
    { name: 'Pretzels', theme: 'pretzels', neon: 'neonYellow' },
  ],
  f2North: [
    { name: 'Toy Store', theme: 'toys', neon: 'neonYellow' },
    { name: 'Sports', theme: 'sports', neon: 'neonGreen' },
    { name: 'Music', theme: 'music', neon: 'neonPurple' },
  ],
  f2South: [
    { name: 'Clothes', theme: 'clothes', neon: 'neonPink' },
    { name: 'Gadgets', theme: 'gadgets', neon: 'neonBlue' },
    { name: 'Bakery', theme: 'bakery', neon: 'neonOrange' },
  ],
  f3North: [
    { name: 'Arcade', theme: 'arcade', neon: 'neonPurple' },
    { name: 'Cinema', theme: 'cinema', neon: 'neonYellow' },
    { name: 'Ball Pit', theme: 'ballpit', neon: 'neonBlue' },
  ],
  /** Floor 3's south side is one open food court with stalls along the back. */
  f3South: [
    { name: 'Noodles', theme: 'stall', neon: 'neonOrange' },
    { name: 'Pizza', theme: 'stall', neon: 'neonPink' },
    { name: 'Tacos', theme: 'stall', neon: 'neonGreen' },
  ],
} as const;
type Theme = (typeof SHOPS)[keyof typeof SHOPS][number]['theme'];
/** Shops whose ceiling light is out (their signs and screens still glow). */
const DARK_SHOPS: ReadonlySet<Theme> = new Set<Theme>(['toys', 'cinema', 'pretzels', 'arcade']);
type Neon = (typeof SHOPS)[keyof typeof SHOPS][number]['neon'];

// ---------------------------------------------------------------------------------------------
// Layout numbers (metres)
// ---------------------------------------------------------------------------------------------

const FLOORS = [0, 5, 10] as const;
const SLAB_T = 0.4;
const ROOF_Y = 15;
/** Building: outer walls' inner faces. */
const BX = 39.6;
const BZ = 21.6;
/** The wall between each department store and the mall (centre line). */
const STORE_X = 30;
/** Shop fronts (centre line of the front walls) and the dividers between the three shops of a row. */
const FRONT_Z = 12;
const DIVIDER_X = 10;
/** Floor 1: the south shops' back wall and the staff hallway behind it. */
const HALL_WALL_Z = 19.4;
/** Atrium: a 22 x 14 m rectangle with half circles of radius 7 on each end. */
const ATRIUM_HALF_X = 11;
const ATRIUM_R = 7;
/** Escalators: lanes 2.4 m wide (2 m to walk), 7.7 m runs for the 5 m rise (33°). */
const ESC_LOW_X = -28.6;
const ESC_HIGH_X = -20.9;
const ESC_RUN = ESC_HIGH_X - ESC_LOW_X;
const ESC_A_Z = -3; // floor 1 -> 2
const ESC_B_Z = 3; // floor 2 -> 3
const ESC_HALF = 1.2;
/** Department store ramps (north corner): floor 1 -> 2 along the outer wall, then back up 2 -> 3 beside it. */
const STORE_RAMP_LOW_Z = -12;
const STORE_RAMP_HIGH_Z = -19.7;
const STORE_R1_X = -38.5;
const STORE_R2_X = -36.1;
/** Bridges across the atrium: floor 2's wide one, floor 3's two narrow ones (x ranges). */
const F2_BRIDGE: [number, number] = [-4, 4];
const F3_BRIDGES: [number, number][] = [
  [-9.5, -6.5],
  [6.5, 9.5],
];
/**
 * The elevators: one each side of floor 2's bridge, in the gap between it and floor 3's bridges, against the atrium's
 * north edge (pink half; the teal one mirrors it). Cabin footprint (half sizes) and its glass shaft: the cabin fills the
 * shaft between its side walls; the door faces north onto the walkway on every floor (the other three sides are glass).
 */
const LIFT = { x: -5.25, z: -5.725, hx: 1.05, hz: 1.125 };
const SHAFT = { x0: LIFT.x - LIFT.hx - 0.1, x1: LIFT.x + LIFT.hx + 0.1, z0: -7, z1: LIFT.z + LIFT.hz + 0.1, top: 13, doorHalf: 0.85 };

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Mirror solids across x = 0 (pink half to teal half). */
function mirrorX(prefix: string, solids: Solid[]): Solid[] {
  return solids.map((s) => ({
    ...s,
    id: `${prefix}-${s.id}`,
    position: [-s.position[0], s.position[1], s.position[2]] as Vec3,
    ...(s.rotation ? { rotation: [s.rotation[0], -s.rotation[1], -s.rotation[2]] as Vec3 } : {}),
  }));
}
const bothSides = (solids: Solid[]): Solid[] => [...prefixIds('p', solids), ...mirrorX('t', solids)];

/** A box from corner ranges: x0..x1 by z0..z1, from y0 to y1. */
function span(id: string, role: Solid['role'], material: string, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, extra: Partial<Solid> = {}): Solid {
  return { id, role, shape: 'box', material, position: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0], ...extra } as Solid;
}

/**
 * A floor slab over [x0, x1] x [z0, z1] with rectangular holes, as few boxes as a sweep along x gives: the x range is
 * cut at every hole edge, each strip keeps what no hole covers, and neighbouring strips that keep the same z ranges
 * are merged.
 */
function slab(id: string, material: string, x0: number, x1: number, z0: number, z1: number, top: number, holes: Rect[]): Solid[] {
  const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[2]])].filter((x) => x >= x0 && x <= x1))].sort((a, b) => a - b);
  const strips: { a: number; b: number; zs: [number, number][] }[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i];
    const b = xs[i + 1];
    if (b - a < 1e-6) continue;
    const mid = (a + b) / 2;
    const cuts = holes
      .filter((h) => h[0] < mid && h[2] > mid)
      .map((h) => [Math.max(z0, h[1]), Math.min(z1, h[3])] as [number, number])
      .sort((p, q) => p[0] - q[0]);
    const zs: [number, number][] = [];
    let cursor = z0;
    for (const [c0, c1] of cuts) {
      if (c0 > cursor + 1e-6) zs.push([cursor, c0]);
      cursor = Math.max(cursor, c1);
    }
    if (z1 > cursor + 1e-6) zs.push([cursor, z1]);
    const last = strips[strips.length - 1];
    if (last && Math.abs(last.b - a) < 1e-6 && JSON.stringify(last.zs) === JSON.stringify(zs)) last.b = b;
    else strips.push({ a, b, zs });
  }
  return strips.flatMap((s, i) => s.zs.map(([za, zb], k) => span(`${id}-${i}-${k}`, 'ground', material, s.a, s.b, za, zb, top - SLAB_T, top)));
}

/** The atrium's outline as holes: the middle rectangle (cut where bridges cross) and 0.5 m strips for the round ends. */
function atriumHoles(middle: Rect[]): Rect[] {
  const out: Rect[] = [...middle];
  for (let i = 0; i < 14; i++) {
    const inner = ATRIUM_HALF_X + i * 0.5;
    const outer = inner + 0.5;
    // The narrower width of the strip, so the slab reaches the curve everywhere (the railing stands on it).
    const hw = Math.sqrt(Math.max(0, ATRIUM_R ** 2 - (outer - ATRIUM_HALF_X) ** 2));
    if (hw < 0.05) continue;
    out.push([inner, -hw, outer, hw], [-outer, -hw, -inner, hw]);
  }
  return out;
}

/** A waist-high glass railing (glass panel with a chrome handrail) along a straight line on a floor. */
function railing(id: string, a: [number, number], b: [number, number], y: number, height = 1.1): Solid[] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return [];
  const yaw = Math.atan2(-dz, dx);
  const cx = (a[0] + b[0]) / 2;
  const cz = (a[1] + b[1]) / 2;
  const rot: Vec3 = [0, yaw, 0];
  return [
    { id, role: 'cover', shape: 'box', material: 'glass', position: [cx, y + height / 2, cz], size: [len, height, 0.08], rotation: rot, castShadow: false },
    { id: `${id}-hand`, role: 'decor', shape: 'box', material: 'chrome', position: [cx, y + height + 0.03, cz], size: [len + 0.04, 0.06, 0.12], rotation: rot },
  ];
}

/** Railings round the atrium on one floor, leaving `gaps` (x ranges) open on the north and south straight edges. */
function atriumRailings(id: string, y: number, north: [number, number][], south: [number, number][]): Solid[] {
  const out: Solid[] = [];
  const r = ATRIUM_R + 0.04;
  const straight = (side: 'n' | 's', gaps: [number, number][]) => {
    const z = side === 'n' ? -r : r;
    const cuts = [...gaps].sort((a, b) => a[0] - b[0]);
    let cursor = -ATRIUM_HALF_X;
    cuts.forEach(([g0, g1], i) => {
      out.push(...railing(`${id}-${side}${i}`, [cursor, z], [g0, z], y));
      cursor = g1;
    });
    out.push(...railing(`${id}-${side}end`, [cursor, z], [ATRIUM_HALF_X, z], y));
  };
  straight('n', north);
  straight('s', south);
  const N = 6;
  for (const end of [-1, 1]) {
    for (let k = 0; k < N; k++) {
      const t0 = -Math.PI / 2 + (Math.PI * k) / N;
      const t1 = -Math.PI / 2 + (Math.PI * (k + 1)) / N;
      const p = (t: number): [number, number] => [end * (ATRIUM_HALF_X + r * Math.cos(t)), r * Math.sin(t)];
      // (glass only on the curves: a handrail per short segment costs a solid each for little to see)
      out.push(...railing(`${id}-arc${end > 0 ? 'e' : 'w'}${k}`, p(t0), p(t1), y).filter((r) => !r.id.endsWith('-hand')));
    }
  }
  // Glowing fascia under the slab edge along the straight sides.
  for (const z of [-ATRIUM_R, ATRIUM_R]) out.push(boxAt(`${id}-fascia${z > 0 ? 's' : 'n'}`, 'decor', 'neonPurple', 0, z, [ATRIUM_HALF_X * 2, 0.08, 0.06], y - 0.3));
  return out;
}

interface Gap {
  at: number;
  width: number;
  kind: 'door' | 'window';
  /** Door height (default 3). */
  height?: number;
}

/** A wall along x at z (or along z at x), from a0 to a1, standing on `base` up to `top`, with door and window gaps. */
function wall(id: string, axis: 'x' | 'z', fixed: number, a0: number, a1: number, base: number, top: number, gaps: Gap[], material = 'wall', thick = 0.3): Solid[] {
  const out: Solid[] = [];
  const piece = (pid: string, p0: number, p1: number, y0: number, y1: number) => {
    if (p1 - p0 < 0.01 || y1 - y0 < 0.01) return;
    out.push(
      axis === 'x'
        ? span(`${id}-${pid}`, 'structure', material, p0, p1, fixed - thick / 2, fixed + thick / 2, y0, y1)
        : span(`${id}-${pid}`, 'structure', material, fixed - thick / 2, fixed + thick / 2, p0, p1, y0, y1),
    );
  };
  let cursor = a0;
  [...gaps]
    .sort((a, b) => a.at - b.at)
    .forEach((g, i) => {
      const g0 = g.at - g.width / 2;
      const g1 = g.at + g.width / 2;
      piece(`s${i}`, cursor, g0, base, top);
      if (g.kind === 'door') piece(`l${i}`, g0, g1, base + (g.height ?? 3), top);
      else {
        piece(`sill${i}`, g0, g1, base, base + 1.0);
        piece(`l${i}`, g0, g1, base + 2.8, top);
      }
      cursor = g1;
    });
  piece('end', cursor, a1, base, top);
  return out;
}

/**
 * A ramp-shaped piece along a ramp's line: `above` m over its walking surface down to `below` m under it (balustrades,
 * side skirts, handrails), as a tilted box like mapBuilders.ramp.
 */
function alongRamp(id: string, role: Solid['role'], material: string, x: number, z: number, width: number, run: number, rise: number, dir: '+x' | '-x' | '+z' | '-z', base: number, above: number, below: number): Solid {
  return { ...ramp(id, material, x, z, width, run, rise, dir, base + above, above + below), role };
}

/**
 * Solid fill under a ramp, in short boxes that follow its underside (so no crawl space is left under it): `n` pieces
 * along the run, each as tall as the underside at its low end allows.
 */
function underRamp(id: string, x: number, z: number, width: number, run: number, rise: number, dir: '+x' | '-x' | '+z' | '-z', base: number, n = 8): Solid[] {
  const out: Solid[] = [];
  const sign = dir[0] === '+' ? 1 : -1;
  const alongX = dir[1] === 'x';
  const under = 0.4 / Math.cos(Math.atan2(rise, run)) + 0.05;
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const h = rise * t0 - under;
    if (h < 0.3) continue;
    const a = sign * run * t0;
    const b = sign * run * t1;
    const c = (a + b) / 2;
    const len = Math.abs(b - a) - 0.02;
    out.push(boxAt(`${id}${i}`, 'prop', 'escSide', alongX ? x + c : x, alongX ? z : z + c, alongX ? [len, h, width] : [width, h, len], base));
  }
  return out;
}

/** Thin dark slats across a ramp so it reads as escalator steps (no collider). */
function slats(id: string, x: number, z: number, width: number, run: number, rise: number, dir: '+x' | '-x' | '+z' | '-z', base: number): Solid[] {
  const sign = dir[0] === '+' ? 1 : -1;
  const alongX = dir[1] === 'x';
  const angle = Math.atan2(rise, run);
  const rot: Vec3 = alongX ? [0, 0, sign * angle] : [-sign * angle, 0, 0];
  const out: Solid[] = [];
  const n = Math.floor(Math.hypot(run, rise) / 0.8);
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const px = alongX ? x + sign * run * k : x;
    const pz = alongX ? z : z + sign * run * k;
    out.push({ id: `${id}${i}`, role: 'decor', shape: 'box', material: 'escSlat', position: [px, base + rise * k + 0.012, pz], size: alongX ? [0.07, 0.02, width - 0.1] : [width - 0.1, 0.02, 0.07], rotation: rot });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Pickups and spawns (mall.test.ts checks every pickup spot has room round it: nothing is removed to make room)
// ---------------------------------------------------------------------------------------------

/** Pink half (x < 0); the teal half mirrors it. Six per side across three lanes and three floors. */
const PICKUP_HALF: PickupSpot[] = [
  { position: [-14, 0, -17] }, // floor 1, pet shop
  { position: [-24, 0, 16], gear: 'waterBalloons' }, // floor 1, candy shop
  { position: [-15, 5, -9.5] }, // floor 2, north walkway by the escalators
  { position: [-14, 5, 17] }, // floor 2, clothes
  { position: [-8, 10, -14.5] }, // floor 3, cinema lobby (mirrored: the same lobby's other side)
  { position: [-8, 10, 9.5] }, // floor 3, south walkway by the bridge
];
const pickups: PickupSpot[] = PICKUP_HALF.flatMap((p) => [p, { ...p, position: [-p.position[0], p.position[1], p.position[2]] as Vec3 }]);

const SPAWN_HALF: [number, number][] = [
  [-34, -6],
  [-34, -2],
  [-34, 2],
  [-34, 6],
  [-37, 0],
];

// ---------------------------------------------------------------------------------------------
// Shell: floors, walls, roof and skylight
// ---------------------------------------------------------------------------------------------

/** Holes in the upper slabs: escalators and the store ramps (pink half; mirrored). */
const escHoleF2: Rect = [ESC_LOW_X - 0.1, ESC_A_Z - ESC_HALF, ESC_HIGH_X, ESC_A_Z + ESC_HALF];
const escHoleF3: Rect = [ESC_LOW_X - 0.1, ESC_B_Z - ESC_HALF, ESC_HIGH_X, ESC_B_Z + ESC_HALF];
const rampHoleF2: Rect = [-BX, STORE_RAMP_HIGH_Z, -37.4, STORE_RAMP_LOW_Z];
const rampHoleF3: Rect = [-37.2, STORE_RAMP_HIGH_Z, -35.0, STORE_RAMP_LOW_Z];
const mirrorRect = (r: Rect): Rect => [-r[2], r[1], -r[0], r[3]];
const withMirror = (rs: Rect[]) => rs.flatMap((r) => [r, mirrorRect(r)]);

function shell(): Solid[] {
  const out: Solid[] = [];
  // Floor 2: the atrium cut round the wide bridge and the elevator shaft.
  const f2Holes = [
    ...atriumHoles([
      [-ATRIUM_HALF_X, -ATRIUM_R, F2_BRIDGE[0], ATRIUM_R],
      [F2_BRIDGE[1], -ATRIUM_R, ATRIUM_HALF_X, ATRIUM_R],
    ]),
    ...withMirror([escHoleF2, rampHoleF2]),
  ];
  const f3Holes = [
    ...atriumHoles([
      [-ATRIUM_HALF_X, -ATRIUM_R, F3_BRIDGES[0][0], ATRIUM_R],
      [F3_BRIDGES[0][1], -ATRIUM_R, F3_BRIDGES[1][0], ATRIUM_R],
      [F3_BRIDGES[1][1], -ATRIUM_R, ATRIUM_HALF_X, ATRIUM_R],
    ]),
    ...withMirror([escHoleF3, rampHoleF3]),
  ];
  out.push(...slab('f2', 'floorTile', -BX, BX, -BZ, BZ, FLOORS[1], f2Holes));
  out.push(...slab('f3', 'floorTile', -BX, BX, -BZ, BZ, FLOORS[2], f3Holes));
  // Roof (no walkable top: nobody gets up there, and it keeps the nav grid's floors-per-cell low) round the skylight.
  const sky: Rect = [-18.4, -7.4, 18.4, 7.4];
  out.push(
    span('roof-n', 'prop', 'ceiling', -40, 40, -22, sky[1], ROOF_Y, ROOF_Y + 0.4),
    span('roof-s', 'prop', 'ceiling', -40, 40, sky[3], 22, ROOF_Y, ROOF_Y + 0.4),
    span('roof-w', 'prop', 'ceiling', -40, sky[0], sky[1], sky[3], ROOF_Y, ROOF_Y + 0.4),
    span('roof-e', 'prop', 'ceiling', sky[2], 40, sky[1], sky[3], ROOF_Y, ROOF_Y + 0.4),
    // The skylight: glass that stops jumpers, lets the moonlight in and casts no shadow; frames every 4.6 m.
    span('skylight', 'prop', 'skyGlass', sky[0], sky[2], sky[1], sky[3], ROOF_Y + 0.25, ROOF_Y + 0.35, { castShadow: false }),
  );
  for (let i = 0; i <= 8; i++) {
    const x = sky[0] + (i * (sky[2] - sky[0])) / 8;
    out.push(span(`sky-rib${i}`, 'decor', 'chrome', x - 0.06, x + 0.06, sky[1], sky[3], ROOF_Y + 0.05, ROOF_Y + 0.25, { castShadow: true }));
  }
  out.push(span('sky-spine', 'decor', 'chrome', sky[0], sky[2], -0.08, 0.08, ROOF_Y, ROOF_Y + 0.25, { castShadow: true }));
  // Outer walls, full height.
  out.push(
    span('outer-n', 'structure', 'outerWall', -40, 40, -22, -BZ, 0, ROOF_Y),
    span('outer-s', 'structure', 'outerWall', -40, 40, BZ, 22, 0, ROOF_Y),
    span('outer-w', 'structure', 'outerWall', -40, -BX, -BZ, BZ, 0, ROOF_Y),
    span('outer-e', 'structure', 'outerWall', BX, 40, -BZ, BZ, 0, ROOF_Y),
  );
  // Stained concrete ground floor: one big decor overlay over the slab (the slab itself is the plain ground under the map).
  // (cut round the elevator shafts, so it never hides the cabin floor standing at floor 1)
  const shaftHoles: Rect[] = withMirror([[SHAFT.x0, SHAFT.z0, SHAFT.x1, SHAFT.z1]]);
  out.push(...slab('f1-floor', 'floorTile', -BX, BX, -BZ, BZ, 0.005, shaftHoles).map((t) => ({ ...t, role: 'decor' as const, castShadow: false, position: [t.position[0], -0.0075, t.position[2]] as Vec3, size: [(t as { size: Vec3 }).size[0], 0.025, (t as { size: Vec3 }).size[2]] as Vec3 })));
  return out;
}

/** Atrium railings, bridges and their railings, floor by floor. */
function atrium(): Solid[] {
  const out: Solid[] = [];
  // The elevator doors open onto the north walkway: no railing across them.
  const shafts: [number, number][] = [
    [SHAFT.x0, SHAFT.x1],
    [-SHAFT.x1, -SHAFT.x0],
  ];
  out.push(...atriumRailings('rail2', FLOORS[1], [F2_BRIDGE, ...shafts], [F2_BRIDGE]));
  out.push(...atriumRailings('rail3', FLOORS[2], [...F3_BRIDGES, ...shafts], F3_BRIDGES));
  // Bridge railings along both sides.
  for (const x of F2_BRIDGE) out.push(...railing(`br2-${x > 0 ? 'e' : 'w'}`, [x - Math.sign(x) * 0.04, -ATRIUM_R], [x - Math.sign(x) * 0.04, ATRIUM_R], FLOORS[1]));
  for (const [a, b] of F3_BRIDGES)
    for (const x of [a, b]) out.push(...railing(`br3-${x.toFixed(1)}`, [x + (x === a ? 0.04 : -0.04), -ATRIUM_R], [x + (x === a ? 0.04 : -0.04), ATRIUM_R], FLOORS[2]));
  // Glowing strips along the bridges' edges, under the deck.
  for (const x of F2_BRIDGE) out.push(span(`br2-glow${x}`, 'decor', 'neonBlue', x - 0.04, x + 0.04, -ATRIUM_R, ATRIUM_R, FLOORS[1] - 0.35, FLOORS[1] - 0.27));
  for (const [a, b] of F3_BRIDGES) for (const x of [a, b]) out.push(span(`br3-glow${x}`, 'decor', 'neonPink', x - 0.04, x + 0.04, -ATRIUM_R, ATRIUM_R, FLOORS[2] - 0.35, FLOORS[2] - 0.27));
  return out;
}

/**
 * One elevator's fixed glass shaft (pink half; mirrored): glass on the west, east and south, door jambs and glass over
 * the door on the north at every floor, a crown of light on top.
 */
function shaft(): Solid[] {
  const out: Solid[] = [];
  const { x0, x1, z0, z1, top, doorHalf } = SHAFT;
  const cx = LIFT.x;
  out.push(span('shaft-w', 'cover', 'glass', x0, x0 + 0.1, z0, z1, 0, top, { castShadow: false }));
  out.push(span('shaft-e', 'cover', 'glass', x1 - 0.1, x1, z0, z1, 0, top, { castShadow: false }));
  out.push(span('shaft-s', 'cover', 'glass', x0 + 0.1, x1 - 0.1, z1 - 0.1, z1, 0, top, { castShadow: false }));
  const za = z0 - 0.1;
  const zb = z0 + 0.1;
  out.push(span('shaft-jamb-w', 'prop', 'chrome', x0, cx - doorHalf, za, zb, 0, top));
  out.push(span('shaft-jamb-e', 'prop', 'chrome', cx + doorHalf, x1, za, zb, 0, top));
  for (const f of FLOORS) {
    const y1 = f === FLOORS[2] ? top : f + 5;
    out.push(span(`shaft-over${f}`, 'cover', 'glass', cx - doorHalf, cx + doorHalf, za, zb, f + 2.6, y1, { castShadow: false }));
    out.push(span(`shaft-lintel${f}`, 'decor', 'neonPink', cx - doorHalf, cx + doorHalf, za - 0.02, zb + 0.02, f + 2.6, f + 2.7));
  }
  out.push(span('shaft-crown', 'decor', 'neonPink', x0, x1, z0 - 0.1, z1, top, top + 0.12));
  return out;
}

/** The glass elevator itself (map.movers). */
const LIFT_TIMETABLE = { stops: [...FLOORS], wait: 4, speed: 1.4 };
const elevator = (side: 'pink' | 'teal'): MoverDef => ({
  id: `${side}-elevator`,
  kind: 'elevator',
  x: side === 'pink' ? LIFT.x : -LIFT.x,
  z: LIFT.z,
  size: [LIFT.hx * 2, LIFT.hz * 2],
  ...LIFT_TIMETABLE,
  stops: [...FLOORS],
  // Half a cycle apart, so one of the two is usually near any floor.
  offset: side === 'pink' ? 0 : moverCycle(LIFT_TIMETABLE) / 2,
  closed: ['e', 'w', 's'],
  wallHeight: 2.5,
  materials: { floor: 'liftFloor', glass: 'liftGlass', frame: 'chrome', trim: side === 'pink' ? 'neonPink' : 'neonTealStrong', column: 'liftColumn' },
});

// ---------------------------------------------------------------------------------------------
// Shops
// ---------------------------------------------------------------------------------------------

interface ShopSlot {
  id: string;
  name: string;
  theme: Theme;
  neon: Neon;
  /** Centre x of the shop, its front wall's z, +1 if the shop lies south of its front (z grows inward), and depth. */
  cx: number;
  front: number;
  dir: 1 | -1;
  depth: number;
  width: number;
  y: number;
}

/** The interior builder's local frame: u across the shop (x), v from the front inward. */
function frame(slot: ShopSlot) {
  const at = (u: number, v: number): [number, number] => [slot.cx + u, slot.front + slot.dir * v];
  const box = (id: string, role: Solid['role'], material: string, u: number, v: number, size: Vec3, base = 0, extra: Partial<Solid> = {}): Solid => {
    const [x, z] = at(u, v);
    return boxAt(`${slot.id}-${id}`, role, material, x, z, size, slot.y + base, extra as never);
  };
  const cyl = (id: string, role: Solid['role'], material: string, u: number, v: number, radius: number, height: number, base = 0): Solid => {
    const [x, z] = at(u, v);
    return cylinderAt(`${slot.id}-${id}`, role, material, x, z, radius, height, slot.y + base);
  };
  const ball = (id: string, role: Solid['role'], material: string, u: number, v: number, radius: number, centre: number): Solid => {
    const [x, z] = at(u, v);
    return { id: `${slot.id}-${id}`, role, shape: 'sphere', material, position: [x, slot.y + centre, z], radius };
  };
  const cone = (id: string, role: Solid['role'], material: string, u: number, v: number, radius: number, height: number, base = 0): Solid => {
    const [x, z] = at(u, v);
    return coneAt(`${slot.id}-${id}`, role, material, x, z, radius, height, slot.y + base);
  };
  return { at, box, cyl, ball, cone };
}

/** A mannequin (a decoy: from afar it looks like a player): drawn parts plus one plain collider. */
function mannequin(id: string, x: number, z: number, y: number, outfit: string): Solid[] {
  return [
    // Legs and body are the collider (paint splats on them exactly); arms and head are drawn only.
    boxAt(`${id}`, 'prop', 'mannequin', x, z, [0.3, 1.0, 0.2], y),
    boxAt(`${id}-body`, 'prop', outfit, x, z, [0.44, 0.62, 0.26], y + 1.02),
    boxAt(`${id}-arms`, 'decor', outfit, x, z, [0.62, 0.14, 0.18], y + 1.48),
    { id: `${id}-head`, role: 'decor', shape: 'sphere', material: 'mannequin', position: [x, y + 1.82, z], radius: 0.15 },
  ];
}

/** A sign over a shop's door: a dark board with a neon frame and a block per letter of its name (some no longer glow). */
function sign(slot: ShopSlot): Solid[] {
  const z = slot.front - slot.dir * 0.2;
  const y = slot.y + 3.35;
  const out: Solid[] = [
    boxAt(`${slot.id}-sign`, 'decor', 'signBoard', slot.cx, z, [6.2, 0.95, 0.1], y),
    boxAt(`${slot.id}-sign-top`, 'decor', slot.neon, slot.cx, z - slot.dir * 0.03, [6.3, 0.06, 0.06], y + 0.95),
  ];
  const letters = slot.name.replace(/[^A-Za-z]/g, '').toUpperCase();
  const n = Math.max(4, Math.min(9, letters.length));
  for (let i = 0; i < n; i++) {
    const code = letters.charCodeAt(i % Math.max(1, letters.length)) || 65;
    const h = 0.38 + (code % 5) * 0.05;
    out.push(boxAt(`${slot.id}-sign-l${i}`, 'decor', code % 4 === 1 ? 'neonDead' : i === 0 ? 'neonWhite' : slot.neon, slot.cx - 2.3 + (4.6 * i) / (n - 1), z - slot.dir * 0.06, [0.42, h, 0.05], y + (0.95 - h) / 2));
  }
  return out;
}

/** One shop: front wall with door and windows, sign, ceiling light and the themed interior. */
function shop(slot: ShopSlot, openFront = false): Solid[] {
  const top = slot.y + (slot.y === FLOORS[2] ? ROOF_Y - FLOORS[2] : 5 - SLAB_T);
  const x0 = slot.cx - slot.width / 2;
  const x1 = slot.cx + slot.width / 2;
  const out: Solid[] = [];
  if (!openFront) {
    out.push(
      ...wall(`${slot.id}-front`, 'x', slot.front, x0, x1, slot.y, top, [
        { at: slot.cx - 6.6, width: 3, kind: 'window' },
        { at: slot.cx, width: 7, kind: 'door', height: 3.1 },
        { at: slot.cx + 6.6, width: 3, kind: 'window' },
      ], 'shopFront'),
    );
    out.push(...sign(slot));
    // Neon trim along the storefront's top.
    out.push(boxAt(`${slot.id}-trim`, 'decor', slot.neon, slot.cx, slot.front - slot.dir * 0.17, [slot.width - 0.6, 0.06, 0.04], slot.y + 3.15));
  }
  // A ceiling light panel inside (out in DARK_SHOPS).
  const { box } = frame(slot);
  out.push(box('ceilLight', 'decor', DARK_SHOPS.has(slot.theme) ? 'ceilLightDead' : 'ceilLight', 0, slot.depth / 2, [slot.width - 6, 0.05, 1.1], top - slot.y - 0.06));
  out.push(...interior(slot));
  return out;
}

/** The furniture of each shop theme, in the shop's local frame (see frame). */
function interior(slot: ShopSlot): Solid[] {
  const { box, cyl, ball, cone, at } = frame(slot);
  const D = slot.depth;
  const out: Solid[] = [];
  /** v of something `th` m thick hung flat against the shop's back wall (touching it). */
  const onWall = (th: number) => D + 0.15 - th / 2;
  const counter = (id: string, u: number, v: number, len: number, mat = 'counter') => {
    out.push(box(id, 'prop', mat, u, v, [len, 1.1, 0.8]));
    out.push(box(`${id}-top`, 'decor', 'counterTop', u, v, [len + 0.1, 0.06, 0.9], 1.1));
  };
  const shelf = (id: string, u: number, v: number, len: number, h: number, items: string[]) => {
    out.push(box(id, 'prop', 'shelf', u, v, [len, h, 0.6]));
    // Goods in blocks of 1.2 m (one solid per block, a gap between): fewer, wider pieces keep the solid budget.
    const n = Math.max(1, Math.floor(len / 1.2));
    const step = len / n;
    for (let i = 0; i < n; i++)
      out.push(box(`${id}-i${i}`, 'decor', items[i % items.length], u - len / 2 + step * (i + 0.5), v, [step - 0.3, 0.35, 0.65], h - 0.5));
  };
  const table = (id: string, u: number, v: number) => {
    out.push(cyl(id, 'prop', 'tableTop', u, v, 0.55, 0.78));
    out.push(cyl(`${id}-c1`, 'prop', 'chair', u + 0.95, v, 0.22, 0.45));
    out.push(cyl(`${id}-c2`, 'prop', 'chair', u - 0.95, v, 0.22, 0.45));
  };
  const mq = (id: string, u: number, v: number, outfit: string) => {
    const [x, z] = at(u, v);
    out.push(...mannequin(`${slot.id}-${id}`, x, z, slot.y, outfit));
  };
  switch (slot.theme) {
    case 'pets':
      // Fish tanks on stands: chest-high, glowing water.
      for (const [i, u] of [-6.5, -0.5].entries()) {
        out.push(box(`tank${i}`, 'prop', 'tankStand', u, 3.6, [3, 0.8, 0.9]));
        out.push(box(`tank${i}-water`, 'decor', 'water', u, 3.6, [2.9, 0.75, 0.8], 0.8));
        for (let f = 0; f < 3; f++) out.push(box(`tank${i}-fish${f}`, 'decor', f % 2 ? 'fishOrange' : 'fishYellow', u - 0.9 + f * 0.9, 3.6 + (f - 1) * 0.15, [0.25, 0.12, 0.06], 1.05 + f * 0.12));
      }
      out.push(box('tankBack', 'prop', 'tankStand', 0, D - 0.6, [12, 0.9, 0.9]));
      out.push(box('tankBack-water', 'decor', 'water', 0, D - 0.6, [11.8, 1.2, 0.8], 0.9));
      out.push(cyl('cage', 'prop', 'chrome', 7.5, 2.5, 0.6, 1.8));
      out.push(cone('cage-top', 'decor', 'chrome', 7.5, 2.5, 0.65, 0.4, 1.8));
      counter('till', -7.5, 6.5, 2.4);
      break;
    case 'icecream':
      counter('counter', 0, D - 2, 9, 'counterPink');
      for (let i = 0; i < 6; i++) out.push(box(`tub${i}`, 'decor', ['scoopPink', 'scoopMint', 'scoopVanilla', 'scoopChoc'][i % 4], -3.75 + i * 1.5, D - 2, [1.2, 0.08, 0.6], 1.14));
      for (const [i, [u, v]] of [
        [-6, 2.5],
        [6, 2.5],
        [-3, 5],
        [3, 5],
      ].entries())
        table(`t${i}`, u, v);
      // A giant cone upside down, with its scoop.
      out.push({ ...cone('cone', 'prop', 'wafer', -8, D - 1.6, 0.7, 2.2, 0), rotation: [Math.PI, 0, 0] });
      out.push(ball('scoop', 'prop', 'scoopPink', -8, D - 1.6, 0.8, 2.5));
      out.push(ball('scoop2', 'decor', 'scoopMint', -8, D - 1.6, 0.6, 3.2));
      break;
    case 'shoes':
      shelf('rack1', -3.5, 3, 7, 1.3, ['shoeRed', 'shoeBlue', 'shoeWhite']);
      shelf('rack2', 3.5, 6, 7, 1.3, ['shoeBlue', 'shoeWhite', 'shoeRed']);
      for (let i = 0; i < 3; i++) out.push(box(`bench${i}`, 'prop', 'bench', -7 + i * 7, D - 1, [2, 0.45, 0.6]));
      out.push(box('wallShelf', 'prop', 'shelf', 0, D - 0.3, [16, 2.2, 0.4]));
      mq('mq1', 8, 2.5, 'outfitTeal');
      break;
    case 'candy':
      for (const [i, u] of [-7, 0, 7].entries()) {
        out.push(cyl(`pop${i}`, 'decor', 'stick', u, 2.2, 0.06, 1.8));
        out.push({ ...cyl(`pop${i}-disc`, 'prop', i % 2 ? 'candyBlue' : 'candyPink', u, 2.2, 0.55, 0.18, 1.8), rotation: [Math.PI / 2, 0, 0] });
      }
      for (let i = 0; i < 4; i++) out.push(box(`bin${i}`, 'prop', ['candyPink', 'candyYellow', 'candyBlue', 'candyGreen'][i], -6 + i * 4, 4.6, [1.4, 1.1, 1.0]));
      out.push(cyl('gumball-stand', 'prop', 'candyRed', 8.5, D - 1.2, 0.4, 0.9));
      out.push(ball('gumball', 'prop', 'liftGlass', 8.5, D - 1.2, 0.6, 1.5));
      counter('till', -1, D - 1, 4, 'counterPink');
      break;
    case 'books':
      for (const [i, u] of [-6, 6].entries()) shelf(`case${i}`, u, 2.3, 5, 2.0, ['bookRed', 'bookBlue', 'bookGreen', 'bookYellow']);
      for (const [i, u] of [-6, 6].entries()) shelf(`caseB${i}`, u, 4.8, 5, 2.0, ['bookBlue', 'bookYellow', 'bookRed']);
      out.push(box('reading', 'prop', 'tableTop', 0, 3.2, [2.6, 0.75, 1.2]));
      out.push(box('beanbag1', 'prop', 'candyBlue', -1.8, 5.2, [1, 0.6, 1]));
      // The staff door is at the back in the middle: keep it clear.
      break;
    case 'pretzels':
      counter('counter', 0, D - 1.6, 8, 'counter');
      for (let i = 0; i < 3; i++) out.push({ ...cyl(`pretzel${i}`, 'decor', 'wafer', -2.5 + i * 2.5, D - 1.6, 0.35, 0.08, 1.2), rotation: [Math.PI / 2, 0, 0] });
      for (const [i, [u, v]] of [
        [-6.5, 2.5],
        [6.5, 2.5],
        [-6.5, 5],
        [6.5, 5],
      ].entries())
        table(`t${i}`, u, v);
      out.push(cyl('pot', 'prop', 'pot', 0, 3, 0.5, 0.8));
      out.push(ball('plant', 'decor', 'plant', 0, 3, 0.7, 1.4));
      break;
    case 'toys':
      // The giant teddy bear, sitting in the middle.
      out.push(ball('teddy-body', 'prop', 'fur', 0, 5.5, 1.3, 1.3));
      out.push(ball('teddy-head', 'prop', 'fur', 0, 5.5, 0.85, 3.2));
      out.push(ball('teddy-earL', 'decor', 'fur', -0.65, 5.5, 0.32, 3.9));
      out.push(ball('teddy-earR', 'decor', 'fur', 0.65, 5.5, 0.32, 3.9));
      out.push(ball('teddy-snout', 'decor', 'furLight', 0, 5.5 - 0.75, 0.3, 3.05));
      out.push(ball('teddy-armL', 'decor', 'fur', -1.25, 5.0, 0.45, 1.8));
      out.push(ball('teddy-armR', 'decor', 'fur', 1.25, 5.0, 0.45, 1.8));
      out.push(ball('teddy-legL', 'decor', 'fur', -0.8, 4.4, 0.5, 0.45));
      out.push(ball('teddy-legR', 'decor', 'fur', 0.8, 4.4, 0.5, 0.45));
      out.push(box('teddy-bow', 'decor', 'candyRed', 0, 5.5 - 0.65, [0.6, 0.2, 0.15], 2.45));
      // Its face: two shiny button eyes and a nose on the snout (the snout faces the door).
      for (const s of [-1, 1]) out.push(ball(`teddy-eye${s > 0 ? 'R' : 'L'}`, 'decor', 'eyeBlack', s * 0.32, 5.5 - 0.72, 0.11, 3.4));
      out.push(ball('teddy-nose', 'decor', 'eyeBlack', 0, 5.5 - 1.02, 0.1, 3.12));
      // A toy rocket and a toy train by the window, a big bouncy ball.
      out.push(cyl('rocket', 'prop', 'shoeWhite', -7.5, 5.5, 0.45, 2.2));
      out.push(cone('rocket-nose', 'decor', 'candyRed', -7.5, 5.5, 0.45, 0.9, 2.2));
      out.push(box('rocket-fins', 'decor', 'candyBlue', -7.5, 5.5, [1.5, 0.6, 0.08]));
      out.push(box('rocket-window', 'decor', 'neonBlue', -7.5, 5.5 - 0.44, [0.36, 0.36, 0.04], 1.4));
      out.push(box('train', 'prop', 'candyGreen', 2.5, 2.2, [1.6, 0.9, 0.8]));
      out.push(box('train-cab', 'prop', 'candyGreen', 3.1, 2.2, [0.5, 0.6, 0.8], 0.9));
      out.push(cyl('train-chimney', 'decor', 'darkMetal', 2.1, 2.2, 0.14, 0.45, 0.9));
      out.push(box('train-car', 'prop', 'candyYellow', 4.4, 2.2, [1.4, 0.7, 0.8]));
      out.push(ball('bouncy', 'prop', 'candyPink', -3.2, 3.0, 0.6, 0.6));
      // Toy blocks stacked as cover.
      for (const [i, [u, v, m, base]] of ([
        [-7, 2.5, 'candyRed', 0],
        [-6, 2.5, 'candyBlue', 0],
        [-6.5, 2.5, 'candyYellow', 1],
        [7, 3, 'candyGreen', 0],
        [7, 3, 'candyPink', 1],
      ] as const).entries())
        out.push(box(`block${i}`, 'prop', m, u, v, [1, 1, 1], base));
      shelf('shelf', 6, D - 0.6, 6, 2.0, ['candyRed', 'candyBlue', 'candyYellow']);
      break;
    case 'sports':
      shelf('balls', -5, 3, 6, 1.4, ['candyRed', 'shoeWhite', 'candyYellow']);
      out.push(ball('bigball', 'prop', 'basketball', 5, 3, 1.0, 1.0));
      for (let i = 0; i < 2; i++) out.push(box(`tread${i}`, 'prop', 'darkMetal', -4 + i * 8, 6.3, [1, 1.3, 2]));
      mq('mq1', 0, 5, 'outfitGreen');
      mq('mq2', 8, 6.5, 'outfitPink');
      out.push(box('hoop-board', 'decor', 'shoeWhite', 0, onWall(0.06), [1.8, 1.1, 0.06], 2.6));
      break;
    case 'music':
      // Drum kit and a piano on a little stage, speakers, guitar stands.
      out.push(box('stage', 'prop', 'stage', 4, D - 2.2, [7, 0.35, 3.4]));
      for (const [i, u] of [2.8, 4, 5.2].entries()) out.push(cyl(`drum${i}`, 'decor', i === 1 ? 'candyRed' : 'shoeWhite', u, D - 2.2, 0.35, 0.45, 0.35));
      out.push(box('piano', 'prop', 'piano', -4, 4, [2.2, 1.1, 1.0]));
      out.push(box('piano-keys', 'decor', 'shoeWhite', -4, 3.45, [2.0, 0.05, 0.25], 0.9));
      for (const [i, u] of [-8, 8].entries()) out.push(box(`speaker${i}`, 'prop', 'speaker', u, 2.5, [1, 1.6, 0.9]));
      for (let i = 0; i < 4; i++) out.push(box(`guitar${i}`, 'decor', ['candyRed', 'candyBlue', 'wafer', 'darkMetal'][i], -8 + i * 1.1, onWall(0.12), [0.4, 1.1, 0.12], 0.8));
      break;
    case 'clothes':
      for (const [i, v] of [2.6, 5.4].entries()) {
        out.push(box(`rack${i}`, 'prop', 'clothes1', -4, v, [5, 1.55, 0.5]));
        out.push(box(`rack${i}-bar`, 'decor', 'chrome', -4, v, [5.2, 0.05, 0.05], 1.55));
      }
      out.push(box('rack2', 'prop', 'clothes2', 3, 3.2, [0.5, 1.55, 3]));
      // Fitting rooms along the back: booths with curtains (open fronts face the shop).
      for (let i = 0; i < 3; i++) {
        const u = 3 + i * 2.2;
        out.push(box(`fit${i}-wall`, 'prop', 'shopWall', u - 1.1, D - 1.1, [0.12, 2.3, 2.2]));
        out.push(box(`fit${i}-curtain`, 'decor', i % 2 ? 'outfitTeal' : 'outfitPink', u, D - 2.15, [2.1, 2.1, 0.04], 0.1));
      }
      out.push(box('fit-wallEnd', 'prop', 'shopWall', 3 + 3 * 2.2 - 1.1, D - 1.1, [0.12, 2.3, 2.2]));
      mq('mq1', -8, 2.5, 'outfitPink');
      mq('mq2', -8, 5, 'outfitTeal');
      mq('mq3', 0, 2, 'outfitGreen');
      break;
    case 'gadgets':
      for (const [i, [u, v]] of [
        [-5, 3],
        [5, 3],
        [0, 6],
      ].entries()) {
        out.push(box(`table${i}`, 'prop', 'gadgetTable', u, v, [3, 0.95, 1.4]));
        for (let k = 0; k < 3; k++) out.push(box(`table${i}-pad${k}`, 'decor', 'screen', u - 1 + k, v, [0.6, 0.03, 0.4], 0.96));
      }
      for (let i = 0; i < 4; i++) out.push(box(`tv${i}`, 'decor', 'screen', -6 + i * 4, onWall(0.06), [3, 1.7, 0.06], 1.6));
      break;
    case 'bakery':
      counter('counter', 0, D - 1.8, 10, 'counter');
      for (let i = 0; i < 5; i++) out.push(cyl(`cake${i}`, 'decor', i % 2 ? 'scoopPink' : 'scoopVanilla', -4 + i * 2, D - 1.8, 0.3, 0.3, 1.16));
      out.push(cyl('bigcake', 'prop', 'scoopVanilla', 6, 3, 1.0, 0.9));
      out.push(cyl('bigcake2', 'prop', 'scoopPink', 6, 3, 0.75, 0.7, 0.9));
      out.push(cyl('bigcake3', 'decor', 'candyRed', 6, 3, 0.12, 0.25, 1.6));
      table('t0', -2, 3);
      table('t1', 1.5, 5);
      break;
    case 'arcade':
      // Rows of arcade cabinets with glowing screens.
      for (let r = 0; r < 2; r++)
        for (let i = 0; i < 4; i++) {
          const u = -7.5 + i * 2.2 + (r ? 8 : 0);
          const v = r ? 3 : 6.2;
          out.push(box(`cab${r}${i}`, 'prop', i % 2 ? 'cabinetA' : 'cabinetB', u, v, [0.9, 1.9, 0.8]));
          out.push(box(`cab${r}${i}-screen`, 'decor', i % 2 ? 'neonBlue' : 'neonPink', u, v - 0.41, [0.7, 0.5, 0.02], 1.2));
        }
      out.push(box('claw', 'prop', 'liftGlass', 8, 6.5, [1.4, 2.1, 1.4]));
      out.push(box('claw-base', 'decor', 'candyRed', 8, 6.5, [1.45, 0.8, 1.45]));
      for (const [k, m] of ['candyYellow', 'candyBlue', 'candyGreen'].entries()) out.push(ball(`claw-prize${k}`, 'decor', m, 7.7 + k * 0.3, 6.5 + (k - 1) * 0.3, 0.2, 1.0));
      // A dance machine: a glowing stage with four coloured arrow pads and its screen.
      out.push(box('dance', 'prop', 'darkMetal', -6, 2.6, [2.2, 0.25, 1.8]));
      for (const [k, [du, dv, m]] of ([
        [-0.5, -0.4, 'neonPink'],
        [0.5, -0.4, 'neonBlue'],
        [-0.5, 0.4, 'neonGreen'],
        [0.5, 0.4, 'neonYellow'],
      ] as const).entries())
        out.push(box(`dance-pad${k}`, 'decor', m, -6 + du, 2.6 + dv, [0.7, 0.03, 0.6], 0.25));
      out.push(box('dance-screen', 'prop', 'cabinetA', -6, 3.7, [2.2, 2.4, 0.4]));
      out.push(box('dance-screen-glow', 'decor', 'screen', -6, 3.7 - 0.21, [1.6, 1.0, 0.02], 1.2));
      // The prize counter at the back.
      counter('prizes', 3, D - 1.2, 4, 'counterPink');
      out.push(span(`${slot.id}-floorGlow`, 'decor', 'neonPurple', slot.cx - 9, slot.cx + 9, ...([at(0, 1.2)[1] - 0.05, at(0, 1.2)[1] + 0.05].sort((a, b) => a - b) as [number, number]), slot.y + 0.006, slot.y + 0.02));
      break;
    case 'cinema':
      // Ticket counter, the giant popcorn machine, queue rails and posters.
      counter('tickets', 0, D - 1.8, 7, 'counterPink');
      out.push(box('popcorn', 'prop', 'popcornRed', -6.5, 4.5, [1.6, 1.0, 1.2]));
      out.push(box('popcorn-glass', 'prop', 'liftGlass', -6.5, 4.5, [1.6, 1.4, 1.2], 1.0));
      out.push(box('popcorn-pile', 'decor', 'popcorn', -6.5, 4.5, [1.5, 0.6, 1.1], 1.02));
      out.push(box('popcorn-roof', 'decor', 'popcornRed', -6.5, 4.5, [1.8, 0.3, 1.4], 2.4));
      for (let i = 0; i < 2; i++) out.push(box(`queue${i}`, 'prop', 'chrome', 3.5, 2.5 + i * 2, [5, 0.9, 0.08]));
      for (let i = 0; i < 4; i++) out.push(box(`poster${i}`, 'decor', ['posterA', 'posterB', 'posterC', 'posterA'][i], -7.5 + i * 5, onWall(0.05), [1.6, 2.4, 0.05], 1.2));
      break;
    case 'ballpit': {
      // Low padded walls round a pit full of balls (you wade through them: no colliders inside).
      const [u0, u1, v0, v1] = [-5.5, 5.5, 2, D - 1.5];
      out.push(box('pit-n', 'cover', 'pad', 0, v0, [u1 - u0, 0.8, 0.4]));
      out.push(box('pit-s', 'cover', 'pad', 0, v1, [u1 - u0, 0.8, 0.4]));
      out.push(box('pit-w', 'cover', 'padB', u0, (v0 + v1) / 2, [0.4, 0.8, v1 - v0 - 0.4]));
      out.push(box('pit-e', 'cover', 'padB', u1, (v0 + v1) / 2, [0.4, 0.8, v1 - v0 - 0.4]));
      const colours = ['candyRed', 'candyBlue', 'candyYellow', 'candyGreen', 'candyPink'];
      let k = 0;
      // A coloured layer of balls with bigger ones on top.
      out.push(box('pit-balls', 'decor', 'candyBlue', 0, (v0 + v1) / 2, [u1 - u0 - 0.4, 0.35, v1 - v0 - 0.4]));
      for (let u = u0 + 1; u < u1 - 0.5; u += 2)
        for (let v = v0 + 1; v < v1 - 0.5; v += 2.2) out.push(ball(`b${k}`, 'decor', colours[k++ % 5], u, v + (k % 2) * 0.5, 0.45, 0.4));
      out.push(box('slide', 'prop', 'candyYellow', 7.5, v1 - 1, [1.2, 2.2, 1.6]));
      break;
    }
    case 'stall':
      counter('counter', 0, D - 1.6, 8, 'counterPink');
      out.push(box('menu', 'decor', 'screen', 0, onWall(0.05), [5, 1.2, 0.05], 2.4));
      break;
  }
  return out;
}

/** A shop's id: its row and a slug of its name (so ids follow a rename). */
const shopId = (row: string, name: string) => `${row}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** Every shop row, west (pink) to east (teal). */
function shops(): Solid[] {
  const out: Solid[] = [];
  const xs = [(-STORE_X + 0.2 - DIVIDER_X) / 2, 0, (STORE_X - 0.2 + DIVIDER_X) / 2];
  const widths = [STORE_X - 0.2 - DIVIDER_X, DIVIDER_X * 2, STORE_X - 0.2 - DIVIDER_X];
  const rows: { key: keyof typeof SHOPS; y: number; dir: 1 | -1; front: number; back: number; open?: boolean }[] = [
    { key: 'f1North', y: FLOORS[0], dir: -1, front: -FRONT_Z, back: -BZ },
    { key: 'f1South', y: FLOORS[0], dir: 1, front: FRONT_Z, back: HALL_WALL_Z - 0.2 },
    { key: 'f2North', y: FLOORS[1], dir: -1, front: -FRONT_Z, back: -BZ },
    { key: 'f2South', y: FLOORS[1], dir: 1, front: FRONT_Z, back: BZ },
    { key: 'f3North', y: FLOORS[2], dir: -1, front: -FRONT_Z, back: -BZ },
    { key: 'f3South', y: FLOORS[2], dir: 1, front: FRONT_Z, back: BZ, open: true },
  ];
  for (const row of rows) {
    const top = row.y + (row.y === FLOORS[2] ? ROOF_Y - FLOORS[2] : 5 - SLAB_T);
    const depth = Math.abs(row.back - row.front) - 0.15;
    SHOPS[row.key].forEach((s, i) => {
      const slot: ShopSlot = { id: shopId(row.key, s.name), name: s.name, theme: s.theme, neon: s.neon, cx: xs[i], front: row.front, dir: row.dir, depth, width: widths[i], y: row.y };
      out.push(...shop(slot, row.open));
    });
    // Dividers between the shops (not in the open food court).
    if (!row.open)
      for (const x of [-DIVIDER_X, DIVIDER_X]) {
        const z0 = Math.min(row.front, row.back);
        const z1 = Math.max(row.front, row.back);
        out.push(span(`${row.key}-div${x > 0 ? 'e' : 'w'}`, 'structure', 'shopWall', x - 0.15, x + 0.15, z0, z1, row.y, top));
      }
    else {
      // Food court: pillars along the front edge, a glowing canopy over each stall, tables everywhere.
      for (const x of [-20, -DIVIDER_X, 0, DIVIDER_X, 20]) out.push(span(`${row.key}-pillar${x}`, 'structure', 'shopFront', x - 0.3, x + 0.3, FRONT_Z - 0.3, FRONT_Z + 0.3, row.y, top));
      SHOPS[row.key].forEach((s, i) => {
        out.push(boxAt(`${shopId(row.key, s.name)}-canopy`, 'decor', s.neon, xs[i], BZ - 0.6, [8.4, 0.08, 1.2], row.y + 3.2));
      });
      const tables: Solid[] = [];
      for (const x of [-24, -17, -10, -3, 3, 10, 17, 24])
        for (const [j, z] of [14.5, 17].entries()) {
          if (Math.abs(x) === 3 && j === 0) continue;
          tables.push(cylinderAt(`fc-table${x}-${j}`, 'prop', 'tableTop', x, z + (Math.abs(x) % 2), 0.6, 0.78, row.y));
          tables.push(cylinderAt(`fc-chair${x}-${j}a`, 'prop', 'chair', x + 1, z + (Math.abs(x) % 2), 0.22, 0.45, row.y));
          tables.push(cylinderAt(`fc-chair${x}-${j}b`, 'prop', 'chair', x - 1, z + (Math.abs(x) % 2), 0.22, 0.45, row.y));
        }
      out.push(...tables);
    }
  }
  // Floor 1: the staff hallway behind the south shops, store to store, with one door in the middle.
  out.push(...wall('hall-wall', 'x', HALL_WALL_Z, -STORE_X + 0.2, STORE_X - 0.2, 0, 5 - SLAB_T, [{ at: 0, width: 1.4, kind: 'door', height: 2.5 }], 'shopWall', 0.4));
  out.push(span('hall-floor', 'decor', 'hallFloor', -STORE_X, STORE_X, HALL_WALL_Z + 0.2, BZ, 0.004, 0.012, { castShadow: false }));
  for (let i = 0; i < 6; i++) out.push(span(`hall-light${i}`, 'decor', i % 3 === 1 ? 'ceilLightDead' : 'ceilLight', -25 + i * 10 - 1.5, -25 + i * 10 + 1.5, 20.3, 20.9, 4.5, 4.55));
  out.push(span('hall-door-sign', 'decor', 'neonYellow', -0.7, 0.7, HALL_WALL_Z - 0.25, HALL_WALL_Z - 0.2, 2.6, 2.75));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Pink half (mirrored for teal): department store, its ramps, escalators
// ---------------------------------------------------------------------------------------------

function storeHalf(): Solid[] {
  const out: Solid[] = [];
  // The store wall to the mall on every floor: a wide opening in the middle; floor 1 also has the staff hallway door.
  FLOORS.forEach((y, f) => {
    const top = y + (f === 2 ? ROOF_Y - FLOORS[2] : 5 - SLAB_T);
    const gaps: Gap[] = [{ at: 0, width: 12, kind: 'door', height: 3.8 }];
    if (f === 0) gaps.push({ at: (HALL_WALL_Z + 0.2 + BZ) / 2, width: 1.6, kind: 'door', height: 2.5 });
    out.push(...wall(`storewall${f}`, 'z', -STORE_X, -BZ, BZ, y, top, gaps, 'storeWall', 0.4));
    // Big neon arch over the opening, on the mall side.
    out.push(span(`store-arch${f}`, 'decor', 'neonPinkStrong', -STORE_X + 0.2, -STORE_X + 0.28, -6, 6, y + 3.8, y + 3.95));
    out.push(span(`store-archL${f}`, 'decor', 'neonPinkStrong', -STORE_X + 0.2, -STORE_X + 0.28, -6.1, -5.95, y, y + 3.9));
    out.push(span(`store-archR${f}`, 'decor', 'neonPinkStrong', -STORE_X + 0.2, -STORE_X + 0.28, 5.95, 6.1, y, y + 3.9));
    // Carpet and a ceiling light panel inside.
    out.push(span(`store-carpet${f}`, 'decor', 'carpetPink', -BX + 0.2, -STORE_X - 0.4, -11.6, BZ - 0.2, y + 0.006, y + 0.014, { castShadow: false }));
    out.push(span(`store-ceil${f}`, 'decor', 'ceilLight', -35.6, -34.4, -8, 8, top - 0.06, top - 0.01));
  });

  // Private ramps in the north corner: floor 1 -> 2 along the outer wall, floor 2 -> 3 beside it going back.
  const r1 = { x: STORE_R1_X, z: STORE_RAMP_LOW_Z, dir: '-z' as const, base: FLOORS[0] };
  const r2 = { x: STORE_R2_X, z: STORE_RAMP_HIGH_Z, dir: '+z' as const, base: FLOORS[1] };
  const run = STORE_RAMP_LOW_Z - STORE_RAMP_HIGH_Z;
  for (const [n, r] of [
    ['r1', r1],
    ['r2', r2],
  ] as const) {
    out.push(ramp(`store-${n}`, 'rampFloor', r.x, r.z, 2.0, run, 5, r.dir, r.base));
    // (no step slats: the ramp's anti-skid tiles show it is a ramp, not an escalator)
    out.push(...underRamp(`store-${n}-under`, r.x, r.z, 2.2, run, 5, r.dir, r.base, 5));
  }
  // Balustrades: r1's open (east) side, r2's east side; handrails on top.
  out.push(alongRamp('store-r1-bal', 'cover', 'glass', -37.45, r1.z, 0.08, run, 5, r1.dir, r1.base, 1.0, 0.5));
  out.push(alongRamp('store-r2-bal', 'cover', 'glass', -35.05, r2.z, 0.08, run, 5, r2.dir, r2.base, 1.0, 0.5));
  out.push(alongRamp('store-r1-hand', 'decor', 'chrome', -37.45, r1.z, 0.1, run, 5, r1.dir, r1.base, 1.05, 0.06));
  out.push(alongRamp('store-r2-hand', 'decor', 'chrome', -35.05, r2.z, 0.1, run, 5, r2.dir, r2.base, 1.05, 0.06));
  // Railings round the openings the ramps come up through.
  out.push(...railing('store-f2-div', [-37.3, STORE_RAMP_HIGH_Z], [-37.3, STORE_RAMP_LOW_Z], FLOORS[1]));
  out.push(...railing('store-f2-end', [-BX, STORE_RAMP_LOW_Z + 0.05], [-37.3, STORE_RAMP_LOW_Z + 0.05], FLOORS[1]));
  out.push(...railing('store-f3-w', [-37.25, STORE_RAMP_HIGH_Z], [-37.25, STORE_RAMP_LOW_Z], FLOORS[2]));
  out.push(...railing('store-f3-e', [-34.95, STORE_RAMP_HIGH_Z], [-34.95, STORE_RAMP_LOW_Z], FLOORS[2]));
  out.push(...railing('store-f3-n', [-37.25, STORE_RAMP_HIGH_Z - 0.05], [-34.95, STORE_RAMP_HIGH_Z - 0.05], FLOORS[2]));

  // Store furniture: floor 1 (spawn floor) keeps the middle clear for the spawns.
  const furn: Solid[] = [];
  const y1 = FLOORS[0];
  for (const z of [-10, 10]) {
    furn.push(boxAt(`f1-counter${z}`, 'prop', 'counterPink', -35, z, [4, 1.1, 1]));
    furn.push(boxAt(`f1-counter${z}-top`, 'decor', 'counterTop', -35, z, [4.1, 0.06, 1.1], 1.1));
  }
  for (const [i, z] of [-15, 14, 17].entries()) furn.push(...mannequin(`f1-mq${i}`, -33, z, y1, i % 2 ? 'outfitPink' : 'outfitTeal'));
  furn.push(boxAt('f1-display', 'prop', 'shelf', -38.8, 6, [1, 2.2, 6]));
  furn.push(boxAt('f1-display2', 'prop', 'shelf', -38.8, 15, [1, 2.2, 6]));
  // Floor 2: the flag floor. Racks and mannequins either side of the flag, which stands at (-35.5, 0).
  const y2 = FLOORS[1];
  for (const [i, z] of [-8, 8].entries()) {
    furn.push(boxAt(`f2-rack${i}`, 'prop', 'clothes1', -35.5, z, [4, 1.55, 0.5], y2));
    furn.push(...mannequin(`f2-mq${i}`, -32.5, z * 0.6, y2, i ? 'outfitPink' : 'outfitGreen'));
  }
  furn.push(boxAt('f2-rack3', 'prop', 'clothes2', -36, 15, [0.5, 1.55, 4], y2));
  furn.push(boxAt('f2-rack4', 'prop', 'clothes1', -33, 18.5, [3, 1.55, 0.5], y2));
  furn.push(cylinderAt('f2-podium', 'decor', 'neonPinkStrong', -35.5, 0, 1.4, 0.03, y2 + 0.01));
  // Floor 3: home and furniture: sofas and beds.
  const y3 = FLOORS[2];
  for (const [i, z] of [-8, 0, 8].entries()) {
    furn.push(boxAt(`f3-sofa${i}`, 'prop', i % 2 ? 'sofaB' : 'sofaA', -36.5, z, [1.0, 0.8, 2.6], y3));
    furn.push(boxAt(`f3-sofa${i}-back`, 'prop', i % 2 ? 'sofaB' : 'sofaA', -37.15, z, [0.3, 1.3, 2.6], y3));
  }
  furn.push(boxAt('f3-bed', 'prop', 'sofaA', -35, 15, [2.2, 0.7, 3], y3));
  furn.push(boxAt('f3-bed-pillow', 'decor', 'shoeWhite', -35, 16.2, [1.8, 0.2, 0.5], y3 + 0.7));
  furn.push(boxAt('f3-lamp', 'decor', 'ceilLight', -33, 18, [0.5, 1.6, 0.5], y3));
  out.push(...furn);
  return out;
}

/** Escalators at the pink end of the atrium: floor 1 -> 2 (south lane... north of the axis) and floor 2 -> 3. */
function escalatorsHalf(): Solid[] {
  const out: Solid[] = [];
  const legs = [
    { n: 'a', x: ESC_LOW_X, z: ESC_A_Z, dir: '+x' as const, base: FLOORS[0] },
    { n: 'b', x: ESC_HIGH_X, z: ESC_B_Z, dir: '-x' as const, base: FLOORS[1] },
  ];
  for (const l of legs) {
    out.push(ramp(`esc-${l.n}`, 'escStep', l.x, l.z, 2.0, ESC_RUN, 5, l.dir, l.base));
    out.push(...underRamp(`esc-${l.n}-truss`, l.x, l.z, 2.4, ESC_RUN, 5, l.dir, l.base, 5));
    out.push(...slats(`esc-${l.n}-slat`, l.x, l.z, 2.0, ESC_RUN, 5, l.dir, l.base));
    for (const s of [-1, 1]) {
      const z = l.z + s * 1.07;
      out.push(alongRamp(`esc-${l.n}-bal${s}`, 'cover', 'glass', l.x, z, 0.1, ESC_RUN, 5, l.dir, l.base, 1.0, 0.25));
      out.push(alongRamp(`esc-${l.n}-hand${s}`, 'decor', 'escHand', l.x, z, 0.14, ESC_RUN, 5, l.dir, l.base, 1.06, 0.08));
      out.push(alongRamp(`esc-${l.n}-skirt${s}`, 'decor', 'escSide', l.x, l.z + s * 1.17, 0.1, ESC_RUN, 5, l.dir, l.base, 0.05, 1.0));
      out.push(alongRamp(`esc-${l.n}-glow${s}`, 'decor', 'neonBlue', l.x, l.z + s * 1.17, 0.12, ESC_RUN, 5, l.dir, l.base, -0.9, 1.0));
    }
    // Comb plates (yellow) at both ends.
    const lowX = l.dir === '+x' ? l.x : l.x - ESC_RUN;
    const highX = l.dir === '+x' ? l.x + ESC_RUN : l.x;
    const lowY = l.base;
    const highY = l.base + 5;
    out.push(boxAt(`esc-${l.n}-combLow`, 'decor', 'neonYellow', l.dir === '+x' ? lowX - 0.2 : highX + 0.2, l.z, [0.3, 0.02, 1.9], l.dir === '+x' ? lowY : lowY));
    out.push(boxAt(`esc-${l.n}-combHigh`, 'decor', 'neonYellow', l.dir === '+x' ? highX + 0.2 : lowX - 0.2, l.z, [0.3, 0.02, 1.9], highY));
  }
  // Railings round the openings on the upper floors.
  const [ax0, az0, ax1, az1] = escHoleF2;
  out.push(...railing('esc-f2-n', [ax0, az0 - 0.05], [ax1, az0 - 0.05], FLOORS[1]));
  out.push(...railing('esc-f2-s', [ax0, az1 + 0.05], [ax1, az1 + 0.05], FLOORS[1]));
  out.push(...railing('esc-f2-w', [ax0 - 0.05, az0], [ax0 - 0.05, az1], FLOORS[1]));
  const [bx0, bz0, bx1, bz1] = escHoleF3;
  out.push(...railing('esc-f3-n', [bx0, bz0 - 0.05], [bx1, bz0 - 0.05], FLOORS[2]));
  out.push(...railing('esc-f3-s', [bx0, bz1 + 0.05], [bx1, bz1 + 0.05], FLOORS[2]));
  out.push(...railing('esc-f3-e', [bx1 + 0.05, bz0], [bx1 + 0.05, bz1], FLOORS[2]));
  return out;
}

/** Walkway furniture on the pink half (mirrored): kiosks and benches on floor 1, planters and benches above. */
function walkwayHalf(): Solid[] {
  const out: Solid[] = [];
  // Floor 1 kiosks, two each side, with striped canopies.
  for (const z of [-9.5, 9.5])
    for (const x of [-8.6, -16]) {
      out.push(boxAt(`kiosk${x}${z}`, 'prop', 'kiosk', x, z, [2.4, 1.15, 1.2]));
      out.push(boxAt(`kiosk${x}${z}-top`, 'decor', 'counterTop', x, z, [2.5, 0.06, 1.3], 1.15));
      for (const s of [-1, 1]) out.push(boxAt(`kiosk${x}${z}-post${s}`, 'decor', 'chrome', x + s * 1.1, z, [0.06, 1.2, 0.06], 1.15));
      out.push(boxAt(`kiosk${x}${z}-canopy`, 'decor', x === -8.6 ? 'awningRed' : 'awningBlue', x, z, [2.7, 0.12, 1.5], 2.35));
    }
  // Floor 2 and 3: planters and benches along the walkways.
  for (const [f, y] of [
    [2, FLOORS[1]],
    [3, FLOORS[2]],
  ] as const)
    for (const z of [-10.3, 10.3]) {
      out.push(cylinderAt(`planter${f}${z}`, 'cover', 'pot', -22, z, 0.6, 0.9, y));
      out.push({ id: `planter${f}${z}-leaves`, role: 'decor', shape: 'sphere', material: 'plant', position: [-22, y + 1.4, z], radius: 0.75 });
      out.push(boxAt(`bench${f}${z}`, 'prop', 'bench', -12, z + (z > 0 ? 0.8 : -0.8), [2.2, 0.45, 0.6], y));
    }
  // Floor 1: fountain at the round end of the atrium, a planter by each escalator foot.
  out.push(cylinderAt('fountain', 'cover', 'fountainStone', -12.5, 0, 2.2, 0.6));
  out.push(cylinderAt('fountain-water', 'decor', 'water', -12.5, 0, 2.0, 0.05, 0.5));
  out.push(cylinderAt('fountain-mid', 'cover', 'fountainStone', -12.5, 0, 0.45, 1.3, 0));
  out.push(cylinderAt('fountain-bowl', 'decor', 'fountainStone', -12.5, 0, 0.9, 0.15, 1.3));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    out.push(cylinderAt(`fountain-jet${i}`, 'decor', 'jet', -12.5 + Math.cos(a) * 1.3, Math.sin(a) * 1.3, 0.05, 1.1, 0.5));
  }
  out.push(cylinderAt('fountain-top', 'decor', 'jet', -12.5, 0, 0.08, 1.2, 1.45));
  return out;
}

/** The carousel in the middle of floor 1: one round collider, the horses and canopy drawn on it. */
function carousel(): Solid[] {
  const cx = 0;
  const cz = 1.2;
  const out: Solid[] = [
    cylinderAt('carousel', 'prop', 'carouselBase', cx, cz, 4, 3.4, 0, { castShadow: false }),
    cylinderAt('carousel-deck', 'decor', 'carouselBase', cx, cz, 4.05, 0.45),
    cylinderAt('carousel-deckGlow', 'decor', 'neonYellow', cx, cz, 4.1, 0.06, 0.45),
    cylinderAt('carousel-pole', 'decor', 'chrome', cx, cz, 0.45, 4.6, 0.45),
    coneAt('carousel-roof', 'decor', 'carouselRoof', cx, cz, 4.4, 1.6, 3.6),
    cylinderAt('carousel-rim', 'decor', 'carouselRoofB', cx, cz, 4.42, 0.4, 3.4),
    cylinderAt('carousel-rimGlow', 'decor', 'neonPink', cx, cz, 4.45, 0.06, 3.38),
    { id: 'carousel-topper', role: 'decor', shape: 'sphere', material: 'neonYellow', position: [cx, 5.35, cz], radius: 0.3 },
  ];
  out[0] = { ...out[0], invisible: true };
  const horses = ['horseA', 'horseB', 'horseC', 'horseA', 'horseB', 'horseC', 'horseA', 'horseB'];
  horses.forEach((m, i) => {
    const a = (i / horses.length) * Math.PI * 2;
    const x = cx + Math.cos(a) * 3.1;
    const z = cz + Math.sin(a) * 3.1;
    const yaw = -a;
    const h = 1.2 + (i % 2) * 0.3;
    out.push(cylinderAt(`horse${i}-pole`, 'decor', 'chrome', x, z, 0.04, 3.0, 0.45));
    out.push({ id: `horse${i}`, role: 'decor', shape: 'box', material: m, position: [x, h, z], size: [0.3, 0.45, 1.2], rotation: [0, yaw, 0] });
    out.push({ id: `horse${i}-head`, role: 'decor', shape: 'box', material: m, position: [x + Math.cos(a + Math.PI / 2) * 0.55, h + 0.4, z + Math.sin(a + Math.PI / 2) * 0.55], size: [0.24, 0.5, 0.35], rotation: [0, yaw, 0] });
  });
  return out;
}

/** A bare air duct and a rusty pipe under each floor's ceiling along both walkways (drawn only, out of reach). */
function services(): Solid[] {
  const out: Solid[] = [];
  FLOORS.forEach((y, f) => {
    const top = f === 2 ? ROOF_Y : y + 5 - SLAB_T;
    for (const s of [-1, 1]) {
      const id = `${f}${s > 0 ? 's' : 'n'}`;
      out.push(span(`duct${id}`, 'decor', 'duct', -29.79, 29.79, s * 9.1 - 0.35, s * 9.1 + 0.35, top - 0.42, top));
      for (const x of [-13.5, 13.5]) out.push(span(`duct${id}-band${x}`, 'decor', 'darkMetal', x - 0.05, x + 0.05, s * 9.1 - 0.39, s * 9.1 + 0.39, top - 0.46, top));
      out.push({ id: `pipe${id}`, role: 'decor', shape: 'cylinder', material: 'pipe', position: [0, top - 0.09, s * 9.85], radius: 0.09, height: 59.58, rotation: [0, 0, Math.PI / 2] });
    }
  });
  return out;
}

/** Rubbish bags slumped in corners nobody needs to walk through (drawn only; one half, mirrored). */
function rubbishHalf(): Solid[] {
  return (
    [
      [-29.3, 0, -11.4, 0.4],
      [-28.7, 0, -11.5, 2.1],
      [-29.3, 0, 11.4, 1.2],
      [-29.3, 5, -11.4, 2.8],
      [-29.3, 10, -11.4, 0.9],
    ] as const
  ).map(([x, y, z, yaw], i) => ({ id: `rubbish${i}`, role: 'decor', shape: 'model', model: 'trashbag', position: [x, y, z] as Vec3, rotation: [0, yaw, 0] as Vec3 }));
}

const solids: Solid[] = [
  ...boundary(SIZE),
  groundSlab('ground', SIZE, 'outside'),
  ...shell(),
  ...atrium(),
  ...shops(),
  ...bothSides([...storeHalf(), ...escalatorsHalf(), ...walkwayHalf(), ...shaft(), ...rubbishHalf()]),
  ...carousel(),
  ...services(),
];

// ---------------------------------------------------------------------------------------------
// Looks
// ---------------------------------------------------------------------------------------------

const neon = (color: string, intensity = 2.2): MaterialDef => ({ color, emissive: color, emissiveIntensity: intensity, cover: false });

const PALETTE: Record<string, MaterialDef> = {
  boundary: { color: '#000000' },
  outside: { color: '#1c1b1f', roughness: 0.9 },
  // Bare, stained concrete with damp patches that catch the lights (also the ceilings, seen from below).
  floorTile: { color: '#b9b2a8', roughness: 0.75, texture: { set: 'dirty_concrete', tile: 3.2, normalScale: 0.7 }, wear: { color: '#1f1c19', amount: 0.55, scale: 3.4, roughness: -0.45 } },
  hallFloor: { color: '#a49d92', roughness: 0.8, texture: { set: 'concrete_pavement', tile: 2 }, wear: { color: '#171513', amount: 0.6, scale: 1.8, roughness: -0.4 } },
  ceiling: { color: '#8d877e', texture: { set: 'dirty_concrete', tile: 4 }, wear: { color: '#2a2620', amount: 0.6, scale: 4 } },
  outerWall: { color: '#d8c8b6', texture: { set: 'brick_wall_10' }, wear: { color: '#1d1a17', amount: 0.45, scale: 3, streaks: 0.5 } },
  wall: { color: '#cfc5b5', texture: { set: 'concrete_wall_006', tile: 3.5 }, wear: { color: '#2a2621', amount: 0.45, streaks: 0.5 } },
  shopWall: { color: '#e6cdb4', texture: { set: 'painted_brick', tile: 2.2 }, wear: { color: '#2b2620', amount: 0.45, streaks: 0.5 } },
  shopFront: { color: '#a3a9b0', metalness: 0.35, texture: { set: 'rusty_metal_02', tile: 2.2 }, wear: { color: '#17181a', amount: 0.55, scale: 2, streaks: 0.45 } },
  storeWall: { color: '#dcb2bc', texture: { set: 'concrete_wall_006', tile: 3.5 }, wear: { color: '#33262a', amount: 0.45, streaks: 0.5 } },
  glass: { color: '#9fb0b0', roughness: 0.22, metalness: 0.1, opacity: 0.2 },
  skyGlass: { color: '#7f8d99', roughness: 0.2, opacity: 0.22 },
  chrome: { color: '#9a9c9d', roughness: 0.42, metalness: 0.75, wear: { color: '#4a3527', amount: 0.55, scale: 0.7, roughness: 0.3 } },
  darkMetal: { color: '#2e2d31', roughness: 0.55, metalness: 0.5 },
  escStep: { color: '#77797d', roughness: 0.55, metalness: 0.6, texture: { set: 'metal_plate', tile: 0.5 }, wear: { color: '#2a211b', amount: 0.5, scale: 1.2 } },
  escSlat: { color: '#25252e', roughness: 0.5, metalness: 0.5 },
  escSide: { color: '#8f8f8d', metalness: 0.45, texture: { set: 'rusty_metal_02', tile: 1.6 }, wear: { color: '#1d1a18', amount: 0.4, streaks: 0.4 } },
  escHand: { color: '#1b1b22', roughness: 0.35 },
  rampFloor: { color: '#8d8587', roughness: 0.75, texture: { set: 'anti_skid_tiles', tile: 1.2, normalScale: 0.8 }, wear: { color: '#1d1a1a', amount: 0.4 } },
  carpetPink: { color: '#65333f', roughness: 1, wear: { color: '#2b1a20', amount: 0.6, scale: 1.8, grain: 0.7 } },
  ceilLight: { color: '#d8d2bd', emissive: '#ffe9bf', emissiveIntensity: 0.75, wear: { color: '#6b5c3c', amount: 0.5, scale: 1.5 } },
  signBoard: { color: '#1a1718', roughness: 0.7, wear: { color: '#3a2c20', amount: 0.5, scale: 0.8 } },
  counter: { color: '#c8956a', roughness: 0.6, texture: { set: 'weathered_planks', tile: 1.2, normalScale: 0.4 } },
  counterPink: { color: '#8d4a66', roughness: 0.7, texture: { set: 'painted_brick', tile: 1.6, normalScale: 0.4, reliefOnly: true }, wear: { color: '#2a1c20', amount: 0.55, scale: 0.9, streaks: 0.4 } },
  counterTop: { color: '#8c8a86', roughness: 0.4, metalness: 0.2, wear: { color: '#3b342c', amount: 0.55, scale: 0.6 } },
  shelf: { color: '#8a8378', texture: { set: 'weathered_planks', tile: 1.4, reliefOnly: true }, wear: { color: '#33291f', amount: 0.55, scale: 1 } },
  tableTop: { color: '#8f8b84', roughness: 0.55, wear: { color: '#38302a', amount: 0.6, scale: 0.5 } },
  chair: { color: '#7a3438', roughness: 0.75, wear: { color: '#2a1816', amount: 0.55, scale: 0.4 } },
  bench: { color: '#9a6a44', roughness: 0.6, texture: { set: 'weathered_planks', tile: 1 } },
  kiosk: { color: '#8b8f95', metalness: 0.3, texture: { set: 'rusty_painted_metal', tile: 1.6 }, wear: { color: '#1b1c1f', amount: 0.4, scale: 1 } },
  pot: { color: '#8c8378', texture: { set: 'dirty_concrete', tile: 1.5 } },
  plant: { color: '#5a6238', texture: { set: 'forrest_ground_01', tile: 1.4, normalScale: 1.5 }, wear: { color: '#5b4526', amount: 0.6, scale: 0.6 } },
  fountainStone: { color: '#a39d95', texture: { set: 'concrete_moss', tile: 2 }, wear: { color: '#23251e', amount: 0.45, scale: 1.2, streaks: 0.4 } },
  water: { color: '#35505a', emissive: '#1b4552', emissiveIntensity: 0.35, roughness: 0.08, opacity: 0.75 },
  jet: { color: '#9fb6bd', emissive: '#6f8f98', emissiveIntensity: 0.35, opacity: 0.35 },
  carouselBase: { color: '#8c6d2c', roughness: 0.65, metalness: 0.2, wear: { color: '#33251a', amount: 0.65, scale: 0.9 } },
  carouselRoof: { color: '#7d2d45', roughness: 0.85, wear: { color: '#2b1a1c', amount: 0.6, scale: 1.2 } },
  carouselRoofB: { color: '#a69c8c', roughness: 0.75, wear: { color: '#4a3a2a', amount: 0.6, scale: 0.8 } },
  horseA: { color: '#ffffff', roughness: 0.4 },
  horseB: { color: '#ffb3d9', roughness: 0.4 },
  horseC: { color: '#9fe7ff', roughness: 0.4 },
  mannequin: { color: '#f5f0ea', roughness: 0.35 },
  outfitPink: { color: '#ff5fa8', roughness: 0.7 },
  outfitTeal: { color: '#19b8b0', roughness: 0.7 },
  outfitGreen: { color: '#7bd657', roughness: 0.7 },
  clothes1: { color: '#6b6480', roughness: 0.85 },
  clothes2: { color: '#ffb347', roughness: 0.85 },
  tankStand: { color: '#2d3a5a', roughness: 0.4 },
  fishOrange: neon('#ff8a2a', 1.2),
  fishYellow: neon('#ffe14a', 1.2),
  wafer: { color: '#d9a35a', roughness: 0.7 },
  scoopPink: { color: '#ff9fc8', roughness: 0.6 },
  scoopMint: { color: '#a8f0d0', roughness: 0.6 },
  scoopVanilla: { color: '#fff3d6', roughness: 0.6 },
  scoopChoc: { color: '#6b3f2a', roughness: 0.6 },
  shoeRed: { color: '#ff4a4a', roughness: 0.5 },
  shoeBlue: { color: '#4a7aff', roughness: 0.5 },
  shoeWhite: { color: '#f8f8f8', roughness: 0.5 },
  stick: { color: '#ffffff', roughness: 0.4 },
  candyPink: { color: '#ff6fb5', roughness: 0.3 },
  candyBlue: { color: '#4fc3ff', roughness: 0.3 },
  candyYellow: { color: '#ffd84a', roughness: 0.3 },
  candyGreen: { color: '#6ee06e', roughness: 0.3 },
  candyRed: { color: '#ff4a5a', roughness: 0.3 },
  bookRed: { color: '#c0392b', roughness: 0.8 },
  bookBlue: { color: '#2e5cb8', roughness: 0.8 },
  bookGreen: { color: '#2f8f4e', roughness: 0.8 },
  bookYellow: { color: '#e0b030', roughness: 0.8 },
  fur: { color: '#b5764a', roughness: 0.95 },
  furLight: { color: '#e8c39a', roughness: 0.95 },
  basketball: { color: '#ff8a2a', roughness: 0.7 },
  stage: { color: '#3a2a5a', roughness: 0.5 },
  piano: { color: '#15151a', roughness: 0.2, metalness: 0.3 },
  speaker: { color: '#22222a', roughness: 0.6 },
  gadgetTable: { color: '#f4f4f8', roughness: 0.25 },
  screen: { color: '#4d8fa3', emissive: '#2f7f99', emissiveIntensity: 0.9 },
  cabinetA: { color: '#3a1f7a', roughness: 0.4 },
  cabinetB: { color: '#7a1f5a', roughness: 0.4 },
  popcornRed: { color: '#e8303a', roughness: 0.5 },
  popcorn: { color: '#fff1b0', emissive: '#ffd060', emissiveIntensity: 0.5 },
  posterA: neon('#ff7ad0', 0.9),
  posterB: neon('#7ad8ff', 0.9),
  posterC: neon('#ffd27a', 0.9),
  pad: { color: '#4fc3ff', roughness: 0.8 },
  padB: { color: '#ff6fb5', roughness: 0.8 },
  sofaA: { color: '#c25a8a', roughness: 0.9 },
  sofaB: { color: '#5a8ac2', roughness: 0.9 },
  liftFloor: { color: '#3a3050', roughness: 0.3, metalness: 0.4 },
  eyeBlack: { color: '#111118', roughness: 0.15, metalness: 0.2 },
  liftColumn: { color: '#3b4750', emissive: '#18242c', emissiveIntensity: 0.4, roughness: 0.3, opacity: 0.5 },
  liftGlass: { color: '#d8f0ff', roughness: 0.05, metalness: 0.1, opacity: 0.25 },
  neonPink: neon('#d8417f', 1.5),
  neonPinkStrong: neon('#e8468f', 2),
  neonTealStrong: neon('#14b8b0', 2),
  neonBlue: neon('#3a8fb8', 1.4),
  neonYellow: neon('#d99a2b', 1.4),
  neonGreen: neon('#4fae6b', 1.3),
  neonOrange: neon('#d9682a', 1.5),
  neonPurple: neon('#7a58b0', 1.2),
  neonWhite: neon('#e8dcc0', 1.3),
  carpetTeal: { color: '#275552', roughness: 1, wear: { color: '#142726', amount: 0.6, scale: 1.8, grain: 0.7 } },
  storeWallTeal: { color: '#a3d0cb', texture: { set: 'concrete_wall_006', tile: 3.5 }, wear: { color: '#1f302f', amount: 0.45, streaks: 0.5 } },
  // Unlit tubes and panels: a run-down mall never has every light working.
  neonDead: { color: '#3d3837', roughness: 0.5 },
  ceilLightDead: { color: '#5d5a52', roughness: 0.6, wear: { color: '#2c2822', amount: 0.6, scale: 1 } },
  awningRed: { color: '#7c3a3a', roughness: 0.95, wear: { color: '#2e1d1b', amount: 0.6, scale: 0.7, grain: 0.5 } },
  awningBlue: { color: '#3d5a70', roughness: 0.95, wear: { color: '#1c262e', amount: 0.6, scale: 0.7, grain: 0.5 } },
  duct: { color: '#9b9c9c', metalness: 0.5, texture: { set: 'box_profile_metal_sheet', tile: 1.6 }, wear: { color: '#33241a', amount: 0.55, scale: 1.4 } },
  pipe: { color: '#a88f80', metalness: 0.4, texture: { set: 'rusty_metal_02', tile: 1 } },
};

/** The shop goods and toys keep their colours, but faded and dusty: greyer, darker, with grime in patches. */
function faded(def: MaterialDef): MaterialDef {
  if (def.texture || def.wear || def.emissive || (def.opacity ?? 1) < 1) return def;
  const c = [1, 3, 5].map((i) => parseInt(def.color.slice(i, i + 2), 16));
  const grey = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const color = `#${c.map((v, i) => Math.round((grey + (v - grey) * 0.62) * [0.68, 0.64, 0.6][i]).toString(16).padStart(2, '0')).join('')}`;
  return { ...def, color, roughness: Math.max(def.roughness ?? 0.85, 0.6), wear: { color: '#2b2520', amount: 0.45, scale: 0.8 } };
}
const MATERIALS: Record<string, MaterialDef> = Object.fromEntries(Object.entries(PALETTE).map(([k, d]) => [k, k === 'boundary' || k === 'eyeBlack' ? d : faded(d)]));

/** The teal store's own colours: the mirrored pieces of the pink store swap to these. */
const TEAL_SWAP: Record<string, string> = {
  carpetPink: 'carpetTeal',
  storeWall: 'storeWallTeal',
  neonPinkStrong: 'neonTealStrong',
  counterPink: 'outfitTeal',
};
const coloured = solids.map((s) => (s.shape !== 'model' && s.id.startsWith('t-') && TEAL_SWAP[s.material] ? { ...s, material: TEAL_SWAP[s.material] } : s));

// Eight lights: the two store ground floors (spawns), the two flag floors, the atrium, and the shop rows above.
// Tired sodium and fluorescent light: pools with dimmer stretches between, bright enough to read players everywhere.
const pointLights: PointLightDef[] = [
  { position: [-35, 3.8, 0], color: '#ffc9b8', intensity: 34, distance: 17 },
  { position: [35, 3.8, 0], color: '#bfe8e0', intensity: 34, distance: 17 },
  { position: [-35, 8.8, 0], color: '#ffc9b8', intensity: 30, distance: 16 },
  { position: [35, 8.8, 0], color: '#bfe8e0', intensity: 30, distance: 16 },
  { position: [0, 3.9, -10.4], color: '#ffb469', intensity: 44, distance: 24 },
  { position: [0, 3.9, 10.4], color: '#ffb469', intensity: 44, distance: 24 },
  { position: [0, 13.6, -12], color: '#c3d2cf', intensity: 44, distance: 24 },
  { position: [0, 13.6, 12], color: '#ffb469', intensity: 44, distance: 24 },
];

/** Soft light shafts down through the skylight. */
const effects: EffectDef[] = [-12, 0, 12].map((x) => ({ kind: 'lightShaft', from: [x, 15, 0], to: [x * 0.8, 1, 0], radius: [3.2, 4.2], color: '#a9bccb', intensity: 0.09 }));

const targets: TargetDef[] = [
  { kind: 'balloon', position: [-6.5, 3.2, -3.5], color: '#ff4fa3' },
  { kind: 'balloon', position: [6.5, 3.2, -3.5], color: '#16b8b0' },
  { kind: 'balloon', position: [-24, 8, -9.5], color: '#ffcf3a' },
  { kind: 'balloon', position: [24, 8, -9.5], color: '#7ad8ff' },
];

const spawnPoints: SpawnPoint[] = SPAWN_HALF.flatMap(([x, z], i) => [
  { id: `pink-${i}`, team: 'pink' as const, position: [x, 0, z] as Vec3, yaw: -Math.PI / 2 },
  { id: `teal-${i}`, team: 'teal' as const, position: [-x, 0, z] as Vec3, yaw: Math.PI / 2 },
]);

/** Free-for-all spawn spots (the floor-2 bridge and every floor): spread over the whole map, mirrored, each facing into the play area. */
const ffaSpawns: SpawnPoint[] = [
  { id: 'ffa-1', position: [0, 5, 0], yaw: 0 },
  { id: 'ffa-2', position: [-37.5, 0, 20.5], yaw: -1.07 },
  { id: 'ffa-3', position: [37.5, 0, 20.5], yaw: 1.07 },
  { id: 'ffa-4', position: [-33.5, 10, -20.5], yaw: -2.12 },
  { id: 'ffa-5', position: [33.5, 10, -20.5], yaw: 2.12 },
  { id: 'ffa-6', position: [-27.5, 5, 0.5], yaw: -1.55 },
  { id: 'ffa-7', position: [27.5, 5, 0.5], yaw: 1.55 },
  { id: 'ffa-8', position: [-13.5, 10, 20.5], yaw: -0.58 },
  { id: 'ffa-9', position: [13.5, 10, 20.5], yaw: 0.58 },
  { id: 'ffa-10', position: [-18.5, 0, -18.5], yaw: -2.36 },
  { id: 'ffa-11', position: [18.5, 0, -18.5], yaw: 2.36 },
];

export const mallMap: GameMap = {
  id: 'mall',
  name: 'Starlight Mall',
  description: 'A run-down mall after dark: three gritty floors round a tall atrium, escalators, glass elevators, shops to hide in.',
  size: SIZE,
  materials: Object.fromEntries(Object.entries(MATERIALS).map(([k, v]) => [k, { ...v, cover: false as const }])),
  theme: {
    // An overcast night seen through the dirty skylight; the mall is lit by its own few working lamps.
    sky: '#10151c',
    fog: { color: '#14161a', near: 30, far: 190 },
    hemisphere: { sky: '#c9cfd0', ground: '#4a4138', intensity: 0.62 },
    // Moonlight from high over the skylight: it lights the atrium and casts the bridges' and ribs' shadows.
    sun: { position: [10, 80, 18], color: '#b9cde0', intensity: 1.1 },
    rimLight: { color: '#8fa6b8', intensity: 0.12 },
    pointLights,
    stars: { count: 150, radius: 300, color: '#9fb0c0' },
    environment: { hdri: 'warehouse', intensity: 0.42 },
    particles: { kind: 'dust', count: 900, color: '#cbbfa8', size: 0.03 },
    // Less of the painterly brush than the other maps, so the concrete and rust read as real; deeper corners.
    post: { aoIntensity: 2.6, aoRadius: 1.6, bloomIntensity: 0.4, bloomThreshold: 0.9, vignette: 0.45, saturation: 0.05, paintStrength: 0.3, paintTexture: 0.12, paintInk: 0.35, paintSplitTone: 0.2 },
  },
  solids: coloured,
  effects,
  spawnPoints,
  targets,
  pickups,
  ffaSpawns,
  flags: { pink: [-35.5, 5, 0], teal: [35.5, 5, 0] },
  movers: [elevator('pink'), elevator('teal')],
};
