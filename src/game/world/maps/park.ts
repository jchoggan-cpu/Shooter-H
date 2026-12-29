import { slabsAround, tunnelWalls } from '../tunnels';
import { boundary, boxAt, coneAt, cylinderAt, mirrorZ, prefixIds, ramp, seededRandom } from '../mapBuilders';
import type { BallPitDef, BouncePadDef, ClimbDef, GameMap, KitPieceDef, LampDef, SwingerDef, GrassFieldDef, PickupSpot, Rect, ScatterDef, Solid, SolidRole, SpawnPoint, TargetDef, Vec3 } from '../mapTypes';

/**
 * Rainbow Park: a giant playground on a sunny afternoon. Pink's picnic pavilion is at the south end (+z), Teal's at
 * the north; the south half is built once and mirrored across z = 0 (pink materials turn teal), so neither team
 * has an advantage. Pieces that straddle z = 0 are built once, symmetric by construction.
 *
 *  - Middle: the Rainbow Ship, a pirate-ship play structure lying across the map (bow east, stern west) so both
 *    teams face its side. Main deck 2.5 m up, reached by a gangplank from each side; a raised quarter-deck at the
 *    stern (4.6 m, stairs from the main deck) with a tube slide down each side; a crawl-through passage under the
 *    deck on the centre line; low bulwarks as cover with gaps, so whoever holds it can still be painted from below.
 *  - West flank: the splash pad (blue rubber, a mushroom fountain, water jets, low pillars).
 *  - East flank: the sandbox (dune ridges and a big sandcastle fort with a gate each side).
 *  - Between each base and the ship: swings and crawl tubes (west), the merry-go-round (centre), seesaws and a
 *    climbing frame with a ramp and a slide (east), flower planters, two bounce pads (map.bouncePads).
 * The swings, seesaws and merry-go-round are static (the engine has no cheap way to move solids; scatter sway is
 * for scatter models only).
 */
const SIZE = 90;
const HALF = SIZE / 2;

const DECK = 3; // ship main deck
const QD = 5.4; // quarter-deck (7 stair treads of 0.3 m, then 0.3 m up onto it)
const BEAM = 4; // half the ship's width
const PAV_Y = 0.15; // pavilion floor top
/** Crawl tube: inner radius (its centre is this high, so the inside meets the lawn), stave ring radius, stave thickness and width. */
const TUBE = { inner: 0.85, mid: 0.925, thick: 0.15, stave: 0.5 };
/** The crawl tubes on the south half: id, centre x / z, length, the axis they lie along. */
const TUBES: [string, number, number, number, 'x' | 'z'][] = [
  ['tube-a', -15, 12, 3.2, 'x'],
  ['tube-b', -11, 14.2, 3.2, 'z'],
  ['tube-c', -18.8, 14.8, 2.4, 'z'],
];

// Flat decor layers sit just above the lawn at distinct heights so they never z-fight.
const Y_PATH = 0.012;
const Y_RING = 0.016;
const Y_PAD = 0.02;
const Y_SAND = 0.022;

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** A box along the line (x0, z0) → (x1, z1): a rail, a wall or a fence board. */
function seg(id: string, role: SolidRole, material: string, x0: number, z0: number, x1: number, z1: number, height: number, base = 0, thick = 0.2): Solid {
  return {
    id,
    role,
    shape: 'box',
    material,
    position: [(x0 + x1) / 2, base + height / 2, (z0 + z1) / 2],
    size: [thick, height, Math.hypot(x1 - x0, z1 - z0)],
    rotation: [0, Math.atan2(x1 - x0, z1 - z0), 0],
  };
}

/** A flat decor disc (rubber surfaces, sand, pads) lying at height `y`. */
const disc = (id: string, material: string, x: number, z: number, radius: number, y: number): Solid => ({
  id,
  role: 'decor',
  shape: 'cylinder',
  material,
  position: [x, y - 0.01, z],
  radius,
  height: 0.02,
  castShadow: false,
});

/** A flat decor strip (soft rubber path) along x or z. */
const strip = (id: string, x0: number, z0: number, x1: number, z1: number): Solid => ({
  id,
  role: 'decor',
  shape: 'box',
  material: 'rubberPath',
  position: [(x0 + x1) / 2, Y_PATH - 0.01, (z0 + z1) / 2],
  size: [x1 - x0, 0.02, z1 - z0],
  castShadow: false,
});

/** A horizontal cylinder along x (axis 'x') or z. */
const lying = (id: string, role: SolidRole, material: string, x: number, y: number, z: number, radius: number, length: number, axis: 'x' | 'z'): Solid => ({
  id,
  role,
  shape: 'cylinder',
  material,
  position: [x, y, z],
  radius,
  height: length,
  rotation: axis === 'x' ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0],
  ...(role === 'decor' ? { castShadow: true } : {}),
});

/** A tree: only its trunk's collider is a solid (paint passes it to the drawn bark); the drawn tree is in the kit. */
const tree = (id: string, x: number, z: number, s: number): Solid => ({ ...cylinderAt(`${id}-trunk`, 'prop', 'trunk', x, z, 0.3 * s, 3.4 * s), invisible: true });

/** Three greens, so neighbouring trees differ. */
const LEAVES = ['#8fc24f', '#b3c95a', '#6fae55'];
const treeLooks = (x: number, z: number, s: number, k: number): KitPieceDef[] => [
  { kind: `trunk:${k % 2}`, material: 'trunk', position: [x, 0, z], scale: s, yaw: k * 1.9, castShadow: false, low: 'trunkLow' },
  { kind: `crown:${k % 3}`, material: 'leaf', position: [x, 0, z], scale: s, yaw: k * 2.4, tint: LEAVES[(k * 2 + 1) % 3], castShadow: false, low: `crownLow:${k % 3}` },
  // The whole tree's shadow comes from one coarse shape.
  { kind: 'treeShadow:0', material: 'trunk', position: [x, 0, z], scale: s, yaw: k * 2.4, shadowOnly: true, paint: false },
];

/** A rainbow arch over a path, in the x-y plane at depth z: six bands of box segments. */
function rainbowArch(id: string, x: number, z: number): Solid[] {
  const out: Solid[] = [];
  const bands = ['rainbowRed', 'rainbowOrange', 'rainbowYellow', 'rainbowGreen', 'rainbowBlue', 'rainbowPurple'];
  const n = 14;
  bands.forEach((mat, k) => {
    const r = 3.75 - k * 0.24;
    for (let i = 0; i < n; i++) {
      const phi = ((i + 0.5) / n) * Math.PI;
      out.push({
        id: `${id}-b${k}-${i}`,
        role: 'decor',
        castShadow: true,
        shape: 'box',
        material: mat,
        position: [x + r * Math.cos(phi), r * Math.sin(phi), z],
        size: [((Math.PI * r) / n) * 1.08, 0.25, 0.3],
        rotation: [0, 0, phi + Math.PI / 2],
      });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// The Rainbow Ship
// ---------------------------------------------------------------------------------------------

const STERN = -13;
const BREAK = -7; // where the quarter-deck ends and the main deck begins
const BOW = 12.5; // where the sides start to close in; the tip is BEAM further
/** The two masts players climb: x, the height of the crow's nest floor above the deck, and of the masthead. */
const MASTS = [
  { id: 'main', x: 2.5, nest: 7.4, top: 11.6, r: 0.25 },
  { id: 'fore', x: 9.5, nest: 5.2, top: 9.2, r: 0.2 },
] as const;
/** Crow's nest: half sizes (x, z), wall height, and the gap in the wall over each climbing net. */
const NEST = { hx: 1.4, hz: 1.3, wall: 1, gap: 1.5 };
/** The climbing nets hang this far from the mast's middle, just outside the nest's floor. */
const NET_Z = NEST.hz + 0.12;
const NET_W = 1.4;

/** The ship's parts that are symmetric across z = 0, built once. The hull's boxes are colliders; the kit draws it. */
function shipCentre(): Solid[] {
  const out: Solid[] = [];
  const hullH = DECK - 0.2;
  const hull = (s: Solid): Solid => ({ ...s, invisible: true });
  // Hull: the stern block rises to the quarter-deck; the mid hull is split by the passage at x = ±1.5.
  out.push(hull(boxAt('ship-hull-stern', 'structure', 'hull', (STERN + BREAK) / 2, 0, [BREAK - STERN, QD - 0.2, BEAM * 2])));
  out.push(boxAt('ship-qd-deck', 'ground', 'deck', (STERN + BREAK) / 2, 0, [BREAK - STERN, 0.2, BEAM * 2], QD - 0.2));
  out.push(hull(boxAt('ship-hull-w', 'structure', 'hull', (BREAK - 1.5) / 2, 0, [-1.5 - BREAK, hullH, BEAM * 2])));
  out.push(hull(boxAt('ship-hull-e', 'structure', 'hull', (1.5 + BOW) / 2, 0, [BOW - 1.5, hullH, BEAM * 2])));
  out.push(boxAt('ship-deck', 'ground', 'deck', (BREAK + BOW) / 2, 0, [BOW - BREAK, 0.2, BEAM * 2], hullH));
  // Pointed bow: a diamond (box turned 45°), hull below and deck planks on top. Its deck is 2 cm below the main deck,
  // so where the two overlap the main deck is always the one drawn: no z-fighting.
  const bowSide = BEAM * Math.SQRT2;
  out.push({ id: 'ship-bow', role: 'structure', shape: 'box', material: 'hull', invisible: true, position: [BOW, hullH / 2, 0], size: [bowSide, hullH, bowSide], rotation: [0, Math.PI / 4, 0] });
  out.push({ id: 'ship-bow-deck', role: 'ground', shape: 'box', material: 'deck', position: [BOW, hullH + 0.08, 0], size: [bowSide, 0.2, bowSide], rotation: [0, Math.PI / 4, 0] });
  // Bulwarks across the stern and along the front of the quarter-deck (gaps at the stair heads, see shipHalf).
  out.push(boxAt('ship-qd-rail-w', 'cover', 'trim', STERN + 0.1, 0, [0.2, 0.9, BEAM * 2], QD));
  out.push(boxAt('ship-qd-rail-front', 'cover', 'trim', BREAK - 0.1, 0, [0.2, 0.9, 2.6], QD));
  // The captain's cabin: a door and two lit windows under the quarter-deck, and three tall windows across the stern.
  out.push(boxAt('ship-cabin-door', 'decor', 'chest', BREAK + 0.05, 0, [0.1, 1.95, 1.05], DECK));
  out.push(boxAt('ship-cabin-frame', 'decor', 'trim', BREAK + 0.03, 0, [0.08, 2.1, 1.3], DECK));
  out.push({ id: 'ship-cabin-knob', role: 'decor', shape: 'sphere', material: 'brass', position: [BREAK + 0.14, DECK + 0.95, 0.38], radius: 0.06 });
  for (const pz of [-2.3, 0, 2.3]) {
    out.push(boxAt(`ship-stern-window${pz}`, 'decor', 'porthole', STERN - 0.06, pz, [0.1, 1.5, 1.2], 3.0));
    for (const e of [-1, 0, 1]) out.push(boxAt(`ship-stern-mullion${pz}${e}`, 'decor', 'trim', STERN - 0.1, pz + e * 0.62, [0.12, 1.7, 0.09], 2.9));
    for (const y of [2.85, 3.72, 4.52]) out.push(boxAt(`ship-stern-sill${pz}${y}`, 'decor', 'trim', STERN - 0.1, pz, [0.14, 0.1, 1.5], y));
  }
  // Under-deck passage: the rubber path carries on through it, under a lantern.
  out.push(strip('path-tunnel', -1.5, -BEAM, 1.5, BEAM));
  for (const m of MASTS) {
    out.push(cylinderAt(`ship-mast-${m.id}`, 'prop', 'mast', m.x, 0, m.r, m.top, DECK));
    const y = DECK + m.nest;
    // The nest: a floor to stand on, and low walls with a gap over each net (colliders; the basket is drawn by the kit).
    out.push(boxAt(`ship-nest-${m.id}`, 'ground', 'deck', m.x, 0, [NEST.hx * 2, 0.16, NEST.hz * 2], y - 0.16));
    for (const e of [-1, 1]) {
      out.push({ ...boxAt(`ship-nest-${m.id}-${e > 0 ? 'e' : 'w'}`, 'cover', 'trim', m.x + e * NEST.hx, 0, [0.14, NEST.wall, NEST.hz * 2], y), invisible: true });
      const w = NEST.hx - NEST.gap / 2;
      for (const sz of [-1, 1]) out.push({ ...boxAt(`ship-nest-${m.id}-${sz > 0 ? 's' : 'n'}${e > 0 ? 'e' : 'w'}`, 'cover', 'trim', m.x + e * (NEST.gap / 2 + w / 2), sz * NEST.hz, [w, NEST.wall, 0.14], y), invisible: true });
    }
  }
  out.push({ id: 'ship-bowsprit', role: 'decor', castShadow: true, shape: 'cylinder', material: 'mast', position: [17.6, 4.0, 0], radius: 0.13, height: 5, rotation: [0, 0, -(72 * Math.PI) / 180] });
  // The helm's post (the wheel turns: map.swingers), a treasure chest and barrels.
  out.push(boxAt('ship-helm-post', 'prop', 'mast', -11.3, 0, [0.28, 1.0, 0.36], QD));
  out.push(boxAt('ship-chest', 'prop', 'chest', -2.7, 0, [0.8, 0.6, 1.2], DECK));
  out.push({ id: 'ship-chest-lid', role: 'decor', castShadow: true, shape: 'cylinder', material: 'chest', position: [-2.7, DECK + 0.6, 0], radius: 0.4, height: 1.2, rotation: [Math.PI / 2, 0, 0] });
  for (const z of [-0.45, 0, 0.45]) out.push({ id: `ship-chest-band${z}`, role: 'decor', shape: 'cylinder', material: 'brass', position: [-2.7, DECK + 0.6, z], radius: 0.42, height: 0.09, rotation: [Math.PI / 2, 0, 0] });
  // The ship's bell in its frame on the quarter-deck's front rail.
  for (const z of [-0.42, 0.42]) out.push(boxAt(`ship-bell-post${z}`, 'decor', 'mast', BREAK - 0.1, z, [0.1, 1.25, 0.1], QD + 0.9, { castShadow: true }));
  out.push(boxAt('ship-bell-beam', 'decor', 'mast', BREAK - 0.1, 0, [0.12, 0.12, 1.1], QD + 2.1, { castShadow: true }));
  return out;
}

/** The ship's south side (mirrored for the north): gangplank, slide in its tube, quarter-deck stairs, bulwarks. */
const PLANK_RUN = 6.2;
const SLIDE_X = -8.4;
const SLIDE_RUN = 9.4;
function shipHalf(): Solid[] {
  const out: Solid[] = [];
  // Gangplank from the lawn up to the main deck (25.8°), with treads.
  out.push(ramp('ship-gangplank', 'plank', 6, BEAM + PLANK_RUN, 2.4, PLANK_RUN, DECK, '-z'));
  for (const sx of [-1, 1]) out.push({ ...ramp(`ship-gangplank-rail${sx > 0 ? 'e' : 'w'}`, 'trim', 6 + sx * 1.16, BEAM + PLANK_RUN, 0.08, PLANK_RUN, DECK, '-z', 0.7, 0.12), role: 'decor' });
  for (let i = 0; i < 9; i++) {
    const t = (i + 0.5) / 9;
    for (const sx of i % 2 ? [-1, 1] : []) out.push(boxAt(`ship-gangplank-post${i}${sx}`, 'decor', 'trim', 6 + sx * 1.16, BEAM + PLANK_RUN * (1 - t), [0.09, 0.75, 0.09], DECK * t));
    out.push({ ...boxAt(`ship-gangplank-tread${i}`, 'decor', 'trim', 6, BEAM + PLANK_RUN * (1 - t), [2.2, 0.05, 0.08], DECK * t - 0.02), rotation: [Math.atan2(DECK, PLANK_RUN), 0, 0] });
  }
  // Slide from the quarter-deck down to the lawn (29.9°), with low sides and a see-through purple tube around it.
  out.push(ramp('ship-slide', 'slide', SLIDE_X, BEAM + SLIDE_RUN, 1.6, SLIDE_RUN, QD, '-z'));
  for (const sx of [-1, 1]) out.push({ ...ramp(`ship-slide-side${sx > 0 ? 'e' : 'w'}`, 'slideSide', SLIDE_X + sx * 0.86, BEAM + SLIDE_RUN, 0.12, SLIDE_RUN, QD, '-z', 0.35, 0.7), role: 'decor' });
  const a = Math.atan2(QD, SLIDE_RUN);
  const lift = 0.8;
  out.push({
    id: 'ship-slide-tube',
    role: 'decor',
    castShadow: false,
    shape: 'cylinder',
    material: 'tube',
    position: [SLIDE_X, QD / 2 + Math.cos(a) * lift, BEAM + SLIDE_RUN / 2 + Math.sin(a) * lift],
    radius: 1.0,
    height: Math.hypot(QD, SLIDE_RUN) - 1.2,
    rotation: [a - Math.PI / 2, 0, 0],
  });
  // Stairs from the main deck up to the quarter-deck along the side (seven 0.3 m treads, 0.4 m deep, then 0.3 m up).
  for (let i = 1; i <= 7; i++) out.push(boxAt(`ship-qd-stair${i}`, 'ground', 'deck', BREAK + (7 - i) * 0.4 + 0.2, 2.1, [0.4, 0.3 * i, 1.4], DECK));
  // Bulwarks with gaps at the gangplank, the slide and the stair head.
  for (const [id, x0, z0, x1, z1, y] of RAILS) out.push(seg(id, 'cover', 'trim', x0, z0, x1, z1, 0.9, y));
  out.push(boxAt('ship-qd-rail-front-out', 'cover', 'trim', BREAK - 0.1, 3.4, [0.2, 0.9, 1.0], QD));
  // Yellow stripes along the side; the lower one stops at the passage instead of crossing its opening.
  out.push(boxAt('ship-stripe-w', 'decor', 'trim', (STERN - 1.5) / 2, BEAM + 0.17, [-1.5 - STERN, 0.24, 0.08], 1.95));
  out.push(boxAt('ship-stripe-e', 'decor', 'trim', (1.5 + BOW) / 2, BEAM + 0.17, [BOW - 1.5, 0.24, 0.08], 1.95));
  out.push(boxAt('ship-stripe-stern', 'decor', 'trim', (STERN + BREAK) / 2, BEAM + 0.13, [BREAK - STERN, 0.2, 0.1], 4.6));
  // The confetti horns stand on boxes by the rail.
  for (const x of HORNS) out.push(boxAt(`ship-horn-box${x}`, 'prop', 'timber', x, 3.05, [0.72, 0.5, 0.85], DECK));
  out.push({ id: 'ship-barrel', role: 'prop', shape: 'model', model: 'Barrel_01', position: [13.4, DECK, 0.8] });
  return out;
}
const HORNS = [-1.2, 11.2];
/** Bulwarks: id, from (x, z) to (x, z), the deck they stand on. */
const RAILS: [string, number, number, number, number, number][] = [
  ['ship-rail-main-a', BREAK, BEAM - 0.1, 4.8, BEAM - 0.1, DECK],
  ['ship-rail-main-b', 7.2, BEAM - 0.1, BOW, BEAM - 0.1, DECK],
  ['ship-rail-bow', BOW, BEAM - 0.1, BOW + BEAM - 0.1, 0.05, DECK],
  ['ship-qd-rail-a', STERN, BEAM - 0.1, SLIDE_X - 0.8, BEAM - 0.1, QD],
  ['ship-qd-rail-b', SLIDE_X + 0.8, BEAM - 0.1, BREAK, BEAM - 0.1, QD],
];

/** What the ship looks like: hull, basket nests, nets, sails, rigging, horns, lanterns. */
function shipLooks(): KitPieceDef[] {
  const h = DECK - 0.2;
  const line = (list: number[][]) => `hull:${list.flat().join(':')}`;
  const out: KitPieceDef[] = [
    { kind: line([[STERN, BEAM - 0.25, QD - 0.2], [STERN + 0.8, BEAM, QD - 0.2], [-10, BEAM, QD - 0.2], [BREAK, BEAM, QD - 0.2]]), material: 'hull', position: [0, 0, 0] },
    { kind: line([[BREAK, BEAM, h], [-4, BEAM, h], [-1.5, BEAM, h]]), material: 'hull', position: [0, 0, 0] },
    { kind: line([[1.5, BEAM, h], [6, BEAM, h], [10, BEAM, h], [BOW, BEAM, h], [13.3, 3.3, h], [14.2, 2.42, h], [15.1, 1.5, h], [15.9, 0.72, h], [16.65, 0.08, h]]), material: 'hull', position: [0, 0, 0] },
    { kind: 'figurehead', material: 'toy', position: [16.9, 1.75, 0], scale: 1.1 },
    { kind: `railCap:${(BEAM * 2).toFixed(1)}:0.9`, material: 'timber', castShadow: false, position: [STERN + 0.1, QD, 0], yaw: Math.PI / 2 },
    { kind: 'railCap:2.6:0.9', material: 'timber', castShadow: false, position: [BREAK - 0.1, QD, 0], yaw: Math.PI / 2 },
    { kind: 'streamer:3', material: 'cloth', tint: '#e8503a', position: [2.5, DECK + 11.1, 0] },
    { kind: 'streamer:2.4', material: 'cloth', tint: '#ffcf3a', position: [9.5, DECK + 8.75, 0] },
    // Sails lie along the ship (both teams see them face on), above everyone's heads on deck.
    { kind: `sail:2.15:5.5:-5.7:5.7:-4.5:10.3:2.15:9.3`, material: 'sail', position: [0, 0, 0] },
    { kind: `sail:9.2:5.4:3.6:5.5:4.4:8.1:9.2:7.5`, material: 'sail', position: [0, 0, 0] },
    { kind: `sail:18.6:4.9:12.6:5.2:11.6:10.6:12.0:10.9`, material: 'sail', position: [0, 0, 0] },
    { kind: 'spar:2.4:5.35:-6:5.55:0.1', material: 'mast', position: [0, 0, 0] },
    { kind: 'spar:2.4:9.45:-4.9:10.55:0.09', material: 'mast', position: [0, 0, 0] },
    { kind: 'spar:9.4:5.25:3.3:5.35:0.08', material: 'mast', position: [0, 0, 0] },
    { kind: 'spar:9.4:7.65:4.1:8.3:0.07', material: 'mast', position: [0, 0, 0] },
    { kind: 'spar:9.5:11.9:19.6:4.6:0.03', material: 'rope', position: [0, 0, 0] },
    { kind: 'spar:2.5:14.2:9.5:11.7:0.03', material: 'rope', position: [0, 0, 0] },
    { kind: `spar:2.5:14.2:${STERN}:${QD + 0.9}:0.03`, material: 'rope', position: [0, 0, 0] },
    { kind: 'lanternFrame:0.5', material: 'brass', position: [0, DECK - 0.2, 0], castShadow: false },
    { kind: 'lanternGlow:0.5', material: 'lampGlow', position: [0, DECK - 0.2, 0], castShadow: false },
  ];
  for (const m of MASTS) out.push({ kind: `nest:${NEST.hx}:${NEST.hz}:${NEST.wall}:${NEST.gap}`, material: 'timber', position: [m.x, DECK + m.nest, 0] });
  for (const sz of [1, -1]) {
    const yaw = sz > 0 ? 0 : Math.PI;
    for (const m of MASTS) out.push({ kind: `net:${NET_W}:${m.nest}`, material: 'rope', position: [m.x, DECK, sz * NET_Z], paint: false });
    for (const x of [-11.6, -9.9, -5.2, -3.2, 3.2, 5.4, 8.4, 10.6]) out.push({ kind: 'porthole', low: 'none', material: 'toy', position: [x, 1.2, sz * (BEAM + 0.16)], yaw, castShadow: false });
    for (const x of [-12, -10.3]) out.push({ kind: 'porthole', low: 'none', material: 'toy', position: [x, 3.6, sz * (BEAM + 0.16)], yaw, castShadow: false });
    out.push({ kind: 'anchor', material: 'iron', position: [12.0, 0.75, sz * (BEAM + 0.24)], yaw });
    for (const x of HORNS) out.push({ kind: 'horn', material: 'toy', castShadow: false, position: [x, DECK + 0.5, sz * 3.05], yaw });
    for (const x of [STERN + 0.12]) {
      out.push({ kind: 'spar:0:0:-0.5:1.5:0.05', material: 'brass', position: [x, QD + 0.6, sz * 3.7] });
      out.push({ kind: 'lanternFrame:0.15', material: 'brass', position: [x - 0.5, QD + 2.15, sz * 3.7] }, { kind: 'lanternGlow:0.15', material: 'lampGlow', position: [x - 0.5, QD + 2.15, sz * 3.7], castShadow: false });
    }
    out.push({ kind: 'bunting:8', material: 'cloth', position: [BREAK + 0.3, DECK + 0.98, sz * (BEAM + 0.06)], castShadow: false });
    for (const [, x0, z0, x1, z1, y] of RAILS) {
      const l = Math.hypot(x1 - x0, z1 - z0);
      out.push({ kind: `railCap:${l.toFixed(2)}:0.9`, material: 'timber', castShadow: false, position: [(x0 + x1) / 2, y, (sz * (z0 + z1)) / 2], yaw: -Math.atan2(sz * (z1 - z0), x1 - x0) });
    }
  }
  return out;
}

const shipClimbs: ClimbDef[] = MASTS.flatMap((m) => [1, -1].map((sz): ClimbDef => ({ id: `${m.id}-net-${sz > 0 ? 's' : 'n'}`, position: [m.x, DECK, sz * NET_Z], into: [0, -sz], width: NET_W, height: m.nest })));

// ---------------------------------------------------------------------------------------------
// Ball pits and the secret tunnels under the lawn
// ---------------------------------------------------------------------------------------------

/**
 * One ball pit each side (Pink's here, mirrored): a hole in the lawn with a padded rim, two ramps, and a trapdoor in the
 * floor at the golden ball. Under it a room, and from there two ways to the other half: by the crystal cave under the
 * sandbox to the hollow stump by the east fence, or by the mushroom cave under the ship's bow to the garden house.
 * Mirrored, the two sides' ways cross in the caves, so the tunnels are one network with six ways in and out.
 */
const PIT: Rect = [29, 14, 37, 22];
const PIT_FLOOR = -1.1;
const PIT_SURFACE = 0.3;
const TRAP: Rect = [33.8, 17.2, 35.5, 18.9];
/** The tunnels' floor, and the underside of the lawn (its thickness), which is their roof. */
const CAVE_FLOOR = -4.2;
const CAVE_ROOF = -1.4;
/** The way-out shafts: middle of the hole, its half size. Both open towards +x, away from the middle of the map. */
const SHAFT = 0.9;
const STUMP: [number, number] = [40, 26];
const HOUSE: [number, number] = [10, 20];
/** The stump's ring sits this far towards its opening, so its back wall stops even Big Bonk over the hole. */
const STUMP_SHIFT = 0.45;
const hole = ([x, z]: [number, number]): Rect => [x - SHAFT, z - SHAFT, x + SHAFT, z + SHAFT];
const mirrorRect = (r: Rect): Rect => [r[0], -r[3], r[2], -r[1]];

const TUNNELS_SOUTH: Rect[] = [
  [30.5, 15, 37.5, 21], // the room under the pit
  [31.9, 4, 34.1, 15], // to the crystal cave
  [38.9, 1.1, 41.1, 27], // from there to the stump
  [20.9, 16.9, 30.5, 19.1], // west,
  [20.9, 4, 23.1, 16.9], // then to the mushroom cave
  [8.9, 1.1, 11.1, 21], // from there to the garden house
];
const TUNNELS: Rect[] = [
  [29, -4, 37, 4], // crystal cave
  [37, -1.1, 41.1, 1.1],
  [13, -4, 23.1, 4], // mushroom cave
  [8.9, -1.1, 13, 1.1],
  ...TUNNELS_SOUTH,
  ...TUNNELS_SOUTH.map(mirrorRect),
];
const HOLES_SOUTH: Rect[] = [PIT, hole(STUMP), hole(HOUSE)];
const HOLES: Rect[] = [...HOLES_SOUTH, ...HOLES_SOUTH.map(mirrorRect)];

/** A flat slab from a rectangle, its top at `top`. */
const slab = (id: string, role: SolidRole, material: string, [x0, z0, x1, z1]: Rect, top: number, thick: number, extra: Partial<Pick<Solid, 'castShadow'>> = {}): Solid =>
  boxAt(id, role, material, (x0 + x1) / 2, (z0 + z1) / 2, [x1 - x0, thick, z1 - z0], top - thick, extra);

/** The lawn in slabs round the holes, and the deep floor under the whole park (the tunnels' floor). */
function ground(): Solid[] {
  const half = HALF + 4;
  return [
    ...slabsAround([-half, -half, half, half], HOLES).map((r, i) => slab(`lawn${i}`, 'ground', 'lawn', r, 0, -CAVE_ROOF)),
    slab('cave-floor', 'ground', 'caveFloor', [-half, -half, half, half], CAVE_FLOOR, 1),
    ...tunnelWalls('cave-wall', 'caveWall', TUNNELS, CAVE_FLOOR, CAVE_ROOF),
    // A rough earth roof over the tunnels (the lawn's underside is what holds), open at the shafts and trapdoors.
    ...TUNNELS.flatMap((r, i) => slabsAround(r, [...HOLES.filter((h) => h !== PIT && h[2] - h[0] < 3), TRAP, mirrorRect(TRAP)].filter((h) => h[0] < r[2] && h[2] > r[0] && h[1] < r[3] && h[3] > r[1])).map((q, k) => slab(`cave-roof${i}-${k}`, 'decor', 'caveRoof', q, CAVE_ROOF, 0.16))),
  ];
}

/** The south pit's floor, ramps, rim and liner. */
function ballPit(): Solid[] {
  const [x0, z0, x1, z1] = PIT;
  const out: Solid[] = slabsAround(PIT, [TRAP]).map((r, i) => slab(`pit-floor${i}`, 'ground', 'pitFloor', r, PIT_FLOOR, PIT_FLOOR - CAVE_ROOF));
  // A way in and out at each end: from the rim down to the floor (25.7°).
  out.push(ramp('pit-ramp-home', 'pitFloor', 31, z1 - 2.7, 2.2, 2.7, PIT_RIM - 0.14 - PIT_FLOOR, '+z', PIT_FLOOR));
  out.push(ramp('pit-ramp-away', 'pitFloor', 31, z0 + 2.7, 2.2, 2.7, PIT_RIM - 0.14 - PIT_FLOOR, '-z', PIT_FLOOR));
  // The padded rim, low enough to step over, in the team's colour with white corners.
  const w = 0.5;
  out.push(slab('pit-rim-s', 'cover', 'pinkVinyl', [x0, z1, x1, z1 + w], PIT_RIM, PIT_RIM), slab('pit-rim-n', 'cover', 'pinkVinyl', [x0, z0 - w, x1, z0], PIT_RIM, PIT_RIM));
  out.push(slab('pit-rim-e', 'cover', 'pinkVinyl', [x1, z0, x1 + w, z1], PIT_RIM, PIT_RIM), slab('pit-rim-w', 'cover', 'pinkVinyl', [x0 - w, z0, x0, z1], PIT_RIM, PIT_RIM));
  for (const [i, [cx, cz]] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].entries()) {
    const px = cx + (cx === x0 ? -w / 2 : w / 2);
    const pz = cz + (cz === z0 ? -w / 2 : w / 2);
    out.push(cylinderAt(`pit-post${i}`, 'prop', 'white', px, pz, 0.36, 0.6));
    out.push({ id: `pit-knob${i}`, role: 'decor', castShadow: true, shape: 'sphere', material: ['rainbowRed', 'rainbowYellow', 'rainbowBlue', 'rainbowGreen'][i], position: [px, 0.72, pz], radius: 0.36 });
  }
  // Rounded pads along the rim's top, and the liner of the hole.
  for (const [id, x, z, l, axis] of [['s', (x0 + x1) / 2, z1 + w / 2, x1 - x0, 'x'], ['n', (x0 + x1) / 2, z0 - w / 2, x1 - x0, 'x'], ['e', x1 + w / 2, (z0 + z1) / 2, z1 - z0, 'z'], ['w', x0 - w / 2, (z0 + z1) / 2, z1 - z0, 'z']] as const)
    out.push(lying(`pit-pad-${id}`, 'decor', 'pinkVinyl', x, PIT_RIM - 0.19, z, 0.27, l, axis));
  const liner = (id: string, r: Rect) => out.push(slab(`pit-liner-${id}`, 'decor', 'pitLiner', r, 0.3, 1.4, { castShadow: false }));
  liner('s', [x0, z1 - 0.03, x1, z1]);
  liner('n', [x0, z0, x1, z0 + 0.03]);
  liner('e', [x1 - 0.03, z0, x1, z1]);
  liner('w', [x0, z0, x0 + 0.03, z1]);
  return out;
}
const PIT_RIM = 0.34;

/** The two disguised ways out: a hollow stump by the fence and a little garden house (the mirrored ones are the other team's). */
function wayOuts(): Solid[] {
  const out: Solid[] = [];
  const [sx, sz] = STUMP;
  // The stump's bark wall (colliders only, a gap towards +x; the kit draws it).
  const n = 8;
  for (let i = 0; i < n; i++) {
    const t = 0.78 + (i / (n - 1)) * (Math.PI * 2 - 1.56);
    const r = 1.52;
    out.push({ id: `stump-bark${i}`, role: 'cover', invisible: true, shape: 'box', material: 'trunk', position: [sx + STUMP_SHIFT + Math.cos(t) * r, 0.75, sz + Math.sin(t) * r], size: [0.26, 1.5, 1.02], rotation: [0, -t, 0] });
  }
  // The garden house: three plank walls, a doorway towards +x, a shingled roof. A rug hides the hole.
  const [hx, hz] = HOUSE;
  const w = 1.45;
  out.push(boxAt('house-back', 'structure', 'houseWall', hx - 1.02, hz, [0.14, 2.36, w * 2]));
  for (const s of [-1, 1]) {
    out.push(boxAt(`house-side${s}`, 'structure', 'houseWall', hx + 0.215, hz + s * (w - 0.07), [2.33, 2.36, 0.14]));
    out.push(boxAt(`house-front${s}`, 'structure', 'houseWall', hx + w, hz + s * 1.09, [0.14, 2.36, 0.72]));
    out.push({ id: `house-roof${s}`, role: 'structure', shape: 'box', material: 'pinkRoof', position: [hx + 0.215, 2.72, hz + s * 0.86], size: [3.1, 0.12, 2.05], rotation: [s * 0.62, 0, 0] });
    out.push(boxAt(`house-window${s}`, 'decor', 'porthole', hx + 0.2, hz + s * (w + 0.01), [0.8, 0.7, 0.05], 1.0));
    out.push(boxAt(`house-sill${s}`, 'decor', 'white', hx + 0.2, hz + s * (w + 0.05), [1.0, 0.08, 0.16], 0.92), boxAt(`house-mull${s}`, 'decor', 'white', hx + 0.2, hz + s * (w + 0.03), [0.06, 0.74, 0.06], 0.98));
  }
  // White corner boards and door posts.
  for (const s of [-1, 1]) {
    for (const x of [hx - 1.02, hx + w]) out.push(boxAt(`house-corner${s}${x}`, 'decor', 'white', x, hz + s * (w - 0.04), [0.2, 2.36, 0.2], 0, { castShadow: true }));
    out.push(boxAt(`house-doorpost${s}`, 'decor', 'white', hx + w + 0.02, hz + s * 0.77, [0.18, 2.1, 0.1]));
  }
  out.push(boxAt('house-over-door', 'structure', 'houseWall', hx + w, hz, [0.14, 0.32, 1.48], 2.06));
  out.push(boxAt('house-lintel', 'decor', 'white', hx + w + 0.02, hz, [0.16, 0.14, 1.6], 2.06));
  out.push(disc('house-rug', 'rug', hx + 0.17, hz, 1.1, 0.045), disc('house-rug-ring', 'white', hx + 0.17, hz, 1.22, 0.03));
  return out;
}

const LAMP_WARM = '#ffd09a';
/** Lanterns, glowing toadstools and crystals underground: spots on the south side (and centre), with their light. */
const LAMPS_SOUTH: LampDef[] = [
  { position: [36.6, -2.2, 20.2], color: LAMP_WARM, reach: 6 },
  { position: [33, -2, 9.5], color: LAMP_WARM, reach: 6.5 },
  { position: [40, -2, 8], color: LAMP_WARM, reach: 6.5 },
  { position: [40, -2, 17], color: LAMP_WARM, reach: 6.5 },
  { position: [39.4, -3.6, 24.4], color: '#5fe6c8', reach: 4.5 },
  { position: [26, -2, 18], color: LAMP_WARM, reach: 6.5 },
  { position: [22, -2, 10], color: LAMP_WARM, reach: 6.5 },
  { position: [10, -2, 8], color: LAMP_WARM, reach: 6.5 },
  { position: [10, -2, 14.5], color: LAMP_WARM, reach: 6 },
  { position: [9.4, -3.6, 18.4], color: '#5fe6c8', reach: 4.5 },
];
const LAMPS_CENTRE: LampDef[] = [
  { position: [33, -3.3, -2.6], color: '#6f9bff', reach: 7, power: 1.2 },
  { position: [30.4, -3.3, 2.6], color: '#b06cff', reach: 6, power: 1.1 },
  { position: [35.8, -3.3, 2.4], color: '#4fd6ff', reach: 6, power: 1.1 },
  { position: [15, -3.4, 2.6], color: '#5fe6c8', reach: 6, power: 1.2 },
  { position: [18, -3.4, -2.8], color: '#9dff6a', reach: 6, power: 1 },
  { position: [21.6, -3.4, 2.5], color: '#5fe6c8', reach: 6, power: 1.2 },
];
const lamps: LampDef[] = [...LAMPS_CENTRE, ...LAMPS_SOUTH, ...LAMPS_SOUTH.map((l) => ({ ...l, position: [l.position[0], l.position[1], -l.position[2]] as Vec3 }))];

function undergroundLooks(): KitPieceDef[] {
  const out: KitPieceDef[] = [];
  const y = CAVE_FLOOR;
  const quiet = { castShadow: false } as const;
  const shrooms = (x: number, z: number, scale: number, yaw: number) =>
    out.push({ kind: 'mushrooms:0', material: 'stem', position: [x, y, z], scale, yaw, ...quiet }, { kind: 'mushrooms:1', material: 'glowCap', position: [x, y, z], scale, yaw, ...quiet });
  for (const l of lamps)
    if (l.color === LAMP_WARM) {
      const [x, , z] = l.position;
      out.push({ kind: 'lanternFrame:0.3', material: 'iron', position: [x, CAVE_ROOF - 0.02, z], ...quiet }, { kind: 'lanternGlow:0.3', material: 'lampGlow', position: [x, CAVE_ROOF - 0.02, z], ...quiet });
    }
  for (const s of [1, -1]) {
    // Pit props every few metres (yaw 0: across a north-south way), rubble along the walls, roots from the roof.
    for (const [x, z, yaw] of [[33, 6.5, 0], [33, 12.5, 0], [40, 3.5, 0], [40, 12.5, 0], [40, 21, 0], [22, 6.5, 0], [22, 13.5, 0], [10, 4.5, 0], [10, 11, 0], [10, 17.4, 0], [28, 18, Math.PI / 2], [24, 18, Math.PI / 2]] as const)
      out.push({ kind: 'propFrame:2.2:2.8', material: 'pitProp', position: [x, y, s * z], yaw, ...quiet });
    for (const [x, z, l] of [[31.95, 9.5, 9], [34.05, 9.5, 9], [38.95, 9, 14], [41.05, 9, 14], [38.95, 19.5, 6], [20.95, 10, 11], [23.05, 10, 11], [8.95, 7, 10], [11.05, 7, 10], [11.05, 15, 5]] as const)
      out.push({ kind: `rubble:${l}`, material: 'caveRock', position: [x, y, s * z], yaw: Math.PI / 2, ...quiet });
    out.push({ kind: 'rubble:7', material: 'caveRock', position: [26, y, s * 16.95], ...quiet }, { kind: 'rubble:7', material: 'caveRock', position: [26, y, s * 19.05], ...quiet }, { kind: 'rubble:6', material: 'caveRock', position: [34, y, s * 20.95], ...quiet });
    for (const [x, z] of [[32.6, 7.6], [40.4, 6], [39.6, 14.8], [22.4, 15.6], [21.6, 8], [10.3, 6.2], [9.6, 12.6], [26.6, 18.3], [31.5, 16.2]]) out.push({ kind: 'roots', material: 'root', position: [x, CAVE_ROOF, s * z], yaw: x, scale: 1.3, ...quiet });
    shrooms(39.4, s * 24.3, 1, 0.6);
    shrooms(9.35, s * 18.5, 1, 2.2);
    shrooms(31, s * 20.4, 1.1, 1);
    shrooms(40.8, s * 10.4, 0.7, 2);
    shrooms(21.3, s * 13, 0.8, 0.2);
    // The ladders: up to the trapdoor, and up the two shafts.
    out.push({ kind: `ladder:1.2:${(PIT_FLOOR - y).toFixed(2)}`, material: 'pitProp', position: [TRAP[2] - 0.05, y, (s * (TRAP[1] + TRAP[3])) / 2], yaw: Math.PI / 2, ...quiet });
    for (const [x, z] of [STUMP, HOUSE]) out.push({ kind: `ladder:1.2:${-y}`, material: 'pitProp', position: [x + SHAFT - 0.06, y, s * z], yaw: Math.PI / 2, ...quiet });
    // Above ground: the stump and the leaves over its hole, toadstools and bushes round both.
    out.push({ kind: 'stump:1.35:1.6:1.6', material: 'trunk', position: [STUMP[0] + STUMP_SHIFT, 0, s * STUMP[1]] }, { kind: 'gable:2.8:0.98:0.12', material: 'houseWall', position: [HOUSE[0] - 1.02, 2.36, s * HOUSE[1]], yaw: Math.PI / 2 }, { kind: 'gable:2.8:0.98:0.12', material: 'houseWall', position: [HOUSE[0] + 1.45, 2.36, s * HOUSE[1]], yaw: Math.PI / 2 }, { kind: 'leafCover:1.25', material: 'cloth', position: [STUMP[0] + 0.25, 0, s * STUMP[1]], castShadow: false });
    for (const [x, z, k, t] of [[37.7, 27.6, 1.2, 0], [38.2, 24, 1, 1], [40.4, 28.6, 1.1, 2], [8.0, 21.9, 0.9, 1], [8.1, 18.1, 0.85, 2]]) out.push({ kind: 'bush', material: 'leaf', position: [x, 0, s * z], scale: k, yaw: x * 3, tint: LEAVES[t] });
  }
  // The caves: crystals under the sandbox, toadstools under the bow.
  for (const [x, z, k, tint] of [[33, -3.2, 1.6, '#8fb0ff'], [29.9, 2.9, 1.4, '#c79bff'], [36.1, 2.8, 1.3, '#8fe4ff'], [30, -2.9, 1, '#8fb0ff'], [36, -3, 1.1, '#c79bff'], [32.4, 3.5, 0.8, '#8fe4ff']] as const) out.push({ kind: 'crystals', material: 'crystal', position: [x, y, z], scale: k, yaw: x + z, tint, ...quiet });
  for (const [x, z, k] of [[14.2, 3, 1.9], [18, -3.2, 1.8], [22.2, 2.9, 1.8], [14.4, -3, 1.2], [21.5, -3.1, 1.3], [18.4, 3.3, 1.3]]) shrooms(x, z, k, x * 2);
  for (const [x, z, l, yaw] of [[33, 4, 7.6, 0], [33, -4, 7.6, 0], [18, 4, 9.6, 0], [18, -4, 9.6, 0], [29.05, 0, 7, Math.PI / 2]]) out.push({ kind: `rubble:${l}`, material: 'caveRock', position: [x, y, z], yaw, scale: 1.4, ...quiet });
  return out;
}

const tunnelClimbs: ClimbDef[] = [1, -1].flatMap((s): ClimbDef[] => [
  { id: `trapdoor-ladder-${s > 0 ? 's' : 'n'}`, position: [TRAP[2] - 0.05, CAVE_FLOOR, (s * (TRAP[1] + TRAP[3])) / 2], into: [1, 0], width: 1.7, height: PIT_FLOOR - CAVE_FLOOR },
  { id: `stump-ladder-${s > 0 ? 's' : 'n'}`, position: [STUMP[0] + SHAFT - 0.06, CAVE_FLOOR, s * STUMP[1]], into: [1, 0], width: 1.7, height: -CAVE_FLOOR },
  { id: `house-ladder-${s > 0 ? 's' : 'n'}`, position: [HOUSE[0] + SHAFT - 0.06, CAVE_FLOOR, s * HOUSE[1]], into: [1, 0], width: 1.7, height: -CAVE_FLOOR },
]);

// ---------------------------------------------------------------------------------------------
// Flanks (symmetric, built once): splash pad west, sandbox east
// ---------------------------------------------------------------------------------------------

const SPLASH: [number, number] = [-33, 0];
const SPLASH_R = 9;
const SAND: [number, number] = [33, 0];
const SAND_R = 10;

function splashPad(): Solid[] {
  const [sx, sz] = SPLASH;
  const out: Solid[] = [
    disc('splash-ring', 'white', sx, sz, SPLASH_R + 0.35, Y_RING),
    disc('splash', 'splash', sx, sz, SPLASH_R, Y_PAD),
    disc('splash-sun', 'rubberYellow', sx, sz, 2.6, Y_SAND),
  ];
  // The mushroom fountain: a solid stem, a purple cap and a curtain of water falling from its rim.
  out.push(cylinderAt('splash-stem', 'structure', 'white', sx, sz, 0.45, 2.5));
  out.push(coneAt('splash-cap', 'decor', 'capPurple', sx, sz, 2.3, 1.0, 2.4, { castShadow: true }));
  out.push({ id: 'splash-cap-top', role: 'decor', shape: 'sphere', material: 'white', position: [sx, 3.35, sz], radius: 0.3 });
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2;
    out.push(cylinderAt(`splash-curtain${i}`, 'decor', 'water', sx + Math.cos(t) * 2.05, sz + Math.sin(t) * 2.05, 0.035, 2.4, 0, { castShadow: false }));
  }
  return out;
}

function splashHalf(): Solid[] {
  const [sx] = SPLASH;
  const out: Solid[] = [];
  // Low pillars and a short wall as cover.
  out.push(cylinderAt('splash-pillar-w', 'cover', 'rainbowOrange', sx - 5.5, 5, 0.6, 1.2));
  out.push(cylinderAt('splash-pillar-e', 'cover', 'pillarYellow', sx + 5.5, 5, 0.6, 1.2));
  out.push(boxAt('splash-wall', 'cover', 'pillarPurple', sx, 4.2, [3, 1.0, 0.5]));
  // Ground jets: thin water columns with a spray ball on top.
  for (const [i, [jx, jz, h]] of [[sx - 3, 2.5, 1.8], [sx + 3, 2.5, 2.2], [sx, 8, 1.6], [sx - 6.5, 1.5, 1.4], [sx + 6.5, 1.5, 1.5]].entries()) {
    out.push(cylinderAt(`splash-jet${i}`, 'decor', 'water', jx, jz, 0.06, h, 0, { castShadow: false }));
    out.push({ id: `splash-jet${i}-spray`, role: 'decor', shape: 'sphere', material: 'water', position: [jx, h, jz], radius: 0.24, castShadow: false });
    out.push(disc(`splash-jet${i}-nozzle`, 'white', jx, jz, 0.22, Y_SAND));
  }
  return out;
}

function sandbox(): Solid[] {
  const [cx, cz] = SAND;
  const out: Solid[] = [disc('sand', 'sandFlat', cx, cz, SAND_R, Y_SAND)];
  // Low timber border (decor: 15 cm, it never trips anyone).
  const n = 26;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * Math.PI * 2;
    const r = SAND_R + 0.15;
    out.push({
      id: `sand-border${i}`,
      role: 'decor',
      shape: 'box',
      material: 'border',
      position: [cx + Math.cos(t) * r, 0.075, cz + Math.sin(t) * r],
      size: [0.3, 0.15, ((Math.PI * 2 * r) / n) * 1.04],
      rotation: [0, -t, 0],
    });
  }
  // The sandcastle fort: four towers with purple roofs, walls between them with a gate to the north and south.
  const fx = cx + 1;
  const w = 2.4;
  for (const [i, [dx, dz]] of [[-w, -w], [w, -w], [-w, w], [w, w]].entries()) {
    out.push(cylinderAt(`castle-tower${i}`, 'structure', 'castle', fx + dx, cz + dz, 0.85, 3.0));
    out.push(coneAt(`castle-roof${i}`, 'decor', 'capPurple', fx + dx, cz + dz, 1.05, 1.3, 3.0, { castShadow: true }));
    out.push(boxAt(`castle-flag${i}`, 'decor', 'flag', fx + dx + 0.3, cz + dz, [0.55, 0.35, 0.03], 4.05));
    out.push(cylinderAt(`castle-flagpole${i}`, 'decor', 'mast', fx + dx, cz + dz, 0.025, 0.9, 4.2));
  }
  for (const sxw of [-1, 1]) out.push(boxAt(`castle-wall-${sxw > 0 ? 'e' : 'w'}`, 'cover', 'castle', fx + sxw * w, cz, [0.6, 1.6, w * 2 - 1.5]));
  for (const szw of [-1, 1])
    for (const sxw of [-1, 1])
      out.push(boxAt(`castle-wall-${szw > 0 ? 's' : 'n'}${sxw > 0 ? 'e' : 'w'}`, 'cover', 'castle', fx + sxw * 1.55, cz + szw * w, [1.0, 1.6, 0.6]));
  // Crenellations on the side walls.
  for (const sxw of [-1, 1]) for (const dz of [-1.1, 0, 1.1]) out.push(boxAt(`castle-cren-${sxw > 0 ? 'e' : 'w'}${dz}`, 'decor', 'castle', fx + sxw * w, cz + dz, [0.6, 0.35, 0.45], 1.6));
  return out;
}

function sandHalf(): Solid[] {
  const out: Solid[] = [];
  // Dune ridges: two ramps meeting at a crest, sand balls rounding the ends.
  const dune = (id: string, x: number, crest: number, length: number, h: number, run: number) => {
    out.push(ramp(`${id}-s`, 'sand', x, crest + run, length, run, h, '-z'));
    out.push(ramp(`${id}-n`, 'sand', x, crest - run, length, run, h, '+z'));
    for (const e of [-1, 1]) out.push({ id: `${id}-end${e > 0 ? 'e' : 'w'}`, role: 'decor', shape: 'sphere', material: 'sand', position: [x + (e * length) / 2, h - 1.25, crest], radius: 1.25, castShadow: false });
  };
  dune('dune-a', 28.2, 6.5, 4.5, 1.0, 2.2);
  dune('dune-b', 38.6, 5.8, 3.4, 0.9, 2.0);
  // Sand toys (decor).
  out.push(cylinderAt('sand-bucket', 'decor', 'pinkBucket', 31.2, 9.0, 0.28, 0.42, Y_SAND));
  out.push({ id: 'sand-spade', role: 'decor', shape: 'box', material: 'pillarYellow', position: [35.6, Y_SAND + 0.015, 8.6], size: [0.25, 0.04, 0.9], rotation: [0, 0.6, 0] });
  return out;
}

// ---------------------------------------------------------------------------------------------
// South half (Pink); mirrored to make the north half (Teal)
// ---------------------------------------------------------------------------------------------

// Clear of the flag (x 0, z 40.4) by CTF.fromSpawn, inside the posts and in front of the picnic tables.
const SPAWNS_SOUTH: [number, number][] = [
  [-7.4, 37],
  [-4.7, 36.5],
  [4.7, 36.5],
  [7.4, 37],
];

function pavilion(): Solid[] {
  const out: Solid[] = [];
  const cz = 38;
  out.push(boxAt('pav-floor', 'ground', 'pavFloor', 0, cz, [18, PAV_Y, 7]));
  for (const [i, [px, pz]] of [[-8.6, 34.9], [8.6, 34.9], [-8.6, 41.1], [8.6, 41.1], [-3, 41.1], [3, 41.1]].entries())
    out.push(cylinderAt(`pav-post${i}`, 'prop', 'white', px, pz, 0.14, 3.0, PAV_Y));
  // Pitched roof in the team colour, ridge along x.
  const tilt = Math.atan2(1.2, 4);
  for (const sz of [-1, 1])
    out.push({ id: `pav-roof-${sz > 0 ? 's' : 'n'}`, role: 'structure', shape: 'box', material: 'pinkRoof', position: [0, 3.7, cz + sz * 2], size: [19, 0.18, 4.35], rotation: [sz * tilt, 0, 0] });
  out.push(lying('pav-ridge', 'decor', 'white', 0, 4.36, cz, 0.12, 19.2, 'x'));
  // Team banner behind the flag.
  out.push(boxAt('pav-banner', 'decor', 'pinkTrim', 0, 41.25, [5.72, 1.1, 0.06], 1.8)); // reaches the posts at x ±3 (radius 0.14)
  // Painted windbreaks along the front, floor to eaves, before each pair of spawns: nobody up in a crow's nest can see
  // people arrive (parkWalk.test.ts casts the lines). Out by the middle or round the ends.
  for (const s of [-1, 1]) {
    out.push(boxAt(`pav-break${s}`, 'structure', 'pinkTrim', s * 5.65, 34.75, [5.3, 2.95, 0.12], PAV_Y));
    for (const x of [3.0, 5.65, 8.3]) out.push(boxAt(`pav-break-post${s}${x}`, 'decor', 'white', s * x, 34.75, [0.16, 3.0, 0.22], PAV_Y, { castShadow: true }));
    for (const y of [0.05, 2.75]) out.push(boxAt(`pav-break-rail${s}${y}`, 'decor', 'white', s * 5.65, 34.75, [5.3, 0.14, 0.2], PAV_Y + y));
    for (const [i, x] of [3.9, 5.0, 6.4, 7.5].entries()) out.push({ id: `pav-break-sun${s}${i}`, role: 'decor', shape: 'cylinder', material: ['rainbowYellow', 'rainbowOrange', 'rainbowBlue', 'rainbowRed'][i], position: [s * x, PAV_Y + (i % 2 ? 1.05 : 1.85), 34.75], radius: 0.42, height: 0.17, rotation: [Math.PI / 2, 0, 0] });
  }
  // Picnic tables.
  for (const tx of [-5, 5]) {
    out.push(boxAt(`pav-table${tx}`, 'prop', 'table', tx, 39, [2, 0.08, 0.85], PAV_Y + 0.72));
    for (const bz of [-1, 1]) out.push(boxAt(`pav-bench${tx}${bz}`, 'prop', 'table', tx, 39 + bz * 0.72, [2, 0.06, 0.3], PAV_Y + 0.42));
    for (const lx of [-0.8, 0.8]) out.push(boxAt(`pav-leg${tx}${lx}`, 'decor', 'table', tx + lx, 39, [0.08, 0.72, 1.6], PAV_Y));
  }
  // Spawn pads.
  for (const [i, [x, z]] of SPAWNS_SOUTH.entries()) out.push(disc(`pad${i}`, 'pinkPad', x, z, 0.7, PAV_Y + 0.01));
  return out;
}

/** Where the moving things stand (their frames are solids above, the things themselves map.swingers). */
const SWING_Y = 2.7;
const TYRE_SWING: [number, number] = [-35, 18.5];
const ROPES: [number, number] = [-36.5, 25.5];
const TOTEM: [number, number] = [-29.5, 15];
const RIDERS: [number, number, number][] = [[-25.6, 25.6, 0.5], [-27.9, 26.6, 0.1], [26, 28.2, -0.4], [28.2, 27.4, -0.1]];
const PINWHEELS: Vec3[] = [[-8.8, 2.2, 16.5], [-7.2, 1.8, 16.5], [7.2, 1.8, 15.5], [8.8, 2.2, 15.5]];

function swingersSouth(): SwingerDef[] {
  const out: SwingerDef[] = [];
  for (const [i, dx] of [-2, 0, 2].entries()) out.push({ id: `swing${i}`, kind: 'swing', position: [-12 + dx, SWING_Y, 26], variant: i });
  out.push({ id: 'tyre', kind: 'tyre', position: [TYRE_SWING[0], 2.88, TYRE_SWING[1]] });
  for (const i of [0, 1, 2]) out.push({ id: `rope${i}`, kind: 'rope', position: [ROPES[0] + (i - 1) * 1.35, 2.98, ROPES[1]], variant: i * 2 });
  for (const i of [0, 1, 2]) out.push({ id: `drum${i}`, kind: 'spinner', position: [TOTEM[0], 0.5 + i * 0.52, TOTEM[1]], variant: i * 2 });
  RIDERS.forEach(([x, z, yaw], i) => out.push({ id: `rider${i}`, kind: 'rider', position: [x, 0.03, z], yaw: Math.PI + yaw, variant: i % 2 }));
  for (const [i, z] of [25, 27.6].entries()) out.push({ id: `seesaw${i}`, kind: 'seesaw', position: [13, 0.55, z], variant: i });
  out.push({ id: 'merry', kind: 'merry', position: [0, 0.29, 21] });
  PINWHEELS.forEach((p, i) => out.push({ id: `pinwheel${i}`, kind: 'pinwheel', position: p, variant: i }));
  out.push({ id: 'climb-bell', kind: 'bell', position: [16.5, 3.65, 13] });
  out.push({ id: 'climb-wheel', kind: 'wheel', position: [16.5, 2.35, 11.75], scale: 0.62 });
  return out;
}

function playground(): Solid[] {
  const out: Solid[] = [];

  // --- West: swings and crawl tubes ---------------------------------------------------------
  const sw = { x: -12, z: 26 };
  for (const fx of [sw.x - 3.6, sw.x + 3.6])
    for (const sz of [-1, 1]) {
      const L = Math.hypot(1.2, 2.7);
      out.push({ id: `swing-leg${fx}${sz}`, role: 'prop', shape: 'cylinder', material: 'metalRed', position: [fx, 1.35, sw.z + sz * 0.6], radius: 0.08, height: L, rotation: [-sz * Math.asin(1.2 / L), 0, 0] });
    }
  out.push(lying('swing-beam', 'decor', 'metalRed', sw.x, SWING_Y, sw.z, 0.1, 7.6, 'x'));
  // The tyre swing's frame, further west, and the rope bars behind it (what hangs there is in map.swingers).
  const frame = (id: string, x: number, z: number, half: number, y: number, mat: string) => {
    const L = Math.hypot(1, y);
    for (const e of [-1, 1]) for (const sz of [-1, 1]) out.push({ id: `${id}-leg${e}${sz}`, role: 'prop', shape: 'cylinder', material: mat, position: [x + e * half, y / 2, z + sz * 0.5], radius: 0.08, height: L, rotation: [-sz * Math.asin(1 / L), 0, 0] });
    out.push(lying(`${id}-beam`, 'decor', mat, x, y, z, 0.1, half * 2 + 0.4, 'x'));
    for (const e of [-1, 1]) out.push({ id: `${id}-cap${e}`, role: 'decor', castShadow: true, shape: 'sphere', material: 'rainbowYellow', position: [x + e * (half + 0.2), y, z], radius: 0.15 });
  };
  frame('tyre-frame', TYRE_SWING[0], TYRE_SWING[1], 1.6, 2.9, 'metalYellow');
  frame('rope-frame', ROPES[0], ROPES[1], 2.3, 3, 'metalBlue');
  // The drum totem's pole and the riders' foot plates.
  out.push(cylinderAt('totem-pole', 'prop', 'white', TOTEM[0], TOTEM[1], 0.09, 2.1), { id: 'totem-top', role: 'decor', castShadow: true, shape: 'sphere', material: 'rainbowRed', position: [TOTEM[0], 2.15, TOTEM[1]], radius: 0.17 });
  for (const [i, [x, z]] of RIDERS.entries()) out.push(disc(`rider-pad${i}`, 'rubberYellow', x, z, 0.95, Y_RING), cylinderAt(`rider-plate${i}`, 'decor', 'metalGrey', x, z, 0.22, 0.05));
  // Crawl tubes: hollow concrete pipes lying on the lawn, a ring of staves (each a collider) round an open floor.
  // Inside they are 1.7 m across: everyone fits crouching (Big Bonk crouched is 1.39 m tall), small characters
  // walk through. The bots' nav grid sees no headroom inside, so bots go round them.
  const tube = (id: string, x: number, z: number, len: number, axis: 'x' | 'z') => {
    const n = 12;
    for (let k = -5; k <= 5; k++) {
      // 0 = the top stave; the ±150° staves reach into the lawn (the ring meets it at about ±157°), closing the
      // sides down to the ground; the ones below would be underground.
      const t = (k / n) * Math.PI * 2;
      const dy = TUBE.mid * Math.cos(t);
      const ds = TUBE.mid * Math.sin(t);
      out.push({
        id: `${id}-stave${k + 5}`,
        role: 'cover',
        shape: 'box',
        material: k % 2 ? 'pipe' : 'pipeStripe',
        position: axis === 'x' ? [x, TUBE.inner + dy, z + ds] : [x - ds, TUBE.inner + dy, z],
        size: axis === 'x' ? [len, TUBE.thick, TUBE.stave] : [TUBE.stave, TUBE.thick, len],
        rotation: axis === 'x' ? [t, 0, 0] : [0, 0, t],
      });
    }
  };
  for (const [id, x, z, len, axis] of TUBES) tube(id, x, z, len, axis);

  // --- Centre: merry-go-round on its rubber pad, flower planters ------------------------------
  const mg = { x: 0, z: 21 };
  out.push(disc('merry-pad', 'rubberYellow', mg.x, mg.z, 4.2, Y_RING));
  out.push(cylinderAt('merry', 'prop', 'pinkMerry', mg.x, mg.z, 2.1, 0.26, 0.03));
  out.push({ ...cylinderAt('merry-pole', 'prop', 'white', mg.x, mg.z, 0.12, 1.1, 0.29), invisible: true });
  const planter = (id: string, x: number, z: number) => {
    out.push(boxAt(id, 'cover', 'planter', x, z, [2.2, 0.8, 1.0]));
    out.push(boxAt(`${id}-soil`, 'decor', 'soil', x, z, [2.0, 0.02, 0.8], 0.8));
    const flowers = ['rainbowRed', 'rainbowYellow', 'rainbowPurple', 'white', 'rainbowOrange'];
    flowers.forEach((m, i) => out.push({ id: `${id}-f${i}`, role: 'decor', shape: 'sphere', material: m, position: [x - 0.8 + i * 0.4, 0.95 + (i % 2) * 0.01, z + (i % 2 ? 0.18 : -0.18)], radius: 0.17 }));
  };
  planter('planter-w', -8, 16.5);
  planter('planter-e', 8, 15.5);

  // --- East: seesaws and the climbing frame ---------------------------------------------------
  for (const [i, z] of [25, 27.6].entries()) {
    out.push(boxAt(`seesaw${i}-stand`, 'prop', 'pillarYellow', 13, z, [0.4, 0.45, 0.4]));
    // Knee-high collider under the plank (which tips: map.swingers), so nobody walks through the middle of it.
    out.push({ ...boxAt(`seesaw${i}`, 'cover', 'seesaw', 13, z, [4, 0.5, 0.35]), invisible: true });
  }
  const cf = { x: 16.5, z: 13 };
  out.push(boxAt('climb-deck', 'structure', 'pillarPurple', cf.x, cf.z, [2.4, 0.2, 2.4], 1.4));
  for (const [i, [dx, dz]] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]].entries()) {
    out.push(cylinderAt(`climb-post${i}`, 'prop', 'metalRed', cf.x + dx, cf.z + dz, 0.09, 1.4));
    out.push(cylinderAt(`climb-roofpost${i}`, 'decor', 'metalRed', cf.x + dx, cf.z + dz, 0.06, 1.9, 1.6));
  }
  out.push(coneAt('climb-roof', 'decor', 'pillarYellow', cf.x, cf.z, 1.9, 1.2, 3.5, { castShadow: true }));
  out.push(ramp('climb-ramp', 'rubberPurple', cf.x, cf.z + 1.2 + 2.6, 1.3, 2.6, 1.6, '-z'));
  out.push(ramp('climb-slide', 'slide', cf.x + 1.2 + 2.8, cf.z, 1.0, 2.8, 1.6, '-x'));
  for (const y of [0.45, 0.9]) out.push(lying(`climb-bar${y}`, 'decor', 'metalYellow', cf.x, y, cf.z - 1.1, 0.04, 2.2, 'x'));

  // Pinwheels in the planters.
  for (const [i, [x, y, z]] of PINWHEELS.entries()) out.push(cylinderAt(`pin-pole${i}`, 'decor', 'white', x, z - 0.06, 0.035, y, 0, { castShadow: true }));

  // --- Back corners: a tyre wall (west) and an ice-cream kiosk (east) -------------------------
  out.push({ ...boxAt('tyre-wall', 'cover', 'pipeDark', -30, 33.5, [4.2, 0.85, 0.45]), invisible: true });
  for (let i = 0; i < 6; i++)
    out.push({ id: `tyre${i}`, role: 'decor', castShadow: true, shape: 'model', model: 'old_tyre', position: [-31.75 + i * 0.7, 0.42, 33.5], scale: 1.5 });
  out.push(boxAt('kiosk', 'structure', 'kiosk', 32, 34, [3, 2.4, 2]));
  out.push(boxAt('kiosk-roof', 'decor', 'pinkRoof', 32, 34, [3.5, 0.16, 2.6], 2.4, { castShadow: true }));
  out.push({ id: 'kiosk-cone', role: 'decor', castShadow: true, shape: 'cone', material: 'waffle', position: [32, 3.25, 34], radius: 0.55, height: 1.4, rotation: [Math.PI, 0, 0] });
  out.push({ id: 'kiosk-scoop-a', role: 'decor', castShadow: true, shape: 'sphere', material: 'pinkScoop', position: [32, 4.1, 34], radius: 0.6 });
  out.push({ id: 'kiosk-scoop-b', role: 'decor', castShadow: true, shape: 'sphere', material: 'mint', position: [32, 4.75, 34], radius: 0.45 });
  out.push(cylinderAt('umbrella-pole', 'prop', 'white', 28.6, 34.5, 0.05, 2.4));
  out.push(coneAt('umbrella', 'decor', 'rainbowOrange', 28.6, 34.5, 1.4, 0.6, 2.2, { castShadow: true }));

  // --- Rainbow arch over the path in front of the pavilion -------------------------------------
  out.push(...rainbowArch('arch', 0, 32.8));

  return out;
}

/** Trees round the edge, kept off the pavilion, flanks and paths. */
const TREES_SOUTH: [number, number, number][] = [
  [-40.5, 40.5, 1.1],
  [-34.5, 42, 0.9],
  [-41.5, 32.5, 1.0],
  [40.5, 40.5, 1.15],
  [34.5, 42, 0.95],
  [41.5, 32.5, 1.0],
  [-41.5, 21, 1.2],
  [41.5, 21, 1.1],
  [-15, 42, 0.9],
  [15, 42, 0.85],
  [-25, 41.5, 1.0],
  [25, 41.5, 1.05],
  [-41.5, 12.5, 0.95],
  [41.5, 13.5, 0.9],
  [-29, 22, 0.8],
  [26.2, 24.2, 0.85],
];

/** A white picket fence just inside the boundary walls (decor: the walls stop players). */
function fence(): Solid[] {
  const out: Solid[] = [];
  const e = HALF - 0.4;
  const step = 0.9;
  const nx = Math.round((2 * e) / step);
  for (let i = 0; i <= nx; i++) out.push(boxAt(`picket-s${i}`, 'decor', 'white', -e + (i * 2 * e) / nx, e, [0.1, 1.0, 0.03], 0, { castShadow: true }));
  const nz = Math.round(e / step);
  for (const sx of [-1, 1]) for (let i = 1; i < nz; i++) out.push(boxAt(`picket-${sx > 0 ? 'e' : 'w'}${i}`, 'decor', 'white', sx * e, (i * e) / nz, [0.03, 1.0, 0.1], 0, { castShadow: true }));
  for (const y of [0.3, 0.75]) {
    out.push(boxAt(`fence-rail-s${y}`, 'decor', 'white', 0, e - 0.04, [2 * e, 0.08, 0.04], y));
    for (const sx of [-1, 1]) out.push(boxAt(`fence-rail-${sx > 0 ? 'e' : 'w'}${y}`, 'decor', 'white', sx * (e - 0.04), e / 2, [0.04, 0.08, e], y));
  }
  return out;
}

function paths(): Solid[] {
  return [
    strip('path-front', -23, 29.5, 23, 32.5),
    strip('path-w', -23, 0, -20, 29.5),
    strip('path-e', 20, 0, 23, 29.5),
    strip('path-mid-a', -1.5, 25.1, 1.5, 34.5),
    strip('path-mid-b', -1.5, BEAM, 1.5, 16.9),
  ];
}

function southHalf(): Solid[] {
  return [...shipHalf(), ...splashHalf(), ...sandHalf(), ...pavilion(), ...playground(), ...fence(), ...paths(), ...TREES_SOUTH.map(([x, z, s], i) => tree(`tree${i}`, x, z, s)), ...ballPit(), ...wayOuts()];
}

// ---------------------------------------------------------------------------------------------
// Backdrop: rolling green hills and tree lines beyond the fence (decor only)
// ---------------------------------------------------------------------------------------------

function backdrop(): Solid[] {
  const r = seededRandom(2024);
  const out: Solid[] = [];
  let n = 0;
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * Math.PI * 2 + r() * 0.2;
    const d = 115 + r() * 30;
    const rad = 38 + r() * 18;
    out.push({ id: `hill${n++}`, role: 'decor', shape: 'sphere', material: i % 2 ? 'hillA' : 'hillB', position: [Math.cos(t) * d, -rad + 10 + r() * 8, Math.sin(t) * d], radius: rad, castShadow: false });
  }
  // Meadow from the fence out to the hills, so the tree line stands on something.
  const [near, far] = [HALF + 4, 170];
  for (const e of [-1, 1]) {
    out.push(slab(`meadow-x${e}`, 'decor', 'meadow', e > 0 ? [near, -far, far, far] : [-far, -far, -near, far], -0.02, 0.4, { castShadow: false }));
    out.push(slab(`meadow-z${e}`, 'decor', 'meadow', e > 0 ? [-near, near, near, far] : [-near, -far, near, -near], -0.02, 0.4, { castShadow: false }));
  }
  return out;
}

/** The tree line beyond the fence: whole trees, trunks and all, in two loose rows. */
function treeLine(): KitPieceDef[] {
  const r = seededRandom(77);
  const out: KitPieceDef[] = [];
  for (let i = 0; i < 46; i++) {
    const t = ((i + r() * 0.5) / 46) * Math.PI * 2;
    // Along the square fence, not a circle: 5 to 26 m outside it.
    const k = (HALF + 6 + (i % 2) * 9 + r() * 9) / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
    out.push({ kind: `farTree:${i % 3}`, material: 'farLeaf', position: [Math.cos(t) * k, -0.05, Math.sin(t) * k], scale: 1.25 + r() * 0.75, yaw: r() * 6, tint: LEAVES[i % 3], castShadow: false, paint: false, ...(i % 2 ? { low: 'none' } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------------

const south = prefixIds('s', southHalf());
/** The north half is Teal's: team materials ('pink…') become their 'teal…' twins. */
const teamSwap = (m: string) => (m.startsWith('pink') ? `teal${m.slice(4)}` : m);

const solids: Solid[] = [
  ...ground(),
  ...boundary(SIZE),
  ...south,
  ...mirrorZ(south, teamSwap).map((s) => ({ ...s, id: s.id.replace(/^n-s-/, 'n-') })),
  ...shipCentre(),
  // The two pickets on the centre line of the east and west fences (each half's fence stops short of z = 0).
  ...[-1, 1].map((sx) => boxAt(`picket-${sx > 0 ? 'e' : 'w'}-mid`, 'decor', 'white', sx * (HALF - 0.4), 0, [0.03, 1.0, 0.1], 0, { castShadow: true })),
  ...splashPad(),
  ...sandbox(),
  ...backdrop(),
];

const kit: KitPieceDef[] = [
  ...TREES_SOUTH.flatMap(([x, z, s], i) => [...treeLooks(x, z, s, i), ...treeLooks(x, -z, s, i)]),
  ...shipLooks(),
  ...undergroundLooks(),
  ...treeLine(),
];

const swingersOfSouth = swingersSouth();
const swingers: SwingerDef[] = [
  ...swingersOfSouth.map((d) => ({ ...d, id: `s-${d.id}` })),
  ...swingersOfSouth.map((d) => ({ ...d, id: `n-${d.id}`, position: [d.position[0], d.position[1], -d.position[2]] as Vec3, yaw: Math.PI - (d.yaw ?? 0) })),
  { id: 'helm', kind: 'wheel', position: [-11.12, QD + 1.15, 0], yaw: Math.PI / 2 },
  { id: 'ship-bell', kind: 'bell', position: [BREAK - 0.1, QD + 2.05, 0], yaw: Math.PI / 2 },
];

const ballPits: BallPitDef[] = [
  { id: 'pit-s', rect: PIT, floor: PIT_FLOOR, surface: PIT_SURFACE, trapdoor: { rect: TRAP, material: 'trapLid' } },
  { id: 'pit-n', rect: mirrorRect(PIT), floor: PIT_FLOOR, surface: PIT_SURFACE, trapdoor: { rect: mirrorRect(TRAP), material: 'trapLid' } },
];

/** Facing the way out: the inner two the gap in the middle, the outer two round their end of the windbreak. */
const spawnYaw = (x: number) => Math.sign(x) * (Math.abs(x) < 6 ? 0.98 : -0.72);
const spawnPoints: SpawnPoint[] = SPAWNS_SOUTH.flatMap(([x, z], i) => [
  { id: `spawn-a${i + 1}`, position: [x, PAV_Y, z] as Vec3, yaw: spawnYaw(x), team: 'pink' as const },
  { id: `spawn-b${i + 1}`, position: [x, PAV_Y, -z] as Vec3, yaw: Math.PI - spawnYaw(x), team: 'teal' as const },
]);

/** Both halves of a south-half rectangle [x0, z0, x1, z1]. */
const bothHalves = (r: Rect): Rect[] => [r, [r[0], -r[3], r[2], -r[1]]];

const bouncePadsSouth: BouncePadDef[] = [
  // Beside the stern: a sprinting run-up toward the stern lands on the quarter-deck (checked in headless Chromium;
  // at walking pace you come down on the top of the slide).
  { position: [-5, 0, 10], radius: 1.1, launch: 7.3 },
  // By the gangplank: a sprint straight at the ship lands on the main deck (walking, you hit the bulwark and drop
  // back to the lawn); or bounce over the climbing frame.
  { position: [9.5, 0, 9.8], radius: 1.1, launch: 5.6 },
];
const bouncePads: BouncePadDef[] = bouncePadsSouth.flatMap((p) => [p, { ...p, position: [p.position[0], p.position[1], -p.position[2]] as Vec3 }]);

const NO_GRASS: Rect[] = [
  ...bothHalves([-23, 29.5, 23, 32.5]),
  [-23, -29.5, -20, 29.5],
  [20, -29.5, 23, 29.5],
  [-1.5, -34.5, 1.5, 34.5],
  [SPLASH[0] - SPLASH_R - 0.5, -SPLASH_R - 0.5, SPLASH[0] + SPLASH_R + 0.5, SPLASH_R + 0.5],
  [SAND[0] - SAND_R - 0.4, -SAND_R - 0.4, SAND[0] + SAND_R + 0.4, SAND_R + 0.4],
  ...bothHalves([-4.3, 16.7, 4.3, 25.3]),
  ...bothHalves([PIT[0] - 0.8, PIT[1] - 0.8, PIT[2] + 0.8, PIT[3] + 0.8]),
  ...bothHalves([STUMP[0] - 1.5, STUMP[1] - 1.5, STUMP[0] + 2, STUMP[1] + 1.5]),
  ...bothHalves([HOUSE[0] - 1.5, HOUSE[1] - 1.5, HOUSE[0] + 1.6, HOUSE[1] + 1.5]),
  // No grass growing inside the crawl tubes.
  ...TUBES.flatMap(([, x, z, len, axis]): Rect[] => {
    const hx = (axis === 'x' ? len / 2 : TUBE.inner + TUBE.thick) + 0.2;
    const hz = (axis === 'z' ? len / 2 : TUBE.inner + TUBE.thick) + 0.2;
    return bothHalves([x - hx, z - hz, x + hx, z + hz]);
  }),
  ...bouncePads.map(({ position: [x, , z], radius: r }): Rect => [x - r - 0.2, z - r - 0.2, x + r + 0.2, z + r + 0.2]),
];

const LAWN = { baseColor: '#2f641f', tipColor: '#9cc454', colorJitter: 0.45, maxHeight: 0.1, avoid: NO_GRASS, maxDistance: 34 } as const;
const grass: GrassFieldDef[] = [
  { ...LAWN, areas: [[-44.5, -44.5, 44.5, 44.5]], density: 2.6, height: [0.16, 0.34], edgeBias: { width: 0.5, strength: 2 }, seed: 3 },
  // Little flowers: sparse tufts with pink, yellow and white tips in the outer lawns.
  { ...LAWN, areas: [[-44.5, -44.5, 44.5, -20], [-44.5, 20, 44.5, 44.5]], density: 0.22, height: [0.2, 0.3], tipColor: '#ff7ac6', seed: 7 },
  { ...LAWN, areas: [[-44.5, -44.5, 44.5, -20], [-44.5, 20, 44.5, 44.5]], density: 0.22, height: [0.2, 0.3], tipColor: '#ffe14d', seed: 8 },
];

const scatter: ScatterDef[] = [
  // Bushes along the fence.
  {
    model: 'shrub_02',
    areas: [...bothHalves([-44, 42.6, -10, 44.2]), ...bothHalves([10, 42.6, 44, 44.2]), [-44.2, -40, -42.8, 40], [42.8, -40, 44.2, 40]],
    count: 46,
    seed: 4,
    scale: [0.7, 1.1],
    tint: '#c8f090',
    colorJitter: 0.2,
    sway: 0.5,
    maxHeight: 0.1,
    maxDistance: 55,
    cellSize: 30,
  },
];

/** Balloons in view of both bases, over the ship, the splash pad and the fort; practice buddies near Pink's base. */
const targetsSouth: TargetDef[] = [
  { kind: 'balloon', position: [-9, 2.6, 29] },
  { kind: 'balloon', position: [9, 2.8, 29] },
  { kind: 'balloon', position: [-26, 2.5, 21] },
  { kind: 'balloon', position: [26, 2.4, 19] },
  { kind: 'balloon', position: [-4.5, 2.4, 14.5] },
  { kind: 'balloon', position: [13, 3.0, 7] },
];
const targets: TargetDef[] = [
  ...targetsSouth.flatMap((t) => [t, { ...t, position: [t.position[0], t.position[1], -t.position[2]] as Vec3 }]),
  { kind: 'balloon', position: [-4.6, 4.7, 0] },
  { kind: 'balloon', position: [34, 3.2, 0] },
  { kind: 'balloon', position: [-28.5, 2.6, 0] },
  { kind: 'buddy', position: [-5, 0, 27], yaw: Math.PI },
  { kind: 'buddy', position: [5, 0, 27], yaw: Math.PI },
  { kind: 'buddy', position: [-14, 0, 20], yaw: Math.PI },
];

/** Pickup spots: mirrored pairs across the three lanes, and the prize on the ship's main deck. */
const pickups: PickupSpot[] = [
  { position: [-36, 0, 7], gear: 'waterBalloons' },
  { position: [-36, 0, -7], gear: 'waterBalloons' },
  { position: [33, 0, 7], gear: 'bloopPump' },
  { position: [33, 0, -7], gear: 'hoseSprayer' },
  { position: [-17, 0, 19], gear: 'splatMine' },
  { position: [-17, 0, -19], gear: 'popShield' },
  { position: [17.5, 0, 20] },
  { position: [17.5, 0, -20] },
  { position: [4, 0, 17.5] },
  { position: [4, 0, -17.5] },
  { position: [-30, 0, 29] },
  { position: [-30, 0, -29] },
  { position: [6.25, DECK, 0], gear: 'rapidSplatter' },
];

/** The sun's direction: a warm late-afternoon sun from the west-southwest, low enough for long shadows. */
const SUN: Vec3 = [-84, 70, 24];

/** Free-for-all spawn spots (the ship deck, the corners, both flanks): spread over the whole map, mirrored, each facing into the play area. */
const ffaSpawns: SpawnPoint[] = [
  { id: 'ffa-1', position: [0, DECK, 0], yaw: -1.5708 },
  { id: 'ffa-2', position: [40.5, 0, -38.5], yaw: 2.33 },
  { id: 'ffa-3', position: [40.5, 0, 38.5], yaw: 0.81 },
  { id: 'ffa-4', position: [-38.5, 0, -40.5], yaw: -2.38 },
  { id: 'ffa-5', position: [-38.5, 0, 40.5], yaw: -0.76 },
  { id: 'ffa-6', position: [-40.5, 0, -4.5], yaw: -1.68 },
  { id: 'ffa-7', position: [-40.5, 0, 4.5], yaw: -1.46 },
  { id: 'ffa-8', position: [8.5, 0, -31.5], yaw: 2.88 },
  { id: 'ffa-9', position: [8.5, 0, 31.5], yaw: 0.26 },
  { id: 'ffa-10', position: [28.5, 1, -6.5], yaw: 1.8 },
  { id: 'ffa-11', position: [28.5, 1, 6.5], yaw: 1.35 },
];

export const parkMap: GameMap = {
  id: 'park',
  name: 'Rainbow Park',
  description: 'A giant candy-coloured playground with a pirate ship in the middle, on a sunny afternoon.',
  size: SIZE,
  materials: {
    boundary: { color: '#000000' },
    meadow: { color: '#6f9c46', roughness: 1, wear: { color: '#8f8f46', amount: 0.7, scale: 11, grain: 0.3 } },
    // Under the lawn: earth walls, a trodden floor, timber props; `lamps` lights them from the lanterns.
    caveWall: { color: '#a08a74', texture: { set: 'rock_wall_02', tile: 2.6, normalScale: 1.8 }, wear: { color: '#3c2c24', amount: 0.6, scale: 1.7, streaks: 0.35 }, lamps: true },
    caveFloor: { color: '#ac9880', texture: { set: 'stony_dirt_path', tile: 2.4, normalScale: 1.5 }, wear: { color: '#46352a', amount: 0.5, scale: 1.9, roughness: -0.3 }, lamps: true },
    caveRoof: { color: '#6e5642', texture: { set: 'stony_dirt_path', tile: 2, normalScale: 1.8 }, wear: { color: '#2e221c', amount: 0.6, scale: 1.4 }, lamps: true },
    caveRock: { color: '#9a8470', texture: { set: 'rock_wall_02', tile: 1.4, normalScale: 1 }, wear: { color: '#4a3a30', amount: 0.5, scale: 0.7 }, lamps: true },
    pitProp: { color: '#c79a68', texture: { set: 'weathered_planks', tile: 1.1 }, lamps: true },
    root: { color: '#7a5a40', wear: { color: '#4a3426', amount: 0.5, scale: 0.3 }, lamps: true },
    stem: { color: '#e8e0cf', wear: { color: '#a89a80', amount: 0.4, scale: 0.2 }, lamps: true },
    glowCap: { color: '#4fd8bc', emissive: '#2fd0ac', emissiveIntensity: 0.32, roughness: 0.5, wear: { color: '#d8fff0', amount: 0.8, scale: 0.16 } },
    crystal: { color: '#c8d6ff', emissive: '#4a5cd8', emissiveIntensity: 0.22, roughness: 0.15, wear: { color: '#6f80ff', amount: 0.6, scale: 0.35 } },
    lampGlow: { color: '#ffd9a0', emissive: '#ffb04a', emissiveIntensity: 2.2 },
    iron: { color: '#5c6068', roughness: 0.55, metalness: 0.4, wear: { color: '#6b4a38', amount: 0.6, scale: 0.4 } },
    // The ball pits.
    pinkVinyl: { color: '#e8589f', roughness: 0.45, wear: { color: '#b03f78', amount: 0.35, scale: 0.9, roughness: 0.2 } },
    tealVinyl: { color: '#22aea6', roughness: 0.45, wear: { color: '#157670', amount: 0.35, scale: 0.9, roughness: 0.2 } },
    pitLiner: { color: '#5b6ee0', roughness: 0.6, wear: { color: '#3a479e', amount: 0.4, scale: 0.8 } },
    pitFloor: { color: '#4a59b8', roughness: 0.8, wear: { color: '#333f8a', amount: 0.5, scale: 0.7, grain: 0.3 } },
    trapLid: { color: '#a9743f', texture: { set: 'weathered_planks', tile: 0.9 } },
    // The garden house.
    houseWall: { color: '#7fb4d8', texture: { set: 'weathered_planks', tile: 1.3, normalScale: 1.2, reliefOnly: true }, wear: { color: '#4d7594', amount: 0.5, scale: 0.9, streaks: 0.35 } },
    rug: { color: '#c9503f', texture: { set: 'thatch_roof_angled', tile: 0.7, normalScale: 0.6, reliefOnly: true }, wear: { color: '#8a2f2a', amount: 0.5, scale: 0.35 } },
    // Shapes with their own colours (kitShapes.ts).
    toy: { color: '#ffffff', roughness: 0.45, wear: { color: '#cfc4b0', amount: 0.25, scale: 0.5 } },
    cloth: { color: '#ffffff', roughness: 0.9 },
    sail: { color: '#ffffff', texture: { set: 'weathered_planks', tile: 1.5, normalScale: 0.25, reliefOnly: true }, wear: { color: '#d8c8a8', amount: 0.3, scale: 1.4, streaks: 0.2 } },
    rope: { color: '#cfae78', roughness: 0.95, wear: { color: '#8f7347', amount: 0.5, scale: 0.25 } },
    brass: { color: '#e0b040', roughness: 0.35, metalness: 0.35, wear: { color: '#8a6426', amount: 0.4, scale: 0.4 } },
    lawn: { color: '#67a53f', texture: { set: 'forrest_ground_01', tile: 2.4, normalScale: 1.2, reliefOnly: true }, wear: { color: '#968638', amount: 0.75, scale: 5, grain: 0.6 } },
    rubberPath: { color: '#c9793f', texture: { set: 'asphalt_02', tile: 2, normalScale: 0.8, reliefOnly: true }, wear: { color: '#8a4c2a', amount: 0.6, scale: 2.6, grain: 0.8 } },
    rubberYellow: { color: '#dba632', texture: { set: 'asphalt_02', tile: 2, normalScale: 0.8, reliefOnly: true }, wear: { color: '#97702a', amount: 0.55, scale: 1.8, grain: 0.8 } },
    rubberPurple: { color: '#7446c4', texture: { set: 'asphalt_02', tile: 2, normalScale: 0.8, reliefOnly: true }, wear: { color: '#4a3180', amount: 0.55, scale: 1.8, grain: 0.8 } },
    splash: { color: '#3a9cc4', texture: { set: 'asphalt_02', tile: 2, normalScale: 0.7, reliefOnly: true }, wear: { color: '#236c93', amount: 0.65, scale: 2.2, grain: 0.5, roughness: -0.6 } },
    white: { color: '#ece5d8', texture: { set: 'weathered_planks', tile: 1.2, normalScale: 0.7, reliefOnly: true }, wear: { color: '#a89a80', amount: 0.5, scale: 0.9, streaks: 0.35 } },
    water: { color: '#c8f2ff', emissive: '#7fdcff', emissiveIntensity: 0.25, opacity: 0.45, roughness: 0.1 },
    capPurple: { color: '#8752d6', roughness: 0.6, wear: { color: '#5c3a96', amount: 0.5, scale: 0.9 } },
    pillarYellow: { color: '#e0b035', roughness: 0.65, wear: { color: '#94702c', amount: 0.5, scale: 0.8, streaks: 0.4 } },
    pillarPurple: { color: '#7c48d6', roughness: 0.65, wear: { color: '#4d3189', amount: 0.5, scale: 0.8, streaks: 0.4 } },
    sand: { color: '#dcb874', texture: { set: 'snow_field_aerial', tile: 4, normalScale: 1.4, reliefOnly: true }, wear: { color: '#b58a4e', amount: 0.6, scale: 1.8, grain: 0.9 } },
    sandFlat: { color: '#e2c384', texture: { set: 'snow_field_aerial', tile: 4, normalScale: 1.2, reliefOnly: true }, wear: { color: '#b98f55', amount: 0.6, scale: 2.2, grain: 0.9 } },
    castle: { color: '#d9b46c', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 1.6, reliefOnly: true }, wear: { color: '#a57a42', amount: 0.55, scale: 1.1, streaks: 0.4, grain: 0.7 } },
    border: { color: '#c98a4b', texture: { set: 'weathered_planks', tile: 1.2 } },
    pinkBucket: { color: '#ff4fa3', roughness: 0.5 },
    tealBucket: { color: '#16b8b0', roughness: 0.5 },
    // The ship: purple hull, yellow trim, warm planks.
    hull: { color: '#9253a6', texture: { set: 'weathered_planks', tile: 1.6, normalScale: 1.3, reliefOnly: true }, wear: { color: '#5f3560', amount: 0.55, scale: 1.6, streaks: 0.45 } },
    trim: { color: '#d9a92f', texture: { set: 'weathered_planks', tile: 1.2, normalScale: 1, reliefOnly: true }, wear: { color: '#8a6426', amount: 0.6, scale: 1.1, streaks: 0.45 } },
    deck: { color: '#e8b98a', texture: { set: 'wooden_rough_planks', tile: 2.2 } },
    plank: { color: '#f0c49a', texture: { set: 'weathered_planks', tile: 1.4 } },
    mast: { color: '#c48a52', texture: { set: 'weathered_planks', tile: 1, normalScale: 1, reliefOnly: true }, wear: { color: '#7e5230', amount: 0.55, scale: 0.8, streaks: 0.4 } },
    // Oiled boards: the nests, rail caps and horn boxes.
    timber: { color: '#d9a468', texture: { set: 'weathered_planks', tile: 1.1, normalScale: 1.1, reliefOnly: true }, wear: { color: '#8f6238', amount: 0.55, scale: 0.7, streaks: 0.4 } },
    porthole: { color: '#2b2b55', emissive: '#5fd8ff', emissiveIntensity: 0.15, roughness: 0.3 },
    chest: { color: '#b8733c', texture: { set: 'weathered_planks', tile: 0.8 } },
    // Neutral pennants (no team colour on the shared ground in the middle).
    flag: { color: '#ffcf3a', roughness: 0.9 },
    slide: { color: '#c077cc', roughness: 0.35, wear: { color: '#6a43ad', amount: 0.55, scale: 1.4, roughness: 0.25 } },
    slideSide: { color: '#9c50a8', roughness: 0.45, wear: { color: '#472a85', amount: 0.5, scale: 1.2 } },
    tube: { color: '#b07cff', opacity: 0.35, roughness: 0.2 },
    rainbowRed: { color: '#e04444', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#8f2c2e', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowOrange: { color: '#e68a2e', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#9a5822', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowYellow: { color: '#ecd04a', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#a88a2e', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowGreen: { color: '#52b252', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#2f7238', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowBlue: { color: '#3a93dc', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#255f98', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowPurple: { color: '#9150e0', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#5b3494', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    // Playground kit.
    metalRed: { color: '#d9582f', roughness: 0.5, metalness: 0.2, wear: { color: '#6e3a26', amount: 0.6, scale: 0.7, roughness: 0.3 } },
    metalBlue: { color: '#3a7fd0', roughness: 0.5, metalness: 0.2, wear: { color: '#2a4a7a', amount: 0.6, scale: 0.7, roughness: 0.3 } },
    metalYellow: { color: '#dcab30', roughness: 0.5, metalness: 0.2, wear: { color: '#7a5428', amount: 0.6, scale: 0.7, roughness: 0.3 } },
    metalGrey: { color: '#a9adb3', roughness: 0.45, metalness: 0.6, wear: { color: '#6b5a4c', amount: 0.5, scale: 0.6, roughness: 0.3 } },
    seat: { color: '#2b2b55', roughness: 0.8 },
    seesaw: { color: '#1a9f98', texture: { set: 'weathered_planks', tile: 1, normalScale: 0.8, reliefOnly: true }, wear: { color: '#15605c', amount: 0.55, scale: 0.8 } },
    pipe: { color: '#dc842a', roughness: 0.75, wear: { color: '#8f4f20', amount: 0.6, scale: 1.2, streaks: 0.45 } },
    pipeStripe: { color: '#e09c48', roughness: 0.75, wear: { color: '#98602c', amount: 0.55, scale: 1.2, streaks: 0.45 } },
    pipeDark: { color: '#5a2c00', roughness: 1 },
    pinkMerry: { color: '#ff4fa3', roughness: 0.6 },
    tealMerry: { color: '#16b8b0', roughness: 0.6 },
    planter: { color: '#ffb066', texture: { set: 'weathered_planks', tile: 1 } },
    soil: { color: '#8a6a50', texture: { set: 'forrest_ground_01', tile: 1.4 } },
    kiosk: { color: '#86cdb7', texture: { set: 'weathered_planks', tile: 1.4, normalScale: 1, reliefOnly: true }, wear: { color: '#4f8576', amount: 0.5, scale: 1, streaks: 0.4 } },
    waffle: { color: '#c98d4a', roughness: 0.85, wear: { color: '#8a5a2c', amount: 0.55, scale: 0.6 } },
    pinkScoop: { color: '#ff8cc4', roughness: 0.7 },
    tealScoop: { color: '#7fe8de', roughness: 0.7 },
    mint: { color: '#b8f5c8', roughness: 0.7 },
    // Team colours ('pink…' turns 'teal…' in the north half).
    pinkRoof: { color: '#dc4f97', texture: { set: 'roof_planks', tile: 2.4, normalScale: 1.4, reliefOnly: true }, wear: { color: '#8c3462', amount: 0.55, scale: 2 } },
    tealRoof: { color: '#1ca9a1', texture: { set: 'roof_planks', tile: 2.4, normalScale: 1.4, reliefOnly: true }, wear: { color: '#126863', amount: 0.55, scale: 2 } },
    pinkTrim: { color: '#e07aad', roughness: 0.8, wear: { color: '#9a4a74', amount: 0.5, scale: 1 } },
    tealTrim: { color: '#52c4be', roughness: 0.8, wear: { color: '#2c7f7a', amount: 0.5, scale: 1 } },
    pinkPad: { color: '#ff8cc4', emissive: '#ff4fa3', emissiveIntensity: 0.5, opacity: 0.8 },
    tealPad: { color: '#5fe0d9', emissive: '#16b8b0', emissiveIntensity: 0.5, opacity: 0.8 },
    pavFloor: { color: '#f3e6d2', texture: { set: 'concrete_pavement', tile: 3 } },
    table: { color: '#d89a62', texture: { set: 'weathered_planks', tile: 1.1 } },
    // Trees and the backdrop.
    trunk: { color: '#9a7a5a', texture: { set: 'tree_bark_03', tile: 1.2 } },
    leaf: { color: '#ffffff', texture: { set: 'forrest_ground_01', tile: 1.1, normalScale: 1.6, reliefOnly: true }, wear: { color: '#5e7f3c', amount: 0.45, scale: 0.55, grain: 0.7 } },
    farLeaf: { color: '#ffffff', roughness: 1, wear: { color: '#6d8c48', amount: 0.4, scale: 1.4 } },
    hillA: { color: '#5f9f44', roughness: 1, wear: { color: '#7f8a3f', amount: 0.6, scale: 9 } },
    hillB: { color: '#75ad4e', roughness: 1, wear: { color: '#8f9246', amount: 0.6, scale: 9 } },
  },
  theme: {
    // Clear sunny afternoon: a flat deep-blue sky (the physical sky dome tone-maps to a pale grey-beige here), a warm
    // sun high in the west-southwest, only a thin blue haze far away.
    sky: '#58b4ff',
    fog: { color: '#a9d9ff', near: 60, far: 260, density: 0.0016 },
    hemisphere: { sky: '#bcd8f5', ground: '#5f7a42', intensity: 0.38 },
    sun: { position: SUN, color: '#ffe2b0', intensity: 5 },
    rimLight: { color: '#bfe0ff', intensity: 0.2 },
    environment: { hdri: 'park', intensity: 0.4 },
    post: { aoIntensity: 2.4, aoRadius: 1.8, bloomIntensity: 0.2, bloomThreshold: 0.93, vignette: 0.25, saturation: 0.28, paintStrength: 0.4, paintSplitTone: 0.12, paintTexture: 0.15 },
    particles: { kind: 'dust', count: 700, color: '#fff6c8', size: 0.05 },
  },
  scatter,
  grass,
  solids,
  spawnPoints,
  targets,
  pickups,
  bouncePads,
  ffaSpawns,
  kit,
  swingers,
  ballPits,
  climbs: [...shipClimbs, ...tunnelClimbs],
  // The mini-map's levels: the tunnels stay a secret (game/minimap/levels.ts).
  levels: [
    { from: -100, floor: CAVE_FLOOR, label: 'Tunnels', secret: true },
    { from: -2, floor: 0 },
    { from: 2.4, floor: DECK, label: 'Up high' },
  ],
  underground: { below: -2, floor: CAVE_FLOOR, rects: TUNNELS, lamps },
  flagLimits: MASTS.map((m) => ({ rect: [m.x - NEST.hx - 0.3, -NEST.hz - 0.3, m.x + NEST.hx + 0.3, NEST.hz + 0.3] as Rect, above: DECK + m.nest - 0.4 })),
  clouds: { count: 13, height: [58, 105], distance: [170, 300], size: [60, 120], drift: 1.1, color: '#ffffff', shade: '#9fbbe0', seed: 6 },
  flags: { pink: [0, PAV_Y, 40.4], teal: [0, PAV_Y, -40.4] },
};
