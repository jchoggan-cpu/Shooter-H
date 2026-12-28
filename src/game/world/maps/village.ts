import { boundary, boxAt, coneAt, cylinderAt, groundSlab, prefixIds, ramp, seededRandom } from '../mapBuilders';
import { MODELS } from '../assetRegistry.generated';
import { modelInfo } from '../mapGeometry';
import type { FireEffect, GameMap, PointLightDef, ScatterDef, Solid, SpawnPoint, TargetDef, Vec3, PickupSpot } from '../mapTypes';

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
      // A model is turned, not reflected: to yaw PI - yaw, so whatever faced +z (a shield on a south wall)
      // now faces -z. Move its origin so its bounding-box centre mirrors exactly.
      const m = modelInfo(s.model)!;
      const sc = s.scale ?? 1;
      const ox = ((m.min[0] + m.max[0]) / 2) * sc;
      const oz = ((m.min[2] + m.max[2]) / 2) * sc;
      const yaw = r?.[1] ?? 0;
      const turned = Math.PI - yaw;
      const centreX = x + ox * Math.cos(yaw) + oz * Math.sin(yaw);
      const centreZ = z - ox * Math.sin(yaw) + oz * Math.cos(yaw);
      const [c, sn] = [Math.cos(turned), Math.sin(turned)];
      mirrored.position = [centreX - (ox * c + oz * sn), y, -centreZ - (-ox * sn + oz * c)];
      mirrored.rotation = [r?.[0] ?? 0, turned, r?.[2] ?? 0];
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
  /** The first door gets the porch, torches and barrel. */
  doors: { side: Side; at: number }[];
  windows: { side: Side; at: number }[];
  /** Kite shields hung on the outside walls. */
  shields: { side: Side; at: number }[];
  /** Firewood stacked against an outside wall. */
  firewood?: { side: Side; at: number };
  /** Where the barrel stands (just off a wall). */
  barrel: { side: Side; at: number };
  /** Interior hearth (x, z): a stone ring with a low fire whose glow shows through doors and windows. */
  hearth: [number, number];
}

const ROOF_PITCH = (52 * Math.PI) / 180; // steep longhouse roof
const ROOF_T = 0.36; // thatch thickness; deep enough to hide the gable steps' corners
const EAVE = 1.0; // eave overhang past the long walls
const GABLE_OVER = 0.9; // roof overhang past the end walls
const FIRE_WARM = '#ff8a28';

/** Unit outward normal and along-wall axis of a cabin side, and the yaw that turns a +z-facing model outward. */
const SIDE_AXES: Record<Side, { out: [number, number]; along: [number, number]; yaw: number }> = {
  n: { out: [0, -1], along: [1, 0], yaw: Math.PI },
  s: { out: [0, 1], along: [1, 0], yaw: 0 },
  w: { out: [-1, 0], along: [0, 1], yaw: -Math.PI / 2 },
  e: { out: [1, 0], along: [0, 1], yaw: Math.PI / 2 },
};

/**
 * A snowy longhouse: four log walls with real door and window gaps on a stone footing, a plank floor,
 * stepped log gables, a steep thatched roof with deep overhangs, a ridge beam and crossed gable beams
 * (the Norse "horns"), a porch over the first door flanked by torches, shields on the
 * walls, glowing window panes and a hearth inside. Returns the interior light position and the fires so the caller can mirror them.
 */
function cabin(id: string, c: CabinSpec): { solids: Solid[]; light: Vec3; fires: FireEffect[] } {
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
    boxAt('floor', 'ground', 'floor', x, z, [w - WALL_T * 2, 0.08, d - WALL_T * 2]),
  ];

  // Stone footing: a decor band a little proud of the walls, open at the doors.
  const doorsOn = (side: Side) => c.doors.filter((o) => o.side === side).map((o) => door(o.at));
  const FT = WALL_T + 0.08; // inner face flush with the wall's, 8 cm proud outside
  const FH = 0.55;
  solids.push(
    ...[
      ...wall('foot-n', 'stoneBase', 'x', z - d / 2 + WALL_T / 2 - 0.04, x, w + 0.16, FH, doorsOn('n'), 0, FT),
      ...wall('foot-s', 'stoneBase', 'x', z + d / 2 - WALL_T / 2 + 0.04, x, w + 0.16, FH, doorsOn('s'), 0, FT),
      ...wall('foot-w', 'stoneBase', 'z', x - w / 2 + WALL_T / 2 - 0.04, z, d - WALL_T * 2, FH, doorsOn('w'), 0, FT),
      ...wall('foot-e', 'stoneBase', 'z', x + w / 2 - WALL_T / 2 + 0.04, z, d - WALL_T * 2, FH, doorsOn('e'), 0, FT),
    ].map((s): Solid => ({ ...s, role: 'decor', castShadow: false })),
  );

  // Stepped log gables on the two end walls. Each step is as wide as the roof at its foot, so its upper
  // corners tuck into the thick thatch and the gable reads as closed.
  const tanA = Math.tan(ROOF_PITCH);
  const step = 0.55;
  for (let k = 0; ; k++) {
    const half = d / 2 - (k * step) / tanA;
    if (half < 0.2) break;
    for (const sx of [-1, 1])
      solids.push(boxAt(`gable-${sx > 0 ? 'e' : 'w'}${k}`, 'structure', 'timber', x + sx * (w / 2 - WALL_T / 2), z, [WALL_T, step, half * 2], WALL_H + k * step));
  }

  // Roof: two thick thatch panels resting on the long walls' top edges, overlapping at the ridge.
  const a = ROOF_PITCH;
  const t = ROOF_T;
  const s = d / 2 + EAVE; // horizontal reach from the ridge, including the eave overhang
  const u0 = -t * 0.8; // start just past the ridge so the panels overlap
  const um = (u0 + s) / 2;
  const slopeLen = (s - u0) / Math.cos(a);
  const roofW = w + GABLE_OVER * 2;
  /** A point `n` metres out along the panel normal from the underside line, `u` metres (horizontally) from the ridge. */
  const onRoof = (sz: number, u: number, n: number, px = x): Vec3 => [
    px,
    WALL_H + (d / 2 - u) * tanA + n * Math.cos(a),
    z + sz * (u + n * Math.sin(a)),
  ];
  for (const sz of [-1, 1]) {
    const tag = sz > 0 ? 's' : 'n';
    // The thatch is drawn in full but only blocks over the walls: the eave band past the wall comes down
    // to head height, and a collider there would choke the doors.
    solids.push({ id: `roof-${tag}`, role: 'decor', castShadow: true, shape: 'box', material: 'roof', position: onRoof(sz, um, t / 2), size: [roofW, t, slopeLen], rotation: [sz * a, 0, 0] });
    const uw = (u0 + d / 2) / 2;
    solids.push({ id: `roof-${tag}-solid`, role: 'structure', invisible: true, shape: 'box', material: 'roof', position: onRoof(sz, uw, t / 2), size: [w, t, (d / 2 - u0) / Math.cos(a)], rotation: [sz * a, 0, 0] });
    // Crossed gable beams: barge boards on both roof ends that run on past the ridge and cross.
    const over = 1.15; // how far (horizontally) each beam runs past the ridge
    const bh = 0.24;
    const uc = (s - over) / 2;
    for (const ex of [-1, 1])
      solids.push({
        id: `horn-${tag}${ex > 0 ? 'e' : 'w'}`,
        role: 'decor',
        castShadow: true,
        shape: 'box',
        material: 'timberDark',
        position: onRoof(sz, uc, t + bh / 2 - 0.02, x + ex * (roofW / 2 - 0.1)),
        size: [0.18, bh, (s + over) / Math.cos(a)],
        rotation: [sz * a, 0, 0],
      });
  }
  // Ridge beam along the top.
  const ridgeY = WALL_H + (d / 2) * tanA + t / Math.cos(a);
  solids.push(boxAt('ridge', 'decor', 'timberDark', x, z, [roofW - 0.3, 0.26, 0.34], ridgeY - 0.12, { castShadow: true }));

  // Stone chimney against the outside of the east end wall, rising past the roof.
  solids.push(boxAt('chimney', 'structure', 'stone', x + w / 2 + 0.45, z - d / 4, [0.9, WALL_H + (d / 4) * tanA + 1.6, 1.0]));

  // Each window gap holds a faint pane of firelight: it glows warm from outside but stays see-through,
  // and as decor it never stops a bullet.
  const wallPoint = (side: Side, at: number, off: number): [number, number] => {
    const { out, along } = SIDE_AXES[side];
    const half = out[0] !== 0 ? w / 2 : d / 2;
    return [x + out[0] * (half + off) + along[0] * at, z + out[1] * (half + off) + along[1] * at];
  };
  c.windows.forEach((o, i) => {
    const [px, pz] = wallPoint(o.side, o.at, -WALL_T / 2);
    const size: Vec3 = SIDE_AXES[o.side].out[0] !== 0 ? [0.04, 1.0, 1.2] : [1.2, 1.0, 0.04];
    solids.push(boxAt(`pane${i}`, 'decor', 'windowGlow', px, pz, size, 1.0));
  });

  const fires: FireEffect[] = [];
  // Porch over the first door: two posts and a plank lean-to roof sloping away from the wall.
  const first = c.doors[0];
  const ax = SIDE_AXES[first.side];
  const depth = 2.0;
  for (const k of [-1, 1]) {
    const [px, pz] = wallPoint(first.side, first.at + k * 1.4, depth - 0.15);
    solids.push(cylinderAt(`porch-post${k > 0 ? 'b' : 'a'}`, 'prop', 'timberDark', px, pz, 0.12, 2.4));
  }
  const tilt = 0.24;
  const [rx, rz] = wallPoint(first.side, first.at, depth / 2 - 0.05);
  const porchTop = WALL_H - 0.12 - Math.tan(tilt) * (depth / 2);
  const alongX = ax.out[0] === 0;
  solids.push({
    id: 'porch-roof',
    role: 'decor',
    castShadow: true,
    shape: 'box',
    material: 'roofPlanks',
    position: [rx, porchTop, rz],
    size: alongX ? [3.5, 0.14, depth + 0.3] : [depth + 0.3, 0.14, 3.5],
    // Tilt so the roof falls away from the wall.
    rotation: alongX ? [ax.out[1] * tilt, 0, 0] : [0, 0, -ax.out[0] * tilt],
  });
  // Torches either side of the door, on short iron brackets.
  for (const k of [-1, 1]) {
    const [px, pz] = wallPoint(first.side, first.at + k * 1.05, 0.2);
    const [bx, bz] = wallPoint(first.side, first.at + k * 1.05, 0.1);
    solids.push(cylinderAt(`torch${k > 0 ? 'b' : 'a'}`, 'decor', 'timberDark', px, pz, 0.05, 0.55, 1.7));
    solids.push(boxAt(`torch${k > 0 ? 'b' : 'a'}-bracket`, 'decor', 'iron', bx, bz, ax.out[0] === 0 ? [0.06, 0.06, 0.22] : [0.22, 0.06, 0.06], 1.86));
    fires.push({ kind: 'fire', position: [px, 2.24, pz], size: 0.45, embers: 4, color: FIRE_WARM });
  }
  // A barrel beside the porch.
  {
    const [px, pz] = wallPoint(c.barrel.side, c.barrel.at, 0.55);
    solids.push({ id: 'barrel', role: 'prop', shape: 'model', model: 'wine_barrel_01', position: [px, 0, pz], rotation: [0, 0.7, 0] });
  }
  // Shields on the walls, facing out.
  c.shields.forEach((o, i) => {
    const [px, pz] = wallPoint(o.side, o.at, 0.1);
    solids.push({ id: `shield${i}`, role: 'decor', shape: 'model', model: 'kite_shield', position: [px, 1.95, pz], rotation: [0, SIDE_AXES[o.side].yaw, 0], scale: 1.25 });
  });
  if (c.firewood) {
    const [px, pz] = wallPoint(c.firewood.side, c.firewood.at, 0.33);
    const size: Vec3 = SIDE_AXES[c.firewood.side].out[0] !== 0 ? [0.55, 1.15, 1.7] : [1.7, 1.15, 0.55];
    solids.push(boxAt('firewood', 'prop', 'firewood', px, pz, size));
  }
  // Hearth inside: no collider, it only glows.
  const [hx, hz] = c.hearth;
  solids.push({ id: 'hearth', role: 'decor', shape: 'model', model: 'stone_fire_pit', position: [hx, 0.08, hz], scale: 0.8 });
  fires.push({ kind: 'fire', position: [hx, 0.15, hz], size: 0.7, embers: 6, color: FIRE_WARM });

  return { solids: prefixIds(id, solids), light: [hx, 1.9, hz], fires };
}

/**
 * A snowy spruce: a solid trunk with four drooping decor tiers (bullets and players pass the needles,
 * not the trunk). The theme's snow cover settles on each tier's upper face; the dark undersides keep
 * the layers readable in the fog.
 */
function pine(id: string, x: number, z: number, scale: number, base = 0, light = false): Solid[] {
  const s = scale;
  void light; // one needle material for every spruce keeps the draw calls down
  const canopy = 'pine';
  const b1 = base + Math.max(1.2, 1.0 * s);
  const tiers: [number, number, number][] = [
    // radius, height, base offset (all × scale): wide drooping skirts narrowing to a spire
    [1.65, 2.6, 0],
    [1.4, 2.5, 1.5],
    [1.12, 2.4, 2.9],
    [0.82, 2.3, 4.2],
    [0.48, 2.4, 5.4],
  ];
  return [
    cylinderAt(`${id}-trunk`, 'prop', 'bark', x, z, 0.2 * s, b1 - base + 3.4 * s, base),
    ...tiers.map(([r, h, o], i) => coneAt(`${id}-c${i + 1}`, 'decor', canopy, x, z, r * s, h * s, b1 + o * s)),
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

/** A split-rail fence from (x0, z0) to (x1, z1): sharpened stakes plus two rails. */
function fence(id: string, x0: number, z0: number, x1: number, z1: number): Solid[] {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const yaw = Math.atan2(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 2.4));
  const out: Solid[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const [px, pz] = [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f];
    out.push(cylinderAt(`${id}-post${i}`, 'prop', 'timberDark', px, pz, 0.09, 1.3));
    // Sharpened stake top.
    out.push(coneAt(`${id}-tip${i}`, 'decor', 'timberDark', px, pz, 0.09, 0.28, 1.3));
  }
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  for (const [k, y] of [[0, 0.5], [1, 0.95]] as const) {
    out.push({ id: `${id}-rail${k}`, role: 'cover', shape: 'box', material: 'timber', position: [cx, y, cz], size: [0.08, 0.12, len], rotation: [0, yaw, 0] });
  }
  return out;
}

/** A flat decor strip (road, path) from point to point, with round joints at the bends. */
function path(id: string, material: string, points: [number, number][], width: number, y = ROAD_Y): Solid[] {
  const out: Solid[] = [];
  points.forEach(([x, z], i) => {
    // Round joints only at the bends; the ends stay square.
    if (i > 0 && i < points.length - 1)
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
const fires: FireEffect[] = [];
/** Warm light inside each longhouse: it fills the doors and window gaps with firelight. */
const HEARTH_LIGHT = { color: '#ff9c4a', intensity: 14, distance: 8 };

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
  for (const [i, z] of [13, 26, 32].entries()) out.push(...pine(`ridge-pine${i}`, -48.5, z, 0.8 + (i % 2) * 0.2, RIDGE_TOP, i % 2 === 0));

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
    shields: [{ side: 'n', at: -0.25 }, { side: 'w', at: 2.2 }],
    firewood: { side: 's', at: 0 },
    barrel: { side: 'e', at: 3.0 },
    hearth: [-18, 21],
  });
  const cabinB = cabin('cabin-b', {
    x: 15,
    z: 24,
    w: 8,
    d: 6,
    doors: [{ side: 'w', at: -0.6 }, { side: 'n', at: 1.8 }],
    windows: [{ side: 'n', at: -1.8 }, { side: 'e', at: 0 }, { side: 's', at: -1.6 }, { side: 's', at: 1.8 }],
    shields: [{ side: 'n', at: 0 }, { side: 'e', at: 1.9 }],
    firewood: { side: 'w', at: 1.9 },
    barrel: { side: 'n', at: -3.3 },
    hearth: [13.6, 25.4],
  });
  out.push(...cabinA.solids, ...cabinB.solids);
  fires.push(...cabinA.fires, ...cabinB.fires);
  lights.push({ position: cabinA.light, ...HEARTH_LIGHT }, { position: cabinB.light, ...HEARTH_LIGHT });
  // Furniture inside.
  out.push(boxAt('cabin-a-table', 'prop', 'furniture', -21, 22.5, [1.8, 0.8, 1], 0.08));
  out.push(boxAt('cabin-a-bunk', 'prop', 'furniture', -23.2, 24.2, [2.2, 0.6, 1.3], 0.08));
  out.push(boxAt('cabin-b-bench', 'prop', 'furniture', 17.5, 25.6, [3, 0.5, 0.8], 0.08));

  // Stone well in the little square.
  out.push({ id: 'square', role: 'decor', shape: 'cylinder', material: 'cobble', position: [0, ROAD_Y + 0.01, 14], radius: 5, height: 0.02 });
  out.push(cylinderAt('well', 'structure', 'stone', 0, 14, 1.3, 0.9));
  out.push(cylinderAt('well-water', 'decor', 'water', 0, 14, 1.02, 0.02, 0.91));
  out.push(cylinderAt('well-post-w', 'prop', 'timberDark', -1.15, 14, 0.09, 2.3, 0.9));
  out.push(cylinderAt('well-post-e', 'prop', 'timberDark', 1.15, 14, 0.09, 2.3, 0.9));
  out.push(boxAt('well-beam', 'decor', 'timberDark', 0, 14, [2.6, 0.14, 0.14], 2.6));
  out.push(coneAt('well-roof', 'decor', 'roof', 0, 14, 1.7, 0.9, 3.15));

  // Fire pit by the square with log benches: the village's warm centre.
  out.push({ id: 'firepit', role: 'decor', shape: 'model', model: 'stone_fire_pit', position: [4.5, 0.02, 18], scale: 1.1 });
  fires.push({ kind: 'fire', position: [4.5, 0.12, 18], size: 1.3, embers: 16, color: FIRE_WARM, light: { intensity: 9, distance: 10, color: '#ff9a48' } });
  out.push({ id: 'bench-n', role: 'decor', castShadow: true, shape: 'cylinder', material: 'log', position: [4.5, 0.24, 20.1], radius: 0.24, height: 2.2, rotation: [0, 0, Math.PI / 2] });
  out.push({ id: 'bench-e', role: 'decor', castShadow: true, shape: 'cylinder', material: 'log', position: [6.7, 0.24, 17.6], radius: 0.24, height: 2.0, rotation: [Math.PI / 2, 0, 0] });

  // Banners on poles: a crossbar arm with a cloth hanging from it.
  const banner = (bid: string, bx: number, bz: number, dir: 1 | -1) => {
    out.push(cylinderAt(`${bid}-pole`, 'prop', 'timberDark', bx, bz, 0.08, 4.6));
    out.push(boxAt(`${bid}-arm`, 'decor', 'timberDark', bx + dir * 0.55, bz, [1.25, 0.08, 0.08], 4.2, { castShadow: true }));
    out.push(boxAt(`${bid}-cloth`, 'decor', 'banner', bx + dir * 0.62, bz, [0.95, 1.7, 0.04], 2.48, { castShadow: true }));
  };
  banner('banner-square', -3.3, 19.2, 1);
  banner('banner-gate', 13.9, 5.5, -1);
  banner('banner-meadow', -9, 41.6, 1);

  // Torches on posts along the road.
  for (const [i, [tx, tz]] of [[0.2, 44.5], [-9, 22]].entries()) {
    out.push(cylinderAt(`torchpost${i}`, 'prop', 'timberDark', tx, tz, 0.09, 2.2));
    out.push(cylinderAt(`torchpost${i}-head`, 'decor', 'timberDark', tx, tz, 0.13, 0.22, 2.12));
    fires.push({ kind: 'fire', position: [tx, 2.3, tz], size: 0.55, embers: 5, color: FIRE_WARM });
  }

  // Barrel stack in the paddock corner, and fallen trunks in the woods.
  out.push({ id: 'barrels-paddock', role: 'decor', castShadow: true, shape: 'model', model: 'wooden_barrels_01', position: [23.9, 0, 27.9], rotation: [0, Math.PI, 0] });
  out.push({ id: 'deadtrunk-e', role: 'decor', castShadow: true, shape: 'model', model: 'dead_tree_trunk_02', position: [44, 0.1, 28], rotation: [0, 0.4, 0] });
  out.push({ id: 'deadtrunk-w', role: 'decor', castShadow: true, shape: 'model', model: 'dead_tree_trunk_02', position: [-33, 0.1, 46], rotation: [0, 1.2, 0] });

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
  out.push(boxAt('tower-floor', 'ground', 'stoneFloor', gx, 0, [gw, -BED, CREEK * 2], BED));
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
  // A tall, steep spire so the lookout reads as a watchtower from across the valley.
  out.push(coneAt('tower-roof', 'structure', 'roof', 18.3, 0, 5.6, 4.6, DECK + 3.1));
  // A lantern hanging under the lookout roof; its flame lights the deck.
  out.push(cylinderAt('tower-lantern-rope', 'decor', 'rope', 18.3, 0, 0.02, 0.75, DECK + 2.6));
  out.push({ id: 'tower-lantern', role: 'decor', shape: 'model', model: 'wooden_lantern_01', position: [18.3, DECK + 2.1, 0], scale: 1.3 });
  fires.push({ kind: 'fire', position: [18.3, DECK + 2.24, 0], size: 0.22, color: FIRE_WARM, light: { intensity: 16, distance: 10, color: '#ffae5c' } });
  // Torches beside both gatehouse doors, and one lighting the covered crossing.
  for (const sz of [-1, 1]) for (const dx of [-1.45]) {
    const tz = sz * (gd / 2 + 0.12);
    const tag = `${sz > 0 ? 's' : 'n'}${dx > 0 ? 'e' : 'w'}`;
    out.push(cylinderAt(`gate-torch${tag}`, 'decor', 'timberDark', gx + dx, tz, 0.05, 0.55, 1.75));
    out.push(boxAt(`gate-torch${tag}-bracket`, 'decor', 'iron', gx + dx, sz * (gd / 2 + 0.06), [0.06, 0.06, 0.14], 1.91));
    fires.push({ kind: 'fire', position: [gx + dx, 2.29, tz], size: 0.45, embers: 4, color: FIRE_WARM });
  }
  out.push(cylinderAt('gate-torch-inside', 'decor', 'timberDark', gx - gw / 2 + 0.62, 0, 0.05, 0.55, 1.75));
  out.push(boxAt('gate-torch-inside-bracket', 'decor', 'iron', gx - gw / 2 + 0.56, 0, [0.14, 0.06, 0.06], 1.91));
  fires.push({ kind: 'fire', position: [gx - gw / 2 + 0.62, 2.29, 0], size: 0.45, embers: 4, color: FIRE_WARM, light: { intensity: 7, distance: 8, color: '#ff9a48' } });

  return out;
}

// ---------------------------------------------------------------------------------------------
// Backdrop: snow-capped peaks, foothills and tree lines beyond the walls (decor only)
// ---------------------------------------------------------------------------------------------

function backdrop(): Solid[] {
  const r = seededRandom(4471);
  const out: Solid[] = [];
  let n = 0;
  const peak = (x: number, z: number, radius: number, height: number) => {
    const id = `peak${n++}`;
    out.push(coneAt(id, 'decor', 'peak', x, z, radius, height, -2));
    // The snow cover whitens the upper slopes; this draw only keeps the seeded sequence stable.
    r();
  };
  // East and west ranges.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const z = -110 + i * 27 + (r() - 0.5) * 10;
      peak(side * (78 + r() * 14), z, 20 + r() * 10, 38 + r() * 26);
      peak(side * (120 + r() * 25), z + 13, 30 + r() * 12, 60 + r() * 30);
    }
  }
  // The pass continues north and south: lower, distant summits.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) peak(-60 + i * 40 + (r() - 0.5) * 12, side * (125 + r() * 20), 26 + r() * 10, 45 + r() * 20);
  }
  // Two staggered rows of slim spruce silhouettes just past the north and south walls, layering into
  // the fog, and a row on the cliff tops.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 21; i++) {
      const x = -52 + i * 5.2 + (r() - 0.5) * 2;
      const z = side * (59 + r() * 9);
      const s = 1 + r() * 0.8;
      out.push(coneAt(`treeline${n++}`, 'decor', 'pine', x, z, 1.9 * s, 9 * s, 0));
      out.push(coneAt(`treeline${n++}`, 'decor', 'pine', x + 2.6, side * (Math.abs(z) + 6 + (i % 3) * 2), 2.2 * s, 11 * s, 0));
    }
    for (let i = 0; i < 12; i++) {
      const z = -54 + i * 9.6 + (r() - 0.5) * 3;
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
const firesSouth = [...fires];
for (const f of firesSouth) fires.push({ ...f, position: [f.position[0], f.position[1], -f.position[2]] });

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
  // Team Splat: Pink starts in the south meadow, Teal in the north.
  { id: `spawn-a${i + 1}`, position: [x, 0, z] as Vec3, yaw: 0, team: 'pink' as const },
  { id: `spawn-b${i + 1}`, position: [x, 0, -z] as Vec3, yaw: Math.PI, team: 'teal' as const },
]);

/** Both halves' rectangles for a south-half rect [x0, z0, x1, z1]. */
const bothHalves = (r: [number, number, number, number]): [number, number, number, number][] => [r, [r[0], -r[3], r[2], -r[1]]];
const TRAIL_CLEAR = [...bothHalves([34.4, 2, 37.6, 22]), ...bothHalves([30, 20, 37, 36]), ...bothHalves([14, 33, 31, 47])];
const ROAD_CLEAR = [...bothHalves([-8.5, 4, 5.5, 59])];

const scatter: ScatterDef[] = [
  // Snow-dusted stones among the trees and along the cliff feet (rigid, no shadows).
  {
    model: 'rock_moss_set_01#rock_moss_set_01_rock05',
    cellSize: 36,
    areas: [...bothHalves([26, 6, 50, 52]), ...bothHalves([-41, 6, -26, 52]), ...bothHalves([-54, 6, -50, 52]), ...bothHalves([50, 6, 54, 52])],
    count: 150,
    seed: 11,
    scale: [0.35, 0.9],
    tint: '#b4bac2',
    colorJitter: 0.12,
    sway: 0,
    avoid: TRAIL_CLEAR,
    maxHeight: 0.5,
  },
  // Dry grass tufts poking through the snow in the meadows and village.
  {
    model: 'grass_medium_01#grass_medium_01_tall_a_LOD0',
    cellSize: 32,
    areas: [...bothHalves([-40, 5, 50, 55])],
    count: 500,
    seed: 5,
    scale: [1.6, 2.6],
    tint: '#d8c49a',
    colorJitter: 0.2,
    sway: 0.6,
    maxHeight: 0.2,
    maxDistance: 32,
    avoid: [...ROAD_CLEAR],
  },
];

/**
 * Paint targets: balloons over the south meadow, road and square (in view from the south spawns, which face
 * north up the road), two over the creek and two on the north bank; practice buddies on the meadow and road.
 */
const targets: TargetDef[] = [
  { kind: 'balloon', position: [-3, 2.2, 44] },
  { kind: 'balloon', position: [4, 2.6, 45] },
  { kind: 'balloon', position: [-9, 2.4, 36] },
  { kind: 'balloon', position: [8, 3.0, 36] },
  { kind: 'balloon', position: [-2, 2.0, 30] },
  { kind: 'balloon', position: [10, 2.8, 26] },
  { kind: 'balloon', position: [-6, 2.3, 20] },
  { kind: 'balloon', position: [5, 2.6, 18] },
  { kind: 'balloon', position: [-12, 2.2, 14] },
  { kind: 'balloon', position: [0, 1.4, 1] },
  { kind: 'balloon', position: [-4, 2.4, -20] },
  { kind: 'balloon', position: [6, 2.8, -30] },
  { kind: 'buddy', position: [-8, 0, 43], yaw: Math.PI },
  { kind: 'buddy', position: [7, 0, 40], yaw: Math.PI },
  { kind: 'buddy', position: [2, 0, 28], yaw: Math.PI },
];


/**
 * Step 2.6 pickup spots: mirrored pairs (one on each team's half) across the lanes, between the bases and the middle;
 * the gear named here sits on its spot at the start, then everything comes back at random free spots.
 */
const pickups: PickupSpot[] = [
  { position: [-48.5, 3, 9.5], gear: 'waterBalloons' },
  { position: [-48.5, 3, -9.5], gear: 'waterBalloons' },
  { position: [-16.5, 0, 9.5], gear: 'bloopPump' },
  { position: [-16.5, 0, -9.5], gear: 'hoseSprayer' },
  { position: [19.5, 0, 9.5], gear: 'rapidSplatter' },
  { position: [19.5, 0, -9.5], gear: 'longDrip' },
  { position: [47.5, 0, 32.5], gear: 'splatMine' },
  { position: [47.5, 0, -32.5], gear: 'popShield' },
  { position: [1.5, 0, 32.5] },
  { position: [1.5, 0, -32.5] },
  { position: [-32.5, 0, 31.5] },
  { position: [-32.5, 0, -31.5] },
];

export const villageMap: GameMap = {
  id: 'village',
  name: 'Mountain Pass',
  description: 'Snowbound longhouse village and frozen creek in a wooded mountain pass.',
  size: SIZE,
  materials: {
    boundary: { color: '#000000' },
    // Ground: trodden snow on the banks, a gravel creek bed with drifts, muddy slush on the paths.
    grass: { color: '#f6f8fc', texture: { set: 'snow_field_aerial', tile: 44 }, cover: false },
    gravel: { color: '#b4b0aa', texture: { set: 'river_small_rocks' }, cover: 0.42 },
    dirt: { color: '#8a7462', texture: { set: 'stony_dirt_path', tile: 2.4 }, cover: 0.03 },
    cobble: { color: '#b8b4ae', texture: { set: 'medieval_wall_01', tile: 2.2 }, cover: 0.3 },
    rock: { color: '#b8bcc2', texture: { set: 'rock_wall_02', tile: 3.5, normalScale: 1.4 }, cover: 0.62 },
    rockDark: { color: '#8a8f96', texture: { set: 'rock_wall_02', tile: 4.5, normalScale: 1.4 }, cover: 0.62 },
    stone: { color: '#a29e98', texture: { set: 'medieval_wall_01', tile: 2.2 } },
    stoneFloor: { color: '#a29e98', texture: { set: 'medieval_wall_01', tile: 2.2 }, cover: false },
    stoneBase: { color: '#a8a49e', texture: { set: 'medieval_wall_01', tile: 1.8 }, cover: 0.7 },
    // Old, dark, weathered timber.
    timber: { color: '#6e5444', texture: { set: 'wooden_rough_planks', tile: 2.2 }, cover: 0.4 },
    timberDark: { color: '#7c6858', texture: { set: 'weathered_planks', tile: 1.6 } },
    floor: { color: '#9a8270', texture: { set: 'weathered_planks', tile: 1.6 }, cover: false },
    furniture: { color: '#8a7262', texture: { set: 'weathered_planks', tile: 1.2 }, cover: false },
    log: { color: '#a89888', texture: { set: 'tree_bark_03', tile: 1.2 }, cover: 0.22 },
    firewood: { color: '#c0a890', texture: { set: 'tree_bark_03', tile: 0.6 }, cover: 0.55 },
    roof: { color: '#9a8a72', texture: { set: 'thatch_roof_angled', tile: 1.3, normalScale: 1.5 }, cover: 0.26 },
    roofPlanks: { color: '#8e7c6c', texture: { set: 'roof_planks', tile: 1.5 }, cover: 0.55 },
    // A faint film of firelight in the window gaps: warm from outside, still see-through.
    windowGlow: { color: '#ffb468', emissive: '#ff9038', emissiveIntensity: 2.2, opacity: 0.15, cover: false },
    iron: { color: '#2a2826', roughness: 0.6, metalness: 0.6 },
    bark: { color: '#c8c0b8', texture: { set: 'tree_bark_03', tile: 1.2 } },
    // Spruce needles: near-black green so the snow on each tier reads.
    pine: { color: '#223228', texture: { set: 'forrest_ground_01', tile: 1.6, normalScale: 2 }, cover: 0.42 },
    // Stacked supply crates (the old hay bales' cover boxes).
    hay: { color: '#f0d8bc', texture: { set: 'weathered_planks', tile: 1.1 }, cover: 0.4 },
    barrel: { color: '#a07e60', texture: { set: 'weathered_planks', tile: 0.8 }, cover: 0.4 },
    crate: { color: '#b49478', texture: { set: 'weathered_planks', tile: 0.9 } },
    rope: { color: '#8a7a62' },
    banner: { color: '#7a2a22', roughness: 0.95, cover: false },
    water: { color: '#a8b8c4', roughness: 0.25 },
    peak: { color: '#8a929c', texture: { set: 'rock_wall_02', tile: 16, normalScale: 2 }, cover: 0.56 },
    spawn: { color: '#7fc8ff', emissive: '#7fc8ff', emissiveIntensity: 0.5, opacity: 0.7, cover: false },
  },
  theme: {
    // Overcast winter afternoon: flat grey-blue sky, soft cold light, exponential snow haze.
    sky: '#90a0b6',
    fog: { color: '#93a2b8', near: 30, far: 220, density: 0.02 },
    hemisphere: { sky: '#b8c6da', ground: '#606878', intensity: 0.5 },
    sun: { position: [70, 140, 50], color: '#c8d6ea', intensity: 0.6 },
    environment: { hdri: 'forest', intensity: 0.32 },
    post: { aoIntensity: 2.0, bloomIntensity: 0.45, bloomThreshold: 0.85, vignette: 0.38, saturation: 0 },
    pointLights: lights,
    cover: {
      set: 'snow_02',
      amount: 0.5,
      tint: '#f2f5fa',
      sharpness: 4,
      noiseScale: 2.5,
      models: ['rock_face_02', 'mountainside', 'tree_stump_01', 'dead_tree_trunk_02', 'wooden_barrels_01', 'rock_moss_set_01'],
    },
    particles: { kind: 'snow', count: 4500, wind: [0.9, 0.3], area: 40 },
  },
  scatter,
  effects: fires,
  solids,
  spawnPoints,
  targets,
  pickups,
};
