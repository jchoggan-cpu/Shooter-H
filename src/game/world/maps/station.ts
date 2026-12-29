import { boundary, boxAt, coneAt, cylinderAt, groundSlab, prefixIds, ramp, seededRandom } from '../mapBuilders';
import type { EffectDef, GameMap, MaterialDef, ModelSolid, ScreenEffect, Solid, Vec3, PickupSpot } from '../mapTypes';

/**
 * Lunar Station: an enclosed base on the Moon, mirrored north/south between two team spawns. The
 * deck is one big pressurised hall split into four bays by roof height; the west bay is a glazed
 * docking hangar with windows onto the lunar surface and Earth above the horizon.
 *
 * Lanes, west to east:
 *  - West: the docking bay (x ≈ -40) under a glass roof on steel frames. A parked shuttle blocks the
 *    long sightline; container stacks give cover; the west and end walls are glazed onto the Moon.
 *  - Middle-west: a raised catwalk (x = -20, deck at 3.2 m) on pillars, reached by ramps from both
 *    ends, with a wider balcony at its centre overlooking the reactor. This is the high ground.
 *    Low ceiling (10 m) with duct runs and strip lights.
 *  - Middle: the reactor hall (ceiling 12 m) with the core at the origin under a lit oculus and a
 *    hologram. Low barriers and consoles ring it.
 *  - East: two enclosed modules (Command to the north, Servers to the south) joined by a roofed
 *    corridor, with doors and window gaps on every side, plus an open service alley along the east hull.
 * No straight line connects the spawns: the reactor, shuttle, catwalk ramps, containers and modules
 * each cut a lane.
 */
const SIZE = 110;
const HALF = SIZE / 2;

const HULL_T = 0.8;
const HULL_C = HALF - HULL_T / 2; // hull wall centre line
const HULL_IN = HALF - HULL_T; // inner face of the hull
const ROOM_H = 3.6; // module wall height (ceiling underside)
const DOOR_H = 2.6;
const WALL_T = 0.4;
const CATWALK_Y = 3.2;
const CATWALK_X = -20;

/** Bays of the main hall, west to east, each with its own ceiling height. */
const DOCK_X1 = -30.5;
const WEST_X1 = -10;
const HALL_X1 = 26;
const ZONES = [
  { id: 'dock', x0: -HULL_IN, x1: DOCK_X1, h: 14 },
  { id: 'west', x0: DOCK_X1, x1: WEST_X1, h: 10 },
  { id: 'hall', x0: WEST_X1, x1: HALL_X1, h: 12 },
  { id: 'east', x0: HALL_X1, x1: HULL_IN, h: 7 },
] as const;
const zoneAt = (x: number) => ZONES.find((z) => x >= z.x0 && x < z.x1) ?? ZONES[ZONES.length - 1];
/** Structural frames (ceiling beams, window posts) every 6 m along z. */
const FRAME_Z = Array.from({ length: 18 }, (_, i) => -51 + i * 6);
/** Half-size of the oculus over the reactor. */
const OCULUS = 7;
/** Top of the dock's wall glazing (sill at 1 m); kept low so the sun only rakes the floor's edge. */
const DOCK_GLASS_TOP = 6.5;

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
  material = 'panel',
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
    // Door and window frames: dark jambs either side.
    const jamb: Vec3 =
      axis === 'x' ? [0.16, g.kind === 'door' ? DOOR_H : 1.2, thick + 0.1] : [thick + 0.1, g.kind === 'door' ? DOOR_H : 1.2, 0.16];
    for (const [k, a] of [g0 + 0.08, g1 - 0.08].entries())
      out.push(
        boxAt(
          `${id}-jamb${i}${k}`,
          'decor',
          'hullDark',
          axis === 'x' ? a : fixed,
          axis === 'x' ? fixed : a,
          jamb,
          g.kind === 'door' ? 0 : 1.1,
        ),
      );
    if (g.kind === 'door') {
      piece(`lintel${i}`, g0, g1, DOOR_H, height);
      const lamp: Vec3 = axis === 'x' ? [g.width, 0.06, thick + 0.08] : [thick + 0.08, 0.06, g.width];
      out.push(
        boxAt(`${id}-lamp${i}`, 'decor', 'glowAmber', axis === 'x' ? g.at : fixed, axis === 'x' ? fixed : g.at, lamp, DOOR_H - 0.03),
      );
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
 * An enclosed station module: four segmented walls, a ceiling with a light panel in the middle and
 * a floor-level light line. North/south walls span the full width; east/west walls fit between them.
 */
/** Module skylight opening (x by z). */
const SKY_W = 8;
const SKY_D = 6;

function module(m: ModuleSpec): Solid[] {
  const { x0, x1, z0, z1 } = m;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = x1 - x0;
  const d = z1 - z0;
  return [
    ...wallRun('wall-n', 'x', z0 + WALL_T / 2, x0, x1, m.north),
    ...wallRun('wall-s', 'x', z1 - WALL_T / 2, x0, x1, m.south),
    ...wallRun('wall-w', 'z', x0 + WALL_T / 2, z0 + WALL_T, z1 - WALL_T, m.west),
    ...wallRun('wall-e', 'z', x1 - WALL_T / 2, z0 + WALL_T, z1 - WALL_T, m.east),
    // Ceiling in four strips around an open skylight (8 x 6 m) under the bay roof, so the middle has headroom.
    boxAt('ceil-w', 'structure', 'ceiling', (x0 + cx - SKY_W / 2) / 2, cz, [w / 2 - SKY_W / 2, 0.3, d], ROOM_H),
    boxAt('ceil-e', 'structure', 'ceiling', (x1 + cx + SKY_W / 2) / 2, cz, [w / 2 - SKY_W / 2, 0.3, d], ROOM_H),
    boxAt('ceil-n', 'structure', 'ceiling', cx, (z0 + cz - SKY_D / 2) / 2, [SKY_W, 0.3, d / 2 - SKY_D / 2], ROOM_H),
    boxAt('ceil-s', 'structure', 'ceiling', cx, (z1 + cz + SKY_D / 2) / 2, [SKY_W, 0.3, d / 2 - SKY_D / 2], ROOM_H),
    boxAt('sky-trim-n', 'decor', 'glowCyan', cx, cz - SKY_D / 2, [SKY_W, 0.05, 0.08], ROOM_H - 0.02),
    boxAt('sky-trim-s', 'decor', 'glowCyan', cx, cz + SKY_D / 2, [SKY_W, 0.05, 0.08], ROOM_H - 0.02),
    // Interior floor plating and glowing ceiling strips.
    boxAt('floor', 'decor', 'deckB', cx, cz, [w - 2 * WALL_T - 0.04, 0.02, d - 2 * WALL_T - 0.04], 0.04),
    boxAt('strip-w', 'decor', 'glowCyan', (x0 + cx) / 2, cz, [0.2, 0.05, d - 2], ROOM_H - 0.06),
    boxAt('strip-e', 'decor', 'glowCyan', (x1 + cx) / 2, cz, [0.2, 0.05, d - 2], ROOM_H - 0.06),
    // Fascia trim along the top of the outside walls.
    boxAt('fascia-n', 'decor', 'glowBlue', cx, z0 - 0.02, [w, 0.08, 0.06], ROOM_H - 0.4),
    boxAt('fascia-s', 'decor', 'glowBlue', cx, z1 + 0.02, [w, 0.08, 0.06], ROOM_H - 0.4),
  ];
}

/** A shipping container lying on `base`, long side along x (or z if `alongZ`). */
function container(id: string, x: number, z: number, material: string, alongZ = false, base = 0): Solid[] {
  const size: Vec3 = alongZ ? [2.4, 2.6, 6] : [6, 2.6, 2.4];
  const band: Vec3 = alongZ ? [2.44, 0.12, 6.04] : [6.04, 0.12, 2.44];
  return [boxAt(id, 'structure', material, x, z, size, base), boxAt(`${id}-band`, 'decor', 'glowAmber', x, z, band, base + 2.0)];
}

/** A console: a desk with a tilted screen; an animated screen effect is laid over it (see consoleScreens). */
function consoleAt(id: string, x: number, z: number, yaw: number): Solid[] {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  return [
    boxAt(id, 'prop', 'metal', x, z, [1.8, 1.0, 0.9], 0, {
      rotation: [0, yaw, 0],
    }),
    boxAt(`${id}-screen`, 'decor', 'cable', x - fx * 0.15, z - fz * 0.15, [1.5, 0.7, 0.05], 1.0, { rotation: [0, yaw, 0] }),
    boxAt(`${id}-trim`, 'decor', 'glowCyan', x, z, [1.84, 0.04, 0.94], 0.92, {
      rotation: [0, yaw, 0],
    }),
  ];
}

/** A server rack: a dark cabinet with glowing status strips showing on its front and back. */
function rack(id: string, x: number, z: number): Solid[] {
  // Each strip is one box slightly deeper than the cabinet, so it shows on both faces.
  const led = (n: string, material: string, y: number) => boxAt(`${id}-${n}`, 'decor', material, x, z, [0.6, 0.05, 1.06], y);
  return [
    boxAt(id, 'prop', 'hullDark', x, z, [0.9, 2.2, 1.0]),
    led('led1', 'glowCyan', 1.7),
    led('led2', 'glowBlue', 1.1),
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

/** Both halves: the group as built (south) plus its mirror (north). */
const both = (prefix: string, solids: Solid[]) => [...prefixIds(`${prefix}-s`, solids), ...mirrorZ(`${prefix}-n`, solids)];

/** A detailed model standing on the deck (or on `y`), turned `yaw` radians about the vertical axis. */
function modelAt(id: string, model: string, x: number, z: number, yaw = 0, extra: Partial<ModelSolid> & { y?: number } = {}): ModelSolid {
  const { y = 0, ...rest } = extra;
  return {
    id,
    role: 'prop',
    shape: 'model',
    model,
    position: [x, y, z],
    rotation: [0, yaw, 0],
    ...rest,
  };
}

/** A thin straight decor rod (cable, pipe, strut) from a to b. */
function rod(id: string, material: string, a: Vec3, b: Vec3, radius: number): Solid {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  // The cylinder's axis is +y: tilt it about z by the angle from vertical, then turn it about y.
  const horiz = Math.hypot(d[0], d[2]);
  const tilt = Math.atan2(horiz, d[1]);
  const yaw = Math.atan2(-d[2], d[0]);
  return {
    id,
    role: 'decor',
    shape: 'cylinder',
    material,
    position: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    radius,
    height: len,
    rotation: [0, yaw, -tilt],
  };
}

/** A sagging cable between two points, as `n` straight segments along a parabola. */
function cable(id: string, a: Vec3, b: Vec3, sag: number, n = 4, radius = 0.035): Solid[] {
  const pt = (t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  return Array.from({ length: n }, (_, i) => rod(`${id}-${i}`, 'cable', pt(i / n), pt((i + 1) / n), radius));
}

/** Yellow-and-black hazard stripes along a floor line from (x0, z) to (x1, z) (or along z). */
function hazard(id: string, axis: 'x' | 'z', fixed: number, from: number, to: number, width = 0.45): Solid[] {
  const len = to - from;
  const c = (from + to) / 2;
  const out: Solid[] = [
    boxAt(
      `${id}-band`,
      'decor',
      'cable',
      axis === 'x' ? c : fixed,
      axis === 'x' ? fixed : c,
      axis === 'x' ? [len, 0.02, width] : [width, 0.02, len],
      0.012,
    ),
  ];
  const n = Math.floor(len / 0.6);
  for (let i = 0; i < n; i++) {
    const a = from + 0.3 + i * 0.6;
    out.push(
      boxAt(`${id}-${i}`, 'decor', 'hazardYellow', axis === 'x' ? a : fixed, axis === 'x' ? fixed : a, [0.16, 0.02, width * 0.98], 0.016, {
        rotation: [0, axis === 'x' ? Math.PI / 4 : -Math.PI / 4, 0],
        castShadow: false,
      }),
    );
  }
  // The rotated stripes overhang the band slightly; a thin edge line on each side hides that.
  return out;
}

/** A ceiling light: the fluorescent fitting model plus a glowing diffuser (the model's own glow is unlit). */
function ceilingLight(id: string, x: number, z: number, y: number, fitting = true): Solid[] {
  if (!fitting) return [boxAt(`${id}-glow`, 'decor', 'lamp', x, z, [1.6, 0.04, 0.3], y - 0.04)];
  return [
    modelAt(id, 'mounted_fluorescent_lights', x, z, 0, {
      role: 'decor',
      y,
      scale: 1.6,
    }),
    boxAt(`${id}-glow`, 'decor', 'lamp', x, z, [1.3, 0.03, 0.18], y - 0.09),
  ];
}

// ---------------------------------------------------------------------------------------------
// Deck, hull, ceilings and frames
// ---------------------------------------------------------------------------------------------

function deck(): Solid[] {
  const out: Solid[] = [groundSlab('deck', SIZE, 'deckA'), ...boundary(SIZE)];
  // Each bay gets its own floor finish, inset from the hull, so bays read as separate rooms.
  out.push(
    boxAt('floor-dock', 'decor', 'deckDock', (-HULL_IN + DOCK_X1) / 2, 0, [DOCK_X1 + HULL_IN - 0.6, 0.02, 2 * HULL_IN - 0.6], 0.004),
  );
  out.push(boxAt('floor-hall', 'decor', 'deckB', (WEST_X1 + HALL_X1) / 2, 0, [HALL_X1 - WEST_X1 - 1.2, 0.02, 2 * HULL_IN - 1.2], 0.004));
  // Glowing lane lines running between the spawns, broken around the reactor.
  for (const x of [-29, 9]) {
    for (const [z0, z1] of [
      [-44, -6],
      [6, 44],
    ]) {
      out.push(boxAt(`lane-${x}-${z0}`, 'decor', 'glowCyan', x, (z0 + z1) / 2, [0.12, 0.02, z1 - z0], 0.03));
    }
  }
  // Warm cross strips at the spawn exits.
  for (const z of [-41, 41]) out.push(boxAt(`exit-strip-${z}`, 'decor', 'glowAmber', 0, z, [96, 0.02, 0.14], 0.03));
  // Floor light lines along the foot of the hull, like the corridor concept's floor glow.
  for (const z of [-1, 1]) out.push(boxAt(`foot-${z}`, 'decor', 'glowBlue', 0, z * (HULL_IN - 0.15), [SIZE - 2, 0.05, 0.08], 0.01));
  return out;
}

/** A glazed wall run along x at z (north/south hull): low wall, glass band, header, posts. */
function glazedRunX(id: string, z: number, x0: number, x1: number, sill: number, top: number, h: number, postStep: number): Solid[] {
  const len = x1 - x0;
  const cx = (x0 + x1) / 2;
  const out: Solid[] = [
    boxAt(`${id}-sill`, 'structure', 'hull', cx, z, [len, sill, HULL_T]),
    boxAt(`${id}-header`, 'structure', 'hull', cx, z, [len, h - top, HULL_T], top),
    {
      ...boxAt(`${id}-glass`, 'structure', 'glass', cx, z, [len, top - sill, 0.1], sill),
      castShadow: false,
    },
    boxAt(`${id}-trim`, 'decor', 'glowCyan', cx, z - Math.sign(z) * 0.42, [len, 0.05, 0.04], sill),
  ];
  const n = Math.round(len / postStep);
  for (let i = 1; i < n; i++) {
    const x = x0 + (i * len) / n;
    out.push(boxAt(`${id}-post${i}`, 'decor', 'hullDark', x, z, [0.3, top - sill, HULL_T + 0.1], sill, { castShadow: true }));
  }
  return out;
}

/**
 * Hull walls just inside the boundary. The dock bay is glazed on three sides from 1 m to 10 m; the
 * west and reactor bays have a window band; the east bay is solid. Ribs rise to each bay's ceiling.
 */
function hull(): Solid[] {
  const out: Solid[] = [];
  for (const [name, z] of [
    ['n', -HULL_C],
    ['s', HULL_C],
  ] as const) {
    const zs = Math.sign(z);
    const [dock, west, hallZ, east] = ZONES;
    out.push(...glazedRunX(`hull-${name}-dock`, z, -HALF, dock.x1, 1.0, DOCK_GLASS_TOP, dock.h, 3.2));
    out.push(...glazedRunX(`hull-${name}-west`, z, west.x0, west.x1, 1.4, 3.4, west.h, 2.6));
    out.push(...glazedRunX(`hull-${name}-hall`, z, hallZ.x0, hallZ.x1, 1.4, 3.4, hallZ.h, 3));
    out.push(boxAt(`hull-${name}-east`, 'structure', 'hull', (east.x0 + HALF) / 2, z, [HALF - east.x0, east.h, HULL_T]));
    for (let x = -50; x <= 50; x += 10) {
      out.push(boxAt(`hull-${name}-rib${x}`, 'structure', 'hullDark', x, z - zs * 0.8, [0.8, zoneAt(x).h, 0.8]));
      out.push(boxAt(`hull-${name}-ribglow${x}`, 'decor', 'glowCyan', x, z - zs * 1.21, [0.12, 2.4, 0.03], 0.4));
    }
  }
  // East wall: solid, with ribs.
  out.push(boxAt('hull-e', 'structure', 'hull', HULL_C, 0, [HULL_T, ZONES[3].h, SIZE - 2 * HULL_T]));
  out.push(boxAt('hull-e-glow', 'decor', 'glowAmber', HULL_C - 0.43, 0, [0.04, 0.08, SIZE - 4], 4.6));
  for (let z = -40; z <= 40; z += 10) {
    if (Math.abs(z) < 1) continue; // corridor door faces the wall here; keep the alley open
    out.push(boxAt(`hull-e-rib${z}`, 'structure', 'hullDark', HULL_C - 0.8, z, [0.8, ZONES[3].h, 0.8]));
  }
  // West wall: sill, header and posts with one long glass pane behind them.
  const wx = -HULL_C;
  const span = SIZE - 2 * HULL_T;
  const dockH = ZONES[0].h;
  out.push(boxAt('hull-w-sill', 'structure', 'hull', wx, 0, [HULL_T, 1.0, span]));
  out.push(boxAt('hull-w-header', 'structure', 'hull', wx, 0, [HULL_T, dockH - DOCK_GLASS_TOP, span], DOCK_GLASS_TOP));
  out.push({
    ...boxAt('hull-w-glass', 'structure', 'glass', wx, 0, [0.1, DOCK_GLASS_TOP - 1, span], 1),
    castShadow: false,
  });
  for (const z of FRAME_Z) out.push(boxAt(`hull-w-post${z}`, 'structure', 'hullDark', wx, z, [HULL_T, DOCK_GLASS_TOP, 0.6]));
  out.push(boxAt('hull-w-glow', 'decor', 'glowCyan', wx + 0.43, 0, [0.04, 0.05, span - 2], 1.0));
  return out;
}

/** Ceilings over each bay, the glazed dock roof, clerestory steps between bays, frames and lights. */
function ceilings(): Solid[] {
  const out: Solid[] = [];
  const zSpan = 2 * HULL_IN;
  const [dock, west, hallZ, east] = ZONES;

  // Dock: glass roof on steel frames, open to the stars and Earth.
  const dockW = dock.x1 - dock.x0;
  const dockCx = (dock.x0 + dock.x1) / 2;
  out.push(boxAt('dock-roof', 'decor', 'glass', dockCx, 0, [dockW, 0.08, zSpan], dock.h));
  for (const z of FRAME_Z) {
    out.push(boxAt(`dock-frame${z}`, 'decor', 'hullDark', dockCx, z, [dockW, 0.7, 0.5], dock.h - 0.7, { castShadow: true }));
    out.push(boxAt(`dock-frameglow${z}`, 'decor', 'glowCyan', dockCx, z, [dockW - 1, 0.04, 0.1], dock.h - 0.74));
  }
  for (const x of [-48, -42, -36])
    out.push(boxAt(`dock-purlin${x}`, 'decor', 'hullDark', x, 0, [0.3, 0.35, zSpan], dock.h - 0.35, { castShadow: true }));

  // Solid ceilings: west and east bays whole, the reactor hall around the oculus.
  const slab = (id: string, x0: number, x1: number, z0: number, z1: number, y: number) =>
    boxAt(id, 'structure', 'ceiling', (x0 + x1) / 2, (z0 + z1) / 2, [x1 - x0, 0.4, z1 - z0], y);
  out.push(slab('west-ceil', west.x0, west.x1, -HULL_IN, HULL_IN, west.h));
  out.push(slab('east-ceil', east.x0, HULL_IN, -HULL_IN, HULL_IN, east.h));
  out.push(slab('hall-ceil-w', hallZ.x0, -OCULUS, -HULL_IN, HULL_IN, hallZ.h));
  out.push(slab('hall-ceil-e', OCULUS, hallZ.x1, -HULL_IN, HULL_IN, hallZ.h));
  out.push(slab('hall-ceil-n', -OCULUS, OCULUS, -HULL_IN, -OCULUS, hallZ.h));
  out.push(slab('hall-ceil-s', -OCULUS, OCULUS, OCULUS, HULL_IN, hallZ.h));
  // Oculus: a light well above the reactor, its lid one big warm light panel ringed in cyan.
  const wellTop = hallZ.h + 4;
  for (const [n, x, z, sx, sz] of [
    ['w', -OCULUS - 0.2, 0, 0.4, 2 * OCULUS + 0.8],
    ['e', OCULUS + 0.2, 0, 0.4, 2 * OCULUS + 0.8],
    ['n', 0, -OCULUS - 0.2, 2 * OCULUS, 0.4],
    ['s', 0, OCULUS + 0.2, 2 * OCULUS, 0.4],
  ] as const) {
    out.push(boxAt(`well-${n}`, 'structure', 'ceiling', x, z, [sx, 4, sz], hallZ.h));
  }
  out.push(boxAt('well-lid', 'structure', 'ceiling', 0, 0, [2 * OCULUS + 0.8, 0.4, 2 * OCULUS + 0.8], wellTop));
  out.push(cylinderAt('well-light', 'decor', 'wellLight', 0, 0, 5.2, 0.06, wellTop - 0.07));
  out.push(cylinderAt('well-ring', 'decor', 'glowCyan', 0, 0, 5.8, 0.04, wellTop - 0.1));
  out.push(cylinderAt('well-ring-back', 'decor', 'hullDark', 0, 0, 6.6, 0.05, wellTop - 0.06));
  for (const [i, y] of [hallZ.h + 0.6, hallZ.h + 2.4].entries()) {
    out.push(boxAt(`well-band-n${i}`, 'decor', 'glowAmber', 0, -OCULUS + 0.02, [2 * OCULUS, 0.06, 0.04], y));
    out.push(boxAt(`well-band-s${i}`, 'decor', 'glowAmber', 0, OCULUS - 0.02, [2 * OCULUS, 0.06, 0.04], y));
    out.push(boxAt(`well-band-w${i}`, 'decor', 'glowAmber', -OCULUS + 0.02, 0, [0.04, 0.06, 2 * OCULUS], y));
    out.push(boxAt(`well-band-e${i}`, 'decor', 'glowAmber', OCULUS - 0.02, 0, [0.04, 0.06, 2 * OCULUS], y));
  }

  // Clerestory steps between bays: a girder on columns, a wall panel up to the higher roof.
  const step = (id: string, x: number, lowH: number, highH: number, columns: [number, number][], girderH = 0.8) => {
    out.push(boxAt(`${id}-girder`, 'structure', 'hullDark', x, 0, [0.8, girderH, zSpan], lowH - girderH));
    out.push(boxAt(`${id}-girderglow`, 'decor', 'glowBlue', x, 0, [0.84, 0.05, zSpan], lowH - girderH - 0.05));
    out.push(boxAt(`${id}-panel`, 'structure', 'panel', x, 0, [0.4, highH - lowH + 0.4, zSpan], lowH));
    for (const [cx, cz] of columns)
      out.push(
        boxAt(`${id}-col${cz}`, 'decor', 'hullDark', cx, cz, [0.7, lowH - girderH - (cx > 0 ? ROOM_H : 0), 0.7], cx > 0 ? ROOM_H : 0),
      );
  };
  step('step-dock', DOCK_X1, west.h, dock.h, [
    [-31, -34],
    [-31, 34],
  ]);
  step('step-west', WEST_X1, west.h, hallZ.h, [
    [-10, -30],
    [-10, 30],
  ]);
  step(
    'step-east',
    HALL_X1,
    east.h,
    hallZ.h,
    [
      [26.2, -31.8],
      [26.2, -14.2],
      [26.2, 14.2],
      [26.2, 31.8],
    ],
    0.6,
  );

  // Cross frames every 6 m under the solid ceilings; strip lights between them.
  for (const z of FRAME_Z) {
    out.push(boxAt(`west-frame${z}`, 'decor', 'hullDark', (west.x0 + west.x1) / 2, z, [west.x1 - west.x0, 0.5, 0.5], west.h - 0.5));
    out.push(boxAt(`east-frame${z}`, 'decor', 'hullDark', (east.x0 + HULL_IN) / 2, z, [HULL_IN - east.x0, 0.45, 0.5], east.h - 0.45));
    if (Math.abs(z) < OCULUS) {
      out.push(boxAt(`hall-frame${z}w`, 'decor', 'hullDark', (hallZ.x0 - OCULUS) / 2, z, [-OCULUS - hallZ.x0, 0.5, 0.5], hallZ.h - 0.5));
      out.push(boxAt(`hall-frame${z}e`, 'decor', 'hullDark', (OCULUS + hallZ.x1) / 2, z, [hallZ.x1 - OCULUS, 0.5, 0.5], hallZ.h - 0.5));
    } else {
      out.push(boxAt(`hall-frame${z}`, 'decor', 'hullDark', (hallZ.x0 + hallZ.x1) / 2, z, [hallZ.x1 - hallZ.x0, 0.5, 0.5], hallZ.h - 0.5));
    }
  }
  // Long strip lights under the ceilings.
  const strip = (id: string, x: number, y: number, z0 = -HULL_IN + 1, z1 = HULL_IN - 1) =>
    out.push(boxAt(id, 'decor', 'glowCyan', x, (z0 + z1) / 2, [0.14, 0.04, z1 - z0], y - 0.04));
  strip('west-strip-a', -27.5, west.h);
  strip('west-strip-b', -12.5, west.h);
  strip('hall-strip-a', -8.6, hallZ.h);
  strip('hall-strip-b', 23.5, hallZ.h);
  strip('east-strip-a', 28.5, east.h);
  strip('east-strip-b', 46.6, east.h);
  strip('east-strip-c', 53.4, east.h);
  // Fluorescent fittings between the frames, down the middle of the west, hall and alley bays.
  for (const z of FRAME_Z.slice(0, -1)) {
    const zc = z + 3;
    out.push(...ceilingLight(`lt-west${zc}`, -16, zc, west.h - 0.02));
    out.push(...ceilingLight(`lt-alley${zc}`, 49.5, zc, east.h - 0.02, false));
    if (Math.abs(zc) > OCULUS + 2) out.push(...ceilingLight(`lt-hall${zc}`, 0, zc, hallZ.h - 0.02, false));
    if (Math.abs(zc) % 12 === 3) out.push(...ceilingLight(`lt-hallE${zc}`, 16, zc, hallZ.h - 0.02, false));
  }
  return out;
}

/** Duct runs and pipes under the ceilings. Decor only, well above every walkable surface. */
function ducts(): Solid[] {
  const out: Solid[] = [];
  const RECT = 'modular_airduct_rectangular_01#modular_airduct_rectangular_01_tripple_01';
  const CIRC = 'modular_airduct_circular_01#modular_airduct_circular_triple';
  const run = (id: string, model: string, x: number, y: number, len: number, scale: number, z0: number, z1: number) => {
    for (let z = z0, i = 0; z + len * scale <= z1; z += len * scale, i++)
      out.push(
        modelAt(`${id}-${i}`, model, x, z, 0, {
          role: 'decor',
          y,
          scale,
          castShadow: false,
        }),
      );
  };
  run('duct-west', RECT, -24.5, ZONES[1].h - 1.05, 1.8, 1.2, -HULL_IN + 0.5, HULL_IN - 0.5);
  run('duct-hall-w', CIRC, -5.5, ZONES[2].h - 0.95, 1.422, 2.2, -HULL_IN + 0.5, -OCULUS - 1);
  run('duct-hall-w2', CIRC, -5.5, ZONES[2].h - 0.95, 1.422, 2.2, OCULUS + 1, HULL_IN - 0.5);
  // Cables sagging between the hall frames around the oculus, as in the hologram-room concept.
  const y = ZONES[2].h - 0.55;
  for (const [i, [ax, az, bx, bz]] of [
    [-6.8, -6.8, -9.5, -15],
    [6.8, -6.8, 12, -15],
    [-6.8, 6.8, -9.5, 15],
    [6.8, 6.8, 12, 15],
    [-6.8, -2, -9.6, 3],
    [6.8, 2, 14, -3],
  ].entries()) {
    out.push(...cable(`hcable${i}`, [ax, y + 0.4, az], [bx, y, bz], 1.3, 5, 0.05));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Lunar exterior: ground, craters, ridges, rocks, a dome, antennas and solar arrays
// ---------------------------------------------------------------------------------------------

// Two of the Poly Haven moon rocks give enough variety at boulder scale.
const ROCKS = ['moon_rock_02', 'moon_rock_03'] as const;

function rock(id: string, x: number, z: number, scale: number, kind: number, yaw: number, sink = 0.1): ModelSolid {
  return modelAt(id, ROCKS[kind % 2], x, z, yaw, {
    role: 'decor',
    scale,
    y: -sink * scale * 0.1,
  });
}

function crater(id: string, x: number, z: number, r: number, seed: number): Solid[] {
  const rand = seededRandom(seed);
  const out: Solid[] = [cylinderAt(`${id}-floor`, 'decor', 'moonDark', x, z, r * 0.92, r * 0.13, 0)];
  // Rim boulders only on the nearer craters; beyond ~150 m they cost triangles and barely show.
  const n = Math.hypot(x, z) > 150 ? 0 : Math.max(7, Math.round(r * 0.5));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.3;
    const rr = r * (0.95 + rand() * 0.15);
    out.push(rock(`${id}-rim${i}`, x + Math.cos(a) * rr, z + Math.sin(a) * rr, r * (2 + rand() * 2.5), i, rand() * 6.28, 1));
  }
  return out;
}

/** A geodesic-looking dome: glass sphere half buried, meridian ribs, a base ring and a warm glow inside. */
function dome(id: string, x: number, z: number, r: number): Solid[] {
  const out: Solid[] = [
    {
      id: `${id}-glass`,
      role: 'decor',
      shape: 'sphere',
      material: 'domeGlass',
      position: [x, 0, z],
      radius: r,
    },
    cylinderAt(`${id}-base`, 'decor', 'hullLight', x, z, r + 0.6, 2.2, 0),
    cylinderAt(`${id}-baseglow`, 'decor', 'glowAmber', x, z, r + 0.62, 0.12, 1.6),
    cylinderAt(`${id}-core`, 'decor', 'glowAmber', x, z, r * 0.6, r * 0.25, 0),
  ];
  const meridians = 10;
  const segs = 4;
  for (let m = 0; m < meridians; m++) {
    const phi = (m / meridians) * Math.PI * 2;
    for (let s = 0; s < segs; s++) {
      const t0 = (s / segs) * (Math.PI / 2);
      const t1 = ((s + 1) / segs) * (Math.PI / 2);
      const p = (t: number): Vec3 => [x + Math.cos(phi) * Math.cos(t) * r, Math.sin(t) * r, z - Math.sin(phi) * Math.cos(t) * r];
      out.push(rod(`${id}-rib${m}-${s}`, 'hullLight', p(t0), p(t1), 0.18));
    }
  }
  return out;
}

function antenna(id: string, x: number, z: number, h: number, yaw: number): Solid[] {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return [
    cylinderAt(`${id}-mast`, 'decor', 'hullLight', x, z, 0.25, h),
    cylinderAt(`${id}-foot`, 'decor', 'hullDark', x, z, 1.2, 0.6),
    boxAt(`${id}-box`, 'decor', 'hullDark', x, z, [1.2, 2, 1.2], h * 0.55),
    boxAt(`${id}-boxlight`, 'decor', 'glowCyan', x + fx * 0.61, z + fz * 0.61, [0.5, 0.12, 0.5], h * 0.55 + 1.4),
    {
      id: `${id}-dish`,
      role: 'decor',
      shape: 'cone',
      material: 'hullLight',
      position: [x + fx * 1.2, h * 0.78, z + fz * 1.2],
      radius: 1.6,
      height: 0.7,
      rotation: [Math.PI / 2 - 0.4, yaw, 0],
      castShadow: true, // shares the shuttle nose's draw group
    },
    cylinderAt(`${id}-whip`, 'decor', 'hullDark', x, z, 0.06, 4, h),
    {
      id: `${id}-tip`,
      role: 'decor',
      shape: 'sphere',
      material: 'glowRed',
      position: [x, h + 4.1, z],
      radius: 0.18,
    },
  ];
}

function solarArray(id: string, x: number, z: number, rows: number, cols: number): Solid[] {
  const out: Solid[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = x + c * 4.4;
      const pz = z + r * 4;
      out.push(cylinderAt(`${id}-post${r}-${c}`, 'decor', 'hullDark', px, pz, 0.08, 1.2));
      out.push(boxAt(`${id}-panel${r}-${c}`, 'decor', 'solar', px, pz, [4, 0.08, 2.6], 1.2, { rotation: [0.45, 0, 0] }));
    }
  }
  return out;
}

function exterior(): Solid[] {
  const out: Solid[] = [
    // Regolith plain all around the base (under the deck slab inside).
    boxAt('moon-ground', 'decor', 'moonGround', 0, 0, [760, 1, 760], -1.02),
    // Footprint-trodden apron outside the dock's glazed walls, and dusty patches beyond.
    boxAt('moon-apron-w', 'decor', 'moonTrodden', -66, 0, [20, 0.02, 100], -0.01),
    cylinderAt('moon-patch1', 'decor', 'moonDark', -120, 30, 30, 0.02, -0.005),
    cylinderAt('moon-patch2', 'decor', 'moonDark', -70, -120, 26, 0.02, -0.005),
    cylinderAt('moon-patch3', 'decor', 'moonDark', 40, 130, 34, 0.02, -0.005),
    // An access tube from the dock to the dome.
    rod('tube', 'hullLight', [-55.2, 2.6, -30], [-86, 2.6, -30], 2.4),
    rod('tube-band1', 'glowAmber', [-62, 2.6, -30], [-62.3, 2.6, -30], 2.5),
    rod('tube-band2', 'glowAmber', [-76, 2.6, -30], [-76.3, 2.6, -30], 2.5),
    ...dome('dome', -102, -30, 16),
    ...antenna('ant1', -72, 12, 16, -1.2),
    ...antenna('ant2', -96, 40, 22, -0.6),
    ...antenna('ant3', -36, -78, 14, 2.6),
    ...antenna('ant4', -20, 82, 18, 0.4),
    ...solarArray('sol1', -82, 16, 3, 4),
    ...solarArray('sol2', -60, -90, 2, 5),
    ...solarArray('sol3', -64, 70, 2, 4),
    ...crater('cr1', -140, 10, 22, 11),
    ...crater('cr2', -80, -150, 18, 12),
    ...crater('cr3', -40, 130, 14, 13),
    ...crater('cr4', -170, -90, 30, 14),
    ...crater('cr5', 30, -140, 16, 15),
    ...crater('cr6', -150, 110, 20, 16),
  ];
  // Far ridges (wide cones), all inside the sky body's distance.
  const ridges: [number, number, number, number][] = [
    [-320, 20, 110, 48],
    [-300, -130, 90, 38],
    [-260, -250, 100, 44],
    [-120, -330, 120, 40],
    [60, -320, 100, 46],
    [-300, 170, 90, 36],
    [-120, 320, 110, 42],
    [80, 320, 100, 38],
    [300, 60, 120, 50],
  ];
  ridges.forEach(([x, z, r, h], i) => out.push(coneAt(`ridge${i}`, 'decor', 'moonDark', x, z, r, h, -2)));
  // Boulders: Poly Haven moon rocks scaled up 10-40x, clustered outside the windows.
  const rand = seededRandom(77);
  const clusters: [number, number, number, number][] = [
    [-80, 0, 16, 12],
    [-70, -60, 12, 10],
    [-85, 60, 14, 12],
    [-40, -75, 16, 10],
    [-30, 75, 16, 10],
    [-110, -70, 20, 10],
    [5, -80, 20, 8],
    [10, 85, 20, 8],
  ];
  // Big outcrops 15-40 m from the dock glass (west, and off both glazed ends).
  const outcrops: [number, number, number][] = [
    [-74, -14, 30],
    [-84, 22, 38],
    [-72, 44, 22],
    [-90, -48, 34],
    [-70, -40, 18],
    [-44, -76, 26],
    [-36, 80, 30],
    [-60, 88, 36],
    [-62, -84, 28],
  ];
  outcrops.forEach(([x, z, sc], i) => out.push(rock(`outcrop${i}`, x, z, sc, i, i * 1.7)));
  let k = 0;
  for (const [cx, cz, spread, n] of clusters) {
    for (let i = 0; i < n; i++, k++) {
      const x = cx + (rand() - 0.5) * 2 * spread;
      const z = cz + (rand() - 0.5) * 2 * spread;
      if (Math.abs(x) < HALF + 2 && Math.abs(z) < HALF + 2) continue;
      // Boulders near the glass stay small enough not to fill a window; far ones grow into outcrops.
      const gap = Math.max(Math.abs(x), Math.abs(z)) - HALF;
      out.push(rock(`boulder${k}`, x, z, Math.min(8 + rand() * 20, 6 + gap * 0.5), k, rand() * 6.28));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Middle: the reactor core
// ---------------------------------------------------------------------------------------------

/** Top of the reactor cap; the hologram floats above it under the oculus. */
const REACTOR_TOP = 7.2;

function reactor(): Solid[] {
  const out: Solid[] = [
    cylinderAt('base', 'structure', 'hullDark', 0, 0, 4, 1.0),
    cylinderAt('base-trim', 'decor', 'glowAmber', 0, 0, 4.04, 0.06, 0.82),
    cylinderAt('core', 'structure', 'reactor', 0, 0, 2.2, REACTOR_TOP - 2.2, 1.0),
    cylinderAt('cap', 'structure', 'metal', 0, 0, 3.2, 1.2, REACTOR_TOP - 1.2),
    cylinderAt('emitter', 'decor', 'glowCyan', 0, 0, 1.1, 0.12, REACTOR_TOP),
    cylinderAt('emitter-ring', 'decor', 'hullDark', 0, 0, 1.6, 0.25, REACTOR_TOP),
    // Floor ring around the base.
    cylinderAt('floor-ring', 'decor', 'glowCyan', 0, 0, 6.3, 0.02, 0.03),
  ];
  for (let i = 0; i < 3; i++) out.push(cylinderAt(`ring${i}`, 'decor', i === 1 ? 'glowAmber' : 'glowCyan', 0, 0, 2.6, 0.22, 2.0 + i * 1.3));
  // Warm floor grilles in a square around the platform (the hologram-room concept's lit grates).
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    for (let j = -2; j <= 2; j++) {
      const ox = Math.sin(a) * 5.0 + Math.cos(a) * j * 0.45;
      const oz = Math.cos(a) * 5.0 - Math.sin(a) * j * 0.45;
      out.push(boxAt(`grate${i}${j + 2}`, 'decor', 'glowAmber', ox, oz, [0.14, 0.02, 1.8], 0.05, { rotation: [0, a + Math.PI / 2, 0] }));
    }
  }
  // Four support pylons.
  for (const [px, pz] of [
    [3.4, 3.4],
    [-3.4, 3.4],
    [3.4, -3.4],
    [-3.4, -3.4],
  ]) {
    out.push(boxAt(`pylon${px}${pz}`, 'structure', 'hullLight', px, pz, [0.7, REACTOR_TOP - 1, 0.7]));
    out.push(boxAt(`pylon-glow${px}${pz}`, 'decor', 'glowCyan', px, pz, [0.74, 0.05, 0.74], REACTOR_TOP - 1.6));
  }
  // Ring of low barriers with gaps, and consoles on the diagonals.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    out.push(boxAt(`barrier${i}`, 'cover', 'metal', Math.sin(a) * 9, Math.cos(a) * 9, [4.5, 1.1, 0.6], 0, { rotation: [0, a, 0] }));
    out.push(
      boxAt(`barrier-trim${i}`, 'decor', 'glowAmber', Math.sin(a) * 9, Math.cos(a) * 9, [4.54, 0.05, 0.64], 1.0, { rotation: [0, a, 0] }),
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    out.push(...consoleAt(`console${i}`, Math.sin(a) * 7.5, Math.cos(a) * 7.5, a));
  }
  // Power cables snaking from the consoles to the reactor base.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    out.push(
      rod(
        `fcable${i}`,
        'cable',
        [Math.sin(a) * 6.9, 0.05, Math.cos(a) * 6.9],
        [Math.sin(a + 0.15) * 4.1, 0.05, Math.cos(a + 0.15) * 4.1],
        0.05,
      ),
    );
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
    boxAt('shield-1', 'structure', 'panel', -8, 36, [7, 2.6, 0.6]),
    boxAt('shield-2', 'structure', 'panel', 10, 37, [7, 2.6, 0.6]),
    boxAt('shield-1-glow', 'decor', 'glowAmber', -8, 36, [7.04, 0.06, 0.64], 2.3),
    boxAt('shield-2-glow', 'decor', 'glowAmber', 10, 37, [7.04, 0.06, 0.64], 2.3),
    boxAt('shield-1-foot', 'decor', 'glowCyan', -8, 36, [7.04, 0.04, 0.64], 0.12),
    boxAt('shield-2-foot', 'decor', 'glowCyan', 10, 37, [7.04, 0.04, 0.64], 0.12),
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
    boxAt('balcony-cover', 'cover', 'panel', x + w / 2 + 3.7, 0, [0.4, 1.1, 4], CATWALK_Y),
    ramp('ramp-n', 'tread', x, -26, w, 8, CATWALK_Y, '+z'),
    ramp('ramp-s', 'tread', x, 26, w, 8, CATWALK_Y, '-z'),
    // Under-deck glow strips.
    boxAt('glow', 'decor', 'glowBlue', x, 0, [0.2, 0.06, len - 1], CATWALK_Y - t - 0.07),
    boxAt('glow-edge-w', 'decor', 'glowCyan', x - w / 2, 0, [0.05, 0.05, len], CATWALK_Y - t),
    boxAt('glow-edge-e', 'decor', 'glowCyan', x + w / 2, 0, [0.05, 0.05, len], CATWALK_Y - t),
  ];
  // Pillars.
  for (let z = -16; z <= 16; z += 8) {
    for (const px of [x - 1.1, x + 1.1]) out.push(cylinderAt(`pillar${px}_${z}`, 'structure', 'hullDark', px, z, 0.22, CATWALK_Y - t));
  }
  out.push(cylinderAt('pillar-bal', 'structure', 'hullDark', x + w / 2 + 3.4, 0, 0.3, CATWALK_Y - t));
  // Railings (solid, chest height) with a gap where the balcony joins.
  const rail = (id: string, rx: number, z0: number, z1: number) =>
    boxAt(id, 'cover', 'metal', rx, (z0 + z1) / 2, [0.08, 1.0, z1 - z0], CATWALK_Y);
  out.push(rail('rail-w', x - w / 2 + 0.04, -18, 18));
  out.push(rail('rail-e1', x + w / 2 - 0.04, -18, -3.5));
  out.push(rail('rail-e2', x + w / 2 - 0.04, 3.5, 18));
  out.push(boxAt('rail-bal-n', 'cover', 'metal', x + w / 2 + 2, -3.46, [4, 1.0, 0.08], CATWALK_Y));
  out.push(boxAt('rail-bal-s', 'cover', 'metal', x + w / 2 + 2, 3.46, [4, 1.0, 0.08], CATWALK_Y));
  out.push(boxAt('rail-glow-w', 'decor', 'glowCyan', x - w / 2 + 0.04, 0, [0.12, 0.05, 36], CATWALK_Y + 1.0));
  out.push(boxAt('rail-glow-e1', 'decor', 'glowCyan', x + w / 2 - 0.04, -10.75, [0.12, 0.05, 14.5], CATWALK_Y + 1.0));
  out.push(boxAt('rail-glow-e2', 'decor', 'glowCyan', x + w / 2 - 0.04, 10.75, [0.12, 0.05, 14.5], CATWALK_Y + 1.0));
  // Hazard edges where the ramps meet the floor.
  out.push(...hazard('haz-n', 'x', -26.4, x - w / 2, x + w / 2, 0.5));
  out.push(...hazard('haz-s', 'x', 26.4, x - w / 2, x + w / 2, 0.5));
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
    boxAt('body', 'structure', 'hullLight', sx, 1, [4.6, 3, 12], 0.7),
    {
      id: 'nose',
      role: 'structure',
      shape: 'cone',
      material: 'hullLight',
      position: [sx, 2.2, -8.5],
      radius: 2.2,
      height: 5,
      rotation: [-Math.PI / 2, 0, 0],
    },
    boxAt('cable', 'decor', 'cable', sx, -5.6, [3.2, 0.7, 0.6], 3.0),
    boxAt('stripe-w', 'decor', 'glowAmber', sx - 2.32, 1, [0.04, 0.12, 11], 2.6),
    boxAt('stripe-e', 'decor', 'glowAmber', sx + 2.32, 1, [0.04, 0.12, 11], 2.6),
    boxAt('nav-w', 'decor', 'glowAmber', sx - 7.25, 3, [0.1, 0.12, 0.6], 1.74),
    boxAt('nav-e', 'decor', 'glowCyan', sx + 7.25, 3, [0.1, 0.12, 0.6], 1.74),
    // Wings.
    boxAt('wing-w', 'structure', 'hullDark', sx - 4.8, 3, [5, 0.4, 5], 1.6),
    boxAt('wing-e', 'structure', 'hullDark', sx + 4.8, 3, [5, 0.4, 5], 1.6),
    // Tail fin.
    boxAt('fin', 'structure', 'hullDark', sx, 5, [0.4, 2.2, 3], 3.7),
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
      material: 'hullDark',
      position: [ex, 2.2, 7.6],
      radius: 0.8,
      height: 1.6,
      rotation: [Math.PI / 2, 0, 0],
    });
    out.push({
      id: `thrust${ex}`,
      role: 'decor',
      shape: 'cylinder',
      material: 'cable',
      position: [ex, 2.2, 8.43],
      radius: 0.6,
      height: 0.04,
      rotation: [Math.PI / 2, 0, 0],
    });
  }
  // Landing pad: hazard-striped ends, glowing sides.
  out.push(...hazard('pad-n', 'x', -12.5, sx - 6, sx + 6, 0.5));
  out.push(...hazard('pad-s', 'x', 12.5, sx - 6, sx + 6, 0.5));
  out.push(boxAt('pad-w', 'decor', 'glowAmber', sx - 6, 0, [0.14, 0.02, 25], 0.03));
  out.push(boxAt('pad-e', 'decor', 'glowAmber', sx + 6, 0, [0.14, 0.02, 25], 0.03));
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
    boxAt('gantry-beam', 'structure', 'hullLight', -40, 14, [19, 0.8, 1], 9),
    boxAt('gantry-glow', 'decor', 'glowCyan', -40, 14, [17, 0.06, 1.04], 8.9),
    boxAt('gantry-amber', 'decor', 'glowAmber', -40, 14, [17, 0.06, 1.04], 9.82),
    boxAt('barrier-dock', 'cover', 'metal', -38, 34, [5, 1.1, 0.6]),
    boxAt('barrier-dock-trim', 'decor', 'glowAmber', -38, 34, [5.04, 0.05, 0.64], 1.0),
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
  out.push(...consoleAt('desk', 39, 18, Math.PI));
  out.push(modelAt('shelves', 'steel_frame_shelves_01', MOD_X1 - WALL_T - 0.27, 16.4, -Math.PI / 2, { scale: 0.1 }));
  out.push(modelAt('cam', 'security_camera_01', MOD_X0 + WALL_T + 0.1, 14.6, Math.PI * 0.75, { role: 'decor', y: ROOM_H - 0.5 }));
  return out;
}

function commandRoomProps(): Solid[] {
  // Built in south-half coordinates, mirrored into the north module.
  return [
    ...consoleAt('cmd-1', 31, 20, Math.PI / 2),
    ...consoleAt('cmd-2', 31, 26, Math.PI / 2),
    boxAt('table', 'prop', 'metal', 37, 23, [3, 0.9, 2]),
    boxAt('table-trim', 'decor', 'glowCyan', 37, 23, [3.04, 0.05, 2.04], 0.82),
    boxAt('locker-1', 'prop', 'hullDark', 42.8, 28, [1, 2.2, 1.6]),
    boxAt('locker-2', 'prop', 'hullDark', 42.8, 30, [1, 2.2, 1.6]),
    modelAt('shelves', 'steel_frame_shelves_01', MOD_X1 - WALL_T - 0.27, 16.4, -Math.PI / 2, { scale: 0.1 }),
  ];
}

function corridor(): Solid[] {
  const x0 = COR_X - 2;
  const x1 = COR_X + 2;
  return prefixIds('corridor', [
    ...wallRun('wall-w', 'z', x0 + WALL_T / 2, -14, 14, [
      { at: 0, width: 2.4, kind: 'door' },
      { at: -8, width: 2.5, kind: 'window' },
      { at: 8, width: 2.5, kind: 'window' },
    ]),
    ...wallRun('wall-e', 'z', x1 - WALL_T / 2, -14, 14, [{ at: 0, width: 2.4, kind: 'door' }]),
    boxAt('ceiling', 'structure', 'ceiling', COR_X, 0, [x1 - x0, 0.3, 28], ROOM_H),
    boxAt('floor', 'decor', 'deckB', COR_X, 0, [x1 - x0 - 2 * WALL_T - 0.04, 0.02, 27.9], 0.04),
    boxAt('strip', 'decor', 'glowCyan', COR_X, 0, [0.2, 0.05, 26], ROOM_H - 0.06),
    boxAt('floorline-w', 'decor', 'glowBlue', x0 + WALL_T + 0.05, 0, [0.06, 0.04, 27], 0.05),
    boxAt('floorline-e', 'decor', 'glowBlue', x1 - WALL_T - 0.05, 0, [0.06, 0.04, 27], 0.05),
    // Half-height crates break the long corridor sightline.
    boxAt('crate-n', 'prop', 'crate', COR_X - 0.9, -6, [1.2, 1.2, 1.2]),
    boxAt('crate-s', 'prop', 'crate', COR_X + 0.9, 6, [1.2, 1.2, 1.2]),
  ]);
}

/** Service alley cover between the modules and the east hull (south half; mirrored). */
function alleyHalf(): Solid[] {
  return [
    ...container('cont-alley', 49, 10, 'contOrange', true),
    boxAt('metal', 'structure', 'metal', 50, 24, [3, 3, 3]),
    cylinderAt('tank-pipe', 'structure', 'metal', 47.8, 24, 0.4, 3),
    boxAt('crate-alley', 'prop', 'crate', 47, 36, [1.4, 1.4, 1.4]),
    ...container('cont-exit', 36, 39, 'contTeal'),
  ];
}

/**
 * Station equipment set against the hull and module walls (south half; mirrored): electrical boxes,
 * pipe runs, gas cylinders, shelving, tools, plastic crates, power boxes and cameras. It sits out of
 * the lanes, so it dresses the map without changing how it plays. Pipe runs are wall decor.
 */
function equipmentHalf(): Solid[] {
  const wallZ = HULL_IN; // inner face of the south hull
  const wallX = HULL_IN; // inner face of the east hull
  const out: Solid[] = [];
  // Electrical boxes between the hull ribs, facing into the deck.
  for (const x of [-25, 5, 28]) out.push(modelAt(`ebox${x}`, 'utility_box_02', x, wallZ - 0.23, Math.PI));
  out.push(modelAt('ebox-alley', 'utility_box_02', wallX - 0.23, 16, -Math.PI / 2));
  // Pipe runs up the hull walls.
  // The model's origin is its centre, so lift it by half its height to stand it on the deck.
  const pipe = (id: string, x: number, z: number, yaw: number) =>
    modelAt(id, 'modular_industrial_pipes_01', x, z, yaw, {
      role: 'decor',
      y: 1.6,
      scale: 1.6,
    });
  for (const x of [-5, 35, 45]) out.push(pipe(`pipes${x}`, x, wallZ - 0.21, Math.PI));
  out.push(pipe('pipes-alley', wallX - 0.21, 35, -Math.PI / 2));
  // Gas cylinders racked beside the alley tank and the dock containers.
  for (const [i, x] of [49.2, 49.85, 50.5].entries()) {
    out.push(
      modelAt(`gas-alley${i}`, 'propane_tank', x, 22.1, i * 1.3, {
        scale: 1.6,
      }),
    );
  }
  for (const [i, z] of [24.2, 24.85, 25.5].entries()) {
    out.push(
      modelAt(`gas-dock${i}`, 'propane_tank', -50.2, z, i * 0.9, {
        scale: 1.6,
      }),
    );
  }
  // Docking bay workshop corner against the hull, and a power cell by the gantry leg. (The Poly Haven
  // portable_generator is not used: its glass is KHR_materials_transmission, which makes three.js
  // redraw every opaque mesh into a transmission buffer each frame, about +110 draw calls and +800k triangles.)
  out.push(modelAt('shelves-dock', 'steel_frame_shelves_01', -46, wallZ - 0.27, Math.PI, { scale: 0.1 }));
  out.push(modelAt('toolchest-dock', 'metal_tool_chest', -44.2, wallZ - 0.25, Math.PI));
  out.push(modelAt('drum-dock1', 'Barrel_01', -48.6, wallZ - 0.4, 0.4, { scale: 1.2 }));
  out.push(modelAt('drum-dock2', 'barrel_03', -49.4, wallZ - 1.0, 1.1, { scale: 1.1 }));
  out.push(
    boxAt('generator-dock', 'prop', 'hullDark', -47, 11.6, [1.26, 1, 1.26]),
    boxAt('generator-dock-band', 'decor', 'glowAmber', -47, 11.6, [1.28, 0.05, 1.28], 0.72),
  );
  // Plastic supply crates stacked in corners, out of the lanes.
  const crate = (id: string, x: number, z: number, yaw: number, y = 0) =>
    modelAt(id, 'industrial_pastic_container', x, z, yaw, { role: 'decor', scale: 2, y });
  out.push(crate('pc1', -52.6, 40, 0.05), crate('pc2', -52.6, 41.4, -0.04), crate('pc3', -52.6, 40.7, 0.1, 0.84));
  out.push(crate('pc4', -22.5, 52.4, Math.PI / 2), crate('pc5', -21.1, 52.4, Math.PI / 2 + 0.1));
  out.push(crate('pc6', 22.5, 52.4, Math.PI / 2), crate('pc7', 22.5, 52.4, Math.PI / 2 - 0.08, 0.84));
  out.push(crate('pc8', 52.9, 44, 0), crate('pc9', 52.9, 45.4, 0.1));
  // Power boxes and cameras on the hull walls.
  for (const x of [-35, -15, 15, 45])
    out.push(
      modelAt(`pbox${x}`, 'power_box_01', x, wallZ - 0.36, Math.PI, {
        role: 'decor',
        y: 1.5,
      }),
    );
  out.push(
    modelAt('pbox-alley', 'power_box_01', wallX - 0.36, 30, -Math.PI / 2, {
      role: 'decor',
      y: 1.5,
    }),
  );
  for (const x of [-30.9, 0, 25])
    out.push(
      modelAt(`cam${x}`, 'security_camera_01', x, wallZ - 1.4, Math.PI + 0.5, {
        role: 'decor',
        y: 5.2,
      }),
    );
  // Floor cables along the hull foot, between the ribs.
  for (const x0 of [-29, -9, 11]) out.push(rod(`hcable${x0}`, 'cable', [x0, 0.05, wallZ - 0.3], [x0 + 18, 0.05, wallZ - 0.3], 0.05));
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
      out.push(
        modelAt(`canister${i}`, 'Barrel_01', x + jx, z + jz, yaw, {
          dynamic: true,
          scale: 1.2,
        }),
      );
      out.push(
        modelAt(`canister${i}b`, 'barrel_03', x + jx + 0.8, z + jz, -yaw, {
          dynamic: true,
          scale: 1.1,
        }),
      );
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
    cylinderAt(`pad-n${x}`, 'decor', 'glowAmber', x, -48, 0.9, 0.02, 0.03),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Effects: screens, holograms and light shafts
// ---------------------------------------------------------------------------------------------

/** An animated screen over every console's screen box, facing away from its desk. */
function consoleScreens(solids: Solid[]): EffectDef[] {
  const byId = new Map(solids.map((s) => [s.id, s]));
  const variants: ScreenEffect['variant'][] = ['console', 'graph', 'map', 'console'];
  return solids
    .filter((s) => s.id.endsWith('-screen'))
    .map((s, i) => {
      const desk = byId.get(s.id.slice(0, -'-screen'.length))!;
      const nx = s.position[0] - desk.position[0];
      const nz = s.position[2] - desk.position[2];
      const l = Math.hypot(nx, nz);
      const yaw = Math.atan2(nx, nz);
      return {
        kind: 'screen',
        position: [s.position[0] + (nx / l) * 0.04, s.position[1], s.position[2] + (nz / l) * 0.04] as Vec3,
        rotation: [0, yaw, 0] as Vec3,
        size: [1.4, 0.62],
        variant: variants[i % variants.length],
        color: s.id.includes('cmd') ? '#ffb347' : undefined,
        intensity: 1.3,
      };
    });
}

/** Wall screens in the south half; mirrored north by mirrorScreen. */
function wallScreensHalf(): ScreenEffect[] {
  const z = HULL_IN - 0.03; // on the south hull's inner face, facing north
  const s = (x: number, y: number, w: number, h: number, variant: ScreenEffect['variant'], color?: string): ScreenEffect => ({
    kind: 'screen',
    position: [x, y, z],
    rotation: [0, Math.PI, 0],
    size: [w, h],
    variant,
    color,
    intensity: 1.3,
  });
  return [
    s(-26, 2.6, 2.4, 1.3, 'graph'),
    s(-19.5, 6.6, 3.6, 1.6, 'map'),
    s(-4, 6.3, 2.6, 1.3, 'console'),
    s(14, 6.3, 3.4, 1.6, 'graph'),
    s(20, 2.4, 1.6, 0.9, 'warning'),
    s(32, 2.6, 2.4, 1.2, 'console'),
    s(-52, 11.6, 2.6, 1.2, 'warning'),
    // Module door signs (outside, over the west door and the south door).
    {
      kind: 'screen',
      position: [MOD_X0 - 0.03, 3.1, 23],
      rotation: [0, -Math.PI / 2, 0],
      size: [2.2, 0.8],
      variant: 'warning',
      intensity: 1.2,
    },
    {
      kind: 'screen',
      position: [30, 3.1, 32.03],
      rotation: [0, 0, 0],
      size: [2.2, 0.8],
      variant: 'console',
      intensity: 1.2,
    },
    // East hull, alley.
    {
      kind: 'screen',
      position: [HULL_IN - 0.03, 2.6, 27],
      rotation: [0, -Math.PI / 2, 0],
      size: [2.2, 1.2],
      variant: 'graph',
      intensity: 1.3,
    },
    // Server room wall display, inside.
    {
      kind: 'screen',
      position: [MOD_X0 + WALL_T + 0.03, 2.2, 25.2],
      rotation: [0, Math.PI / 2, 0],
      size: [1.0, 0.7],
      variant: 'console',
      intensity: 1.2,
    },
  ];
}

const mirrorScreen = (e: ScreenEffect): ScreenEffect => ({
  ...e,
  position: [e.position[0], e.position[1], -e.position[2]],
  rotation: [0, Math.PI - (e.rotation?.[1] ?? 0), 0],
});

function effects(solids: Solid[]): EffectDef[] {
  const walls = wallScreensHalf();
  const out: EffectDef[] = [
    ...consoleScreens(solids),
    ...walls,
    ...walls.map(mirrorScreen),
    // Big status boards hanging from the dock girder, facing the catwalk and the dock.
    {
      kind: 'screen',
      position: [DOCK_X1 + 0.25, 7.6, 0],
      rotation: [0, Math.PI / 2, 0],
      size: [4.4, 2],
      variant: 'map',
      intensity: 1.3,
    },
    {
      kind: 'screen',
      position: [DOCK_X1 - 0.25, 7.6, -24],
      rotation: [0, -Math.PI / 2, 0],
      size: [3.2, 1.6],
      variant: 'graph',
      intensity: 1.3,
    },
    {
      kind: 'screen',
      position: [DOCK_X1 - 0.25, 7.6, 24],
      rotation: [0, -Math.PI / 2, 0],
      size: [3.2, 1.6],
      variant: 'console',
      intensity: 1.3,
    },
    // Hall side of the east clerestory, above the modules.
    {
      kind: 'screen',
      position: [HALL_X1 - 0.25, 9.2, 0],
      rotation: [0, -Math.PI / 2, 0],
      size: [5, 2.2],
      variant: 'map',
      intensity: 1.3,
    },
    // Reactor hologram: the station's landmark, floating in the oculus light.
    {
      kind: 'hologram',
      position: [0, REACTOR_TOP + 2.4, 0],
      radius: 1.7,
      rings: 3,
      coneHeight: 2.3,
    },
    // Command table hologram (north module).
    {
      kind: 'hologram',
      position: [37, 1.75, -23],
      radius: 0.55,
      rings: 2,
      coneHeight: 0.8,
    },
    // Light from the oculus onto the reactor.
    {
      kind: 'lightShaft',
      from: [0, ZONES[2].h + 3.9, 0],
      to: [0, REACTOR_TOP + 0.2, 0],
      radius: [2.4, 2],
      color: '#ffe6bf',
      intensity: 0.1,
    },
  ];
  // Soft cones under two west-bay fittings, clear of the catwalk ramps' containers and the spawns' faces.
  const shaft = (x: number, y: number, z: number, r: number, color: string): EffectDef => ({
    kind: 'lightShaft',
    from: [x, y - 0.2, z],
    to: [x, 0.3, z],
    radius: [0.45, r],
    color,
    intensity: 0.08,
    sides: 4,
  });
  for (const z of [-36, 36]) out.push(shaft(-13, ZONES[1].h - 1.2, z, 1.6, '#cfe8ff'));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------------

const solids: Solid[] = [
  ...deck(),
  ...hull(),
  ...ceilings(),
  ...ducts(),
  ...exterior(),
  ...reactor(),
  ...both('mid', midLaneHalf()),
  ...catwalk(),
  ...both('cwa', catwalkApproachHalf()),
  ...shuttle(),
  ...both('dock', dockHalf()),
  ...prefixIds('servers', [...moduleShell(), ...serverRoomProps()]),
  ...mirrorZ('command', [...moduleShell(), ...commandRoomProps()]),
  ...corridor(),
  ...both('alley', alleyHalf()),
  ...both('equip', equipmentHalf()),
  ...dynamicProps(),
  ...spawnPads(),
];

/** Map materials; only the lunar ones take the theme's regolith dust cover. */
const MATERIALS: Record<string, MaterialDef> = {
  boundary: { color: '#000000' },
  // Floors: grey anti-skid tiles everywhere, in three tints so the hangar, the main deck and the hall and rooms read apart.
  deckA: { color: '#8e9bb0', metalness: 0.3, texture: { set: 'anti_skid_tiles', tile: 2.4 } },
  deckDock: { color: '#717a86', metalness: 0.3, texture: { set: 'anti_skid_tiles', tile: 1.8 } },
  deckB: { color: '#7d8aa0', metalness: 0.3, texture: { set: 'anti_skid_tiles', tile: 1.6 } },
  // Diamond tread plate on the catwalk and its ramps.
  tread: { color: '#c4cbd6', metalness: 0.8, texture: { set: 'metal_plate', tile: 0.6 } },
  // Panelled walls; dark steel frames, ribs and girders; ceiling plate.
  hull: { color: '#9aa6b8', metalness: 0.5, texture: { set: 'blue_metal_plate', tile: 3 } },
  panel: { color: '#c8d0dc', metalness: 0.45, texture: { set: 'blue_metal_plate', tile: 2.4 } },
  hullLight: { color: '#e2e8f0', metalness: 0.4, texture: { set: 'blue_metal_plate', tile: 2.5 } },
  hullDark: { color: '#5d6676', metalness: 0.6, texture: { set: 'blue_metal_plate', tile: 2 } },
  ceiling: { color: '#6c7686', metalness: 0.5, texture: { set: 'blue_metal_plate', tile: 3 } },
  metal: { color: '#b4bcc8', metalness: 0.4, texture: { set: 'blue_metal_plate', tile: 1.5 } },
  cable: { color: '#14161a', roughness: 0.6 },
  hazardYellow: { color: '#e8b21c', roughness: 0.7, emissive: '#3a2600', emissiveIntensity: 0.4 },
  glass: { color: '#8fc4ef', roughness: 0.3, metalness: 0, opacity: 0.1 },
  wellLight: { color: '#fff1d6', emissive: '#ffd9a0', emissiveIntensity: 1 },
  lamp: { color: '#eaf6ff', emissive: '#d8efff', emissiveIntensity: 2.2 },
  glowCyan: { color: '#5ef2ff', emissive: '#2ee6ff', emissiveIntensity: 1.8 },
  glowBlue: { color: '#4f8dff', emissive: '#2f6dff', emissiveIntensity: 1.8 },
  glowAmber: { color: '#ffc061', emissive: '#ff9a1f', emissiveIntensity: 1.6 },
  glowRed: { color: '#ff5a4a', emissive: '#ff2a1a', emissiveIntensity: 2.4 },
  reactor: { color: '#7ff6ff', emissive: '#1fb8e0', emissiveIntensity: 0.8, roughness: 0.3 },
  contOrange: { color: '#ffb48a', metalness: 0.5, texture: { set: 'box_profile_metal_sheet', tile: 2.4 } },
  contTeal: { color: '#c4d4e6', metalness: 0.5, texture: { set: 'blue_metal_plate', tile: 2.4 } },
  crate: { color: '#e8c8a0', metalness: 0.4, texture: { set: 'box_profile_metal_sheet', tile: 1.4 } },
  hoverCrate: { color: '#d8dde4', emissive: '#2ee6ff', emissiveIntensity: 0.25, roughness: 0.35, metalness: 0.6 },
  // Lunar exterior.
  moonGround: { color: '#9a9a9a', texture: { set: 'moon_dusted_02', tile: 6 } },
  moonTrodden: { color: '#c4c4c4', texture: { set: 'moon_footprints_01', tile: 3 } },
  moonDark: { color: '#9a9a9c', texture: { set: 'moon_01', tile: 16 } },
  domeGlass: { color: '#9fd0ff', roughness: 0.3, metalness: 0, opacity: 0.12 },
  solar: { color: '#1b2b55', emissive: '#0a1a40', emissiveIntensity: 0.3, roughness: 0.2, metalness: 0.7 },
};

const indoorsUncovered = (m: Record<string, MaterialDef>) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, k.startsWith('moon') ? v : { ...v, cover: false as const }]));


/**
 * Step 2.6 pickup spots: mirrored pairs (one on each team's half) across the lanes, between the bases and the middle;
 * the gear named here sits on its spot at the start, then everything comes back at random free spots.
 */
const pickups: PickupSpot[] = [
  { position: [-49.5, 0, 9.5], gear: 'waterBalloons' },
  { position: [-49.5, 0, -9.5], gear: 'waterBalloons' },
  { position: [-16.5, 0, 9.5], gear: 'bloopPump' },
  { position: [-16.5, 0, -9.5], gear: 'hoseSprayer' },
  { position: [19.5, 0, 9.5], gear: 'rapidSplatter' },
  { position: [19.5, 0, -9.5], gear: 'longDrip' },
  { position: [50.5, 0, 32.5], gear: 'splatMine' },
  { position: [50.5, 0, -32.5], gear: 'popShield' },
  { position: [1.5, 0, 32.5] },
  { position: [1.5, 0, -32.5] },
  { position: [-33.5, 0, 32.5] },
  { position: [-33.5, 0, -32.5] },
];

export const stationMap: GameMap = {
  id: 'station',
  name: 'Lunar Station',
  description: 'Moon base: glazed docking hangar, reactor hall and catwalks under the Earth.',
  size: SIZE,
  levels: [{ from: -10, floor: 0 }, { from: 2.5, floor: 3.2, label: 'Catwalk' }],
  materials: indoorsUncovered(MATERIALS),
  theme: {
    sky: '#000002',
    fog: { color: '#05070d', near: 250, far: 900 },
    hemisphere: { sky: '#7f93b8', ground: '#2a2f3a', intensity: 0.5 },
    // Low lunar sun from the west: it rakes the regolith and only reaches the hangar floor along the west glass.
    sun: { position: [-70, 26, 6], color: '#fff6ea', intensity: 1.2 },
    // Point lights: the reactor, the two modules, the alley, and the spawn rows (two per side) so players are readable.
    pointLights: [
      { position: [0, 6, 0], color: '#ffb873', intensity: 160, distance: 30 },
      { position: [35, 3, -23], color: '#ffb040', intensity: 40, distance: 16 },
      { position: [35, 3, 23], color: '#2ee6ff', intensity: 40, distance: 16 },
      { position: [49, 5, 0], color: '#ffb040', intensity: 45, distance: 22 },
      { position: [-30, 7, 43], color: '#a8d4ff', intensity: 170, distance: 36 },
      { position: [28, 5, 43], color: '#a8d4ff', intensity: 150, distance: 34 },
      { position: [-30, 7, -43], color: '#ffd0a0', intensity: 170, distance: 36 },
      { position: [28, 5, -43], color: '#ffd0a0', intensity: 150, distance: 34 },
    ],
    stars: { count: 3000, radius: 450, color: '#ffffff' },
    // Earth over the hangar's north-west glass, lit from the side by the low sun.
    skyBody: {
      kind: 'earth',
      azimuth: 218,
      elevation: 16,
      angularSize: 24,
      spin: 70,
      light: { azimuth: 345, elevation: 15 },
    },
    environment: { hdri: 'night', intensity: 0.3 },
    // Grey regolith dust on the lunar ground and on the (brownish) Poly Haven moon rocks' upper faces.
    cover: {
      set: 'moon_dusted_02',
      amount: 0.35,
      tile: 3,
      sharpness: 4,
      models: ['moon_rock_02', 'moon_rock_03'],
    },
    post: {
      bloomIntensity: 1.0,
      bloomThreshold: 0.7,
      aoIntensity: 2.2,
      vignette: 0.6,
    },
  },
  solids,
  effects: effects(solids),
  // Interleaved so ?spawn=0..3 shows both teams: even = south team (faces north), odd = north team.
  spawnPoints: SPAWN_XS.flatMap((x, i) => [
    { id: `spawn-s${i}`, position: [x, 0, 48] as Vec3, yaw: 0, team: 'pink' as const },
    { id: `spawn-n${i}`, position: [x, 0, -48] as Vec3, yaw: Math.PI, team: 'teal' as const },
  ]),
  pickups,
};
