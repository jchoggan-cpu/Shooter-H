import { boundary, boxAt, coneAt, cylinderAt, groundSlab, prefixIds, ramp } from '../mapBuilders';
import { GAMES } from '../detail/atlas';
import type { CarouselDef } from '../detail/carousel';
import type { EscalatorDef } from '../detail/escalator';
import type { PropDef } from '../detail/propTypes';
import type { CullDef } from '../detail/seen';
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
 * What blocks people is this file's plain solids; most furniture solids are `invisible` (collider only) and drawn by the
 * detailed props standing on them (map.detail, see world/detail/): shelves of goods, machines, signs, railings, the
 * escalators' moving steps and the turning carousel. Move a solid and its prop together (mall.test.ts checks they match).
 *
 * The building is 80 x 44 m inside an 84 m square map; the space outside its walls is just ground nobody can reach.
 */
const SIZE = 84;

/**
 * Shop names (invented; the family may rename them: one edit here). The name is written on the shop's sign in letters
 * the sign can draw (strokeFont.ts) and names the shop's solids (ids). Each row runs west (pink) to east (teal);
 * `theme` picks the interior, `sign` the kind of sign, `glow` its two colours, `icon` its hanging emblem.
 */
const SHOPS = {
  f1North: [
    { name: 'Gills & Grumbles', theme: 'pets', sign: 'neon', glow: ['#4aa8d0', '#e0a040'], icon: 'paw' },
    { name: 'Drippity Scoop', theme: 'icecream', sign: 'script', glow: ['#e8508c', '#58c8e0'], icon: 'cone' },
    { name: 'Wobbly Boot', theme: 'shoes', sign: 'channel', glow: ['#e0783a', '#8a3a1c'], icon: 'shoe' },
  ],
  f1South: [
    { name: 'Gumbleberry', theme: 'candy', sign: 'bulbs', glow: ['#ff70a8', '#58c8e0'], icon: 'candy' },
    { name: 'Mossy Page', theme: 'books', sign: 'lightbox', glow: ['#b8d0a0', '#20301e'], icon: 'book' },
    { name: 'Knotty Nell', theme: 'pretzels', sign: 'script', glow: ['#e8a83a', '#e0603a'], icon: 'pretzel' },
  ],
  f2North: [
    { name: 'Bimbledon Toys', theme: 'toys', sign: 'bulbs', glow: ['#ffcf3a', '#e8508c'], icon: 'block' },
    { name: 'Big Stretch', theme: 'sports', sign: 'channel', glow: ['#68b878', '#1f5a34'], icon: 'ball' },
    { name: 'Wonky Vinyl', theme: 'music', sign: 'neon', glow: ['#9a70e0', '#e8508c'], icon: 'record' },
  ],
  f2South: [
    { name: 'Odd Buttons', theme: 'clothes', sign: 'script', glow: ['#ff6fa8', '#b080f0'], icon: 'shirt' },
    { name: 'Whatsit Shed', theme: 'gadgets', sign: 'lightbox', glow: ['#9ac8d8', '#182a34'], icon: 'gadget' },
    { name: 'Crumb & Dollop', theme: 'bakery', sign: 'channel', glow: ['#e0a060', '#7a3a1c'], icon: 'cake' },
  ],
  f3North: [
    { name: 'Zonkadoo Arcade', theme: 'arcade', sign: 'neon', glow: ['#58e0d0', '#e058c0'], icon: 'joystick' },
    { name: 'Velvet Owl Cinema', theme: 'cinema', sign: 'bulbs', glow: ['#ffd060', '#e8508c'], icon: 'film' },
    { name: 'Ploppity Pit', theme: 'ballpit', sign: 'script', glow: ['#58c0f0', '#ffcf3a'], icon: 'balls' },
  ],
  /** Floor 3's south side is one open food court with stalls along the back. */
  f3South: [
    { name: 'Slurpity', theme: 'stall', sign: 'neon', glow: ['#e8783a', '#e0b040'], icon: 'noodles' },
    { name: 'Oodles of Cheese', theme: 'stall', sign: 'bulbs', glow: ['#ff6a5a', '#e0b040'], icon: 'pizza' },
    { name: 'Crunchaboo', theme: 'stall', sign: 'script', glow: ['#68c878', '#e8c040'], icon: 'tacos' },
  ],
} as const;
type Shop = (typeof SHOPS)[keyof typeof SHOPS][number];
type Theme = (typeof SHOPS)[keyof typeof SHOPS][number]['theme'];
/** Shops whose ceiling light is out (their signs and screens still glow). */
const DARK_SHOPS: ReadonlySet<Theme> = new Set<Theme>(['toys', 'cinema', 'pretzels', 'arcade']);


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

/** Detailed props placed so far; `half` collects those of the mirrored half on their own. */
const props: PropDef[] = [];
let sink = props;
const put = (kind: string, group: string, x: number, y: number, z: number, yaw = 0, o: Partial<PropDef> = {}) => void sink.push({ kind, group, position: [x, y, z], yaw, ...o });
/** A solid that only blocks (a prop is drawn there instead). */
const hidden = (s: Solid): Solid => ({ ...s, invisible: true });

/** The teal store's own colours for the pink store's props. */
const TEAL_PROPS: Record<string, string> = { '#7d3a58': '#2a6a68', '#e8508c': '#22b8b0', '#ff8ab8': '#8af0e8', '#5a1f3a': '#0f4a48', '#8a3034': '#2a6470', '#8a4a66': '#33706e', '#6a3548': '#2a5654' };
/** Props whose front is local +x are turned, not reflected, to face the other way. */
const FACES_X = new Set(['sofa', 'rampSkirt', 'slopeRail']);
/** Builds the pink half's solids and props, and their mirror images for the teal half. */
function halves(build: () => Solid[]): Solid[] {
  const mine: PropDef[] = [];
  sink = mine;
  const solids = build();
  sink = props;
  const swap = (c?: string) => (c && TEAL_PROPS[c]) ?? c;
  for (const p of mine) {
    const yaw = p.yaw ?? 0;
    props.push(
      { ...p, group: `p-${p.group}` },
      {
        ...p,
        group: `t-${p.group}`,
        position: [-p.position[0], p.position[1], p.position[2]],
        yaw: FACES_X.has(p.kind) ? Math.PI - yaw : -yaw,
        color: swap(p.color),
        color2: swap(p.color2),
        text: p.text === STORE_NAMES.pink ? STORE_NAMES.teal : p.text === 'ad0' ? 'ad1' : p.text,
      },
    );
  }
  return bothSides(solids);
}
const STORE_NAMES = { pink: 'Pinkwhistle', teal: 'Tealbottom' };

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

/** A waist-high glass railing along a straight line on a floor; its posts and round rails are a prop. */
function railing(id: string, a: [number, number], b: [number, number], y: number, height = 1.1, dressed = true): Solid[] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return [];
  const yaw = Math.atan2(-dz, dx);
  const cx = (a[0] + b[0]) / 2;
  const cz = (a[1] + b[1]) / 2;
  if (dressed) put('rails', `rails${y}`, cx, y, cz, yaw, { size: [Math.round(len * 1000) / 1000, height, 0] });
  return [{ id, role: 'cover', shape: 'box', material: 'glass', position: [cx, y + height / 2, cz], size: [len, height, 0.08], rotation: [0, yaw, 0], castShadow: false }];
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
      out.push(...railing(`${id}-arc${end > 0 ? 'e' : 'w'}${k}`, p(t0), p(t1), y, 1.1, false));
    }
    put('railsRound', `rails${y}`, end * ATRIUM_HALF_X, y, 0, end > 0 ? 0 : Math.PI, { size: [r, 1.1, 0] });
    put('fasciaRound', `rails${y}`, end * ATRIUM_HALF_X, y, 0, end > 0 ? 0 : Math.PI, { size: [ATRIUM_R, 0, 0], color2: y === FLOORS[1] ? '#7a58b0' : '#3a8fb8' });
  }
  // A moulded lip with a light line under the slab's edge along the straight sides, clear of bridges and lift shafts.
  for (const [side, gaps] of [
    [-1, north],
    [1, south],
  ] as const) {
    let cursor = -ATRIUM_HALF_X;
    for (const [g0, g1] of [...gaps, [ATRIUM_HALF_X, ATRIUM_HALF_X] as [number, number]].sort((a, b) => a[0] - b[0])) {
      if (g0 - cursor > 0.2) put('fascia', `rails${y}`, (cursor + g0) / 2, y, side * ATRIUM_R, side < 0 ? Math.PI : 0, { size: [Math.round((g0 - cursor) * 1000) / 1000, 0, 0], color2: y === FLOORS[1] ? '#7a58b0' : '#3a8fb8' });
      cursor = Math.max(cursor, g1);
    }
  }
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
    out.push(boxAt(`${id}${i}`, 'prop', 'plain', alongX ? x + c : x, alongX ? z : z + c, alongX ? [len, h, width] : [width, h, len], base));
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
  FLOORS.forEach((f, i) => put('liftDoor', `rails${f}`, cx, f, za - 0.03, 0, { size: [doorHalf * 2 + 0.1, 0, 0], variant: i }));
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
  shop: Shop;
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

/** A mannequin (a decoy: from afar it looks like a player): one plain collider under the drawn figure. */
function mannequin(id: string, group: string, x: number, z: number, y: number, yaw: number, color: string, variant: number): Solid[] {
  put('mannequin', group, x, y, z, yaw, { color, variant });
  return [hidden(boxAt(id, 'prop', 'plain', x, z, [0.44, 1.8, 0.3], y))];
}

/** Which stroke of a sign no longer lights (the next one flickers): a run-down mall never has every tube working. */
const SIGN_FAULTS: Record<string, number> = { 'Gills & Grumbles': 3, 'Big Stretch': 4, 'Odd Buttons': 3, 'Zonkadoo Arcade': 5, 'Crumb & Dollop': 8 };

/** Each shop's hung ceiling: finish, field and battens. */
const CEILINGS: Record<Theme, [string, string, string]> = {
  pets: ['tiles', '#7e8c86', '#3a4a48'],
  icecream: ['tiles', '#b09c98', '#6a4652'],
  shoes: ['planks', '#7a6248', '#33241a'],
  candy: ['tiles', '#a88a98', '#6a3a58'],
  books: ['planks', '#6a5844', '#2a2018'],
  pretzels: ['planks', '#8a6e4c', '#4a3422'],
  toys: ['tiles', '#7f8f9c', '#3a5570'],
  sports: ['planks', '#7c8478', '#38463c'],
  music: ['dark', '#2a2434', '#4a3a60'],
  clothes: ['planks', '#94867a', '#5a4238'],
  gadgets: ['tiles', '#6e7a80', '#2a343a'],
  bakery: ['planks', '#a08c70', '#5a4028'],
  arcade: ['dark', '#171226', '#2e2450'],
  cinema: ['dark', '#3a2024', '#7a5a2a'],
  ballpit: ['tiles', '#7a98a0', '#2f5a70'],
  stall: ['tiles', '#8a7a68', '#4a3a2e'],
};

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
    const wallZ = slot.front - slot.dir * 0.15;
    const yaw = slot.dir > 0 ? 0 : Math.PI;
    const row = `front-${slot.id}`;
    const { shop } = slot;
    put('shopfront', row, slot.cx, slot.y, slot.front, yaw, { size: [slot.width, top - slot.y, 0], color: ['#4e4238', '#3f4a48', '#54403c'][Math.round(slot.cx / 20) + 1], color2: shop.sign === 'neon' ? '#8a8d92' : '#a8803c' });
    put('sign', row, slot.cx, slot.y + 3.34, wallZ, yaw, { size: [Math.min(6.8, 2.4 + shop.name.length * 0.38), 0, 0], text: shop.name, style: shop.sign, color: shop.glow[0], color2: shop.glow[1], variant: SIGN_FAULTS[shop.name] });
    put('blade', row, slot.cx - slot.dir * 4.05, slot.y + 3.0, wallZ - slot.dir * 0.12, yaw, { text: `icon-${shop.icon}`, color: shop.glow[0] });
    // Its light lies on the polished floor outside.
    put('sheen', row, slot.cx, slot.y, slot.front - slot.dir * 2.3, yaw, { size: [9, 0, 4.2], color: shop.glow[0] });
    // Posters on the piers between shops.
    put('poster', row, slot.cx + slot.dir * 8.95, slot.y + 1.75, wallZ - slot.dir * 0.02, yaw, { size: [0.9, 1.35, 0], style: 'ad', variant: Math.abs(Math.round(slot.cx)) + Math.round(slot.y / 5) + (slot.dir > 0 ? 1 : 0) });
  }
  // A ceiling light panel inside (out in DARK_SHOPS).
  const { box } = frame(slot);
  out.push(box('ceilLight', 'decor', DARK_SHOPS.has(slot.theme) ? 'ceilLightDead' : 'ceilLight', 0, slot.depth / 2, [slot.width - 6, 0.05, 1.1], top - slot.y - 0.06));
  const [style, color, color2] = CEILINGS[slot.theme];
  put('ceiling', slot.id, slot.cx, top, slot.front + slot.dir * (slot.depth / 2 + 0.15), slot.dir > 0 ? 0 : Math.PI, { size: [slot.width - 0.36, 0, slot.depth - 0.02], style, color, color2 });
  out.push(...interior(slot));
  return out;
}

/** The furniture of each shop theme, in the shop's local frame (see frame): hidden colliders with the props drawn on them. */
function interior(slot: ShopSlot): Solid[] {
  const { box, cyl, ball, at } = frame(slot);
  const D = slot.depth;
  const top = slot.y === FLOORS[2] ? ROOF_Y - FLOORS[2] : 5 - SLAB_T;
  const out: Solid[] = [];
  /** Props face the shop's door; `turn` turns them from that. In a shop north of its front -π/2 faces -u, π/2 faces +u. */
  const facing = slot.dir > 0 ? 0 : Math.PI;
  const prop = (kind: string, u: number, v: number, o: Partial<PropDef> = {}, base = 0, turn = 0) => {
    const [x, z] = at(u, v);
    put(kind, slot.id, x, slot.y + base, z, facing + turn, o);
  };
  const solidBox = (id: string, u: number, v: number, size: Vec3, base = 0) => out.push(hidden(box(id, 'prop', 'plain', u, v, size, base)));
  const solidCyl = (id: string, u: number, v: number, r: number, h: number, base = 0) => out.push(hidden(cyl(id, 'prop', 'plain', u, v, r, h, base)));
  /** v of something flat on the shop's back wall (its middle, `th` thick). */
  const onWall = (th: number) => D + 0.15 - th / 2;
  const counter = (id: string, u: number, v: number, len: number, o: Partial<PropDef> = {}, till = true) => {
    solidBox(id, u, v, [len, 1.14, 0.8]);
    prop('counter', u, v, { size: [len, 1.1, 0.8], ...o });
    if (till) prop('register', u + len / 2 - 0.45, v, {}, 1.15);
  };
  const shelf = (id: string, u: number, v: number, w: number, h: number, d: number, goods: string, style?: 'wall', turn = 0) => {
    const across = Math.abs(Math.sin(turn)) > 0.5;
    solidBox(id, u, v, across ? [d, h, w] : [w, h, d]);
    prop('shelf', u, v, { size: [w, h, d], color2: goods, style, variant: Math.round(Math.abs(u * 3 + v)) }, 0, turn);
  };
  const table = (id: string, u: number, v: number, color = '#8a3a36') => {
    const [x, z] = at(u, v);
    out.push(...cafeSolids(`${slot.id}-${id}`, x, z, slot.y));
    prop('cafe', u, v, { color, variant: Math.abs(Math.round(u + v)) % 2 });
  };
  const mq = (id: string, u: number, v: number, color: string, variant: number, turn = 0) => {
    const [x, z] = at(u, v);
    out.push(...mannequin(`${slot.id}-${id}`, slot.id, x, z, slot.y, facing + turn, color, variant));
  };
  /** The whole room's floor. */
  const floor = (kind: 'floor' | 'carpet', o: Partial<PropDef> = {}) => prop(kind, 0, D / 2 + 0.15, { size: [slot.width - 0.36, 0, D - 0.02], ...o });
  /** Panelled walls in the shop's own colours: the back and both sides (`back` false where a door is). */
  const walls = (style: string, color: string, color2: string, back = true) => {
    const h = top - 0.02;
    if (back) prop('wallDress', 0, D + 0.15, { size: [slot.width - 0.32, h, 0], color, color2, style });
    for (const s of [-1, 1]) prop('wallDress', s * (slot.width / 2 - 0.17), D / 2 + 0.15, { size: [D - 0.04, h, 0], color, color2, style }, 0, (-s * slot.dir * Math.PI) / -2);
  };
  const lamps = (us: number[], v: number, drop: number, color: string, out_ = -1) => us.forEach((u, i) => prop('pendant', u, v, { size: [0, drop, 0], color, variant: i === out_ ? 1 : 0 }, top));

  switch (slot.theme) {
    case 'pets':
      floor('floor', { color: '#2f3a3c', color2: '#7c8a84' });
      walls('tiles', '#33504e', '#7a8a5a');
      // Fish tanks on stands: head-high, glowing water.
      for (const [i, u] of [-6.5, -0.5].entries()) {
        solidBox(`tank${i}`, u, 3.6, [3, 1.64, 0.9]);
        prop('tank', u, 3.6, { size: [3, 0.8, 0.9] });
      }
      solidBox('tankBack', 0, D - 0.6, [12, 2.19, 0.9]);
      prop('tank', 0, D - 0.6, { size: [12, 0.9, 0.9], variant: 1 });
      solidCyl('cage', 7.5, 2.5, 0.56, 2.1);
      prop('cage', 7.5, 2.5);
      counter('till', -7.5, 6.5, 2.4, { color: '#4a5a4a' });
      shelf('feed', 9.5, 7.2, 2.6, 1.9, 0.5, 'jars', 'wall', -Math.PI / 2);
      break;
    case 'icecream':
      floor('floor', { color: '#6a3a48', color2: '#b0a490' });
      walls('diamonds', '#8a5a68', '#c0a890');
      counter('counter', 0, D - 2, 9, { color: '#8a4a62' });
      prop('tubs', -0.7, D - 2.02, { size: [6.8, 0, 0] }, 1.15);
      prop('menuBoard', 0, onWall(0.1), { size: [4.4, 1.7, 0], text: 'icecream' }, 2.7);
      lamps([-3, 0, 3], D - 2, 1.3, '#a8506e');
      for (const [i, [u, v]] of [[-6, 2.5], [6, 2.5], [-3, 5], [3, 5]].entries()) table(`t${i}`, u, v, ['#a84a68', '#3f7a78'][i % 2]);
      // The giant cone and its scoops.
      solidCyl('cone', -8, D - 1.6, 0.62, 2.2);
      out.push(hidden(ball('scoop', 'prop', 'plain', -8, D - 1.6, 0.8, 2.55)));
      out.push(hidden(ball('scoop2', 'prop', 'plain', -8, D - 1.6, 0.6, 3.25)));
      prop('giantCone', -8, D - 1.6);
      break;
    case 'shoes':
      floor('floor', { style: 'planks', color: '#33241a' });
      walls('panels', '#5a4a3a', '#9a6a3a');
      shelf('rack1', -3.5, 3, 7, 1.3, 0.6, 'shoes');
      shelf('rack2', 3.5, 6, 7, 1.3, 0.6, 'shoes');
      for (let i = 0; i < 3; i++) {
        solidBox(`bench${i}`, -7 + i * 7, D - 1.2, [2, 0.45, 0.6]);
        prop('bench', -7 + i * 7, D - 1.2, { size: [2, 0.45, 0.6], color: '#7a3a34' });
      }
      shelf('wallShelf', 0, D - 0.06, 16, 2.2, 0.4, 'shoes', 'wall');
      counter('till', 7.6, 3.2, 2, { color: '#5a4636' });
      mq('mq1', 5.4, 1.9, '#7d7466', 1);
      lamps([-5, 0, 5], 4.6, 1.0, '#8a4a2a', 1);
      break;
    case 'candy':
      floor('floor', { color: '#8a4a62', color2: '#c0b098' });
      walls('stripes', '#6a3a58', '#c08aa0');
      for (const [i, u] of [-7, 0, 7].entries()) {
        solidCyl(`pop${i}`, u, 2.2, 0.1, 1.85);
        out.push(hidden({ ...cyl(`pop${i}-disc`, 'prop', 'plain', u, 2.2, 0.55, 0.18, 2.26), rotation: [Math.PI / 2, 0, 0] }));
        prop('lolly', u, 2.2, { color: ['#c8507e', '#3f88b8', '#c87a2e'][i] });
      }
      for (let i = 0; i < 4; i++) {
        solidBox(`bin${i}`, -6 + i * 4, 4.6, [1.4, 1.1, 1.0]);
        prop('sweets', -6 + i * 4, 4.6, { color: ['#a84468', '#a87a2a', '#33708c', '#4a7a44'][i], variant: i });
      }
      solidCyl('gumball-stand', 8.5, D - 1.2, 0.4, 1.0);
      out.push(hidden(ball('gumball', 'prop', 'plain', 8.5, D - 1.2, 0.6, 1.5)));
      prop('gumball', 8.5, D - 1.2);
      counter('till', -1, D - 1, 4, { style: 'glass', color: '#7a3450', color2: 'jars' });
      shelf('jars', -7, D - 0.1, 4.6, 2.2, 0.45, 'jars', 'wall');
      shelf('jars2', 5, D - 0.1, 3.4, 2.2, 0.45, 'jars', 'wall');
      break;
    case 'books':
      floor('floor', { style: 'planks', color: '#2c2018' });
      walls('panels', '#3a4a38', '#8a6a3a', false);
      for (const [i, u] of [-6, 6].entries()) {
        shelf(`case${i}`, u, 2.3, 5, 2.0, 0.6, 'books');
        shelf(`caseB${i}`, u, 4.8, 5, 2.0, 0.6, 'books');
      }
      solidBox('reading', 0, 3.2, [2.6, 0.75, 1.2]);
      prop('readingTable', 0, 3.2, { size: [2.6, 0.75, 1.2], color: '#5a3a24' });
      solidBox('beanbag1', -1.8, 5.2, [0.95, 0.6, 0.95]);
      prop('beanbag', -1.8, 5.2, { color: '#3c5f86' }, 0, 0.5);
      solidBox('beanbag2', 1.9, 5.3, [0.95, 0.6, 0.95]);
      prop('beanbag', 1.9, 5.3, { color: '#8a5030' }, 0, -0.6);
      // The staff door is at the back in the middle: keep it clear.
      for (const u of [-6, 6]) shelf(`wallCase${u}`, u, D - 0.06, 6, 2.2, 0.4, 'books', 'wall');
      lamps([-6, 0, 6], 3.4, 1.2, '#2f5a40', 2);
      break;
    case 'pretzels':
      floor('floor', { color: '#4a3628', color2: '#a08c6c' });
      walls('slats', '#6a4a30', '#b08a50');
      counter('counter', 0, D - 1.6, 8, { style: 'glass', color: '#6b4428', color2: 'bread' });
      prop('menuBoard', 2.6, onWall(0.1), { size: [3.4, 1.5, 0], text: 'pretzels' }, 2.6);
      prop('pretzel', -2.4, onWall(0.24), { size: [1.7, 0, 0] }, 1.75);
      for (const [i, [u, v]] of [[-6.5, 2.5], [6.5, 2.5], [-6.5, 5], [6.5, 5]].entries()) table(`t${i}`, u, v, '#7a4a24');
      solidCyl('pot', 0, 3, 0.5, 0.8);
      prop('planter', 0, 3, { size: [0.5, 0.8, 0] });
      break;
    case 'toys':
      floor('floor', { color: '#34506a', color2: '#a08a52' });
      walls('diamonds', '#3a5570', '#c0923a');
      // The giant teddy bear, sitting in the middle.
      out.push(hidden(ball('teddy-body', 'prop', 'plain', 0, 5.5, 1.2, 1.2)));
      out.push(hidden(ball('teddy-head', 'prop', 'plain', 0, 5.5, 0.85, 3.0)));
      for (const s of [-1, 1]) solidBox(`teddy-leg${s}`, s * 0.8, 4.55, [0.9, 0.9, 1.3]);
      prop('teddy', 0, 5.5);
      solidCyl('rocket', -7.5, 5.5, 0.5, 2.4);
      prop('rocket', -7.5, 5.5);
      // (this shop lies north of its front, so the train's local +x runs toward -u)
      solidBox('train', 4.4, 2.2, [1.6, 0.92, 0.8]);
      solidBox('train-cab', 3.86, 2.2, [0.6, 0.55, 0.8], 0.92);
      solidBox('train-car', 2.5, 2.2, [1.4, 0.7, 0.8]);
      prop('train', 4.4, 2.2);
      out.push(hidden(ball('bouncy', 'prop', 'plain', -3.2, 3.0, 0.6, 0.6)));
      prop('bigBall', -3.2, 3.0, { size: [0.6, 0, 0] });
      // Toy blocks stacked as cover.
      for (const [i, [u, v, color, base]] of ([[-7, 2.5, '#b8453c', 0], [-6, 2.5, '#3c6a9c', 0], [-6.5, 2.5, '#c98a2e', 0.98], [7, 3, '#3f7f58', 0], [7, 3, '#b05a80', 0.98]] as const).entries()) {
        solidBox(`block${i}`, u, v, [0.98, 0.98, 0.98], base);
        prop('toyBlock', u, v, { color, variant: i }, base, base ? 0.12 : 0);
      }
      shelf('shelf', 6, D - 0.2, 6, 2.0, 0.6, 'toys', 'wall');
      shelf('shelf2', -5.6, D - 0.2, 6, 2.0, 0.6, 'toys', 'wall');
      counter('till', 7.4, 5.6, 2.4, { color: '#8a5a24' });
      break;
    case 'sports':
      floor('floor', { style: 'planks', color: '#3a2818' });
      walls('boards', '#3a5a44', '#a0a08a');
      shelf('balls', -5, 3, 6, 1.4, 0.6, 'balls');
      out.push(hidden(ball('bigball', 'prop', 'plain', 5, 3, 1.0, 1.0)));
      prop('bigBall', 5, 3, { size: [1, 0, 0], style: 'hoop' });
      for (let i = 0; i < 2; i++) {
        solidBox(`tread${i}`, -4 + i * 8, 6.3, [0.84, 0.26, 1.9]);
        solidBox(`tread${i}-post`, -4 + i * 8, 7.05, [0.88, 1.3, 0.4]);
        prop('treadmill', -4 + i * 8, 6.3);
      }
      mq('mq1', 0, 5, '#6f7468', 1);
      mq('mq2', 8, 6.5, '#9a8a68', 0, 0.4);
      prop('wallHoop', 0, onWall(0.06), {}, 3.1);
      shelf('kit', -6.6, D - 0.1, 5.4, 2.0, 0.45, 'shoes', 'wall');
      shelf('kit2', 6.6, D - 0.1, 5.4, 2.0, 0.45, 'folded', 'wall');
      break;
    case 'music':
      floor('floor', { color: '#241c2c', color2: '#5a4a66' });
      walls('slats', '#3a2c48', '#8a5aa8');
      // Drum kit on a little stage, a piano, speakers, guitars and crates of records.
      out.push(box('stage', 'prop', 'stage', 4, D - 2.2, [7, 0.35, 3.4]));
      solidCyl('drums', 4, D - 2.1, 0.95, 0.95, 0.35);
      prop('drums', 4, D - 2.1, {}, 0.35);
      solidBox('piano', -4, 4.2, [1.7, 1.1, 0.75]);
      solidCyl('stool', -4, 3.38, 0.22, 0.56);
      prop('piano', -4, 4.0);
      for (const [i, u] of [-8, 8].entries()) {
        solidBox(`speaker${i}`, u, 2.5, [1, 1.6, 0.9]);
        prop('speaker', u, 2.5);
      }
      prop('guitars', -5, onWall(0.12), { size: [8.2, 0, 0] }, 0.75);
      solidBox('crates', 4, 3.1, [3.2, 0.95, 0.9]);
      prop('crates', 4, 3.1, { size: [3.2, 0.85, 0.9] });
      for (const [i, u] of [2, 6].entries()) prop('poster', u, onWall(0.08), { size: [1.2, 1.8, 0], style: 'ad', variant: i + 1 }, 2.6);
      break;
    case 'clothes':
      floor('floor', { style: 'planks', color: '#33241a' });
      walls('stripes', '#6a4252', '#b08a6a');
      for (const [i, v] of [2.6, 5.4].entries()) {
        solidBox(`rack${i}`, -4, v, [5, 1.58, 0.5]);
        prop('rail', -4, v, { size: [5, 1.58, 0], variant: i });
      }
      solidBox('rack2', 3, 3.2, [0.5, 1.58, 3]);
      prop('rail', 3, 3.2, { size: [3, 1.58, 0], variant: 4 }, 0, Math.PI / 2);
      // Fitting rooms along the back: booths with curtains (open fronts face the shop).
      for (let i = 0; i < 3; i++) {
        const u = 3 + i * 2.2;
        solidBox(`fit${i}-wall`, u - 1.1, D - 1.1, [0.12, 2.3, 2.2]);
        prop('booth', u, D - 1.1, { color: i % 2 ? '#33706e' : '#8a3a5c', variant: i === 2 ? 1 : 0 });
      }
      solidBox('fit-wallEnd', 3 + 3 * 2.2 - 1.1, D - 1.1, [0.12, 2.3, 2.2]);
      mq('mq1', -8, 2.5, '#a08c70', 1, -0.3);
      mq('mq2', -8, 5, '#6a6f60', 0);
      mq('mq3', 0, 2, '#857a6c', 2, 0.25);
      shelf('folded', -5.5, D - 0.1, 6, 2.0, 0.45, 'folded', 'wall');
      solidCyl('hats', 0.2, 6.2, 0.3, 1.7);
      prop('hatTree', 0.2, 6.2);
      counter('till', -1, D - 1.4, 2.2, { color: '#5a3a4a' });
      break;
    case 'gadgets':
      floor('floor', { color: '#25292e', color2: '#4a5056' });
      walls('panels', '#34424c', '#5a98b0');
      for (const [i, [u, v]] of [[-5, 3], [5, 3], [0, 6]].entries()) {
        solidBox(`table${i}`, u, v, [3, 0.95, 1.4]);
        prop('gadgetTable', u, v, { size: [3, 0.95, 1.4], variant: i });
      }
      for (let i = 0; i < 4; i++) prop('tv', -6 + i * 4, onWall(0.07), { size: [3, 1.7, 0], variant: i }, 2.45);
      for (const u of [-7.2, 7.2]) shelf(`shelf${u}`, u, 6.4, 3, 1.8, 0.6, 'gadgets');
      lamps([-5, 0, 5], 4.4, 1.0, '#33424c');
      break;
    case 'bakery':
      floor('floor', { color: '#5a3a2a', color2: '#b8a88a' });
      walls('tiles', '#7a5a40', '#c0a070');
      counter('counter', 0, D - 1.8, 10, { style: 'glass', color: '#7a5030', color2: 'bread' });
      prop('cakes', -0.7, D - 1.8, { size: [8.4, 0, 0] }, 1.15);
      prop('menuBoard', 0, onWall(0.1), { size: [4.4, 1.7, 0], text: 'bakery' }, 2.7);
      solidCyl('bigcake', 6, 3, 1.0, 0.85);
      solidCyl('bigcake2', 6, 3, 0.72, 0.62, 0.85);
      solidCyl('bigcake3', 6, 3, 0.42, 0.3, 1.47);
      prop('bigCake', 6, 3);
      table('t0', -2, 3, '#7a4a30');
      table('t1', 1.5, 5, '#7a4a30');
      lamps([-3.5, 0, 3.5], D - 1.8, 1.4, '#7a4a28');
      break;
    case 'arcade': {
      floor('carpet');
      walls('neon', '#1f1a3a', '#e058c0');
      const cabinet = (id: string, kind: string, u: number, v: number, size: Vec3, o: Partial<PropDef> = {}, turn = 0) => {
        const across = Math.abs(Math.sin(turn)) > 0.5;
        solidBox(id, u, v, across ? [size[2], size[1], size[0]] : size);
        prop(kind, u, v, o, 0, turn);
      };
      // Four upright games in a row, back to back with four more.
      for (let i = 0; i < 4; i++) {
        cabinet(`cab0${i}`, 'upright', -7.5 + i * 2.2, 6.2, [0.9, 1.9, 0.8], { variant: i });
        if (i > 0) cabinet(`cab1${i}`, 'upright', -7.5 + i * 2.2, 7.02, [0.9, 1.9, 0.8], { variant: (i + 4) % GAMES.length }, Math.PI);
      }
      for (const [i, u] of [0.5, 1.75, 3.0].entries()) {
        solidBox(`racer${i}`, u, 2.55, [0.9, 1.12, 1.0]);
        solidBox(`racer${i}-screen`, u, 3.49, [0.9, 1.78, 0.9]);
        prop('racer', u, 3, { color: ['#a82a24', '#2a5a9a', '#b8801c'][i] });
      }
      for (const [i, u] of [4.6, 5.9].entries()) {
        solidBox(`pin${i}`, u, 2.8, [0.74, 1.05, 1.3]);
        solidBox(`pin${i}-back`, u, 3.46, [0.76, 1.85, 0.28]);
        prop('pinball', u, 2.9, { color: ['#45206a', '#7a2a20'][i] });
      }
      // Four more against the back wall, facing the room.
      for (let i = 0; i < 4; i++) cabinet(`cab2${i}`, 'upright', -5.6 + i * 1.08, D - 0.28, [0.9, 1.9, 0.8], { variant: (i * 2 + 3) % GAMES.length });
      cabinet('whack', 'whack', -2.4, 2.8, [1.1, 1.9, 1.0]);
      cabinet('claw0', 'claw', 8, 6.5, [1.4, 2.1, 1.4]);
      cabinet('claw1', 'claw', 8.9, 3.2, [1.4, 2.1, 1.4], { color: '#1f6a74' }, -Math.PI / 2);
      cabinet('puck', 'puck', 3.6, 5.9, [1.3, 0.85, 2.4], {}, Math.PI / 2);
      for (const [i, v] of [7.9, 8.98].entries()) {
        solidBox(`hoops${i}`, -8.35, v, [1.46, 1.0, 1.0]);
        solidBox(`hoops${i}-back`, -9.44, v, [0.72, 2.36, 1.0]);
        prop('hoops', -8.72, v, { color: ['#b8501c', '#2f5a8a'][i] }, 0, Math.PI / 2);
      }
      cabinet('changer', 'changer', -0.4, D - 0.1, [0.6, 1.5, 0.4]);
      // A dance machine: a lit stage and its tall screen.
      solidBox('dance', -6, 2.6, [2.2, 0.25, 1.8]);
      solidBox('dance-screen', -6, 3.72, [2.0, 2.4, 0.42]);
      prop('dance', -6, 3);
      // The prize counter at the back, soft toys behind.
      counter('prizes', 3, D - 1.2, 4, { style: 'glass', color: '#4a2a6a', color2: 'toys' });
      shelf('prizeShelf', 7.4, D - 0.1, 4, 2.2, 0.45, 'toys', 'wall');
      // Neon loops, bars and ducts overhead, hanging signs, and the coloured light they throw (drawn, no lamps).
      prop('arcadeLights', 0, D / 2 + 0.15, { size: [slot.width - 0.6, 0, D - 0.6] }, top - 0.04);
      prop('hangSign', -4.6, 4.4, { size: [2.0, 0.85, 0], text: 'PLAY', color: '#ffd23a', color2: '#ff5ac0' }, top - 0.04);
      prop('hangSign', 4.4, 4.4, { size: [2.0, 0.85, 0], text: 'WIN', color: '#58e0f0', color2: '#ffb03a' }, top - 0.04);
      for (const [i, u] of [-7, -2.4, 2.4, 7].entries()) prop('wash', u, D + 0.15, { size: [5, 3.6, 0], color: ['#ff5ac0', '#58c0f0', '#a060ff', '#ff8a3a'][i], variant: 20 }, 2.5);
      for (const s of [-1, 1]) for (const [i, v] of [2.6, 7].entries()) prop('wash', s * (slot.width / 2 - 0.17), v, { size: [4.6, 3.6, 0], color: ['#58c0f0', '#ff5ac0', '#ffb03a', '#a060ff'][i + (s > 0 ? 2 : 0)], variant: 20 }, 2.5, (-s * slot.dir * Math.PI) / -2);
      for (const [i, [u, v]] of [[-6, 4.4], [0, 4.6], [6, 4.6], [-3.4, 8], [3, 7]].entries()) prop('sheen', u, v, { size: [5, 0, 3.4], color: ['#ff5ac0', '#58c0f0', '#ffb03a', '#a060ff', '#58e0d0'][i] });
      break;
    }
    case 'cinema':
      floor('carpet');
      walls('panels', '#5a1f2c', '#b08a3e');
      // Ticket counter, the giant popcorn machine, queue ropes and posters.
      counter('tickets', 0, D - 1.8, 7, { color: '#6a2434' });
      prop('register', -2.9, D - 1.8, {}, 1.15);
      prop('menuBoard', 0, onWall(0.1), { size: [5, 1.9, 0], text: 'cinema' }, 3.0);
      solidBox('popcorn', -6.5, 4.5, [1.6, 2.4, 1.2]);
      prop('popcornCart', -6.5, 4.5);
      for (let i = 0; i < 2; i++) {
        solidBox(`queue${i}`, 3.5, 2.5 + i * 2, [5, 0.95, 0.1]);
        prop('ropes', 3.5, 2.5 + i * 2, { size: [5, 0, 0] });
      }
      for (const [i, u] of [-8.2, -5.2, 5.2, 8.2].entries()) prop('poster', u, onWall(0.05), { variant: i }, 2.3);
      solidBox('sofa', -8.9, 7, [1.0, 1.2, 2.6]);
      prop('sofa', -8.85, 7, { color: '#6a2434' }, 0, slot.dir > 0 ? 0 : Math.PI);
      break;
    case 'ballpit': {
      floor('floor', { color: '#2f4a5a', color2: '#7a8a7a' });
      walls('boards', '#2f5a70', '#c0a040');
      // Low padded walls round a pit full of balls (you wade through them: no colliders inside).
      const [u0, u1, v0, v1] = [-5.5, 5.5, 2, D - 1.5];
      const mid = (v0 + v1) / 2;
      const long = v1 - v0 - 0.4;
      for (const [id, v] of [['n', v0], ['s', v1]] as const) {
        out.push(hidden(box(`pit-${id}`, 'cover', 'plain', 0, v, [u1 - u0, 0.8, 0.4])));
        prop('pad', 0, v, { size: [u1 - u0 + 0.4, 0.8, 0.4], color: '#33708c', color2: '#a84a6e' });
      }
      for (const [id, u] of [['w', u0], ['e', u1]] as const) {
        out.push(hidden(box(`pit-${id}`, 'cover', 'plain', u, mid, [0.4, 0.8, long])));
        prop('pad', u, mid, { size: [long, 0.8, 0.4], color: '#a84a6e', color2: '#33708c' }, 0, Math.PI / 2);
      }
      prop('pitBalls', 0, mid, { size: [u1 - u0 - 0.4, 0.48, long] });
      solidBox('slide', 7.5, v1 - 1, [1.2, 2.2, 1.4]);
      solidBox('slide-chute', 6.2, v1 - 1, [1.5, 0.7, 0.86], 0.55);
      prop('slide', 7.5, v1 - 1, {}, 0, slot.dir > 0 ? 0 : Math.PI);
      for (const [i, v] of [3, 5.4].entries()) {
        solidBox(`bench${i}`, -8.6, v, [0.6, 0.45, 2]);
        prop('bench', -8.6, v, { size: [2, 0.45, 0.6], color: '#33606e' }, 0, Math.PI / 2);
      }
      lamps([-3, 3], mid, 1.6, '#a84a6e');
      break;
    }
    case 'stall': {
      const { glow, icon, sign } = slot.shop;
      const n = SHOPS.f3South.findIndex((s) => s.name === slot.name);
      counter('counter', 0, D - 1.6, 8.6, { color: ['#7a3a22', '#7a2a2a', '#33603a'][n] });
      prop('wallDress', 0, D + 0.15, { size: [slot.width, top - 0.02, 0], color: '#4f3c30', color2: ['#8a5a3a', '#7a4a40', '#4f6a50'][n], style: 'tiles' });
      prop('stallArch', 0, D - 1.6, { size: [8.3, 0, 0], color: glow[0] });
      prop('giantFood', 0, D - 1.6, { variant: n }, 3.36);
      prop('menuBoard', 0, onWall(0.1), { size: [4.2, 1.6, 0], text: icon }, 2.3);
      prop('sign', 0, onWall(0), { size: [6, 0, 0], text: slot.name, style: sign, color: glow[0], color2: glow[1] }, 3.7);
      shelf('back', -3.6, D - 0.06, 2.4, 1.9, 0.4, 'jars', 'wall');
      shelf('back2', 3.6, D - 0.06, 2.4, 1.9, 0.4, 'mixed', 'wall');
      prop('sheen', 0, D - 3.4, { size: [9, 0, 3.4], color: glow[0] });
      break;
    }
  }
  return out;
}

/** A shop's id: its row and a slug of its name (so ids follow a rename). */
const shopId = (row: string, name: string) => `${row}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** Colliders of a café table and its two chairs. */
const cafeSolids = (id: string, x: number, z: number, y: number): Solid[] => [
  hidden(cylinderAt(id, 'prop', 'plain', x, z, 0.56, 0.78, y)),
  hidden(cylinderAt(`${id}-c1`, 'prop', 'plain', x + 0.95, z, 0.22, 0.45, y)),
  hidden(cylinderAt(`${id}-c2`, 'prop', 'plain', x - 0.95, z, 0.22, 0.45, y)),
];

/** The shop rows: their floor, the way in, and the front and back walls (centre lines). */
const SHOP_ROWS: { key: keyof typeof SHOPS; y: number; dir: 1 | -1; front: number; back: number; open?: boolean }[] = [
  { key: 'f1North', y: FLOORS[0], dir: -1, front: -FRONT_Z, back: -BZ },
  { key: 'f1South', y: FLOORS[0], dir: 1, front: FRONT_Z, back: HALL_WALL_Z - 0.2 },
  { key: 'f2North', y: FLOORS[1], dir: -1, front: -FRONT_Z, back: -BZ },
  { key: 'f2South', y: FLOORS[1], dir: 1, front: FRONT_Z, back: BZ },
  { key: 'f3North', y: FLOORS[2], dir: -1, front: -FRONT_Z, back: -BZ },
  { key: 'f3South', y: FLOORS[2], dir: 1, front: FRONT_Z, back: BZ, open: true },
];

/** Every shop row, west (pink) to east (teal). */
function shops(): Solid[] {
  const out: Solid[] = [];
  const xs = [(-STORE_X + 0.2 - DIVIDER_X) / 2, 0, (STORE_X - 0.2 + DIVIDER_X) / 2];
  const widths = [STORE_X - 0.2 - DIVIDER_X, DIVIDER_X * 2, STORE_X - 0.2 - DIVIDER_X];
  for (const row of SHOP_ROWS) {
    const top = row.y + (row.y === FLOORS[2] ? ROOF_Y - FLOORS[2] : 5 - SLAB_T);
    const depth = Math.abs(row.back - row.front) - 0.15;
    SHOPS[row.key].forEach((s, i) => {
      const slot: ShopSlot = { id: shopId(row.key, s.name), name: s.name, theme: s.theme, shop: s, cx: xs[i], front: row.front, dir: row.dir, depth, width: widths[i], y: row.y };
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
      for (const x of [-20, -DIVIDER_X, 0, DIVIDER_X, 20]) {
        out.push(hidden(span(`${row.key}-pillar${x}`, 'structure', 'plain', x - 0.3, x + 0.3, FRONT_Z - 0.3, FRONT_Z + 0.3, row.y, top)));
        put('pillar', `f3-court${Math.sign(x)}`, x, row.y, FRONT_Z, 0, { size: [0.6, top - row.y, 0], color: '#6a5648', color2: '#d9682a' });
      }
      const tables: Solid[] = [];
      for (const x of [-24, -17, -10, -3, 3, 10, 17, 24])
        for (const [j, z] of [14.5, 17].entries()) {
          if (Math.abs(x) === 3 && j === 0) continue;
          const tz = z + (Math.abs(x) % 2);
          const id = `fc-table${x}-${j}`;
          tables.push(...cafeSolids(id, x, tz, row.y));
          put('cafe', `f3-court${x < -8 ? -1 : x > 8 ? 1 : 0}`, x, row.y, tz, 0, { color: ['#8a3a36', '#3a6a6a', '#8a6a2a'][Math.abs(x) % 3], variant: Math.abs(x + j) % 2 });
          if (j === 1) put('pendant', `f3-court${x < -8 ? -1 : x > 8 ? 1 : 0}`, x, top, tz - 1.2, 0, { size: [0, 2.3, 0], color: ['#6a2f2c', '#2f4a48'][Math.abs(x) % 2], variant: Math.abs(x) === 17 ? 1 : 0 });
        }
      out.push(...tables);
    }
  }
  // Floor 1: the staff hallway behind the south shops, store to store, with one door in the middle.
  out.push(...wall('hall-wall', 'x', HALL_WALL_Z, -STORE_X + 0.2, STORE_X - 0.2, 0, 5 - SLAB_T, [{ at: 0, width: 1.4, kind: 'door', height: 2.5 }], 'shopWall', 0.4));
  out.push(span('hall-floor', 'decor', 'hallFloor', -STORE_X, STORE_X, HALL_WALL_Z + 0.2, BZ, 0.004, 0.012, { castShadow: false }));
  for (let i = 0; i < 6; i++) out.push(span(`hall-light${i}`, 'decor', i % 3 === 1 ? 'ceilLightDead' : 'ceilLight', -25 + i * 10 - 1.5, -25 + i * 10 + 1.5, 20.3, 20.9, 4.5, 4.55));
  put('exitSign', shopId('f1South', SHOPS.f1South[1].name), 0, 2.82, HALL_WALL_Z - 0.2);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Pink half (mirrored for teal): department store, its ramps, escalators
// ---------------------------------------------------------------------------------------------

function storeHalf(): Solid[] {
  const out: Solid[] = [];
  const PINK = '#7d3a58';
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
    // The store's name over the opening, facing the mall.
    put('sign', `store-front${f}`, -STORE_X + 0.2, y + (f === 2 ? 4.05 : 3.76), 0, -Math.PI / 2, { size: [f === 2 ? 7.5 : 6, 0, 0], text: STORE_NAMES.pink, style: f === 2 ? 'script' : 'channel', color: '#ff8ab8', color2: f === 2 ? '#e8508c' : '#5a1f3a' });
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
    out.push(...underRamp(`store-${n}-under`, r.x, r.z, 2.2, run, 5, r.dir, r.base, 5).map(hidden));
    put('rampSkirt', 'store-ramps', r.x, r.base, r.z, r.dir === '-z' ? Math.PI / 2 : -Math.PI / 2, { size: [run, 5, 2.2], color: PINK });
  }
  // Balustrades: r1's open (east) side, r2's east side; handrails on top.
  out.push(alongRamp('store-r1-bal', 'cover', 'glass', -37.45, r1.z, 0.08, run, 5, r1.dir, r1.base, 1.0, 0.5));
  out.push(alongRamp('store-r2-bal', 'cover', 'glass', -35.05, r2.z, 0.08, run, 5, r2.dir, r2.base, 1.0, 0.5));
  put('slopeRail', 'store-ramps', -37.45, r1.base, r1.z, Math.PI / 2, { size: [run, 5, 0] });
  put('slopeRail', 'store-ramps', -35.05, r2.base, r2.z, -Math.PI / 2, { size: [run, 5, 0] });
  // Railings round the openings the ramps come up through.
  out.push(...railing('store-f2-div', [-37.3, STORE_RAMP_HIGH_Z], [-37.3, STORE_RAMP_LOW_Z], FLOORS[1]));
  out.push(...railing('store-f2-end', [-BX, STORE_RAMP_LOW_Z + 0.05], [-37.3, STORE_RAMP_LOW_Z + 0.05], FLOORS[1]));
  out.push(...railing('store-f3-w', [-37.25, STORE_RAMP_HIGH_Z], [-37.25, STORE_RAMP_LOW_Z], FLOORS[2]));
  out.push(...railing('store-f3-e', [-34.95, STORE_RAMP_HIGH_Z], [-34.95, STORE_RAMP_LOW_Z], FLOORS[2]));
  out.push(...railing('store-f3-n', [-37.25, STORE_RAMP_HIGH_Z - 0.05], [-34.95, STORE_RAMP_HIGH_Z - 0.05], FLOORS[2]));

  // Store furniture: floor 1 (spawn floor) keeps the middle clear for the spawns.
  const furn: Solid[] = [];
  const shelving = (id: string, floorNo: number, x: number, z: number, w: number, h: number, d: number, goods: string, variant: number) => {
    // Along the outer wall, its front toward the mall.
    furn.push(hidden(boxAt(id, 'prop', 'plain', x, z, [d, h, w], FLOORS[floorNo])));
    put('shelf', `store${floorNo}`, x, FLOORS[floorNo], z, -Math.PI / 2, { size: [w, h, d], color2: goods, style: 'wall', variant });
  };
  const y1 = FLOORS[0];
  for (const z of [-10, 10]) {
    furn.push(hidden(boxAt(`f1-counter${z}`, 'prop', 'plain', -35, z, [4, 1.14, 1])));
    put('counter', 'store0', -35, y1, z, z > 0 ? 0 : Math.PI, { size: [4, 1.1, 1], style: 'glass', color: PINK, color2: 'hats', variant: z > 0 ? 1 : 6 });
    put('register', 'store0', -33.6, y1 + 1.15, z, z > 0 ? 0 : Math.PI);
  }
  for (const [i, z] of [-15, 14, 17].entries()) furn.push(...mannequin(`f1-mq${i}`, 'store0', -33, z, y1, -Math.PI / 2 + i * 0.3, i % 2 ? '#8a7a62' : '#6f7468', i));
  shelving('f1-display', 0, -38.8, 6, 6, 2.2, 1, 'hats', 2);
  shelving('f1-display2', 0, -38.8, 15, 6, 2.2, 1, 'shoes', 5);
  // Floor 2: the flag floor. Racks and mannequins either side of the flag, which stands at (-35.5, 0).
  const y2 = FLOORS[1];
  const rail = (id: string, x: number, z: number, w: number, along: 'x' | 'z', variant: number) => {
    furn.push(hidden(boxAt(id, 'prop', 'plain', x, z, along === 'x' ? [w, 1.58, 0.5] : [0.5, 1.58, w], y2)));
    put('rail', 'store1', x, y2, z, along === 'x' ? 0 : Math.PI / 2, { size: [w, 1.58, 0], variant });
  };
  for (const [i, z] of [-8, 8].entries()) {
    rail(`f2-rack${i}`, -35.5, z, 4, 'x', i + 1);
    furn.push(...mannequin(`f2-mq${i}`, 'store1', -32.5, z * 0.6, y2, -Math.PI / 2, i ? '#77705f' : '#a08c70', i + 1));
  }
  rail('f2-rack3', -36, 15, 4, 'z', 5);
  rail('f2-rack4', -33, 18.5, 3, 'x', 7);
  shelving('f2-shelf', 1, -39.2, 9, 5, 2.0, 0.6, 'folded', 3);
  furn.push(cylinderAt('f2-podium', 'decor', 'neonPinkStrong', -35.5, 0, 1.4, 0.03, y2 + 0.01));
  // Floor 3: home and furniture: sofas, a bed, a lamp.
  const y3 = FLOORS[2];
  for (const [i, z] of [-8, 0, 8].entries()) {
    furn.push(hidden(boxAt(`f3-sofa${i}`, 'prop', 'plain', -36.5, z, [1.0, 0.8, 2.6], y3)));
    furn.push(hidden(boxAt(`f3-sofa${i}-back`, 'prop', 'plain', -37.15, z, [0.3, 1.3, 2.6], y3)));
    put('sofa', 'store2', -36.5, y3, z, 0, { color: i % 2 ? '#4a6a8a' : '#8a4a66' });
  }
  furn.push(hidden(boxAt('f3-bed', 'prop', 'plain', -35, 15, [2.2, 0.75, 3], y3)));
  put('bed', 'store2', -35, y3, 15, 0, { color: '#8a4a66' });
  furn.push(hidden(cylinderAt('f3-lamp', 'prop', 'plain', -33, 18, 0.18, 1.6, y3)));
  put('lamp', 'store2', -33, y3, 18);
  shelving('f3-shelf', 2, -39.2, 9, 5, 2.0, 0.6, 'books', 4);
  for (const [f, y] of FLOORS.entries()) {
    const top = f === 2 ? ROOF_Y : y + 5 - SLAB_T;
    for (const z of [-5, 5]) put('banner', `store${f}`, -39.45, y + 3.35, z * 0.62, -Math.PI / 2, { size: [1.5, 2.2, 0], variant: 0, text: 'ad0' });
    // The back wall, clear of the ramps in the north corner.
    put('wallDress', `store${f}`, -BX, y, (STORE_RAMP_LOW_Z + 0.3 + BZ) / 2, -Math.PI / 2, { size: [BZ - STORE_RAMP_LOW_Z - 0.4, top - y - 0.02, 0], color: '#6a3548', color2: '#b08a5a', style: ['panels', 'stripes', 'boards'][f] });
    // A hung ceiling over the shop floor (not over the ramps' openings).
    put('ceiling', `store${f}`, -(BX + STORE_X + 0.2) / 2, top, (STORE_RAMP_LOW_Z + 0.3 + BZ) / 2, 0, { size: [BX - STORE_X - 0.3, 0, BZ - STORE_RAMP_LOW_Z - 0.4], color: '#8f8576', color2: '#54483c' });
    for (const z of [-10, 0, 10, 18]) put('downlight', `store${f}`, -32.3, top - 0.035, z, 0, { variant: z === 10 && f === 1 ? 1 : 0 });
  }
  out.push(...furn);
  return out;
}

/** Escalators at the pink end of the atrium: floor 1 -> 2 (north of the axis) and floor 2 -> 3. */
const ESCALATOR_LEGS = [
  { n: 'a', x: ESC_LOW_X, z: ESC_A_Z, dir: '+x', base: FLOORS[0] },
  { n: 'b', x: ESC_HIGH_X, z: ESC_B_Z, dir: '-x', base: FLOORS[1] },
] as const;
/**
 * Their drawn steps, rails and cladding, the same for both teams: at each end the lane from floor 1 runs up and the one
 * between floors 2 and 3 runs down. They carry whoever stands on them (world/escalatorRide.ts).
 */
const escalators: EscalatorDef[] = ESCALATOR_LEGS.flatMap((l) =>
  ([1, -1] as const).map((m): EscalatorDef => ({
    id: `${m > 0 ? 'p' : 't'}-esc-${l.n}`,
    position: [m * l.x, l.base, l.z],
    dir: (l.dir === '+x') === m > 0 ? 1 : -1,
    run: ESC_RUN,
    rise: 5,
    width: 2,
    travel: l.n === 'a' ? 'up' : 'down',
  })),
);
function escalatorsHalf(): Solid[] {
  const out: Solid[] = [];
  for (const l of ESCALATOR_LEGS) {
    out.push(hidden(ramp(`esc-${l.n}`, 'plain', l.x, l.z, 2.0, ESC_RUN, 5, l.dir, l.base)));
    out.push(...underRamp(`esc-${l.n}-truss`, l.x, l.z, 2.4, ESC_RUN, 5, l.dir, l.base, 5).map(hidden));
    for (const s of [-1, 1]) out.push(alongRamp(`esc-${l.n}-bal${s}`, 'cover', 'glass', l.x, l.z + s * 1.07, 0.06, ESC_RUN, 5, l.dir, l.base, 1.0, 0.25));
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

/** Walkway furniture on the pink half (mirrored): barrows, a map board and machines on floor 1, planters and benches above. */
function walkwayHalf(): Solid[] {
  const out: Solid[] = [];
  // Floor 1 barrows, two each side, with striped awnings.
  [-9.5, 9.5].forEach((z, j) =>
    [-8.6, -16].forEach((x, i) => {
      out.push(hidden(boxAt(`kiosk${x}${z}`, 'prop', 'plain', x, z, [2.4, 1.14, 1.2])));
      put('kiosk', `kiosk${i}${z < 0 ? 'n' : 's'}`, x, 0, z, z < 0 ? Math.PI : 0, { color: i ? '#33566e' : '#7c3434', variant: i + j * 2 });
    }),
  );
  out.push(hidden(boxAt('directory', 'prop', 'plain', -12.3, 9.5, [1, 2.1, 0.3])));
  put('directory', 'walk0s', -12.3, 0, 9.5);
  // Floor 2 and 3: planters, benches and litter bins along the walkways.
  for (const [f, y] of [
    [2, FLOORS[1]],
    [3, FLOORS[2]],
  ] as const)
    for (const z of [-10.3, 10.3]) {
      const group = `walk${f - 1}${z < 0 ? 'n' : 's'}`;
      out.push(hidden(cylinderAt(`planter${f}${z}`, 'cover', 'plain', -22, z, 0.6, 0.9, y)));
      put('planter', group, -22, y, z, f, { size: [0.6, 0.9, 0] });
      const bz = z + (z > 0 ? 0.8 : -0.8);
      out.push(hidden(boxAt(`bench${f}${z}`, 'prop', 'plain', -12, bz, [2.2, 0.45, 0.6], y)));
      put('bench', group, -12, y, bz);
      out.push(hidden(cylinderAt(`bin${f}${z}`, 'prop', 'plain', -10.4, bz, 0.27, 0.9, y)));
      put('bin', group, -10.4, y, bz, z > 0 ? 0 : Math.PI);
    }
  // Drinks machines against the store's wall, floors 1 and 3.
  for (const y of [FLOORS[0], FLOORS[2]]) {
    out.push(hidden(boxAt(`vending${y}`, 'prop', 'plain', -29.4, -8.8, [0.8, 1.9, 1.0], y)));
    put('vending', `walk${y / 5}n`, -29.4, y, -8.8, -Math.PI / 2, { color: y ? '#7a2f34' : '#2f5a7a' });
  }
  // Recessed lamps under every ceiling, some out; banners hanging in the round ends of the atrium.
  for (const [f, y] of [FLOORS[1] - SLAB_T, FLOORS[2] - SLAB_T, ROOF_Y].entries())
    for (const x of [-26, -20, -14, -8, -2])
      for (const z of [-11.1, -8.0, 8.0, 11.1]) put('downlight', `walk${f}${z < 0 ? 'n' : 's'}`, x, y, z, 0, { variant: (x + f * 2 + Math.round(z)) % 5 === 0 ? 1 : 0 });
  for (const z of [-4.6, 4.6]) put('banner', 'fountain', -14.2, 8.1, z, z > 0 ? 0.5 : Math.PI - 0.5, { size: [1.5, 2.3, 0], variant: 0 });
  // Floor 1: fountain at the round end of the atrium.
  out.push(hidden(cylinderAt('fountain', 'cover', 'plain', -12.5, 0, 2.2, 0.6)));
  out.push(hidden(cylinderAt('fountain-mid', 'cover', 'plain', -12.5, 0, 0.45, 1.3, 0)));
  put('fountain', 'fountain', -12.5, 0, 0, 0, { shadow: true });
  return out;
}

/**
 * The carousel in the middle of floor 1: a closed ride. One round collider (paint flies between the animals and lands
 * on what is drawn) with a shallow cone where the roof is; carousel.ts draws and turns it inside its fence.
 */
const CAROUSEL_AT: Vec3 = [0, 0, 1.2];
const carousels: CarouselDef[] = [{ id: 'carousel', position: CAROUSEL_AT }];
function carousel(): Solid[] {
  const [cx, , cz] = CAROUSEL_AT;
  return [hidden(cylinderAt('carousel', 'prop', 'plain', cx, cz, 4, 3.5)), hidden(coneAt('carousel-roof', 'prop', 'plain', cx, cz, 4, 0.9, 3.5))];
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
  ...halves(() => [...storeHalf(), ...escalatorsHalf(), ...walkwayHalf(), ...shaft(), ...rubbishHalf()]),
  ...carousel(),
  ...services(),
];

// ---------------------------------------------------------------------------------------------
// Looks
// ---------------------------------------------------------------------------------------------

const neon = (color: string, intensity = 2.2): MaterialDef => ({ color, emissive: color, emissiveIntensity: intensity, cover: false });

const PALETTE: Record<string, MaterialDef> = {
  /** Never seen: colliders whose looks are props. */
  plain: { color: '#808080' },
  boundary: { color: '#000000' },
  outside: { color: '#1c1b1f', roughness: 0.9 },
  // Bare, stained concrete with damp patches that catch the lights (also the ceilings, seen from below).
  // (underneath they stay concrete: that is the ceiling below)
  floorTile: { color: '#b9b2a8', roughness: 0.75, texture: { set: 'dirty_concrete', tile: 3.2, normalScale: 0.5 }, wear: { color: '#1f1c19', amount: 0.5, scale: 3.4, roughness: -0.45 }, tiles: { size: 0.75, color: '#6a5a50', amount: 0.62, joint: '#17120f', roughness: 0.26 } },
  hallFloor: { color: '#a49d92', roughness: 0.8, texture: { set: 'concrete_pavement', tile: 2 }, wear: { color: '#171513', amount: 0.6, scale: 1.8, roughness: -0.4 } },
  ceiling: { color: '#8d877e', texture: { set: 'dirty_concrete', tile: 4 }, wear: { color: '#2a2620', amount: 0.6, scale: 4 } },
  outerWall: { color: '#d8c8b6', texture: { set: 'brick_wall_10' }, wear: { color: '#1d1a17', amount: 0.45, scale: 3, streaks: 0.5 } },
  shopWall: { color: '#e6cdb4', texture: { set: 'painted_brick', tile: 2.2 }, wear: { color: '#2b2620', amount: 0.45, streaks: 0.5 } },
  shopFront: { color: '#8a7d70', roughness: 0.8, texture: { set: 'concrete_wall_006', tile: 3, normalScale: 0.6 }, wear: { color: '#1e1a17', amount: 0.55, scale: 1.6, streaks: 0.55 } },
  storeWall: { color: '#dcb2bc', texture: { set: 'concrete_wall_006', tile: 3.5 }, wear: { color: '#33262a', amount: 0.45, streaks: 0.5 } },
  glass: { color: '#9fb0b0', roughness: 0.22, metalness: 0.1, opacity: 0.2 },
  skyGlass: { color: '#7f8d99', roughness: 0.2, opacity: 0.22 },
  chrome: { color: '#9a9c9d', roughness: 0.42, metalness: 0.75, wear: { color: '#4a3527', amount: 0.55, scale: 0.7, roughness: 0.3 } },
  darkMetal: { color: '#2e2d31', roughness: 0.55, metalness: 0.5 },
  rampFloor: { color: '#8d8587', roughness: 0.75, texture: { set: 'anti_skid_tiles', tile: 1.2, normalScale: 0.8 }, wear: { color: '#1d1a1a', amount: 0.4 } },
  carpetPink: { color: '#65333f', roughness: 1, wear: { color: '#2b1a20', amount: 0.6, scale: 1.8, grain: 0.7 } },
  ceilLight: { color: '#d8d2bd', emissive: '#ffe9bf', emissiveIntensity: 0.75, wear: { color: '#6b5c3c', amount: 0.5, scale: 1.5 } },
  stage: { color: '#3a2a5a', roughness: 0.5 },
  liftFloor: { color: '#3a3050', roughness: 0.3, metalness: 0.4 },
  liftColumn: { color: '#3b4750', emissive: '#18242c', emissiveIntensity: 0.4, roughness: 0.3, opacity: 0.5 },
  liftGlass: { color: '#d8f0ff', roughness: 0.05, metalness: 0.1, opacity: 0.25 },
  neonPink: neon('#d8417f', 1.5),
  neonPinkStrong: neon('#e8468f', 2),
  neonTealStrong: neon('#14b8b0', 2),
  neonBlue: neon('#3a8fb8', 1.4),
  carpetTeal: { color: '#275552', roughness: 1, wear: { color: '#142726', amount: 0.6, scale: 1.8, grain: 0.7 } },
  storeWallTeal: { color: '#a3d0cb', texture: { set: 'concrete_wall_006', tile: 3.5 }, wear: { color: '#1f302f', amount: 0.45, streaks: 0.5 } },
  // Unlit tubes and panels: a run-down mall never has every light working.
  ceilLightDead: { color: '#5d5a52', roughness: 0.6, wear: { color: '#2c2822', amount: 0.6, scale: 1 } },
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
const MATERIALS: Record<string, MaterialDef> = Object.fromEntries(Object.entries(PALETTE).map(([k, d]) => [k, k === 'boundary' ? d : faded(d)]));

/** The teal store's own colours: the mirrored pieces of the pink store swap to these. */
const TEAL_SWAP: Record<string, string> = {
  carpetPink: 'carpetTeal',
  storeWall: 'storeWallTeal',
  neonPinkStrong: 'neonTealStrong',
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

/** What the floors and shop fronts hide (drawing only). */
const seeThrough = (floor: Rect[]): Rect[] => [[-ATRIUM_HALF_X - ATRIUM_R, -ATRIUM_R, ATRIUM_HALF_X + ATRIUM_R, ATRIUM_R], ...withMirror(floor)];
const cull: CullDef = {
  slabs: [
    { y: FLOORS[1] - SLAB_T / 2, holes: seeThrough([escHoleF2, rampHoleF2]) },
    { y: FLOORS[2] - SLAB_T / 2, holes: seeThrough([escHoleF3, rampHoleF3]) },
  ],
  rooms: Object.fromEntries(
    SHOP_ROWS.filter((r) => !r.open).flatMap((r) => SHOPS[r.key].map((s) => [shopId(r.key, s.name), { z: r.front, dir: r.dir, floor: r.y }])),
  ),
};

export const mallMap: GameMap = {
  id: 'mall',
  name: 'Starlight Mall',
  description: 'A run-down mall after dark: three gritty floors round a tall atrium, escalators, glass elevators, shops to hide in.',
  size: SIZE,
  miniMapArea: [-BX, -BZ, BX, BZ],
  levels: FLOORS.map((floor, i) => ({ from: i ? floor - 1 : -10, floor, label: `Floor ${i + 1}` })),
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
  detail: { props, escalators, carousels, cull },
};
