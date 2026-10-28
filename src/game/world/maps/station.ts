import { boundary, boxAt, coneAt, cylinderAt, groundSlab, prefixIds, ramp, seededRandom } from '../mapBuilders';
import type { GameMap, ModelSolid, Solid, Vec3 } from '../mapTypes';

/**
 * Orbital Station: an open deck of a station in orbit, mirrored north/south between two team spawns.
 *
 * Lanes, west to east:
 *  - West: the docking bay (x ≈ -40). A parked shuttle blocks the long sightline; container stacks
 *    give cover; hull windows on the west wall look out at the planet.
 *  - Middle-west: a raised catwalk (x = -20, deck at 3.2 m) on pillars, reached by ramps from both
 *    ends, with a wider balcony at its centre overlooking the reactor. This is the high ground.
 *  - Middle: the reactor core at the origin, the landmark. Low barriers and consoles ring it.
 *  - East: two enclosed modules (Command to the north, Servers to the south) joined by a roofed
 *    corridor, with doors and window gaps on every side, plus an open service alley along the east hull.
 * No straight line connects the spawns: the reactor, shuttle, catwalk ramps, containers and modules
 * each cut a lane.
 */
const SIZE = 110;
const HALF = SIZE / 2;

const HULL_H = 7; // perimeter hull wall height
const ROOM_H = 3.6; // module wall height (ceiling underside)
const DOOR_H = 2.6;
const WALL_T = 0.4;
const CATWALK_Y = 3.2;
const CATWALK_X = -20;

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** An opening in a wall: a walk-through door, or a waist-high window gap to shoot through. */
interface Gap {
  at: number;
  width: number;
  kind: 'door' | 'window';
}

/**
 * A straight wall built from segments so doors and windows are real gaps. Runs along `axis` from
 * `from` to `to`, at `fixed` on the other axis (the wall's centre line).
 */
function wallRun(
  id: string,
  axis: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  gaps: Gap[],
  height = ROOM_H,
  thick = WALL_T,
  material = 'hull',
): Solid[] {
  const out: Solid[] = [];
  const piece = (pid: string, a0: number, a1: number, base: number, top: number) => {
    const len = a1 - a0;
    if (len <= 0.01 || top - base <= 0.01) return;
    const c = (a0 + a1) / 2;
    const size: Vec3 = axis === 'x' ? [len, top - base, thick] : [thick, top - base, len];
    out.push(boxAt(`${id}-${pid}`, 'structure', material, axis === 'x' ? c : fixed, axis === 'x' ? fixed : c, size, base));
  };
  const sorted = [...gaps].sort((a, b) => a.at - b.at);
  let cursor = from;
  sorted.forEach((g, i) => {
    const g0 = g.at - g.width / 2;
    const g1 = g.at + g.width / 2;
    piece(`seg${i}`, cursor, g0, 0, height);
    if (g.kind === 'door') {
      piece(`lintel${i}`, g0, g1, DOOR_H, height);
    } else {
      piece(`sill${i}`, g0, g1, 0, 1.1);
      piece(`lintel${i}`, g0, g1, 2.3, height);
      // Glowing trim along the sill so window gaps read clearly.
      const trim: Vec3 = axis === 'x' ? [g.width, 0.06, thick + 0.06] : [thick + 0.06, 0.06, g.width];
      out.push(boxAt(`${id}-trim${i}`, 'decor', 'glowCyan', axis === 'x' ? g.at : fixed, axis === 'x' ? fixed : g.at, trim, 1.1));
    }
    cursor = g1;
  });
  piece('segEnd', cursor, to, 0, height);
  return out;
}

interface ModuleSpec {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  north: Gap[];
  south: Gap[];
  west: Gap[];
  east: Gap[];
}

/**
 * An enclosed station module: four segmented walls and a ceiling with a glazed skylight in the middle.
 * North/south walls span the full width; east/west walls fit between them so no faces overlap.
 */
function module(m: ModuleSpec): Solid[] {
  const { x0, x1, z0, z1 } = m;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = x1 - x0;
  const d = z1 - z0;
  const sky = 6; // skylight opening, square
  const ceilT = 0.3;
  const out: Solid[] = [
    ...wallRun('wall-n', 'x', z0 + WALL_T / 2, x0, x1, m.north),
    ...wallRun('wall-s', 'x', z1 - WALL_T / 2, x0, x1, m.south),
    ...wallRun('wall-w', 'z', x0 + WALL_T / 2, z0 + WALL_T, z1 - WALL_T, m.west),
    ...wallRun('wall-e', 'z', x1 - WALL_T / 2, z0 + WALL_T, z1 - WALL_T, m.east),
    // Ceiling in four strips around the skylight.
    boxAt('ceil-w', 'structure', 'hullDark', (x0 + cx - sky / 2) / 2, cz, [w / 2 - sky / 2, ceilT, d], ROOM_H),
    boxAt('ceil-e', 'structure', 'hullDark', (x1 + cx + sky / 2) / 2, cz, [w / 2 - sky / 2, ceilT, d], ROOM_H),
    boxAt('ceil-n', 'structure', 'hullDark', cx, (z0 + cz - sky / 2) / 2, [sky, ceilT, d / 2 - sky / 2], ROOM_H),
    boxAt('ceil-s', 'structure', 'hullDark', cx, (z1 + cz + sky / 2) / 2, [sky, ceilT, d / 2 - sky / 2], ROOM_H),
    boxAt('skylight', 'decor', 'glass', cx, cz, [sky - 0.04, 0.05, sky - 0.04], ROOM_H + 0.12),
    // Interior floor plating and glowing ceiling strips.
    boxAt('floor', 'decor', 'deckB', cx, cz, [w - 2 * WALL_T - 0.04, 0.02, d - 2 * WALL_T - 0.04], 0.04),
    boxAt('strip-w', 'decor', 'glowCyan', (x0 + cx - sky / 2) / 2, cz, [0.3, 0.06, d - 2], ROOM_H - 0.08),
    boxAt('strip-e', 'decor', 'glowCyan', (x1 + cx + sky / 2) / 2, cz, [0.3, 0.06, d - 2], ROOM_H - 0.08),
  ];
  return out;
}

/** A shipping container lying on `base`, long side along x (or z if `alongZ`). */
function container(id: string, x: number, z: number, material: string, alongZ = false, base = 0): Solid[] {
  const size: Vec3 = alongZ ? [2.4, 2.6, 6] : [6, 2.6, 2.4];
  const band: Vec3 = alongZ ? [2.44, 0.12, 6.04] : [6.04, 0.12, 2.44];
  return [
    boxAt(id, 'structure', material, x, z, size, base),
    boxAt(`${id}-band`, 'decor', 'glowAmber', x, z, band, base + 2.0),
  ];
}

/** A console: a desk with a tilted glowing screen. */
function consoleAt(id: string, x: number, z: number, yaw: number, glow = 'glowCyan'): Solid[] {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  return [
    boxAt(id, 'prop', 'metal', x, z, [1.8, 1.0, 0.9], 0, { rotation: [0, yaw, 0] }),
    boxAt(`${id}-screen`, 'decor', glow, x - fx * 0.15, z - fz * 0.15, [1.5, 0.7, 0.05], 1.0, { rotation: [0, yaw, 0] }),
  ];
}

/** A server rack: a dark cabinet with glowing status strips showing on its front and back. */
function rack(id: string, x: number, z: number): Solid[] {
  // Each strip is one box slightly deeper than the cabinet, so it shows on both faces.
  const led = (n: string, material: string, y: number) => boxAt(`${id}-${n}`, 'decor', material, x, z, [0.6, 0.05, 1.06], y);
  return [
    boxAt(id, 'prop', 'rack', x, z, [0.9, 2.2, 1.0]),
    led('led1', 'glowCyan', 1.7),
    led('led2', 'glowMagenta', 1.1),
    led('led3', 'glowCyan', 0.5),
  ];
}

/** Mirror a group of solids north/south (z → -z) so both halves of the map are fair. */
function mirrorZ(prefix: string, solids: Solid[]): Solid[] {
  return prefixIds(
    prefix,
    solids.map((s) => ({
      ...s,
      position: [s.position[0], s.position[1], -s.position[2]] as Vec3,
      rotation: s.rotation ? ([-s.rotation[0], -s.rotation[1], s.rotation[2]] as Vec3) : undefined,
    })),
  );
}

/** A detailed model standing on the deck (or on `y`), turned `yaw` radians about the vertical axis. */
function modelAt(
  id: string,
  model: string,
  x: number,
  z: number,
  yaw = 0,
  extra: Partial<ModelSolid> & { y?: number } = {},
): ModelSolid {
  const { y = 0, ...rest } = extra;
  return { id, role: 'prop', shape: 'model', model, position: [x, y, z], rotation: [0, yaw, 0], ...rest };
}

// ---------------------------------------------------------------------------------------------
// Deck, hull and backdrop
// ---------------------------------------------------------------------------------------------

function deck(): Solid[] {
  const out: Solid[] = [groundSlab('deck', SIZE, 'deckA'), ...boundary(SIZE)];
  // Two-tone plating: a checker of lighter panels.
  const tile = 10;
  for (let i = -5; i <= 5; i++) {
    for (let j = -5; j <= 5; j++) {
      if ((i + j) % 2 !== 0) continue;
      out.push(boxAt(`plate-${i}-${j}`, 'decor', 'deckB', i * tile, j * tile, [tile - 0.3, 0.02, tile - 0.3], 0.005));
    }
  }
  // Glowing lane lines running between the spawns, broken around the reactor.
  for (const x of [-29, 9]) {
    for (const [z0, z1] of [
      [-44, -6],
      [6, 44],
    ]) {
      out.push(boxAt(`lane-${x}-${z0}`, 'decor', 'glowCyan', x, (z0 + z1) / 2, [0.25, 0.02, z1 - z0], 0.03));
    }
  }
  // Cross strips at the spawn exits.
  for (const z of [-41, 41]) out.push(boxAt(`exit-strip-${z}`, 'decor', 'glowAmber', 0, z, [96, 0.02, 0.25], 0.03));
  return out;
}

/** Visible hull walls just inside the boundary. The west wall is a long window onto the planet. */
function hull(): Solid[] {
  const out: Solid[] = [];
  const t = 0.8;
  const inner = HALF - t / 2;
  // North and south walls with structural ribs.
  for (const [name, z] of [
    ['n', -inner],
    ['s', inner],
  ] as const) {
    out.push(boxAt(`hull-${name}`, 'structure', 'hull', 0, z, [SIZE, HULL_H, t]));
    out.push(boxAt(`hull-${name}-glow`, 'decor', 'glowMagenta', 0, z - Math.sign(z) * 0.43, [SIZE - 2, 0.12, 0.04], 5.6));
    for (let x = -50; x <= 50; x += 10) {
      out.push(boxAt(`hull-${name}-rib${x}`, 'structure', 'hullDark', x, z - Math.sign(z) * 0.8, [0.8, HULL_H, 0.8]));
    }
  }
  // East wall: solid, with ribs.
  out.push(boxAt('hull-e', 'structure', 'hull', inner, 0, [t, HULL_H, SIZE - 2 * t]));
  out.push(boxAt('hull-e-glow', 'decor', 'glowMagenta', inner - 0.43, 0, [0.04, 0.12, SIZE - 4], 5.6));
  for (let z = -40; z <= 40; z += 10) {
    if (Math.abs(z) < 1) continue; // corridor door faces the wall here; keep the alley open
    out.push(boxAt(`hull-e-rib${z}`, 'structure', 'hullDark', inner - 0.8, z, [0.8, HULL_H, 0.8]));
  }
  // West wall: sill, header and posts with glass panes between them.
  const wx = -inner;
  const span = SIZE - 2 * t;
  out.push(boxAt('hull-w-sill', 'structure', 'hull', wx, 0, [t, 1.0, span]));
  out.push(boxAt('hull-w-header', 'structure', 'hull', wx, 0, [t, HULL_H - 5, span], 5));
  for (let z = -50; z <= 50; z += 10) {
    out.push(boxAt(`hull-w-post${z}`, 'structure', 'hullDark', wx + 0.15, z, [t + 0.2, 4, 0.8], 1));
  }
  for (let z = -45; z <= 45; z += 10) {
    out.push(boxAt(`hull-w-pane${z}`, 'decor', 'glass', wx, z, [0.08, 3.96, 9.1], 1.02));
  }
  out.push(boxAt('hull-w-glow', 'decor', 'glowCyan', wx + 0.43, 0, [0.04, 0.1, span - 2], 1.0));
  return out;
}

/** Planet, moon and distant station trusses outside the hull. Decor only. */
function backdrop(): Solid[] {
  return [
    { id: 'planet', role: 'decor', shape: 'sphere', material: 'planet', position: [-380, 40, -60], radius: 170 },
    { id: 'planet-haze', role: 'decor', shape: 'sphere', material: 'atmosphere', position: [-380, 40, -60], radius: 176 },
    { id: 'moon', role: 'decor', shape: 'sphere', material: 'moon', position: [-160, 150, 260], radius: 18 },
    // Overhead gantry trusses spanning the deck.
    boxAt('truss-n', 'decor', 'hullDark', 0, -20, [SIZE + 4, 0.8, 0.8], 13),
    boxAt('truss-s', 'decor', 'hullDark', 0, 20, [SIZE + 4, 0.8, 0.8], 13),
    boxAt('truss-n-glow', 'decor', 'glowCyan', 0, -20, [SIZE + 2, 0.1, 0.1], 12.92),
    boxAt('truss-s-glow', 'decor', 'glowCyan', 0, 20, [SIZE + 2, 0.1, 0.1], 12.92),
    // Antenna spars beyond the east hull.
    cylinderAt('spar-1', 'decor', 'hullDark', 70, -30, 0.6, 40),
    cylinderAt('spar-2', 'decor', 'hullDark', 75, 25, 0.6, 30),
    { id: 'spar-1-tip', role: 'decor', shape: 'sphere', material: 'glowMagenta', position: [70, 40.5, -30], radius: 0.8 },
    { id: 'spar-2-tip', role: 'decor', shape: 'sphere', material: 'glowAmber', position: [75, 30.5, 25], radius: 0.8 },
  ];
}

// ---------------------------------------------------------------------------------------------
// Middle: the reactor core
// ---------------------------------------------------------------------------------------------

function reactor(): Solid[] {
  const out: Solid[] = [
    cylinderAt('base', 'structure', 'hullDark', 0, 0, 4, 1.0),
    cylinderAt('core', 'structure', 'reactor', 0, 0, 2.2, 9, 1.0),
    cylinderAt('cap', 'structure', 'hull', 0, 0, 3.2, 1.2, 10),
    coneAt('spire', 'decor', 'hull', 0, 0, 1.6, 3, 11.2),
    // Floor ring around the base.
    cylinderAt('floor-ring', 'decor', 'glowCyan', 0, 0, 6.3, 0.02, 0.03),
    cylinderAt('floor-disc', 'decor', 'deckA', 0, 0, 5.9, 0.02, 0.05),
  ];
  for (let i = 0; i < 4; i++) out.push(cylinderAt(`ring${i}`, 'decor', 'glowMagenta', 0, 0, 2.6, 0.25, 2.5 + i * 2));
  // Four support pylons.
  for (const [px, pz] of [
    [3.4, 3.4],
    [-3.4, 3.4],
    [3.4, -3.4],
    [-3.4, -3.4],
  ]) {
    out.push(boxAt(`pylon${px}${pz}`, 'structure', 'hull', px, pz, [0.7, 10, 0.7]));
  }
  // Ring of low barriers with gaps, and consoles on the diagonals.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    out.push(boxAt(`barrier${i}`, 'cover', 'metal', Math.sin(a) * 9, Math.cos(a) * 9, [4.5, 1.1, 0.6], 0, { rotation: [0, a, 0] }));
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    out.push(...consoleAt(`console${i}`, Math.sin(a) * 7.5, Math.cos(a) * 7.5, a));
  }
  return prefixIds('reactor', out);
}

/** Middle lane cover between each spawn and the reactor (built for the south half, mirrored north). */
function midLaneHalf(): Solid[] {
  return [
    ...container('cont-a', -5, 22, 'contOrange', true),
    ...container('cont-b', 5, 28, 'contTeal'),
    ...container('cont-b2', 5.2, 28, 'contOrange', false, 2.6),
    boxAt('crate-a', 'prop', 'crate', 6, 16, [1.4, 1.4, 1.4]),
    boxAt('crate-b', 'prop', 'crate', 7.3, 16.4, [1.2, 1.2, 1.2]),
    boxAt('crate-c', 'prop', 'crate', 6.2, 16.1, [1.0, 1.0, 1.0], 1.4),
    // Spawn shields: staggered walls so nobody sees straight out of a spawn.
    boxAt('shield-1', 'structure', 'hull', -8, 36, [7, 2.6, 0.6]),
    boxAt('shield-2', 'structure', 'hull', 10, 37, [7, 2.6, 0.6]),
    boxAt('shield-1-glow', 'decor', 'glowAmber', -8, 36, [7.04, 0.1, 0.64], 2.3),
    boxAt('shield-2-glow', 'decor', 'glowAmber', 10, 37, [7.04, 0.1, 0.64], 2.3),
    ...container('cont-d', -12, 14, 'contTeal'),
    // Cargo between the middle and the modules.
    ...container('cont-c', 17, 9, 'contTeal', true),
    boxAt('crate-d', 'prop', 'crate', 20, 13, [1.4, 1.4, 1.4]),
    boxAt('crate-e', 'prop', 'crate', 24, 4, [1.4, 1.4, 1.4]),
    boxAt('crate-f', 'prop', 'crate', 24, 2.6, [1.2, 1.2, 1.2]),
  ];
}

// ---------------------------------------------------------------------------------------------
// West: catwalk and docking bay
// ---------------------------------------------------------------------------------------------

function catwalk(): Solid[] {
  const x = CATWALK_X;
  const len = 36; // deck from z = -18 to 18
  const w = 3;
  const t = 0.3;
  const out: Solid[] = [
    boxAt('deck', 'ground', 'tread', x, 0, [w, t, len], CATWALK_Y - t),
    // Central balcony on the reactor side.
    boxAt('balcony', 'ground', 'tread', x + w / 2 + 2, 0, [4, t, 7], CATWALK_Y - t),
    boxAt('balcony-cover', 'cover', 'hull', x + w / 2 + 3.7, 0, [0.4, 1.1, 4], CATWALK_Y),
    ramp('ramp-n', 'tread', x, -26, w, 8, CATWALK_Y, '+z'),
    ramp('ramp-s', 'tread', x, 26, w, 8, CATWALK_Y, '-z'),
    // Under-deck glow strip.
    boxAt('glow', 'decor', 'glowMagenta', x, 0, [0.2, 0.06, len - 1], CATWALK_Y - t - 0.07),
  ];
  // Pillars.
  for (let z = -16; z <= 16; z += 8) {
    for (const px of [x - 1.1, x + 1.1]) out.push(cylinderAt(`pillar${px}_${z}`, 'structure', 'hullDark', px, z, 0.22, CATWALK_Y - t));
  }
  out.push(cylinderAt('pillar-bal', 'structure', 'hullDark', x + w / 2 + 3.4, 0, 0.3, CATWALK_Y - t));
  // Railings (solid, chest height) with a gap where the balcony joins.
  const rail = (id: string, rx: number, z0: number, z1: number) =>
    boxAt(id, 'cover', 'rail', rx, (z0 + z1) / 2, [0.08, 1.0, z1 - z0], CATWALK_Y);
  out.push(rail('rail-w', x - w / 2 + 0.04, -18, 18));
  out.push(rail('rail-e1', x + w / 2 - 0.04, -18, -3.5));
  out.push(rail('rail-e2', x + w / 2 - 0.04, 3.5, 18));
  out.push(boxAt('rail-bal-n', 'cover', 'rail', x + w / 2 + 2, -3.46, [4, 1.0, 0.08], CATWALK_Y));
  out.push(boxAt('rail-bal-s', 'cover', 'rail', x + w / 2 + 2, 3.46, [4, 1.0, 0.08], CATWALK_Y));
  out.push(boxAt('rail-glow-w', 'decor', 'glowCyan', x - w / 2 + 0.04, 0, [0.12, 0.05, 36], CATWALK_Y + 1.0));
  return prefixIds('catwalk', out);
}

/** Cover on the approach to each catwalk ramp (south half; mirrored). */
function catwalkApproachHalf(): Solid[] {
  return [...container('cont-ramp', CATWALK_X + 1, 36, 'contTeal'), boxAt('crate-ramp', 'prop', 'crate', -15, 30, [1.4, 1.4, 1.4])];
}

function shuttle(): Solid[] {
  const sx = -40;
  const out: Solid[] = [
    // Fuselage and cockpit nose pointing north.
    boxAt('body', 'structure', 'shuttle', sx, 1, [4.6, 3, 12], 0.7),
    {
      id: 'nose',
      role: 'structure',
      shape: 'cone',
      material: 'shuttle',
      position: [sx, 2.2, -8.5],
      radius: 2.2,
      height: 5,
      rotation: [-Math.PI / 2, 0, 0],
    },
    boxAt('canopy', 'decor', 'glowCyan', sx, -5.6, [3.2, 0.7, 0.6], 3.0),
    boxAt('stripe-w', 'decor', 'glowMagenta', sx - 2.32, 1, [0.04, 0.2, 11], 2.6),
    boxAt('stripe-e', 'decor', 'glowMagenta', sx + 2.32, 1, [0.04, 0.2, 11], 2.6),
    // Wings.
    boxAt('wing-w', 'structure', 'shuttleDark', sx - 4.8, 3, [5, 0.4, 5], 1.6),
    boxAt('wing-e', 'structure', 'shuttleDark', sx + 4.8, 3, [5, 0.4, 5], 1.6),
    // Tail fin.
    boxAt('fin', 'structure', 'shuttleDark', sx, 5, [0.4, 2.2, 3], 3.7),
    // Landing struts.
    cylinderAt('strut-1', 'structure', 'hullDark', sx - 1.6, -3, 0.25, 0.7),
    cylinderAt('strut-2', 'structure', 'hullDark', sx + 1.6, -3, 0.25, 0.7),
    cylinderAt('strut-3', 'structure', 'hullDark', sx - 1.6, 5, 0.25, 0.7),
    cylinderAt('strut-4', 'structure', 'hullDark', sx + 1.6, 5, 0.25, 0.7),
  ];
  // Engines facing south.
  for (const ex of [sx - 1.2, sx + 1.2]) {
    out.push({
      id: `engine${ex}`,
      role: 'structure',
      shape: 'cylinder',
      material: 'shuttleDark',
      position: [ex, 2.2, 7.6],
      radius: 0.8,
      height: 1.6,
      rotation: [Math.PI / 2, 0, 0],
    });
    out.push({
      id: `thrust${ex}`,
      role: 'decor',
      shape: 'cylinder',
      material: 'glowAmber',
      position: [ex, 2.2, 8.43],
      radius: 0.6,
      height: 0.04,
      rotation: [Math.PI / 2, 0, 0],
    });
  }
  // Landing pad markings.
  out.push(boxAt('pad-n', 'decor', 'glowAmber', sx, -12.5, [12, 0.02, 0.3], 0.03));
  out.push(boxAt('pad-s', 'decor', 'glowAmber', sx, 12.5, [12, 0.02, 0.3], 0.03));
  out.push(boxAt('pad-w', 'decor', 'glowAmber', sx - 6, 0, [0.3, 0.02, 25], 0.03));
  out.push(boxAt('pad-e', 'decor', 'glowAmber', sx + 6, 0, [0.3, 0.02, 25], 0.03));
  return prefixIds('shuttle', out);
}

/** Docking bay cargo and gantry legs (south half; mirrored). */
function dockHalf(): Solid[] {
  return [
    ...container('cont-1', -47, 20, 'contOrange', true),
    ...container('cont-2', -44, 20, 'contTeal', true),
    ...container('cont-3', -45.5, 20, 'contOrange', true, 2.6),
    ...container('cont-4', -29, 26, 'contTeal'),
    boxAt('stack-1', 'prop', 'crate', -25, 12, [1.4, 1.4, 1.4]),
    boxAt('stack-2', 'prop', 'crate', -25.1, 12.1, [1.2, 1.2, 1.2], 1.4),
    boxAt('crate-1', 'prop', 'crate', -30, 18, [1.4, 1.4, 1.4]),
    boxAt('crate-2', 'prop', 'crate', -31.3, 18.3, [1.2, 1.2, 1.2]),
    boxAt('crate-3', 'prop', 'crate', -50, 32, [1.4, 1.4, 1.4]),
    boxAt('gantry-w', 'structure', 'hullDark', -49, 14, [1, 9, 1]),
    boxAt('gantry-e', 'structure', 'hullDark', -31, 14, [1, 9, 1]),
    boxAt('gantry-beam', 'structure', 'hull', -40, 14, [19, 0.8, 1], 9),
    boxAt('gantry-glow', 'decor', 'glowCyan', -40, 14, [17, 0.1, 1.04], 8.9),
    boxAt('barrier-dock', 'cover', 'metal', -38, 34, [5, 1.1, 0.6]),
  ];
}

// ---------------------------------------------------------------------------------------------
// East: Command and Server modules joined by a corridor, plus the service alley
// ---------------------------------------------------------------------------------------------

const MOD_X0 = 26;
const MOD_X1 = 44;
const COR_X = 35; // corridor centre line

/** The southern module (Servers). The northern Command module is its mirror with different props. */
function moduleShell(): Solid[] {
  return module({
    x0: MOD_X0,
    x1: MOD_X1,
    z0: 14,
    z1: 32,
    north: [{ at: COR_X, width: 2.4, kind: 'door' }],
    south: [
      { at: 30, width: 2.4, kind: 'door' },
      { at: 39, width: 3, kind: 'window' },
    ],
    west: [
      { at: 18, width: 3, kind: 'window' },
      { at: 23, width: 2.4, kind: 'door' },
      { at: 28, width: 3, kind: 'window' },
    ],
    east: [{ at: 20, width: 2.4, kind: 'door' }],
  });
}

function serverRoomProps(): Solid[] {
  const out: Solid[] = [];
  for (let i = 0; i < 4; i++) {
    out.push(...rack(`rack-a${i}`, 31 + i * 1.0, 21));
    out.push(...rack(`rack-b${i}`, 31 + i * 1.0, 26));
  }
  out.push(...rack('rack-c0', 41.5, 26), ...rack('rack-c1', 41.5, 28.5));
  out.push(...consoleAt('desk', 39, 18, Math.PI, 'glowMagenta'));
  out.push(modelAt('shelves', 'steel_frame_shelves_01', MOD_X1 - WALL_T - 0.27, 16.4, -Math.PI / 2, { scale: 0.1 }));
  return out;
}

function commandRoomProps(): Solid[] {
  // Built in south-half coordinates, mirrored into the north module.
  return [
    ...consoleAt('cmd-1', 31, 20, Math.PI / 2, 'glowAmber'),
    ...consoleAt('cmd-2', 31, 26, Math.PI / 2, 'glowAmber'),
    boxAt('table', 'prop', 'metal', 37, 23, [3, 0.9, 2]),
    boxAt('holo', 'decor', 'holo', 37, 23, [2.4, 1.2, 1.4], 0.92),
    boxAt('locker-1', 'prop', 'rack', 42.8, 28, [1, 2.2, 1.6]),
    boxAt('locker-2', 'prop', 'rack', 42.8, 30, [1, 2.2, 1.6]),
    modelAt('shelves', 'steel_frame_shelves_01', MOD_X1 - WALL_T - 0.27, 16.4, -Math.PI / 2, { scale: 0.1 }),
  ];
}

function corridor(): Solid[] {
  const x0 = COR_X - 2;
  const x1 = COR_X + 2;
  return prefixIds('corridor', [
    ...wallRun('wall-w', 'z', x0 + WALL_T / 2, -14, 14, [{ at: 0, width: 2.4, kind: 'door' }, { at: -8, width: 2.5, kind: 'window' }, { at: 8, width: 2.5, kind: 'window' }]),
    ...wallRun('wall-e', 'z', x1 - WALL_T / 2, -14, 14, [{ at: 0, width: 2.4, kind: 'door' }]),
    boxAt('ceiling', 'structure', 'hullDark', COR_X, 0, [x1 - x0, 0.3, 28], ROOM_H),
    boxAt('floor', 'decor', 'deckB', COR_X, 0, [x1 - x0 - 2 * WALL_T - 0.04, 0.02, 27.9], 0.04),
    boxAt('strip', 'decor', 'glowCyan', COR_X, 0, [0.3, 0.06, 26], ROOM_H - 0.08),
    // Half-height crates break the long corridor sightline.
    boxAt('crate-n', 'prop', 'crate', COR_X - 0.9, -6, [1.2, 1.2, 1.2]),
    boxAt('crate-s', 'prop', 'crate', COR_X + 0.9, 6, [1.2, 1.2, 1.2]),
  ]);
}

/** Service alley cover between the modules and the east hull (south half; mirrored). */
function alleyHalf(): Solid[] {
  return [
    ...container('cont-alley', 49, 10, 'contOrange', true),
    boxAt('tank', 'structure', 'tank', 50, 24, [3, 3, 3]),
    cylinderAt('tank-pipe', 'structure', 'metal', 47.8, 24, 0.4, 3),
    boxAt('crate-alley', 'prop', 'crate', 47, 36, [1.4, 1.4, 1.4]),
    ...container('cont-exit', 36, 39, 'contTeal'),
  ];
}

/**
 * Station equipment set against the hull and module walls (south half; mirrored): electrical boxes,
 * pipe runs, gas cylinders, shelving and tools. It sits out of the lanes, so it dresses the map
 * without changing how it plays. Pipe runs are wall decor with no collider.
 */
function equipmentHalf(): Solid[] {
  const wallZ = HALF - 0.8; // inner face of the south hull
  const wallX = HALF - 0.8; // inner face of the east hull
  const out: Solid[] = [];
  // Electrical boxes between the hull ribs, facing into the deck.
  for (const x of [-25, 5, 28]) out.push(modelAt(`ebox${x}`, 'utility_box_02', x, wallZ - 0.23, Math.PI));
  out.push(modelAt('ebox-alley', 'utility_box_02', wallX - 0.23, 16, -Math.PI / 2));
  // Pipe runs up the hull walls.
  // The model's origin is its centre, so lift it by half its height to stand it on the deck.
  const pipe = (id: string, x: number, z: number, yaw: number) =>
    modelAt(id, 'modular_industrial_pipes_01', x, z, yaw, { role: 'decor', y: 1.6, scale: 1.6 });
  for (const x of [-5, 35, 45]) out.push(pipe(`pipes${x}`, x, wallZ - 0.21, Math.PI));
  out.push(pipe('pipes-alley', wallX - 0.21, 35, -Math.PI / 2));
  // Gas cylinders racked beside the alley tank and the dock containers.
  for (const [i, x] of [49.2, 49.85, 50.5].entries()) {
    out.push(modelAt(`gas-alley${i}`, 'propane_tank', x, 22.1, i * 1.3, { scale: 1.6 }));
  }
  for (const [i, z] of [24.2, 24.85, 25.5].entries()) {
    out.push(modelAt(`gas-dock${i}`, 'propane_tank', -50.2, z, i * 0.9, { scale: 1.6 }));
  }
  // Docking bay workshop corner against the hull, and a generator by the gantry leg.
  out.push(modelAt('shelves-dock', 'steel_frame_shelves_01', -46, wallZ - 0.27, Math.PI, { scale: 0.1 }));
  out.push(modelAt('toolchest-dock', 'metal_tool_chest', -44.2, wallZ - 0.25, Math.PI));
  out.push(modelAt('drum-dock1', 'Barrel_01', -48.6, wallZ - 0.4, 0.4, { scale: 1.2 }));
  out.push(modelAt('drum-dock2', 'barrel_03', -49.4, wallZ - 1.0, 1.1, { scale: 1.1 }));
  out.push(modelAt('generator-dock', 'portable_generator', -47, 11.6, 0.3));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Dynamic props and spawns
// ---------------------------------------------------------------------------------------------

/** Canisters and hover-crates that physics can knock around. Kept well clear of the spawns. */
function dynamicProps(): Solid[] {
  const rand = seededRandom(4242);
  const spots: [number, number][] = [
    [-34, 6],
    [-34, -6],
    [-26, 10],
    [-26, -10],
    [-12, 4],
    [-12, -4],
    [12, 6],
    [12, -6],
    [22, 18],
    [22, -18],
    [46, 4],
    [46, -4],
    [38, 30],
    [38, -30],
    [-46, 28],
    [-46, -28],
  ];
  const out: Solid[] = [];
  spots.forEach(([x, z], i) => {
    const jx = (rand() - 0.5) * 0.6;
    const jz = (rand() - 0.5) * 0.6;
    if (i % 2 === 0) {
      // Steel drums, about the size of the old 0.7 m x 1.1 m canisters; they collide as their boxes.
      const yaw = i * 0.7;
      out.push(modelAt(`canister${i}`, 'Barrel_01', x + jx, z + jz, yaw, { dynamic: true, scale: 1.2 }));
      out.push(modelAt(`canister${i}b`, 'barrel_03', x + jx + 0.8, z + jz, -yaw, { dynamic: true, scale: 1.1 }));
    } else {
      out.push(boxAt(`hover${i}`, 'prop', 'hoverCrate', x + jx, z + jz, [0.9, 0.9, 0.9], 0.3, { dynamic: true }));
    }
  });
  return out;
}

const SPAWN_XS = [-38, -14, 16, 40];

function spawnPads(): Solid[] {
  return SPAWN_XS.flatMap((x) => [
    cylinderAt(`pad-s${x}`, 'decor', 'glowCyan', x, 48, 0.9, 0.02, 0.03),
    cylinderAt(`pad-n${x}`, 'decor', 'glowMagenta', x, -48, 0.9, 0.02, 0.03),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------------

const solids: Solid[] = [
  ...deck(),
  ...hull(),
  ...backdrop(),
  ...reactor(),
  ...prefixIds('mid-s', midLaneHalf()),
  ...mirrorZ('mid-n', midLaneHalf()),
  ...catwalk(),
  ...prefixIds('cwa-s', catwalkApproachHalf()),
  ...mirrorZ('cwa-n', catwalkApproachHalf()),
  ...shuttle(),
  ...prefixIds('dock-s', dockHalf()),
  ...mirrorZ('dock-n', dockHalf()),
  ...prefixIds('servers', [...moduleShell(), ...serverRoomProps()]),
  ...mirrorZ('command', [...moduleShell(), ...commandRoomProps()]),
  ...corridor(),
  ...prefixIds('alley-s', alleyHalf()),
  ...mirrorZ('alley-n', alleyHalf()),
  ...prefixIds('equip-s', equipmentHalf()),
  ...mirrorZ('equip-n', equipmentHalf()),
  ...dynamicProps(),
  ...spawnPads(),
];

export const stationMap: GameMap = {
  id: 'station',
  name: 'Orbital Station',
  description: 'Zero-g docking deck, reactor core and catwalks in orbit.',
  size: SIZE,
  materials: {
    boundary: { color: '#000000' },
    // Scuffed painted steel deck plating, with concrete-cast panels in a checker and inside the modules.
    deckA: { color: '#9aa4b4', metalness: 0.45, texture: { set: 'blue_metal_plate', tile: 2.5 } },
    deckB: { color: '#a9b1bd', metalness: 0.1, texture: { set: 'hangar_concrete_floor' } },
    // Diamond tread plate on the catwalk and its ramps.
    tread: { color: '#c4cbd6', metalness: 0.8, texture: { set: 'metal_plate', tile: 0.6 } },
    // Light painted, ribbed hull panels; dark concrete for structural ribs, pillars and ceilings.
    hull: { color: '#c9d1dc', metalness: 0.55, texture: { set: 'painted_metal_shutter', tile: 3.5 } },
    hullDark: { color: '#6f7887', metalness: 0.1, texture: { set: 'concrete_floor_worn_001' } },
    metal: { color: '#d4dbe4', metalness: 0.4, texture: { set: 'blue_metal_plate', tile: 1.5 } },
    rail: { color: '#aeb8c6', metalness: 0.6, texture: { set: 'blue_metal_plate', tile: 1.5 } },
    glass: { color: '#7fc8ff', roughness: 0.05, metalness: 0.1, opacity: 0.18 },
    holo: { color: '#55e0ff', emissive: '#22b8ff', emissiveIntensity: 0.8, opacity: 0.3 },
    glowCyan: { color: '#5ef2ff', emissive: '#2ee6ff', emissiveIntensity: 1.6 },
    glowMagenta: { color: '#ff5ee0', emissive: '#ff2ad4', emissiveIntensity: 1.5 },
    glowAmber: { color: '#ffc061', emissive: '#ffa21f', emissiveIntensity: 1.4 },
    reactor: { color: '#7ff6ff', emissive: '#1fd8ff', emissiveIntensity: 1.5, roughness: 0.3 },
    shuttle: { color: '#ffffff', metalness: 0.3, texture: { set: 'concrete_floor_worn_001', tile: 3, normalScale: 0.5 } },
    shuttleDark: { color: '#66707f', metalness: 0.6, texture: { set: 'blue_metal_plate', tile: 1.5 } },
    contOrange: { color: '#ffb48a', metalness: 0.5, texture: { set: 'box_profile_metal_sheet', tile: 2.4 } },
    contTeal: { color: '#8adbe0', metalness: 0.5, texture: { set: 'container_side', tile: 2.4 } },
    crate: { color: '#c9ccb4', metalness: 0.5, texture: { set: 'green_metal_rust', tile: 1.4 } },
    rack: { color: '#6a7382', metalness: 0.7, texture: { set: 'blue_metal_plate', tile: 1.5 } },
    tank: { color: '#c6ccd4', metalness: 0.6, texture: { set: 'rusty_metal_sheet' } },
    hoverCrate: { color: '#d8dde4', emissive: '#2ee6ff', emissiveIntensity: 0.25, roughness: 0.35, metalness: 0.6 },
    planet: { color: '#2f6bb8', emissive: '#0c2650', emissiveIntensity: 0.6, roughness: 0.9 },
    atmosphere: { color: '#7fc0ff', emissive: '#3f8fff', emissiveIntensity: 0.4, opacity: 0.18 },
    moon: { color: '#a7a9ad', roughness: 0.95 },
  },
  theme: {
    sky: '#02030a',
    fog: { color: '#060a1a', near: 160, far: 900 },
    hemisphere: { sky: '#b4c4e4', ground: '#3a4252', intensity: 0.6 },
    sun: { position: [-45, 60, 25], color: '#e8f0ff', intensity: 1.8 },
    pointLights: [
      { position: [0, 6, 0], color: '#2ee6ff', intensity: 120, distance: 30 },
      { position: [-40, 6, 0], color: '#ff3ad8', intensity: 90, distance: 28 },
      { position: [35, 3, -23], color: '#ffb040', intensity: 40, distance: 16 },
      { position: [35, 3, 23], color: '#ffb040', intensity: 40, distance: 16 },
      { position: [35, 3, 0], color: '#2ee6ff', intensity: 25, distance: 14 },
      { position: [CATWALK_X, 7, 0], color: '#ff3ad8', intensity: 60, distance: 22 },
      { position: [0, 5, 44], color: '#2ee6ff', intensity: 50, distance: 24 },
      { position: [0, 5, -44], color: '#ff3ad8', intensity: 50, distance: 24 },
    ],
    stars: { count: 2600, radius: 450, color: '#ffffff' },
    // Reflections and soft fill from an industrial interior; the background stays black space.
    environment: { hdri: 'warehouse', intensity: 0.9 },
    post: { bloomIntensity: 0.8, bloomThreshold: 0.75, aoIntensity: 2.2 },
  },
  solids,
  // Interleaved so ?spawn=0..3 shows both teams: even = south team (faces north), odd = north team.
  spawnPoints: SPAWN_XS.flatMap((x, i) => [
    { id: `spawn-s${i}`, position: [x, 0, 48] as Vec3, yaw: 0 },
    { id: `spawn-n${i}`, position: [x, 0, -48] as Vec3, yaw: Math.PI },
  ]),
};
