import { boundary, boxAt, coneAt, cylinderAt, groundSlab, mirrorZ, prefixIds, ramp, seededRandom } from '../mapBuilders';
import type { BouncePadDef, GameMap, GrassFieldDef, PickupSpot, Rect, ScatterDef, Solid, SolidRole, SpawnPoint, TargetDef, Vec3 } from '../mapTypes';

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

const DECK = 2.5; // ship main deck
const QD = 4.6; // quarter-deck (6 stair treads of 0.3 m, then 0.3 m up onto it)
const BEAM = 3.5; // half the ship's width
/** The sails are trimmed at an angle so both teams see their rainbow stripes equally (decor only). */
const SAIL_YAW = 0.7;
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

/** A round leafy tree: a solid trunk and three overlapping decor canopy balls. */
function tree(id: string, x: number, z: number, s: number, k: number): Solid[] {
  const leaf = ['leafA', 'leafB', 'leafC'][k % 3];
  const ball = (bid: string, dx: number, y: number, dz: number, r: number): Solid => ({
    id: `${id}-${bid}`,
    role: 'decor',
    castShadow: true,
    shape: 'sphere',
    material: leaf,
    position: [x + dx * s, y * s, z + dz * s],
    radius: r * s,
  });
  return [
    cylinderAt(`${id}-trunk`, 'prop', 'trunk', x, z, 0.3 * s, 3.4 * s),
    ball('c0', 0, 4.3, 0, 2.2),
    ball('c1', 1.0, 3.5, 0.6, 1.6),
    ball('c2', -0.9, 3.7, -0.7, 1.7),
  ];
}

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

/** The ship's parts that are symmetric across z = 0, built once. */
function shipCentre(): Solid[] {
  const out: Solid[] = [];
  const hullH = DECK - 0.2;
  // Hull: the stern block rises to the quarter-deck; the mid hull is split by the crawl passage at x = ±1.5.
  out.push(boxAt('ship-hull-stern', 'structure', 'hull', -8.25, 0, [5.5, QD - 0.2, BEAM * 2]));
  out.push(boxAt('ship-qd-deck', 'ground', 'deck', -8.25, 0, [5.5, 0.2, BEAM * 2], QD - 0.2));
  out.push(boxAt('ship-hull-w', 'structure', 'hull', -3.5, 0, [4, hullH, BEAM * 2]));
  out.push(boxAt('ship-hull-e', 'structure', 'hull', 6.25, 0, [9.5, hullH, BEAM * 2]));
  out.push(boxAt('ship-deck', 'ground', 'deck', 2.75, 0, [16.5, 0.2, BEAM * 2], hullH));
  // Pointed bow: a diamond (box turned 45°), hull below and deck planks on top. Its deck is 2 cm below the main deck,
  // so where the two overlap (x 7.5 to 11) the main deck is always the one drawn: no z-fighting.
  const bowSide = BEAM * Math.SQRT2;
  out.push({ id: 'ship-bow', role: 'structure', shape: 'box', material: 'hull', position: [11, hullH / 2, 0], size: [bowSide, hullH, bowSide], rotation: [0, Math.PI / 4, 0] });
  out.push({ id: 'ship-bow-deck', role: 'ground', shape: 'box', material: 'deck', position: [11, hullH + 0.08, 0], size: [bowSide, 0.2, bowSide], rotation: [0, Math.PI / 4, 0] });
  // Bulwarks across the stern and along the front of the quarter-deck (gaps at the stair heads, see shipHalf).
  out.push(boxAt('ship-qd-rail-w', 'cover', 'trim', -10.9, 0, [0.2, 0.9, BEAM * 2], QD));
  out.push(boxAt('ship-qd-rail-front', 'cover', 'trim', -5.6, 0, [0.2, 0.9, 2.6], QD));
  // Yellow stripe and portholes along both sides, stern windows.
  for (const sz of [-1, 1]) {
    // The stripe stops at the crawl passage (x ±1.5) instead of crossing its opening.
    out.push(boxAt(`ship-stripe-${sz > 0 ? 's' : 'n'}w`, 'decor', 'trim', -6.25, sz * (BEAM + 0.03), [9.5, 0.3, 0.06], 1.75));
    out.push(boxAt(`ship-stripe-${sz > 0 ? 's' : 'n'}e`, 'decor', 'trim', 6.125, sz * (BEAM + 0.03), [9.25, 0.3, 0.06], 1.75));
    for (const [i, px] of [-9.5, -7.2, -4.2, 3.6, 6.2, 8.8].entries())
      out.push({ id: `ship-porthole-${sz > 0 ? 's' : 'n'}${i}`, role: 'decor', shape: 'cylinder', material: 'porthole', position: [px, 1.05, sz * (BEAM + 0.03)], radius: 0.32, height: 0.08, rotation: [Math.PI / 2, 0, 0] });
  }
  for (const pz of [-1.6, 0, 1.6]) out.push(boxAt(`ship-stern-window${pz}`, 'decor', 'porthole', -11.03, pz, [0.06, 0.9, 0.9], 2.6));
  // Under-deck crawl passage: the rubber path carries on through it.
  out.push(strip('path-tunnel', -1.5, -BEAM, 1.5, BEAM));
  // Masts, rainbow sails, crow's nest and pennant (decor apart from the masts themselves).
  out.push(cylinderAt('ship-mast', 'prop', 'mast', 2.5, 0, 0.25, 10.8, DECK));
  out.push(cylinderAt('ship-foremast', 'prop', 'mast', 9.5, 0, 0.2, 7.2, DECK));
  const bands = ['rainbowRed', 'rainbowOrange', 'rainbowYellow', 'rainbowGreen', 'rainbowBlue', 'rainbowPurple'];
  bands.forEach((mat, k) => {
    out.push(boxAt(`ship-sail${k}`, 'decor', mat, 2.85, 0, [0.06, 0.8, 6.2 - k * 0.25], DECK + 8.3 - k * 0.8, { castShadow: true, rotation: [0, SAIL_YAW, 0] }));
    if (k < 4) out.push(boxAt(`ship-foresail${k}`, 'decor', bands[k + 2], 9.8, 0, [0.06, 0.7, 4.2 - k * 0.3], DECK + 6.3 - k * 0.7, { castShadow: true, rotation: [0, SAIL_YAW, 0] }));
  });
  const yard = (id: string, x: number, y: number, r: number, len: number): Solid => ({ ...lying(id, 'decor', 'mast', x, y, 0, r, len, 'z'), rotation: [Math.PI / 2, 0, -SAIL_YAW] });
  out.push(yard('ship-yard-top', 2.75, DECK + 9.15, 0.09, 6.8), yard('ship-yard-low', 2.75, DECK + 3.55, 0.09, 6.8), yard('ship-foreyard', 9.7, DECK + 7.05, 0.08, 4.6));
  out.push(cylinderAt('ship-nest', 'decor', 'trim', 2.5, 0, 0.8, 0.8, DECK + 9.4, { castShadow: true }));
  out.push(boxAt('ship-pennant', 'decor', 'flag', 3.3, 0, [1.5, 0.8, 0.04], DECK + 10.0, { castShadow: true }));
  out.push({ id: 'ship-bowsprit', role: 'decor', castShadow: true, shape: 'cylinder', material: 'mast', position: [15.4, 2.95, 0], radius: 0.12, height: 3.2, rotation: [0, 0, -(70 * Math.PI) / 180] });
  // The helm on the quarter-deck, a treasure chest and barrels on the main deck.
  out.push(cylinderAt('ship-helm-post', 'prop', 'mast', -9.6, 0, 0.12, 1.0, QD));
  out.push(lying('ship-helm-wheel', 'decor', 'trim', -9.45, QD + 1.2, 0, 0.55, 0.08, 'x'));
  for (const a of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4])
    out.push({ id: `ship-helm-spoke${a.toFixed(2)}`, role: 'decor', shape: 'box', material: 'mast', position: [-9.4, QD + 1.2, 0], size: [0.06, 1.3, 0.06], rotation: [a, 0, 0] });
  out.push(boxAt('ship-chest', 'prop', 'chest', -3.6, 0, [1.2, 0.75, 0.8], DECK));
  out.push(boxAt('ship-chest-lid', 'decor', 'trim', -3.6, 0, [1.25, 0.12, 0.85], DECK + 0.75));
  out.push({ id: 'ship-barrel-a', role: 'prop', shape: 'model', model: 'Barrel_01', position: [12.3, DECK, 0.75] });
  out.push({ id: 'ship-barrel-b', role: 'prop', shape: 'model', model: 'Barrel_01', position: [12.3, DECK, -0.75], rotation: [0, 1.2, 0] });
  return out;
}

/** The ship's south side (mirrored for the north): gangplank, slide in its tube, quarter-deck stairs, bulwarks. */
function shipHalf(): Solid[] {
  const out: Solid[] = [];
  // Gangplank from the lawn up to the main deck (26.6°).
  out.push(ramp('ship-gangplank', 'plank', 6, BEAM + 5, 2.4, 5, DECK, '-z'));
  for (const sx of [-1, 1]) out.push({ ...ramp(`ship-gangplank-rail${sx > 0 ? 'e' : 'w'}`, 'trim', 6 + sx * 1.16, BEAM + 5, 0.08, 5, DECK, '-z', 0.7, 0.12), role: 'decor' });
  // Slide from the quarter-deck down to the lawn (29.9°), with low sides and a see-through purple tube around it.
  const run = 8;
  out.push(ramp('ship-slide', 'slide', -8, BEAM + run, 1.6, run, QD, '-z'));
  for (const sx of [-1, 1]) out.push({ ...ramp(`ship-slide-side${sx > 0 ? 'e' : 'w'}`, 'slideSide', -8 + sx * 0.86, BEAM + run, 0.12, run, QD, '-z', 0.35, 0.7), role: 'decor' });
  const a = Math.atan2(QD, run);
  const mid: Vec3 = [-8, QD / 2, BEAM + run / 2];
  const lift = 0.8;
  out.push({
    id: 'ship-slide-tube',
    role: 'decor',
    castShadow: false,
    shape: 'cylinder',
    material: 'tube',
    position: [mid[0], mid[1] + Math.cos(a) * lift, mid[2] + Math.sin(a) * lift],
    radius: 1.0,
    height: Math.hypot(QD, run) - 1.2,
    rotation: [a - Math.PI / 2, 0, 0],
  });
  // Stairs from the main deck up to the quarter-deck along the side (six 0.3 m treads, 0.4 m deep).
  for (let i = 1; i <= 6; i++) out.push(boxAt(`ship-qd-stair${i}`, 'ground', 'deck', -5.5 + (6 - i) * 0.4 + 0.2, 2.0, [0.4, 0.3 * i, 1.4], DECK));
  // Bulwarks with gaps at the gangplank, the slide and the stair head.
  out.push(seg('ship-rail-main-a', 'cover', 'trim', -5.5, BEAM - 0.1, 4.8, BEAM - 0.1, 0.9, DECK));
  out.push(seg('ship-rail-main-b', 'cover', 'trim', 7.2, BEAM - 0.1, 11, BEAM - 0.1, 0.9, DECK));
  out.push(seg('ship-rail-bow', 'cover', 'trim', 11, BEAM - 0.1, 14.4, 0.05, 0.9, DECK));
  out.push(seg('ship-qd-rail-a', 'cover', 'trim', -11, BEAM - 0.1, -8.8, BEAM - 0.1, 0.9, QD));
  out.push(seg('ship-qd-rail-b', 'cover', 'trim', -7.2, BEAM - 0.1, -5.5, BEAM - 0.1, 0.9, QD));
  out.push(boxAt('ship-qd-rail-front-out', 'cover', 'trim', -5.6, 3.0, [0.2, 0.9, 0.6], QD));
  return out;
}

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
  [-7, 35.5],
  [-3.5, 35.2],
  [3.5, 35.2],
  [7, 35.5],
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

function playground(): Solid[] {
  const out: Solid[] = [];

  // --- West: swings and crawl tubes ---------------------------------------------------------
  const sw = { x: -12, z: 26 };
  for (const fx of [sw.x - 3.6, sw.x + 3.6])
    for (const sz of [-1, 1]) {
      const L = Math.hypot(1.2, 2.7);
      out.push({ id: `swing-leg${fx}${sz}`, role: 'prop', shape: 'cylinder', material: 'metalRed', position: [fx, 1.35, sw.z + sz * 0.6], radius: 0.08, height: L, rotation: [-sz * Math.asin(1.2 / L), 0, 0] });
    }
  out.push(lying('swing-beam', 'decor', 'metalRed', sw.x, 2.7, sw.z, 0.1, 7.6, 'x'));
  for (const [i, dx] of [-2, 0, 2].entries()) {
    out.push(boxAt(`swing-seat${i}`, 'decor', 'seat', sw.x + dx, sw.z, [0.6, 0.06, 0.25], 0.55, { castShadow: true }));
    for (const cx of [-0.27, 0.27]) out.push(cylinderAt(`swing-chain${i}${cx}`, 'decor', 'metalGrey', sw.x + dx + cx, sw.z, 0.015, 2.1, 0.58));
  }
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
  for (const rot of [0, Math.PI / 2])
    out.push({ id: `merry-stripe${rot}`, role: 'decor', shape: 'box', material: 'rubberYellow', position: [mg.x, 0.3, mg.z], size: [4.1, 0.02, 0.5], rotation: [0, rot, 0] });
  out.push(cylinderAt('merry-pole', 'prop', 'white', mg.x, mg.z, 0.09, 1.2, 0.29));
  for (const [i, [dx, dz]] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].entries()) out.push(cylinderAt(`merry-post${i}`, 'decor', 'white', mg.x + dx, mg.z + dz, 0.04, 0.86, 0.29));
  out.push(lying('merry-bar-x', 'decor', 'white', mg.x, 1.15, mg.z, 0.04, 3.08, 'x'));
  out.push(lying('merry-bar-z', 'decor', 'white', mg.x, 1.15, mg.z, 0.04, 3.08, 'z'));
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
    out.push({ id: `seesaw${i}`, role: 'cover', shape: 'box', material: 'seesaw', position: [13, 0.52, z], size: [4, 0.1, 0.35], rotation: [0, 0, i ? -0.2 : 0.2] });
    for (const e of [-1, 1]) {
      const tiltS = i ? -0.2 : 0.2;
      const hx = 13 + e * 1.6 * Math.cos(tiltS);
      const hy = 0.52 + e * 1.6 * Math.sin(tiltS);
      out.push(cylinderAt(`seesaw${i}-handle${e}`, 'decor', 'metalRed', hx, z, 0.04, 0.4, hy));
    }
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
  [29, 23, 0.85],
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
  return [...shipHalf(), ...splashHalf(), ...sandHalf(), ...pavilion(), ...playground(), ...fence(), ...paths(), ...TREES_SOUTH.flatMap(([x, z, s], i) => tree(`tree${i}`, x, z, s, i))];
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
  for (let i = 0; i < 44; i++) {
    const t = (i / 44) * Math.PI * 2;
    const d = 54 + r() * 8;
    const s = 1.4 + r() * 0.8;
    out.push({ id: `bgtree${n++}`, role: 'decor', shape: 'sphere', material: ['leafA', 'leafB', 'leafC'][i % 3], position: [Math.cos(t) * d, 4.2 * s, Math.sin(t) * d], radius: 2.6 * s, castShadow: false });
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
  groundSlab('lawn', SIZE, 'lawn'),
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

const spawnPoints: SpawnPoint[] = SPAWNS_SOUTH.flatMap(([x, z], i) => [
  { id: `spawn-a${i + 1}`, position: [x, PAV_Y, z] as Vec3, yaw: 0, team: 'pink' as const },
  { id: `spawn-b${i + 1}`, position: [x, PAV_Y, -z] as Vec3, yaw: Math.PI, team: 'teal' as const },
]);

/** Both halves of a south-half rectangle [x0, z0, x1, z1]. */
const bothHalves = (r: Rect): Rect[] => [r, [r[0], -r[3], r[2], -r[1]]];

const bouncePadsSouth: BouncePadDef[] = [
  // Beside the stern: a sprinting run-up toward the stern lands on the quarter-deck (checked in headless Chromium;
  // at walking pace you come down on the top of the slide).
  { position: [-5, 0, 10], radius: 1.1, launch: 6.5 },
  // By the gangplank: a sprint straight at the ship lands on the main deck (walking, you hit the bulwark and drop
  // back to the lawn); or bounce over the climbing frame.
  { position: [9.5, 0, 9.8], radius: 1.1, launch: 5 },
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
  { kind: 'balloon', position: [-3, 4.4, 0] },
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
  { id: 'ffa-1', position: [0, 2.5, 0], yaw: -1.5708 },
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
    hull: { color: '#6d4bc4', texture: { set: 'weathered_planks', tile: 1.6, normalScale: 1.3, reliefOnly: true }, wear: { color: '#3d2c74', amount: 0.6, scale: 1.6, streaks: 0.5 } },
    trim: { color: '#d9a92f', texture: { set: 'weathered_planks', tile: 1.2, normalScale: 1, reliefOnly: true }, wear: { color: '#8a6426', amount: 0.6, scale: 1.1, streaks: 0.45 } },
    deck: { color: '#e8b98a', texture: { set: 'wooden_rough_planks', tile: 2.2 } },
    plank: { color: '#f0c49a', texture: { set: 'weathered_planks', tile: 1.4 } },
    mast: { color: '#c08a5a', texture: { set: 'weathered_planks', tile: 1 } },
    porthole: { color: '#2b2b55', emissive: '#5fd8ff', emissiveIntensity: 0.15, roughness: 0.3 },
    chest: { color: '#b8733c', texture: { set: 'weathered_planks', tile: 0.8 } },
    // Neutral pennants (no team colour on the shared ground in the middle).
    flag: { color: '#ffcf3a', roughness: 0.9 },
    slide: { color: '#9660e8', roughness: 0.35, wear: { color: '#6a43ad', amount: 0.55, scale: 1.4, roughness: 0.25 } },
    slideSide: { color: '#6f3bc9', roughness: 0.45, wear: { color: '#472a85', amount: 0.5, scale: 1.2 } },
    tube: { color: '#b07cff', opacity: 0.35, roughness: 0.2 },
    rainbowRed: { color: '#e04444', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#8f2c2e', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowOrange: { color: '#e68a2e', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#9a5822', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowYellow: { color: '#ecd04a', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#a88a2e', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowGreen: { color: '#52b252', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#2f7238', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowBlue: { color: '#3a93dc', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#255f98', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    rainbowPurple: { color: '#9150e0', texture: { set: 'concrete_wall_006', tile: 2, normalScale: 0.6, reliefOnly: true }, wear: { color: '#5b3494', amount: 0.5, scale: 1.3, streaks: 0.3 } },
    // Playground kit.
    metalRed: { color: '#d9582f', roughness: 0.5, metalness: 0.2, wear: { color: '#6e3a26', amount: 0.6, scale: 0.7, roughness: 0.3 } },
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
    leafA: { color: '#9ccc5a', texture: { set: 'forrest_ground_01', tile: 1.6, normalScale: 2 }, wear: { color: '#3d5c24', amount: 0.6, scale: 1.3 } },
    leafB: { color: '#c4d066', texture: { set: 'forrest_ground_01', tile: 1.6, normalScale: 2 }, wear: { color: '#5d6a26', amount: 0.6, scale: 1.3 } },
    leafC: { color: '#7fb85a', texture: { set: 'forrest_ground_01', tile: 1.6, normalScale: 2 }, wear: { color: '#2c4a26', amount: 0.6, scale: 1.3 } },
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
  flags: { pink: [0, PAV_Y, 40.4], teal: [0, PAV_Y, -40.4] },
};
