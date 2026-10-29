import { boundary, boxAt, coneAt, cylinderAt, groundSlab, prefixIds, ramp, seededRandom } from '../mapBuilders';
import { MODELS } from '../assetRegistry.generated';
import { modelInfo } from '../mapGeometry';
import type { GameMap, PointLightDef, Solid, SpawnPoint, Vec3 } from '../mapTypes';

/**
 * Mountain Pass: a timber village on the floor of a wooded valley. Team A spawns in the south
 * meadow, team B in the north; the south half is built once and mirrored across z = 0.
 *
 * A dry creek bed crosses the whole valley at z = 0 (1.2 m deep), so every lane meets at it:
 *  - West: a rocky ridge path (3 m up) under the west cliff, reached by ramps at both ends and from
 *    the village side. Staggered boulders on top break the long sightline along it.
 *  - Middle: the dirt road winds past the cabins and the well to a timber bridge over the creek.
 *    A hay wagon, log piles, the well and hay bales give cover every ~10 m.
 *  - Middle-east: the stone gatehouse straddles the creek. Its ground floor is a covered crossing
 *    with doors north and south; exterior stairs on both banks climb to a roofed lookout deck,
 *    the map's high ground.
 *  - East: dense conifer forest down to a rope footbridge, hemmed in by the east cliffs.
 * Four cabins (two per side) are enterable, with doorways and window gaps. The creek bed itself is a
 * low flanking route with boulders, entered by ramps. Snow-capped peaks rise beyond the walls.
 */
const SIZE = 110;
const HALF = SIZE / 2;

const BED = -1.2; // creek bed height; the full-map slab sits here, the banks are raised to 0
const CREEK = 4; // creek half-width: the channel runs from z = -4 to z = 4
const RIDGE_TOP = 3;
const WALL_H = 3; // cabin wall height
const WALL_T = 0.3;
const DECK = 4.55; // gatehouse lookout height (13 steps of 0.35 m)
const ROAD_Y = 0.012; // decor strips sit just above the ground to avoid z-fighting

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/**
 * Mirror solids across z = 0 for the north half. Reflection negates z and flips the sense of X and Y
 * rotations (M·R·M for M = diag(1, 1, -1)), which holds for any XYZ Euler combination.
 */
function mirrorZ(solids: Solid[]): Solid[] {
  return solids.map((s) => {
    const [x, y, z] = s.position;
    const r = s.rotation;
    const mirrored: Solid = {
      ...s,
      id: `n-${s.id}`,
      position: [x, y, -z] as Vec3,
      ...(r ? { rotation: [-r[0], -r[1], r[2]] as Vec3 } : {}),
    };
    if (s.shape === 'model') {
      // A model is turned, not reflected, so its off-centre bounding box would land in the wrong place:
      // move its origin so the box centre mirrors exactly.
      const m = modelInfo(s.model)!;
      const sc = s.scale ?? 1;
      const ox = ((m.min[0] + m.max[0]) / 2) * sc;
      const oz = ((m.min[2] + m.max[2]) / 2) * sc;
      const yaw = r?.[1] ?? 0;
      const [c, sn] = [Math.cos(yaw), Math.sin(yaw)];
      const centreX = x + ox * c + oz * sn;
      const centreZ = z - ox * sn + oz * c;
      // Turned by -yaw: offset (ox c - oz s, ox s + oz c).
      mirrored.position = [centreX - (ox * c - oz * sn), y, -centreZ - (ox * sn + oz * c)];
    }
    return mirrored;
  });
}

/** A gap in a wall: walk-through door or chest-high window. `at` is measured along the wall from its centre. */
interface Opening {
  at: number;
  width: number;
  bottom: number;
  top: number;
}
const door = (at: number, width = 1.6, top = 2.4): Opening => ({ at, width, bottom: 0, top });
const windowGap = (at: number): Opening => ({ at, width: 1.2, bottom: 1.0, top: 2.0 });

/** A straight wall along `axis`, centred at `centre` on that axis and at `fixed` on the other, built around its openings. */
function wall(
  id: string,
  material: string,
  axis: 'x' | 'z',
  fixed: number,
  centre: number,
  length: number,
  height: number,
  openings: Opening[],
  base = 0,
  thick = WALL_T,
): Solid[] {
  const out: Solid[] = [];
  const piece = (pid: string, a0: number, a1: number, y0: number, y1: number) => {
    if (a1 - a0 <= 0.01 || y1 - y0 <= 0.01) return;
    const mid = (a0 + a1) / 2;
    const size: Vec3 = axis === 'x' ? [a1 - a0, y1 - y0, thick] : [thick, y1 - y0, a1 - a0];
    out.push(boxAt(`${id}-${pid}`, 'structure', material, axis === 'x' ? mid : fixed, axis === 'x' ? fixed : mid, size, base + y0));
  };
  let cursor = centre - length / 2;
  [...openings]
    .sort((a, b) => a.at - b.at)
    .forEach((o, i) => {
      const a0 = centre + o.at - o.width / 2;
      const a1 = centre + o.at + o.width / 2;
      piece(`p${i}`, cursor, a0, 0, height);
      piece(`sill${i}`, a0, a1, 0, o.bottom);
      piece(`lintel${i}`, a0, a1, o.top, height);
      cursor = a1;
    });
  piece('end', cursor, centre + length / 2, 0, height);
  return out;
}

type Side = 'n' | 's' | 'e' | 'w';

interface CabinSpec {
  x: number;
  z: number;
  /** Footprint along x (the roof ridge runs along x) and z. */
  w: number;
  d: number;
  doors: { side: Side; at: number }[];
  windows: { side: Side; at: number }[];
}

/**
 * A log cabin: four walls with real door and window gaps, a plank floor, stepped log gables, a 45°
 * pitched roof from two tilted boxes with a snow dusting, and an outside stone chimney. Returns the lantern
 * position by the first door so the caller can light it.
 */
function cabin(id: string, c: CabinSpec): { solids: Solid[]; lantern: Vec3 } {
  const { x, z, w, d } = c;
  const gaps = (side: Side): Opening[] => [
    ...c.doors.filter((o) => o.side === side).map((o) => door(o.at)),
    ...c.windows.filter((o) => o.side === side).map((o) => windowGap(o.at)),
  ];
  const solids: Solid[] = [
    // Long walls (along x) span the full width; end walls (along z) fit between them.
    ...wall('wall-n', 'timber', 'x', z - d / 2 + WALL_T / 2, x, w, WALL_H, gaps('n')),
    ...wall('wall-s', 'timber', 'x', z + d / 2 - WALL_T / 2, x, w, WALL_H, gaps('s')),
    ...wall('wall-w', 'timber', 'z', x - w / 2 + WALL_T / 2, z, d - WALL_T * 2, WALL_H, gaps('w')),
    ...wall('wall-e', 'timber', 'z', x + w / 2 - WALL_T / 2, z, d - WALL_T * 2, WALL_H, gaps('e')),
    boxAt('floor', 'ground', 'timberDark', x, z, [w - WALL_T * 2, 0.08, d - WALL_T * 2]),
  ];

  // Stepped log gables on the two end walls, staying under the 45° roof.
  const step = 0.5;
  for (let k = 0; d / 2 - (k + 1) * step > 0.15; k++) {
    const span = (d / 2 - (k + 1) * step) * 2;
    for (const sx of [-1, 1]) {
      solids.push(
        boxAt(`gable-${sx > 0 ? 'e' : 'w'}${k}`, 'structure', 'timber', x + sx * (w / 2 - WALL_T / 2), z, [WALL_T, step, span], WALL_H + k * step),
      );
    }
  }

  // Roof: two panels resting on the long walls' top edges, overlapping a little at the ridge.
  const a = Math.PI / 4;
  const t = 0.22;
  const s = d / 2 + 0.6; // horizontal reach from the ridge, including the eave overhang
  const u0 = -t; // start just past the ridge so the panels overlap
  const um = (u0 + s) / 2;
  const slopeLen = (s - u0) / Math.cos(a);
  const undersideY = WALL_H + d / 2 - um;
  for (const sz of [-1, 1]) {
    const tag = sz > 0 ? 's' : 'n';
    solids.push({
      id: `roof-${tag}`,
      role: 'structure',
      shape: 'box',
      material: 'roof',
      position: [x, undersideY + (t / 2) * Math.cos(a), z + sz * (um + (t / 2) * Math.sin(a))],
      size: [w + 1.0, t, slopeLen],
      rotation: [sz * a, 0, 0],
    });
    // Snow dusting: a thin decor layer lifted off the roof along its normal.
    const lift = t / 2 + 0.05;
    solids.push({
      id: `roof-snow-${tag}`,
      role: 'decor',
      shape: 'box',
      material: 'snow',
      position: [x, undersideY + (t / 2 + lift) * Math.cos(a), z + sz * (um + (t / 2 + lift) * Math.sin(a))],
      size: [w + 0.8, 0.06, slopeLen * 0.8],
      rotation: [sz * a, 0, 0],
    });
  }
  // Stone chimney against the outside of the east end wall, rising past the roof.
  solids.push(boxAt('chimney', 'structure', 'stone', x + w / 2 + 0.45, z - d / 4, [0.9, WALL_H + d / 4 + 1.6, 1.0]));

  // Shutters beside each window (decor, just off the outside face).
  c.windows.forEach((o, i) => {
    for (const side of [-1, 1]) {
      const along = o.at + side * 0.95;
      const off = 0.06; // outside the wall's outer face
      const pos: Record<Side, [number, number, Vec3]> = {
        n: [x + along, z - d / 2 - off, [0.6, 1.1, 0.05]],
        s: [x + along, z + d / 2 + off, [0.6, 1.1, 0.05]],
        w: [x - w / 2 - off, z + along, [0.05, 1.1, 0.6]],
        e: [x + w / 2 + off, z + along, [0.05, 1.1, 0.6]],
      };
      const [px, pz, size] = pos[o.side];
      solids.push(boxAt(`shutter${i}-${side > 0 ? 'b' : 'a'}`, 'decor', 'shutter', px, pz, size, 0.95));
    }
  });

  // Lantern beside the first door, just outside the wall.
  const first = c.doors[0];
  const out = 0.25;
  const by = first.at + 1.25;
  const lanternPos: Record<Side, Vec3> = {
    n: [x + by, 2.5, z - d / 2 - out],
    s: [x + by, 2.5, z + d / 2 + out],
    w: [x - w / 2 - out, 2.5, z + by],
    e: [x + w / 2 + out, 2.5, z + by],
  };
  const lantern = lanternPos[first.side];
  solids.push({ id: 'lantern', role: 'decor', shape: 'sphere', material: 'lantern', position: lantern, radius: 0.16 });

  return { solids: prefixIds(id, solids), lantern };
}

/** A conifer: a solid trunk with decor canopy cones (bullets and players pass the needles, not the trunk). */
function pine(id: string, x: number, z: number, scale: number, base = 0, light = false): Solid[] {
  const s = scale;
  const canopy = light ? 'pineLight' : 'pine';
  const b1 = base + Math.max(2.0, 1.7 * s);
  return [
    cylinderAt(`${id}-trunk`, 'prop', 'bark', x, z, 0.22 * s, b1 - base + 2.2 * s, base),
    coneAt(`${id}-c1`, 'decor', canopy, x, z, 1.9 * s, 3.2 * s, b1),
    coneAt(`${id}-c2`, 'decor', canopy, x, z, 1.45 * s, 2.8 * s, b1 + 1.4 * s),
    coneAt(`${id}-c3`, 'decor', canopy, x, z, 0.95 * s, 2.4 * s, b1 + 2.7 * s),
  ];
}

/**
 * A boulder for cover: the original box (or sphere) stays as an invisible collider, dressed with one or
 * two `rock_face_02` models sized to its height and spread along its longer side.
 */
const ROCK = MODELS.rock_face_02;
const ROCK_SIZE: Vec3 = [ROCK.max[0] - ROCK.min[0], ROCK.max[1] - ROCK.min[1], ROCK.max[2] - ROCK.min[2]];
function rockModel(id: string, cx: number, y: number, cz: number, s: number, yaw: number, role: Solid['role'] = 'decor'): Solid {
  // Put the model's bounding-box centre (not its origin) over (cx, cz).
  const ox = ((ROCK.min[0] + ROCK.max[0]) / 2) * s;
  const oz = ((ROCK.min[2] + ROCK.max[2]) / 2) * s;
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  return {
    id,
    role,
    shape: 'model',
    model: 'rock_face_02',
    position: [cx - (ox * c + oz * sn), y, cz - (-ox * sn + oz * c)],
    rotation: [0, yaw, 0],
    scale: s,
    ...(role === 'decor' ? { castShadow: true } : { collider: false }),
  };
}
function boulder(collider: Solid, y0: number, h: number, w: number, d: number, yaw = 0): Solid[] {
  const [cx, , cz] = collider.position;
  const out: Solid[] = [{ ...collider, invisible: true }];
  // Tile the collider's footprint with a grid of rocks (model x along the collider's width, z along
  // its depth), each scaled up until its box covers its cell and reaches the collider's height.
  const base = (h * 1.05) / ROCK_SIZE[1];
  const nx = Math.max(1, Math.round(w / (ROCK_SIZE[0] * base)));
  const nz = Math.max(1, Math.round(d / (ROCK_SIZE[2] * base)));
  const s = Math.max(base, (w / nx) / ROCK_SIZE[0] * 1.04, (d / nz) / ROCK_SIZE[2] * 1.04);
  // Taller than the collider: sink it so its top sits just above the collider's top.
  const sink = Math.max(0, ROCK.max[1] * s - h * 1.03);
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  let k = 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const lx = (i - (nx - 1) / 2) * (w / nx);
      const lz = (j - (nz - 1) / 2) * (d / nz);
      out.push(rockModel(`${collider.id}-m${k++}`, cx + lx * c + lz * sn, y0 - sink, cz - lx * sn + lz * c, s, yaw));
    }
  return out;
}

/** A pyramid of logs lying along x (3-2-1), as cover. */
function logPile(id: string, x: number, z: number, length = 3.2, rows = 3): Solid[] {
  const r = 0.26;
  const out: Solid[] = [];
  for (let row = 0; row < rows; row++) {
    const count = rows - row;
    for (let i = 0; i < count; i++) {
      const dz = (i - (count - 1) / 2) * r * 2;
      out.push({
        id: `${id}-${row}-${i}`,
        role: 'cover',
        shape: 'cylinder',
        material: 'log',
        position: [x, r + row * r * Math.sqrt(3), z + dz],
        radius: r,
        height: length,
        rotation: [0, 0, Math.PI / 2],
      });
    }
  }
  return out;
}

/** Hay bales: a bottom row of `count` along x, with one fewer stacked on top. */
function hayStack(id: string, x: number, z: number, count: number): Solid[] {
  const out: Solid[] = [];
  const bw = 1.3;
  for (let i = 0; i < count; i++) out.push(boxAt(`${id}-a${i}`, 'cover', 'hay', x + (i - (count - 1) / 2) * bw, z, [bw - 0.04, 0.8, 0.95]));
  for (let i = 0; i < count - 1; i++)
    out.push(boxAt(`${id}-b${i}`, 'cover', 'hay', x + (i - (count - 2) / 2) * bw, z, [bw - 0.04, 0.8, 0.95], 0.8));
  return out;
}

/** A split-rail fence from (x0, z0) to (x1, z1): posts plus two rails. */
function fence(id: string, x0: number, z0: number, x1: number, z1: number): Solid[] {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const yaw = Math.atan2(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 2.4));
  const out: Solid[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    out.push(cylinderAt(`${id}-post${i}`, 'prop', 'timberDark', x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, 0.08, 1.15));
  }
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  for (const [k, y] of [[0, 0.5], [1, 0.95]] as const) {
    out.push({ id: `${id}-rail${k}`, role: 'cover', shape: 'box', material: 'timber', position: [cx, y, cz], size: [0.08, 0.12, len], rotation: [0, yaw, 0] });
  }
  return out;
}

/** A flat decor strip (road, path) from point to point, with round joints at the waypoints. */
function path(id: string, material: string, points: [number, number][], width: number, y = ROAD_Y): Solid[] {
  const out: Solid[] = [];
  points.forEach(([x, z], i) => {
    out.push({ id: `${id}-j${i}`, role: 'decor', shape: 'cylinder', material, position: [x, y, z], radius: width / 2, height: 0.02 });
    if (i === 0) return;
    const [px, pz] = points[i - 1];
    out.push({
      id: `${id}-s${i}`,
      role: 'decor',
      shape: 'box',
      material,
      position: [(x + px) / 2, y, (z + pz) / 2],
      size: [width, 0.02, Math.hypot(x - px, z - pz)],
      rotation: [0, Math.atan2(x - px, z - pz), 0],
    });
  });
  return out;
}

/** A leaning rock slab whose world bounding box keeps its outer edge at `edgeX` (cliff walls must stay inside the map). */
function cliffRock(id: string, edgeX: number, z: number, size: Vec3, lean: number, yaw: number): Solid {
  const solid: Solid = { id, role: 'structure', shape: 'box', material: 'rock', position: [0, BED + size[1] / 2 - 0.2, z], size, rotation: [0, yaw, lean] };
  // Conservative half-width of the rotated box along x.
  const hx = size[0] / 2;
  const hy = size[1] / 2;
  const hz = size[2] / 2;
  const cy = Math.cos(yaw);
  const sy = Math.abs(Math.sin(yaw));
  const ext = (hx * Math.cos(lean) + hy * Math.abs(Math.sin(lean))) * Math.abs(cy) + hz * sy;
  solid.position[0] = edgeX > 0 ? edgeX - ext - 0.05 : edgeX + ext + 0.05;
  const extZ = (hx * Math.cos(lean) + hy * Math.abs(Math.sin(lean))) * sy + hz * Math.abs(cy);
  solid.position[2] = Math.min(z, HALF - extZ - 0.05);
  return solid;
}

// ---------------------------------------------------------------------------------------------
// South half (team A); mirrored to make the north half
// ---------------------------------------------------------------------------------------------

const rand = seededRandom(9127);
const lights: PointLightDef[] = [];
const LANTERN = { color: '#ffb35c', intensity: 22, distance: 13 };

function southHalf(): Solid[] {
  const out: Solid[] = [];

  // Raised bank: the valley floor at y = 0 from the creek edge to past the south wall.
  out.push(boxAt('bank', 'ground', 'grass', 0, (CREEK + HALF + 4) / 2, [SIZE + 8, -BED, HALF + 4 - CREEK], BED));

  // The road winds from the south meadow to the bridge at x = -3.
  out.push(...path('road', 'dirt', [[3, 59], [3, 42], [-6, 30], [-6, 16], [-3, 8], [-3, CREEK]], 4));
  // Footpath through the east woods to the footbridge.
  out.push(...path('trail', 'dirt', [[14, 46], [30, 34], [36, 20], [36, CREEK]], 1.8, ROAD_Y + 0.004));

  // Ramps down into the creek bed (low end in the bed, rising onto the bank).
  for (const [i, x] of [-30, 8, 44].entries()) out.push(ramp(`creek-ramp${i}`, 'dirt', x, CREEK - 2.2, 3, 2.2, -BED, '+z', BED));

  // --- West: the ridge path and cliff ----------------------------------------------------------
  out.push(boxAt('ridge', 'ground', 'rock', -46, 35 / 2, [8, RIDGE_TOP - BED, 35], BED));
  out.push(...path('ridge-path', 'dirt', [[-46, 0], [-45, 18], [-46, 34]], 2.2, RIDGE_TOP + ROAD_Y));
  out.push(ramp('ridge-ramp-end', 'rockDark', -46, 40.5, 5, 5.5, RIDGE_TOP, '-z'));
  out.push(ramp('ridge-ramp-side', 'rockDark', -36, 16, 3.5, 6, RIDGE_TOP, '-x'));
  // Boulders on the ridge, staggered so no line runs its length.
  out.push(...boulder(boxAt('ridge-rock1', 'cover', 'rockDark', -43.8, 9, [2.6, 1.4, 2.6], RIDGE_TOP, { rotation: [0, 0.35, 0] }), RIDGE_TOP, 1.4, 2.6, 2.6, 0.35));
  out.push(...boulder(boxAt('ridge-rock2', 'cover', 'rock', -48, 21, [3, 1.7, 2.4], RIDGE_TOP, { rotation: [0, -0.25, 0] }), RIDGE_TOP, 1.7, 3, 2.4, -0.25));
  out.push(...boulder(boxAt('ridge-rock3', 'cover', 'rockDark', -44.2, 29, [2.2, 1.2, 2], RIDGE_TOP, { rotation: [0, 0.6, 0] }), RIDGE_TOP, 1.2, 2.2, 2, 0.6));
  // Rough faces along the ridge's village side.
  for (const [i, z] of [5, 10, 24, 29].entries())
    out.push(boxAt(`ridge-face${i}`, 'structure', 'rockDark', -42.1, z, [1.2, RIDGE_TOP + 0.4 - (i % 2) * 0.8, 3.2], 0, { rotation: [0, 0.2 * (i % 2 ? 1 : -1), 0] }));
  for (const [i, z] of [13, 26, 32].entries()) out.push(...pine(`ridge-pine${i}`, -49.3, z, 0.8 + (i % 2) * 0.2, RIDGE_TOP, i % 2 === 0));

  // West cliff: leaning slabs from the creek bed up to 9 to 15 m.
  for (let i = 0; i < 10; i++) {
    const z = 3.3 + i * 5.6;
    const h = 9 + rand() * 6;
    out.push(cliffRock(`cliff-w${i}`, -HALF, z, [4.2, h, 6.6], 0.06 + rand() * 0.08, (rand() - 0.5) * 0.25));
    // A darker shoulder on top of every other slab for a broken skyline.
    if (i % 2 === 0) out.push(coneAt(`cliff-w-top${i}`, 'decor', 'rockDark', -54, z, 3.4, 3 + rand() * 3, BED + h - 0.6));
  }

  // --- East: cliff and forest ------------------------------------------------------------------
  for (let i = 0; i < 10; i++) {
    const z = 3.3 + i * 5.6;
    const h = 7 + rand() * 5;
    out.push(cliffRock(`cliff-e${i}`, HALF, z, [3.8, h, 6.6], -(0.06 + rand() * 0.08), (rand() - 0.5) * 0.25));
    if (i % 2 === 1) out.push(coneAt(`cliff-e-top${i}`, 'decor', 'rockDark', 53.5, z, 3, 2.5 + rand() * 3, BED + h - 0.6));
  }

  // --- Village: cabins, well, cover along the road ----------------------------------------------
  const cabinA = cabin('cabin-a', {
    x: -20,
    z: 22,
    w: 9,
    d: 7,
    doors: [{ side: 'e', at: 0.8 }, { side: 's', at: -2 }],
    windows: [{ side: 'n', at: -2.5 }, { side: 'n', at: 2 }, { side: 'w', at: 0 }, { side: 's', at: 2.2 }],
  });
  const cabinB = cabin('cabin-b', {
    x: 15,
    z: 24,
    w: 8,
    d: 6,
    doors: [{ side: 'w', at: -0.6 }, { side: 'n', at: 1.8 }],
    windows: [{ side: 'n', at: -1.8 }, { side: 'e', at: 0 }, { side: 's', at: -1.6 }, { side: 's', at: 1.8 }],
  });
  out.push(...cabinA.solids, ...cabinB.solids);
  lights.push({ position: cabinA.lantern, ...LANTERN }, { position: cabinB.lantern, ...LANTERN });
  // Furniture inside.
  out.push(boxAt('cabin-a-table', 'prop', 'timberDark', -21, 22.5, [1.8, 0.8, 1], 0.08));
  out.push(boxAt('cabin-a-bunk', 'prop', 'timberDark', -23.2, 24.2, [2.2, 0.6, 1.3], 0.08));
  out.push(boxAt('cabin-b-bench', 'prop', 'timberDark', 17.5, 25.6, [3, 0.5, 0.8], 0.08));

  // Stone well in the little square.
  out.push({ id: 'square', role: 'decor', shape: 'cylinder', material: 'cobble', position: [0, ROAD_Y + 0.01, 14], radius: 5, height: 0.02 });
  out.push(cylinderAt('well', 'structure', 'stone', 0, 14, 1.3, 0.9));
  out.push(cylinderAt('well-water', 'decor', 'water', 0, 14, 1.02, 0.02, 0.91));
  out.push(cylinderAt('well-post-w', 'prop', 'timberDark', -1.15, 14, 0.09, 2.3, 0.9));
  out.push(cylinderAt('well-post-e', 'prop', 'timberDark', 1.15, 14, 0.09, 2.3, 0.9));
  out.push(boxAt('well-beam', 'decor', 'timberDark', 0, 14, [2.6, 0.14, 0.14], 2.6));
  out.push(coneAt('well-roof', 'decor', 'roof', 0, 14, 1.7, 0.9, 3.15));

  // Cover along the middle, roughly every 8 to 10 m from the meadow to the creek.
  out.push(boxAt('wagon', 'prop', 'timber', 0, 38, [2.2, 1.0, 3.6], 0.55));
  for (const [i, [wx, wz]] of [[-1.15, 36.9], [1.15, 36.9], [-1.15, 39.1], [1.15, 39.1]].entries())
    out.push({ id: `wagon-wheel${i}`, role: 'decor', shape: 'cylinder', material: 'timberDark', position: [wx, 0.5, wz], radius: 0.5, height: 0.12, rotation: [0, 0, Math.PI / 2] });
  out.push(boxAt('wagon-hay', 'cover', 'hay', 0, 38.3, [1.9, 0.7, 2.4], 1.55));
  out.push(...hayStack('hay-meadow', -5, 40, 2));
  out.push(...hayStack('hay-road', 6, 31, 3));
  out.push(...logPile('logs-west', -13, 31, 4));
  out.push(...hayStack('hay-square', 3, 24, 2));
  out.push(...logPile('logs-square', 8, 13, 3.2));
  out.push(...hayStack('hay-bank', -11, 7.5, 3));
  out.push(...logPile('logs-bank', 4, 8, 2.6, 2));
  out.push(...logPile('logs-woodshed', -26, 27.4, 3.6));

  // Fences: the spawn meadow edge (gaps for the road and lanes) and a paddock by cabin B.
  out.push(...fence('fence-meadow-w', -26, 45, -18, 45));
  out.push(...fence('fence-meadow-e1', 7, 45, 12, 45));
  out.push(...fence('fence-meadow-e2', 18, 45, 24, 45));
  out.push(...fence('fence-paddock-e', 21, 18, 21, 30));
  out.push(...fence('fence-paddock-s', 21, 30, 26, 30));

  // Gatehouse stairs on this bank: 13 solid steps up the east side to the lookout deck.
  for (let i = 1; i <= 13; i++) {
    const z0 = CREEK + 0.5 + (13 - i) * 0.4;
    out.push(boxAt(`tower-step${i}`, 'ground', 'stone', 22.5, z0 + 0.2, [2, 0.35 * i, 0.4]));
  }

  // East woods and the meadow by the footbridge.
  out.push(...logPile('logs-forest', 30, 26, 3.4));
  out.push(...boulder(boxAt('rock-forest1', 'cover', 'rockDark', 42, 15, [2.6, 1.5, 2], 0, { rotation: [0, 0.5, 0] }), 0, 1.5, 2.6, 2, 0.5));
  out.push(...boulder(boxAt('rock-forest2', 'cover', 'rock', 34, 38, [3, 1.8, 2.4], 0, { rotation: [0, -0.3, 0] }), 0, 1.8, 3, 2.4, -0.3));
  out.push(...logPile('logs-ford', 40, 7, 3, 2));

  // Loose barrels and crates physics can knock about, well away from the spawns.
  const dyn: [string, number, number, 'barrel' | 'crate'][] = [
    ['dyn-barrel1', -14.2, 18.4, 'barrel'],
    ['dyn-barrel2', -13.5, 19.3, 'barrel'],
    ['dyn-crate1', 10.2, 21.2, 'crate'],
    ['dyn-crate2', 25.5, 8, 'crate'],
    ['dyn-crate3', 25.6, 9.2, 'crate'],
    ['dyn-barrel3', 26.6, 8.6, 'barrel'],
    ['dyn-barrel4', -8.8, 10.5, 'barrel'],
    ['dyn-crate4', 33, 12, 'crate'],
  ];
  for (const [id, x, z, kind] of dyn)
    out.push(
      kind === 'crate'
        ? boxAt(id, 'prop', 'crate', x, z, [0.9, 0.9, 0.9], 0.05, { dynamic: true })
        : cylinderAt(id, 'prop', 'barrel', x, z, 0.38, 1.0, 0.05, { dynamic: true }),
    );

  // Spawn pads.
  for (const [i, [x, z]] of SPAWNS_SOUTH.entries())
    out.push({ id: `pad${i}`, role: 'decor', shape: 'cylinder', material: 'spawn', position: [x, 0.012, z], radius: 0.8, height: 0.02 });

  // Conifers: seeded scatter in the east woods and west woods, kept off paths and buildings.
  out.push(...scatterPines());

  return out;
}

const SPAWNS_SOUTH: [number, number][] = [
  [-14, 50],
  [-5, 51],
  [5, 51],
  [14, 50],
];

/** Rectangles [x0, x1, z0, z1] where no tree may grow (paths, stairs, buildings, spawn meadow). */
const NO_TREES: [number, number, number, number][] = [
  [-21, 21, 41, 56], // spawn meadow
  [19, 26, 0, 12], // gatehouse stairs
  [33, 39, 0, 12], // footbridge approach
  [41.5, 46.5, 0, 6.5], // creek ramp
  [-25.5, -14, 17.5, 27], // cabin A
  [10, 27, 17, 31], // cabin B and paddock
  [-42, -32, 12, 20], // ridge side ramp
];

function scatterPines(): Solid[] {
  const zones: { box: [number, number, number, number]; count: number }[] = [
    { box: [26, 49, 6, 52], count: 22 },
    { box: [-40, -27, 26, 52], count: 9 },
    { box: [-40, -26, 6, 13], count: 4 },
    { box: [20, 26, 34, 52], count: 3 },
  ];
  const trunks: [number, number][] = [
    // Landmarks to keep clear of.
    [30, 26],
    [42, 15],
    [34, 38],
    [40, 7],
    [33, 12],
    [-26, 27.4],
  ];
  const out: Solid[] = [];
  let n = 0;
  for (const { box, count } of zones) {
    let placed = 0;
    for (let tries = 0; placed < count && tries < 400; tries++) {
      const x = box[0] + rand() * (box[1] - box[0]);
      const z = box[2] + rand() * (box[3] - box[2]);
      if (NO_TREES.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1)) continue;
      if (trunks.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 3.6)) continue;
      // Trail through the east woods.
      if (distToSegments(x, z, [[14, 46], [30, 34], [36, 20], [36, CREEK]]) < 2.4) continue;
      trunks.push([x, z]);
      out.push(...pine(`pine${n++}`, x, z, 0.85 + rand() * 0.6, 0, rand() < 0.4));
      placed++;
    }
  }
  // Old felled-tree stumps among the firs (their own random stream, so the trees above stay put).
  const sr = seededRandom(5310);
  let stumps = 0;
  for (let tries = 0; stumps < 7 && tries < 300; tries++) {
    const [x0, x1, z0, z1] = zones[tries % 2].box;
    const x = x0 + sr() * (x1 - x0);
    const z = z0 + sr() * (z1 - z0);
    if (NO_TREES.some(([a0, a1, b0, b1]) => x > a0 && x < a1 && z > b0 && z < b1)) continue;
    if (trunks.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 2.2)) continue;
    if (distToSegments(x, z, [[14, 46], [30, 34], [36, 20], [36, CREEK]]) < 2.4) continue;
    trunks.push([x, z]);
    // Decor without a collider: low enough to look stepped over, never a trip hazard.
    out.push({ id: `stump${stumps++}`, role: 'decor', castShadow: true, shape: 'model', model: 'tree_stump_01', position: [x, 0, z], rotation: [0, sr() * Math.PI * 2, 0], scale: 0.8 + sr() * 0.4 });
  }
  return out;
}

function distToSegments(x: number, z: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Centre line: pieces that straddle the creek, built once
// ---------------------------------------------------------------------------------------------

function centre(): Solid[] {
  const out: Solid[] = [];

  // Road bridge at x = -3: plank deck, stone piers in the bed, two rails a side.
  out.push(boxAt('bridge-deck', 'ground', 'timber', -3, 0, [4, 0.3, 10.4], -0.15));
  for (const z of [-2, 2]) out.push(boxAt(`bridge-pier${z > 0 ? 's' : 'n'}`, 'structure', 'stone', -3, z, [4.4, -0.15 - BED, 0.9], BED));
  for (const sx of [-1, 1]) {
    const x = -3 + sx * 1.92;
    const tag = sx > 0 ? 'e' : 'w';
    out.push(boxAt(`bridge-rail-top-${tag}`, 'cover', 'timberDark', x, 0, [0.12, 0.12, 10.4], 1.05));
    out.push(boxAt(`bridge-rail-mid-${tag}`, 'cover', 'timberDark', x, 0, [0.1, 0.1, 10.4], 0.6));
    for (const z of [-5, -2.5, 0, 2.5, 5]) out.push(cylinderAt(`bridge-post-${tag}${z}`, 'prop', 'timberDark', x, z, 0.1, 1.05, 0.15));
  }

  // Rope footbridge at x = 36.
  out.push(boxAt('footbridge-deck', 'ground', 'timber', 36, 0, [2.2, 0.25, 10.4], -0.1));
  for (const sx of [-1, 1]) {
    const tag = sx > 0 ? 'e' : 'w';
    out.push(boxAt(`footbridge-rope-${tag}`, 'decor', 'rope', 36 + sx * 1.05, 0, [0.05, 0.05, 10.4], 1.0));
    for (const z of [-5, 0, 5]) out.push(cylinderAt(`footbridge-post-${tag}${z}`, 'prop', 'timberDark', 36 + sx * 1.05, z, 0.08, 1.05, 0.15));
  }

  // Ridge: a big boulder over the creek splits the path.
  out.push(...boulder(boxAt('ridge-rock-mid', 'cover', 'rock', -48, 0, [3, 1.9, 3.2], RIDGE_TOP, { rotation: [0, 0.4, 0] }), RIDGE_TOP, 1.9, 3, 3.2, 0.4));

  // Boulders in the creek bed break the sightline along it.
  for (const [i, [x, z, r]] of [
    [-36, 1.2, 0.9],
    [-20, -1.4, 1.0],
    [-11, 1.6, 0.8],
    [3, -0.5, 0.75],
    [27, 1.3, 0.9],
    [48.5, -0.2, 0.85],
  ].entries())
    out.push(
      ...boulder({ id: `creek-boulder${i}`, role: 'cover', shape: 'sphere', material: 'rock', position: [x, BED + r * 0.55, z], radius: r }, BED, r * 1.55, r * 2, r * 2, i * 1.3),
    );

  // The gatehouse: stone walls straddling the creek, a covered crossing at ground level,
  // a lookout deck on top (extended east over the stair heads) with parapets and a conical roof.
  const gx = 18;
  const gw = 7;
  const gd = CREEK * 2 + 1; // spans the creek plus 0.5 m onto each bank
  const wallTop = DECK - 0.3;
  // The floor fills only the channel; the bank tops beside it are already at y = 0 (avoids z-fighting).
  out.push(boxAt('tower-floor', 'ground', 'stone', gx, 0, [gw, -BED, CREEK * 2], BED));
  out.push(...wall('tower-wall-n', 'stone', 'x', -gd / 2 + 0.25, gx, gw, wallTop, [door(0, 1.8, 2.6)], 0, 0.5));
  out.push(...wall('tower-wall-s', 'stone', 'x', gd / 2 - 0.25, gx, gw, wallTop, [door(0, 1.8, 2.6)], 0, 0.5));
  const slit = (at: number): Opening => ({ at, width: 1.0, bottom: 1.1, top: 2.1 });
  out.push(...wall('tower-wall-w', 'stone', 'z', gx - gw / 2 + 0.25, 0, gd - 1, wallTop, [slit(-2), slit(2)], 0, 0.5));
  out.push(...wall('tower-wall-e', 'stone', 'z', gx + gw / 2 - 0.25, 0, gd - 1, wallTop, [slit(0)], 0, 0.5));
  const deckW = gw + 2; // the extra 2 m east sits over the stair heads
  const deckX = gx + 1;
  out.push(boxAt('tower-deck', 'ground', 'timber', deckX, 0, [deckW, 0.3, gd], wallTop));
  for (const z of [-CREEK + 0.4, CREEK - 0.4]) out.push(cylinderAt(`tower-strut${z > 0 ? 's' : 'n'}`, 'structure', 'timberDark', 22.9, z, 0.18, wallTop - BED, BED));
  // Parapets, leaving the stair heads (x 21.5 to 23.5 on the north and south edges) open.
  out.push(boxAt('tower-parapet-w', 'cover', 'stone', gx - gw / 2 + 0.2, 0, [0.4, 1.1, gd], DECK));
  out.push(boxAt('tower-parapet-e', 'cover', 'timber', deckX + deckW / 2 - 0.1, 0, [0.2, 1.1, gd], DECK));
  for (const sz of [-1, 1]) {
    const tag = sz > 0 ? 's' : 'n';
    out.push(boxAt(`tower-parapet-${tag}`, 'cover', 'stone', gx - 0.15, sz * (gd / 2 - 0.2), [gw - 0.7, 1.1, 0.4], DECK));
  }
  // Lookout roof on four posts.
  for (const [i, [px, pz]] of [[15, -3.6], [15, 3.6], [21.6, -3.6], [21.6, 3.6]].entries())
    out.push(cylinderAt(`tower-post${i}`, 'structure', 'timberDark', px, pz, 0.15, 3.1, DECK));
  out.push(coneAt('tower-roof', 'structure', 'roof', 18.3, 0, 5.6, 2.8, DECK + 3.1));
  out.push(coneAt('tower-roof-snow', 'decor', 'snow', 18.3, 0, 2.05, 1.0, DECK + 4.93));
  out.push({ id: 'tower-lantern', role: 'decor', shape: 'sphere', material: 'lantern', position: [18.3, DECK + 2.8, 0], radius: 0.2 });
  out.push({ id: 'bridge-lantern', role: 'decor', shape: 'sphere', material: 'lantern', position: [-4.92, 1.34, 0], radius: 0.14 });

  return out;
}

// ---------------------------------------------------------------------------------------------
// Backdrop: snow-capped peaks, foothills and tree lines beyond the walls (decor only)
// ---------------------------------------------------------------------------------------------

function backdrop(): Solid[] {
  const r = seededRandom(4471);
  const out: Solid[] = [];
  let n = 0;
  const peak = (x: number, z: number, radius: number, height: number, far: boolean) => {
    const id = `peak${n++}`;
    out.push(coneAt(id, 'decor', far ? 'peakFar' : 'peak', x, z, radius, height, -2));
    // Snow cap shares the apex and slope; slightly fatter so it covers the rock beneath.
    const f = 0.32 + r() * 0.1;
    out.push(coneAt(`${id}-snow`, 'decor', 'snow', x, z, radius * f * 1.03, height * f, -2 + height * (1 - f) + 0.08));
  };
  // East and west ranges.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const z = -110 + i * 27 + (r() - 0.5) * 10;
      peak(side * (78 + r() * 14), z, 20 + r() * 10, 38 + r() * 26, false);
      peak(side * (120 + r() * 25), z + 13, 30 + r() * 12, 60 + r() * 30, true);
    }
  }
  // The pass continues north and south: lower, distant summits.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) peak(-60 + i * 40 + (r() - 0.5) * 12, side * (125 + r() * 20), 26 + r() * 10, 45 + r() * 20, true);
  }
  // Tree lines just past the north and south walls, and on the cliff tops.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 21; i++) {
      const x = -52 + i * 5.2 + (r() - 0.5) * 2;
      const z = side * (59 + r() * 9);
      const s = 1 + r() * 0.8;
      out.push(coneAt(`treeline${n++}`, 'decor', i % 3 ? 'pine' : 'pineLight', x, z, 2.2 * s, 7 * s, 0));
    }
    for (let i = 0; i < 16; i++) {
      const z = -54 + i * 7.2 + (r() - 0.5) * 3;
      const x = side * (60 + r() * 6);
      const s = 1 + r() * 0.6;
      out.push(coneAt(`clifftrees${n++}`, 'decor', 'pine', x, z, 2.2 * s, 7 * s, 15 + r() * 1.5));
    }
  }
  // Weathered rock buttresses (the `mountainside` model) behind the cliffs, filling the gap to the
  // peaks; their faces turn towards the valley.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      out.push({
        id: `shoulder${n++}`,
        role: 'decor',
        shape: 'model',
        model: 'mountainside',
        position: [side * (64 + r() * 3), -3, -50 + i * 25 + (r() - 0.5) * 6],
        rotation: [0, -side * (Math.PI / 2) + (r() - 0.5) * 0.4, 0],
        scale: 2.3 + r() * 0.5,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------------

const south = southHalf();
const lightsSouth = [...lights];
for (const l of lightsSouth) lights.push({ ...l, position: [l.position[0], l.position[1], -l.position[2]] });
lights.push(
  { position: [18.3, DECK + 2.5, 0], color: '#ffb35c', intensity: 30, distance: 16 },
  { position: [-4.92, 1.7, 0.4], color: '#ffb35c', intensity: 14, distance: 10 },
);

const solids: Solid[] = [
  groundSlab('creekbed', SIZE, 'gravel', BED),
  ...boundary(SIZE),
  ...prefixIds('s', south),
  ...mirrorZ(prefixIds('s', south)).map((s) => ({ ...s, id: s.id.replace(/^n-s-/, 'n-') })),
  ...centre(),
  ...backdrop(),
];

// Alternate teams so ?spawn=0 and ?spawn=1 show both sides.
const spawnPoints: SpawnPoint[] = SPAWNS_SOUTH.flatMap(([x, z], i) => [
  { id: `spawn-a${i + 1}`, position: [x, 0, z] as Vec3, yaw: 0 },
  { id: `spawn-b${i + 1}`, position: [x, 0, -z] as Vec3, yaw: Math.PI },
]);

export const villageMap: GameMap = {
  id: 'village',
  name: 'Mountain Pass',
  description: 'Timber village and dry creek in a wooded pass.',
  size: SIZE,
  materials: {
    boundary: { color: '#000000' },
    grass: { color: '#c8dca8', texture: { set: 'forrest_ground_01', tile: 2.6 } },
    gravel: { color: '#e2ddd4', texture: { set: 'river_small_rocks' } },
    dirt: { color: '#ffdcb0', texture: { set: 'stony_dirt_path', tile: 2.4 } },
    cobble: { color: '#d8d4cc', texture: { set: 'mossy_stone_wall', tile: 2.2 } },
    rock: { color: '#d4d6d8', texture: { set: 'rock_wall_02', tile: 3.5, normalScale: 1.4 } },
    rockDark: { color: '#a3a7ab', texture: { set: 'rock_wall_02', tile: 4.5, normalScale: 1.4 } },
    stone: { color: '#e4e0d8', texture: { set: 'mossy_stone_wall', tile: 2.2 } },
    snow: { color: '#ffffff', texture: { set: 'snow_02', tile: 3 } },
    timber: { color: '#c79f80', texture: { set: 'wooden_rough_planks', tile: 2.2 } },
    timberDark: { color: '#e0d2c4', texture: { set: 'weathered_planks', tile: 1.6 } },
    log: { color: '#d8c8b4', texture: { set: 'pine_bark', tile: 1.4 } },
    roof: { color: '#d0ccc4', texture: { set: 'roof_07', tile: 2.4 } },
    shutter: { color: '#8aa3b0', texture: { set: 'weathered_planks', tile: 1.2 } },
    bark: { color: '#ffffff', texture: { set: 'pine_bark', tile: 1.4 } },
    pine: { color: '#3e5a40', texture: { set: 'forrest_ground_01', tile: 1.6, normalScale: 2 } },
    pineLight: { color: '#55744f', texture: { set: 'forrest_ground_01', tile: 1.6, normalScale: 2 } },
    hay: { color: '#b89c5e', roughness: 1 },
    crate: { color: '#d9b48e', texture: { set: 'weathered_planks', tile: 0.9 } },
    barrel: { color: '#b08a68', texture: { set: 'weathered_planks', tile: 0.8 } },
    rope: { color: '#b49a72' },
    water: { color: '#1c2a33', roughness: 0.15 },
    lantern: { color: '#ffd08a', emissive: '#ffb35c', emissiveIntensity: 4 },
    peak: { color: '#8f98a3', texture: { set: 'rock_wall_02', tile: 16, normalScale: 2 } },
    peakFar: { color: '#a9b4c2', texture: { set: 'rock_wall_02', tile: 22, normalScale: 2 } },
    spawn: { color: '#7fc8ff', emissive: '#7fc8ff', emissiveIntensity: 0.5, opacity: 0.7 },
  },
  theme: {
    sky: '#b4c4d6',
    fog: { color: '#b9c6d3', near: 60, far: 330 },
    hemisphere: { sky: '#dce6f2', ground: '#4a4d3e', intensity: 0.35 },
    // Morning sun low in the east, across the lanes (so neither team spawns staring into it);
    // long shadows fall west over the road and village.
    sun: { position: [135, 58, 36], color: '#ffdcb4', intensity: 2.5 },
    environment: { hdri: 'forest', intensity: 0.55 },
    physicalSky: { elevation: 28, azimuth: 75, turbidity: 1.2, rayleigh: 0.7 },
    post: { aoIntensity: 2.2, bloomIntensity: 0.07, bloomThreshold: 1, vignette: 0.3, saturation: 0.12 },
    pointLights: lights,
  },
  solids,
  spawnPoints,
};
