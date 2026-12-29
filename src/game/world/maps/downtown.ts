import { Euler, Quaternion, Vector3 } from 'three';
import { boundary, boxAt, cylinderAt, groundSlab, ramp, seededRandom } from '../mapBuilders';
import type { EffectDef, GameMap, GrassFieldDef, ModelSolid, PointLightDef, Rect, ScatterDef, Solid, SolidRole, Vec3, PickupSpot } from '../mapTypes';

/**
 * Downtown Ruins: a wrecked city centre, years abandoned and going green, on a hazy afternoon. Teams spawn in the south and north
 * plazas (z = ±49) and fight across a 110 m square.
 *
 * Lanes (north-south): the main AVENUE (x -9..9) with the bus on its side at dead centre; the WEST
 * ALLEY (x -46..-38) and the EAST ALLEY (x 38..46) as flanks. The CROSS STREET (z -5..5) is the
 * contested middle that links all three. Four city blocks sit between the lanes, laid out with
 * 180° point symmetry so neither team is favoured:
 *  - NW / SE: office towers whose ground-floor lobbies cut through from alley to avenue.
 *  - SW: a half-collapsed shop; stairs lead to a broken first floor overlooking the avenue.
 *  - NE: a parking structure; an outside ramp and inside stairs lead to the roof deck.
 * Sightlines: the bus, rubble piles and staggered cars stop any clean spawn-to-spawn shot.
 */
const SIZE = 110;
const KERB = 0.18; // sidewalk height; also the base of every building on a block
const FLOOR2 = KERB + 3.9; // walkable top of the shop's first floor and the parking deck
const WALL_T = 0.4;

// ---------------------------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------------------------

const Y_AXIS = new Vector3(0, 1, 0);

/**
 * Places a group authored around a local origin at (cx, cz), turned by `yaw` about y, and prefixes
 * its ids. Rotated parts keep their own tilt (composed with the yaw). Unrotated parts turned by a
 * multiple of 90° stay unrotated (boxes swap their x/z size) so their surfaces stay exactly flat.
 */
function place(prefix: string, cx: number, cz: number, yaw: number, parts: Solid[]): Solid[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const quarter = Math.abs(c) < 1e-9;
  const half = Math.abs(s) < 1e-9;
  const qYaw = new Quaternion().setFromAxisAngle(Y_AXIS, yaw);
  return parts.map((p) => {
    const [x, y, z] = p.position;
    const out = { ...p, id: `${prefix}-${p.id}`, position: [cx + x * c + z * s, y, cz - x * s + z * c] as Vec3 };
    if (!p.rotation && half) return out;
    if (!p.rotation && quarter) {
      if (out.shape === 'box') out.size = [out.size[2], out.size[1], out.size[0]];
      return out;
    }
    const q = new Quaternion().setFromEuler(new Euler(...(p.rotation ?? [0, 0, 0])));
    q.premultiply(qYaw);
    const e = new Euler().setFromQuaternion(q, 'XYZ');
    return { ...out, rotation: [e.x, e.y, e.z] as Vec3 };
  });
}

/** Collider only: keeps a primitive's exact blocking shape under a detailed model that draws the visuals. */
const hide = (s: Solid): Solid => ({ ...s, invisible: true });

/** A detailed model whose origin is the centre of its base. Decor models have no collider. */
function model(
  id: string,
  name: string,
  role: SolidRole,
  position: Vec3,
  yaw = 0,
  scale = 1,
  extra: Partial<Pick<ModelSolid, 'rotation' | 'dynamic' | 'collider' | 'castShadow'>> = {},
): ModelSolid {
  return { id, role, shape: 'model', model: name, position, rotation: yaw ? [0, yaw, 0] : undefined, scale, ...extra };
}

/** Mirror a group through the map centre (the 180° point symmetry between the two halves). */
const mirror = (prefix: string, parts: Solid[]) => place(prefix, 0, 0, Math.PI, parts);

/** Box from min/max corners; handy for walls and slabs laid out by their edges. */
function boxSpan(id: string, role: SolidRole, material: string, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): Solid {
  return boxAt(id, role, material, (x0 + x1) / 2, (z0 + z1) / 2, [x1 - x0, y1 - y0, z1 - z0], y0);
}

/** An opening in a wall: `from`/`to` along the wall, `bottom`/`top` measured from the wall base. */
interface Gap {
  from: number;
  to: number;
  bottom?: number;
  top: number;
}

/**
 * A wall with door and window openings, cut into full-height segments plus sills and lintels.
 * `axis: 'x'` runs along x at z = `at`; `axis: 'z'` runs along z at x = `at`.
 */
function wall(
  id: string,
  material: string,
  axis: 'x' | 'z',
  at: number,
  a0: number,
  a1: number,
  base: number,
  height: number,
  gaps: Gap[] = [],
  thickness = WALL_T,
): Solid[] {
  const out: Solid[] = [];
  const seg = (from: number, to: number, y0: number, y1: number) => {
    if (to - from < 0.01 || y1 - y0 < 0.01) return;
    const n = out.length;
    out.push(
      axis === 'x'
        ? boxSpan(`${id}-${n}`, 'structure', material, from, to, at - thickness / 2, at + thickness / 2, base + y0, base + y1)
        : boxSpan(`${id}-${n}`, 'structure', material, at - thickness / 2, at + thickness / 2, from, to, base + y0, base + y1),
    );
  };
  let cursor = a0;
  for (const g of [...gaps].sort((a, b) => a.from - b.from)) {
    seg(cursor, g.from, 0, height);
    seg(g.from, g.to, 0, g.bottom ?? 0);
    seg(g.from, g.to, g.top, height);
    cursor = g.to;
  }
  seg(cursor, a1, 0, height);
  return out;
}

/** The four walls of a rectangular room. x-walls span the corners so the corners close cleanly. */
function room(
  id: string,
  material: string,
  [x0, x1, z0, z1]: [number, number, number, number],
  base: number,
  height: number,
  gaps: { north?: Gap[]; south?: Gap[]; west?: Gap[]; east?: Gap[] },
): Solid[] {
  const t = WALL_T / 2;
  return [
    ...wall(`${id}-n`, material, 'x', z0, x0 - t, x1 + t, base, height, gaps.north),
    ...wall(`${id}-s`, material, 'x', z1, x0 - t, x1 + t, base, height, gaps.south),
    ...wall(`${id}-w`, material, 'z', x0, z0 + t, z1 - t, base, height, gaps.west),
    ...wall(`${id}-e`, material, 'z', x1, z0 + t, z1 - t, base, height, gaps.east),
  ];
}

/** Continuous dark ribbon windows, one per floor, for plainer concrete blocks (cheaper than panes). */
function windowBands(id: string, normal: '+x' | '-x' | '+z' | '-z', at: number, a0: number, a1: number, y0: number, y1: number, floorH = 3.6): Solid[] {
  const out: Solid[] = [];
  const offset = at + (normal[0] === '+' ? 0.03 : -0.03);
  const len = a1 - a0 - 1.6;
  if (len < 1) return out;
  const mid = (a0 + a1) / 2;
  let n = 0;
  for (let y = y0; y + 1.4 <= y1; y += floorH) {
    const size: Vec3 = normal[1] === 'x' ? [0.04, 1.4, len] : [len, 1.4, 0.04];
    out.push(normal[1] === 'x' ? boxAt(`${id}-${n++}`, 'decor', 'window', offset, mid, size, y) : boxAt(`${id}-${n++}`, 'decor', 'window', mid, offset, size, y));
  }
  return out;
}

/**
 * A tumble of tilted concrete chunks around (cx, cz), highest in the middle. Solid cover. With
 * `slab`, a broken wall panel stands propped up in the pile, tall enough to block sight.
 */
function rubblePile(id: string, cx: number, cz: number, radius: number, count: number, peak: number, seed: number, slab = false): Solid[] {
  const rand = seededRandom(seed);
  const out: Solid[] = [
    // A low core so the pile reads as one mound rather than loose boxes.
    boxAt(`${id}-core`, 'cover', 'rubble', cx, cz, [radius * 1.2, peak * 0.45, radius * 1.2], 0, { rotation: [0, rand() * Math.PI, 0] }),
  ];
  if (slab)
    out.push(boxAt(`${id}-slab`, 'cover', 'concrete', cx, cz, [radius * 1.5, 3.2, 0.4], -0.3, { rotation: [0.3, (rand() - 0.5) * 0.6, 0.05] }));
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(rand()) * radius;
    const a = rand() * Math.PI * 2;
    const s = 0.5 + rand() * 1.3;
    const lift = Math.max(0, peak * (1 - r / radius) - s * 0.3);
    out.push(
      boxAt(`${id}-${i}`, 'cover', i % 3 === 0 ? 'concrete' : 'rubble', cx + Math.cos(a) * r, cz + Math.sin(a) * r, [s, s * (0.35 + rand() * 0.4), s * (0.6 + rand() * 0.6)], lift * rand(), {
        rotation: [(rand() - 0.5) * 0.8, rand() * Math.PI, (rand() - 0.5) * 0.8],
      }),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Street props (authored around their own origin, then `place`d)
// ---------------------------------------------------------------------------------------------

/**
 * A wrecked car, 4.2 m long along local z. `burnt` cars are a rusted shell on old tyres; the others
 * are abandoned under a dust cover (a detailed model over the same invisible body/cabin colliders).
 */
function car(burnt = true): Solid[] {
  // Old tyre model: 0.6 m across, axle along its local z; turned so the axle runs along x.
  const wheel = (id: string, x: number, z: number): Solid => ({ ...model(id, 'old_tyre', 'decor', [x, 0.33, z], Math.PI / 2, 1.1), castShadow: false });
  if (!burnt)
    return [
      // Colliders fitted to the model at 1.05 scale: a full-length body to the bonnet line, the cabin hump to the roof (1.48 m).
      hide(boxAt('body', 'prop', 'paint2', 0, 0.02, [1.86, 0.95, 4.55])),
      hide(boxAt('cabin', 'prop', 'paint2', 0, -0.42, [1.76, 0.53, 1.9], 0.95)),
      model('covered', 'covered_car', 'decor', [-0.05, 0, 0], 0, 1.05, { castShadow: true }),
    ];
  return [
    boxAt('body', 'prop', 'rust', 0, 0, [1.9, 0.8, 4.2], 0.28),
    boxAt('cabin', 'prop', 'soot', 0, -0.2, [1.66, 0.62, 2.1], 1.08),
    wheel('w1', -0.86, 1.35),
    wheel('w2', 0.86, 1.35),
    wheel('w3', -0.86, -1.35),
    wheel('w4', 0.86, -1.35),
  ];
}

/** A city bus lying on its side: 11 m long along local x, 2.5 m tall, roof facing -z. */
function bus(): Solid[] {
  // Old tyre model (axle along its local z, which is already the bus's up-facing side), centred on the axle.
  const wheel = (id: string, x: number, y: number): Solid => ({ ...model(id, 'old_tyre', 'decor', [x, y, 1.62], 0, 1.67), castShadow: false });
  return [
    boxAt('body', 'cover', 'bus', 0, 0, [11, 2.5, 3]),
    // The window side now faces the sky; front and rear windscreens on the ends.
    boxAt('windows', 'decor', 'window', 0, -0.45, [9.6, 0.04, 1.1], 2.505),
    boxAt('stripe', 'decor', 'soot', 0, 0.75, [10.4, 0.04, 0.25], 2.505),
    boxAt('front', 'decor', 'window', 5.52, -0.4, [0.04, 2.0, 1.4], 0.25),
    boxAt('rear', 'decor', 'window', -5.52, -0.6, [0.04, 1.4, 0.9], 0.6),
    wheel('w1', 3.6, 0.45),
    wheel('w2', 3.6, 2.05),
    wheel('w3', -3.4, 0.45),
    wheel('w4', -3.4, 2.05),
  ];
}

/** Concrete jersey barrier, 3 m long along local x: two barrier models over the original colliders. */
const jersey = (): Solid[] => [
  hide(boxAt('base', 'cover', 'barrier', 0, 0, [3, 0.5, 0.7])),
  hide(boxAt('top', 'cover', 'barrier', 0, 0, [3, 0.45, 0.32], 0.5)),
  model('m1', 'concrete_road_barrier', 'decor', [-0.76, 0, -0.03], 0, 1.1, { castShadow: true }),
  model('m2', 'concrete_road_barrier', 'decor', [0.76, 0, -0.03], 0, 1.1, { castShadow: true }),
];

const LAMP_SCALE = 1.65; // the lamp model is 3.9 m tall; the colliders were authored for a 6.5 m pole

/** Street light, standing (arm toward +x) or toppled flat along local +x. */
function streetLight(toppled = false): Solid[] {
  if (!toppled)
    return [
      hide(cylinderAt('pole', 'prop', 'metal', 0, 0, 0.12, 6.5)),
      model('lamp', 'street_lamp_01', 'decor', [0, 0, 0], 0, LAMP_SCALE, { castShadow: false }),
    ];
  return [
    // Lying along +x with the cross-arm flat, its lantern resting on the ground (drawn up to 0.63 m).
    hide({ id: 'pole', role: 'prop', shape: 'cylinder', material: 'metal', position: [3.3, 0.31, 0], radius: 0.22, height: 6.4, rotation: [0, 0, Math.PI / 2] }),
    hide(boxAt('lantern', 'prop', 'metal', 6.15, 0, [0.9, 0.63, 0.63])),
    boxAt('base', 'prop', 'metal', 0, 0, [0.5, 0.35, 0.5]),
    model('lamp', 'street_lamp_01', 'decor', [0.1, 0.31, 0], 0, LAMP_SCALE, { rotation: [Math.PI / 2, 0, -Math.PI / 2], castShadow: false }),
  ];
}

const dumpster = (): Solid[] => [
  boxAt('bin', 'prop', 'dumpster', 0, 0, [2, 1.3, 1.2]),
  boxAt('lid', 'decor', 'dumpster', 0, -0.3, [2.04, 0.06, 1.0], 1.38, { rotation: [-0.5, 0, 0] }),
  // Bin bags spilling out beside it (purely visual).
  model('bag-1', 'trashbag', 'decor', [1.35, 0, 0.25], 0.4),
  model('bag-2', 'trashbag', 'decor', [1.5, 0, -0.35], 2.1, 0.9),
  model('bag-3', 'trashbag', 'decor', [-1.3, 0, 0.45], 1.2, 1.1),
];

/** Burned-out newspaper kiosk: a solid booth with a roof overhang. */
const kiosk = (): Solid[] => [
  boxAt('booth', 'structure', 'dumpster', 0, 0, [2.2, 2.5, 2.6], KERB),
  boxAt('roof', 'decor', 'soot', 0, 0, [2.8, 0.15, 3.2], KERB + 2.5),
  boxAt('hatch', 'decor', 'window', 1.12, 0, [0.04, 0.9, 1.8], KERB + 1.1),
];

/** Delivery van, 5 m long along local z. */
const van = (): Solid[] => [
  boxAt('body', 'prop', 'paint2', 0, 0, [2.0, 2.1, 5.0], 0.3),
  boxAt('screen', 'decor', 'window', 0, -2.52, [1.7, 0.8, 0.04], 1.4),
  ...car().filter((p) => p.id.startsWith('w')).map((w) => ({ ...w, position: [w.position[0] * 1.1, w.position[1], w.position[2] * 1.3] as Vec3 })),
];

/** Box truck, 7 m long along local z: tall enough to block sight down an alley. */
const truck = (): Solid[] => [
  boxAt('cargo', 'prop', 'barrier', 0, 0.9, [2.4, 2.6, 5.0], 0.5),
  boxAt('cab', 'prop', 'rust', 0, -2.6, [2.3, 1.9, 1.9], 0.4),
  boxAt('cab-glass', 'decor', 'window', 0, -3.57, [1.9, 0.7, 0.04], 1.45),
  ...car().filter((p) => p.id.startsWith('w')).map((w) => ({ ...w, position: [w.position[0] * 1.3, w.position[1], w.position[2] * 1.9] as Vec3 })),
];

/** Bus shelter on a sidewalk: posts, roof and a scorched back panel (local z is its length). */
const busShelter = (): Solid[] => [
  boxAt('back', 'cover', 'soot', 0.7, 0, [0.12, 2.2, 3.6], KERB + 0.1),
  boxAt('roof', 'prop', 'metal', 0, 0, [1.6, 0.12, 3.8], KERB + 2.4),
  ...[-1.75, 1.75].map((z, i) => boxAt(`post-${i}`, 'prop', 'metal', 0.7, z, [0.1, 2.4, 0.1], KERB)),
  boxAt('bench', 'decor', 'metal', 0.4, 0, [0.4, 0.08, 2.4], KERB + 0.45),
];

/** A billboard torn off a roof, lying propped on its frame across the avenue's edge (local x is its length). */
const billboard = (): Solid[] => [
  boxAt('panel', 'cover', 'soot', 0, 0, [6, 2.8, 0.25], 0.2, { rotation: [0.28, 0, 0] }),
  boxAt('face', 'decor', 'tarp', 0, -0.17, [5.6, 2.4, 0.04], 0.38, { rotation: [0.28, 0, 0] }),
  boxAt('leg-a', 'prop', 'metal', -2.2, 0.6, [0.16, 0.16, 1.6], 0, { rotation: [-0.3, 0, 0] }),
  boxAt('leg-b', 'prop', 'metal', 2.2, 0.6, [0.16, 0.16, 1.6], 0, { rotation: [-0.3, 0, 0] }),
];

const barrelFire = (): Solid[] => [model('barrel', 'Barrel_01', 'prop', [0, 0, 0], 0, 1.1)];

/** Steel drum, dynamic so it can be knocked over (collides as its box). */
const barrel = (id: string, x: number, z: number, base = 0.1, yaw = 0): Solid => model(id, 'Barrel_01', 'prop', [x, base, z], yaw, 1.1, { dynamic: true });

// ---------------------------------------------------------------------------------------------
// Overgrown-city dressing: framed windows, ivy, power lines, traffic lights, small trees
// ---------------------------------------------------------------------------------------------

const FACADE = 'modular_urban_apartments_facade#';
const POLES = 'modular_electricity_poles#';

/** Yaw that turns a kit piece's front (+z) to face `normal`. */
const faceYaw = (normal: '+x' | '-x' | '+z' | '-z') => ({ '+z': 0, '+x': Math.PI / 2, '-z': Math.PI, '-x': -Math.PI / 2 })[normal];

/**
 * A framed sash window from the apartment facade kit on a flat wall: the kit frame and sill stand
 * proud of the face and a dark pane box fills the opening (the kit's own glass is see-through and
 * would show the wall behind). `a` is the window centre along the wall, `y` the bottom of the frame.
 */
function framedWindow(id: string, normal: '+x' | '-x' | '+z' | '-z', at: number, a: number, y: number): Solid[] {
  const sign = normal[0] === '+' ? 1 : -1;
  const alongX = normal[1] === 'z';
  // The piece's window centre sits 1.5 m along its local -x from its origin. Turned to face +x, local
  // -x points along world +z (and along -z when facing -x); facing +z it stays -x, facing -z it is +x.
  const yaw = faceYaw(normal);
  const off = 1.5;
  const ox = alongX ? a + (normal === '+z' ? off : -off) : at;
  const oz = alongX ? at : a + (normal === '+x' ? -off : off);
  const pane: Vec3 = alongX ? [0.92, 1.95, 0.04] : [0.04, 1.95, 0.92];
  const px = alongX ? a : at + sign * 0.02;
  const pz = alongX ? at + sign * 0.02 : a;
  return [
    boxAt(`${id}-pane`, 'decor', 'window', px, pz, pane, y + 0.2),
    model(`${id}-frame`, `${FACADE}window_centered_small_01`, 'decor', [ox, y, oz], yaw, 1, { castShadow: false }),
  ];
}

const IVY = ['fern_02#fern_02_d', 'fern_02#fern_02_a'];

/**
 * Ivy on a wall facing +x at x = `at`: low fern pieces stood flat against the face (fronds parallel to
 * the wall, 5 cm off it) in `rows` staggered rows under `top`, centred at `z`. Decor.
 */
function wallGreen(id: string, at: number, z: number, top: number, cols: number, rows: number, rand: () => number): Solid[] {
  const out: Solid[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols - (r % 2); c++)
      out.push(
        model(`${id}-${r}-${c}`, IVY[(r + c) % 2], 'decor', [at + 0.05, top - 0.55 - r * 0.95 + (rand() - 0.5) * 0.3, z + (c - (cols - 1 - (r % 2)) / 2) * 1.2 + (rand() - 0.5) * 0.3], 0, 2.4 + rand() * 0.7, {
          // Up (+y) turned to face out of the wall (+x), then spun about the wall normal.
          rotation: [rand() * Math.PI * 2, 0, -Math.PI / 2],
          castShadow: false,
        }),
      );
  return out;
}

/** wallGreen on a wall facing `normal` whose face is at `at`, centred at `a` along it. */
function greenOn(id: string, normal: '+x' | '-x' | '+z' | '-z', at: number, a: number, top: number, cols: number, rows: number, rand: () => number): Solid[] {
  const yaw = { '+x': 0, '-x': Math.PI, '+z': -Math.PI / 2, '-z': Math.PI / 2 }[normal];
  const [cx, cz] = normal[1] === 'x' ? [at, a] : [a, at];
  return place(id, cx, cz, yaw, wallGreen('g', 0, 0, top, cols, rows, rand));
}

/** A wooden utility pole with a cross-arm of insulators on top (arm along local x). */
const POLE_H = 8.4; // pole_large is 7 m; scaled 1.2
function utilityPole(transformer = false): Solid[] {
  const out: Solid[] = [
    model('pole', `${POLES}pole_large`, 'prop', [0, 0, 0], 0, 1.2, { castShadow: true }),
    model('arm', `${POLES}connection_large_01`, 'decor', [0, POLE_H - 0.5, 0], 0, 1.2, { castShadow: false }),
  ];
  if (transformer) out.push(model('xfmr', `${POLES}transformer_01`, 'decor', [0, POLE_H - 2.2, 0.1], 0, 1.4, { castShadow: false }));
  return out;
}

/** Point `t` (0..1) along a cable from a to b that sags by `sag` in the middle. */
const cablePoint = (a: Vec3, b: Vec3, sag: number, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), a[2] + (b[2] - a[2]) * t];

/** A sagging cable from a to b, drawn as `segments` thin straight pieces along a parabola. Decor. */
function wire(id: string, a: Vec3, b: Vec3, sag: number, segments = 3): Solid[] {
  const out: Solid[] = [];
  for (let i = 0; i < segments; i++) {
    const p = cablePoint(a, b, sag, i / segments);
    const q = cablePoint(a, b, sag, (i + 1) / segments);
    const d = new Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const len = d.length();
    const quat = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), d.normalize());
    const e = new Euler().setFromQuaternion(quat, 'XYZ');
    out.push({
      id: `${id}-${i}`,
      role: 'decor',
      shape: 'box',
      material: 'soot',
      position: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2],
      size: [len + 0.02, 0.035, 0.035],
      rotation: [e.x, e.y, e.z],
      castShadow: false,
    });
  }
  return out;
}

/** Fern tufts hanging upside-down off a cable at the given fractions along it. Decor. */
const cableWeeds = (id: string, a: Vec3, b: Vec3, sag: number, ts: number[]): Solid[] =>
  ts.map((t, i) => model(`${id}-${i}`, 'fern_02#fern_02_d', 'decor', cablePoint(a, b, sag, t), 0, 1.6, { rotation: [Math.PI, i * 1.7, 0], castShadow: false }));

/** World position of one end of a pole's cross-arm (side -1 or 1) for a pole at (x, z) whose arm runs along x. */
const armTip = (x: number, z: number, side: number): Vec3 => [x + side * 0.55, POLE_H - 0.42, z];

/**
 * A dead traffic light on the corner: pole, a mast arm over the road along local +x, two signal
 * heads and a street-name sign. Only the pole collides.
 */
function trafficLight(reach = 6.5): Solid[] {
  const out: Solid[] = [
    cylinderAt('pole', 'prop', 'metal', 0, 0, 0.13, 6.2, 0),
    boxAt('arm', 'decor', 'metal', reach / 2, 0, [reach, 0.16, 0.16], 5.8),
    boxAt('brace', 'decor', 'metal', 1.2, 0, [2.6, 0.08, 0.08], 5.1, { rotation: [0, 0, 0.42] }),
    boxAt('name', 'decor', 'dumpster', 0.75, 0, [1.3, 0.28, 0.04], 5.2),
    boxAt('ped', 'decor', 'soot', 0.24, 0, [0.3, 0.42, 0.3], 2.9),
  ];
  for (const [i, x] of [reach * 0.55, reach - 0.3].entries()) {
    out.push(boxAt(`head-${i}`, 'decor', 'soot', x, 0, [0.38, 1.05, 0.34], 4.7));
    out.push(boxAt(`lens-${i}`, 'decor', 'rust', x, 0.18, [0.2, 0.2, 0.02], 5.45 - i * 0.66));
  }
  return out;
}

/**
 * A young street tree grown out of the pavement: a dark bark trunk (a thin collider) under a crown of
 * two shrub clumps scaled up, leaning toward local +x (away from the wall it stands by). The crown
 * starts above head height and casts no shadow.
 */
function streetTree(seed: number): Solid[] {
  const rand = seededRandom(seed);
  const h = 3.1 + rand() * 0.7;
  const crowns = ['shrub_02#shrub_02_a', 'shrub_02#shrub_02_b', 'shrub_02#shrub_02_c', 'shrub_02#shrub_02_d'];
  const first = Math.floor(rand() * 4);
  return [
    cylinderAt('trunk', 'prop', 'bark', 0, 0, 0.2, h),
    ...[0, 1].map((i) =>
      model(`crown-${i}`, crowns[(first + i * 2) % 4], 'decor', [(i ? 1.4 : 0.7) + (rand() - 0.5) * 0.3, h - 1.1 + i * 0.5, (rand() - 0.5) * 0.6], rand() * Math.PI * 2, 2.8 + rand() * 0.2, {
        castShadow: false,
      }),
    ),
  ];
}

// ---------------------------------------------------------------------------------------------
// Ground: asphalt, raised sidewalks, lane markings, potholes
// ---------------------------------------------------------------------------------------------

function streets(): Solid[] {
  const out: Solid[] = [groundSlab('asphalt', SIZE, 'asphalt')];
  // Kerbed blocks between the lanes (buildings stand on these).
  const blocks: [string, number, number, number, number][] = [
    ['nw', -38, -10, -38, -5],
    ['sw', -38, -10, 5, 38],
    ['ne', 10, 38, -38, -5],
    ['se', 10, 38, 5, 38],
  ];
  for (const [id, x0, x1, z0, z1] of blocks) out.push(boxSpan(`kerb-${id}`, 'ground', 'sidewalk', x0, x1, z0, z1, 0, KERB));
  // Sidewalks in front of the outer buildings along the alleys.
  for (const sx of [-1, 1])
    for (const [z0, z1] of [
      [-55, -5],
      [5, 55],
    ])
      out.push(boxSpan(`kerb-outer-${sx}-${z0}`, 'ground', 'sidewalk', sx > 0 ? 45 : -47, sx > 0 ? 47 : -45, z0, z1, 0, KERB));

  // Avenue markings: double yellow centre line and dashed lane lines. Decor floats 5 mm up.
  const paint = (id: string, x: number, z: number, w: number, l: number, mat = 'paint') => boxAt(id, 'decor', mat, x, z, [w, 0.02, l], 0.005);
  out.push(paint('centre-a', -0.18, -21.5, 0.15, 33, 'lineYellow'), paint('centre-b', 0.18, -21.5, 0.15, 33, 'lineYellow'));
  out.push(paint('centre-c', -0.18, 21.5, 0.15, 33, 'lineYellow'), paint('centre-d', 0.18, 21.5, 0.15, 33, 'lineYellow'));
  let n = 0;
  for (const x of [-4.5, 4.5]) for (let z = -36; z <= 36; z += 6) if (Math.abs(z) > 6) out.push(paint(`dash-${n++}`, x, z, 0.15, 3));
  // Crosswalks where the avenue meets the plazas and the cross street.
  for (const zc of [-40, 40]) for (let x = -7.5; x <= 7.5; x += 1.5) out.push(paint(`zebra-${n++}`, x, zc, 0.7, 2.6));
  // Potholes; the cracks are now carried by the grass and moss growing in them.
  const rand = seededRandom(77);
  for (let i = 0; i < 8; i++) {
    out.push({ id: `pothole-${i}`, role: 'decor', shape: 'cylinder', material: 'pothole', position: [(rand() - 0.5) * 16, 0.014, (rand() - 0.5) * 70], radius: 0.6 + rand() * 0.9, height: 0.024 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// NW office tower (mirrored to SE): lobby cut-through, window grid, broken crown
// ---------------------------------------------------------------------------------------------

function officeTower(seed: number): Solid[] {
  const rand = seededRandom(seed);
  const [x0, x1, z0, z1] = [-35, -16, -35, -9];
  const lobbyH = 4.2;
  const top = 19;
  const door = (from: number, to: number): Gap => ({ from, to, top: 3 });
  const win = (from: number, to: number): Gap => ({ from, to, bottom: 1, top: 3 });
  const out: Solid[] = [
    ...room('lobby', 'concrete', [x0, x1, z0, z1], KERB, lobbyH, {
      east: [win(-33, -27), door(-24, -20.5), win(-18, -11)],
      west: [win(-31, -26), door(-20, -16.5), win(-13, -11)],
      south: [win(-33, -30), door(-28, -24.5), win(-22, -18)],
      north: [win(-26, -23)],
    }),
    // Upper storeys rest on the lobby walls; their underside is the lobby ceiling.
    boxSpan('mass', 'structure', 'concrete', x0 - 0.2, x1 + 0.2, z0 - 0.2, z1 + 0.2, KERB + lobbyH, top),
    // Broken crown: one surviving corner, a stub and a slab hanging off the edge.
    boxSpan('crown-a', 'structure', 'concrete', x0 - 0.2, -27, z0 - 0.2, -24, top, top + 6.5),
    boxSpan('crown-b', 'structure', 'concrete', -24, x1 + 0.2, z0 - 0.2, -29, top, top + 3.2),
    boxAt('crown-slab', 'decor', 'concrete', -20, -14, [6, 0.4, 5], top + 0.6, { rotation: [0.45, 0, 0.2] }),
    // Greenery spilling off the broken crown and the band over the lobby.
    ...greenOn('green-crown', '+x', x1 + 0.2, -29.5, top, 3, 2, rand),
    // Band between lobby and offices.
    boxSpan('band', 'decor', 'trim', x0 - 0.3, x1 + 0.3, z0 - 0.3, z1 + 0.3, KERB + lobbyH + 0.1, KERB + lobbyH + 0.6),
    // Lobby interior: columns, the reception desk, fallen ceiling, loose junk.
    ...[-28.5, -22.5].flatMap((x, i) =>
      [-28, -16].map((z, j) => boxAt(`col-${i}-${j}`, 'structure', 'concrete', x, z, [0.8, lobbyH, 0.8], KERB)),
    ),
    boxAt('desk', 'cover', 'trim', -25.5, -22.5, [5, 1.1, 1], KERB),
    boxAt('desk-side', 'cover', 'trim', -23.5, -23.6, [1, 1.1, 1.4], KERB),
    boxAt('ceiling-chunk', 'cover', 'rubble', -30.5, -13, [4, 0.35, 3], KERB + 0.6, { rotation: [0.25, 0.4, -0.2] }),
    boxAt('sofa', 'prop', 'paint2', -19, -30.5, [2.2, 0.8, 0.9], KERB),
    boxAt('sofa2', 'prop', 'paint2', -31, -31, [0.9, 0.8, 2.2], KERB, { rotation: [0, 0.3, 0] }),
    boxAt('crate-a', 'prop', 'wood', -19.5, -12.5, [1, 1, 1], KERB + 0.2, { dynamic: true }),
    boxAt('crate-b', 'prop', 'wood', -20.2, -13.6, [0.8, 0.8, 0.8], KERB + 0.2, { dynamic: true }),
    barrel('barrel-a', -33, -21.5, KERB + 0.1),
    ...rubblePile('lobby-rubble', -27.5, -32.5, 1.6, 5, 1.0, seed + 1),
  ];
  // Office storeys: ribbon glazing (the mullion grid is in the glass texture) over a ledge on every
  // floor; the ledges catch moss. One face per floor has a run of blown-out glass.
  const faces: ['+x' | '-x' | '+z' | '-z', number, number, number][] = [
    ['+x', x1 + 0.2, z0, z1],
    ['-x', x0 - 0.2, z0, z1],
    ['+z', z1 + 0.2, x0, x1],
    ['-z', z0 - 0.2, x0, x1],
  ];
  for (const [normal, at, a0, a1] of faces) {
    const sign = normal[0] === '+' ? 1 : -1;
    const alongX = normal[1] === 'z';
    const span = (id: string, mat: string, from: number, to: number, y0: number, h: number, depth: number, off: number) => {
      const c = at + sign * (off + depth / 2);
      out.push(alongX ? boxSpan(id, 'decor', mat, from, to, c - depth / 2, c + depth / 2, y0, y0 + h) : boxSpan(id, 'decor', mat, c - depth / 2, c + depth / 2, from, to, y0, y0 + h));
    };
    let f = 0;
    for (let y = 5.6; y + 1.8 <= top; y += 3.4, f++) {
      const id = `glaze-${normal}-${f}`;
      // ±x ledges run past the corners; ±z ledges stop at the mass, so corner ledges never overlap (no z-fighting).
      if (alongX) span(`${id}-ledge`, 'trim', a0 - 0.2, a1 + 0.2, y - 0.5, 0.3, 0.32, 0);
      else span(`${id}-ledge`, 'trim', a0 - 0.52, a1 + 0.52, y - 0.5, 0.3, 0.32, 0);
      if (rand() < 0.3) {
        const cut = a0 + 2 + rand() * (a1 - a0 - 8);
        span(`${id}-a`, 'officeGlass', a0 + 0.6, cut, y, 2.1, 0.05, 0.02);
        span(`${id}-gap`, 'window', cut, cut + 4, y, 2.1, 0.05, 0.01);
        span(`${id}-b`, 'officeGlass', cut + 4, a1 - 0.6, y, 2.1, 0.05, 0.02);
      } else span(id, 'officeGlass', a0 + 0.6, a1 - 0.6, y, 2.1, 0.05, 0.02);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// SW shop: ground-floor store, stairs to a broken first floor overlooking avenue and cross street
// ---------------------------------------------------------------------------------------------

function shop(): Solid[] {
  const [x0, x1, z0, z1] = [-35, -16, 9, 33];
  const gfH = FLOOR2 - KERB - 0.3; // ground-floor walls stop under the first-floor slab
  const slabEdge = 24; // the floor survives north of here; the south part has fallen in
  const door = (from: number, to: number): Gap => ({ from, to, top: 2.6 });
  const win = (from: number, to: number, bottom = 0.9, top = 2.6): Gap => ({ from, to, bottom, top });
  const up = (from: number, to: number): Gap => ({ from, to, bottom: 1, top: 2.2 });
  const out: Solid[] = [
    ...room('gf', 'brick', [x0, x1, z0, z1], KERB, gfH, {
      east: [door(11, 13.6), win(14.5, 19.5), door(21, 23.5), win(25, 31)],
      north: [win(-32, -27, 1), door(-24, -21.5), win(-20, -17.5, 1)],
      west: [door(15, 17.5), win(19, 22, 1)],
      south: [win(-28, -22, 1)],
    }),
    // A tree growing out of the collapse, leaning out over the plaza side.
    ...place('tree', -26.2, 30.4, -Math.PI / 2, streetTree(5)),
    // Ivy on the broken first floor over the shopfront.
    ...greenOn('green-e', '+x', x1 + 0.2, 15.5, FLOOR2 + 2.9, 2, 2, seededRandom(71)),
    // Shop sign band over the shopfront.
    boxSpan('sign', 'decor', 'trim', x1 + 0.2, x1 + 0.35, 10.5, 24, KERB + 2.75, KERB + 3.45),
    boxSpan('sign-text', 'decor', 'lineYellow', x1 + 0.35, x1 + 0.38, 13, 21, KERB + 2.95, KERB + 3.25),
    // First floor: slab over the north part, walls with window gaps for overlooking the streets.
    boxSpan('slab', 'ground', 'concrete', x0 - 0.2, x1 + 0.2, z0 - 0.2, slabEdge, FLOOR2 - 0.3, FLOOR2),
    ...wall('ff-n', 'brick', 'x', z0, x0 - 0.2, x1 + 0.2, FLOOR2, 2.9, [up(-33.5, -30), up(-28, -24.5), up(-21, -17.5)]),
    ...wall('ff-e', 'brick', 'z', x1, z0 + 0.2, slabEdge, FLOOR2, 2.9, [up(10.5, 13.5), up(15.5, 19), up(20.5, 23)]),
    ...wall('ff-w', 'brick', 'z', x0, z0 + 0.2, slabEdge, FLOOR2, 2.9, [up(12, 15), up(18, 21)]),
    // Jagged remains of the collapsed upper walls on the south part.
    boxSpan('jag-e1', 'structure', 'brick', x1 - 0.2, x1 + 0.2, slabEdge, 27, FLOOR2 - 0.3, FLOOR2 + 1.6),
    boxSpan('jag-e2', 'structure', 'brick', x1 - 0.2, x1 + 0.2, 27, 29.5, FLOOR2 - 0.3, FLOOR2 + 0.6),
    boxSpan('jag-w1', 'structure', 'brick', x0 - 0.2, x0 + 0.2, slabEdge, 28, FLOOR2 - 0.3, FLOOR2 + 2.2),
    boxSpan('jag-s1', 'structure', 'brick', x0 - 0.2, -29, z1 - 0.2, z1 + 0.2, FLOOR2 - 0.3, FLOOR2 + 1.2),
    boxSpan('jag-s2', 'structure', 'brick', -21, x1 + 0.2, z1 - 0.2, z1 + 0.2, FLOOR2 - 0.3, FLOOR2 + 0.5),
    // Broken slab edge: a section hangs down into the collapse, and chunks give cover up top.
    boxAt('slab-hang', 'cover', 'concrete', -22, 26, [5, 0.3, 4.2], 2.2, { rotation: [0.75, 0, 0.08] }),
    boxAt('ff-chunk-1', 'cover', 'rubble', -26, 23.2, [1.6, 0.9, 1.0], FLOOR2),
    boxAt('ff-chunk-2', 'cover', 'rubble', -20, 22.8, [1.2, 0.7, 1.4], FLOOR2, { rotation: [0, 0.5, 0] }),
    boxAt('ff-beam', 'decor', 'metal', -24, 24.6, [0.2, 0.25, 3.4], FLOOR2 - 0.4, { rotation: [-0.5, 0, 0] }),
    boxAt('ff-crate', 'prop', 'wood', -29, 14, [1, 1, 1], FLOOR2 + 0.1, { dynamic: true }),
    // Stairs along the west wall, climbing north from z 30 to the slab edge (0.3 m risers).
    ...Array.from({ length: 12 }, (_, i) =>
      boxSpan(`stair-${i}`, 'ground', 'concrete', x0 + 0.2, x0 + 2.2, 30 - 0.5 * (i + 1), 30 - 0.5 * i, KERB, KERB + 0.3 * (i + 1)),
    ),
    // Shop floor: shelves, counter, stock.
    boxAt('counter', 'cover', 'trim', -19.5, 17, [1, 1.1, 4], KERB),
    ...[-30, -26, -22].map((x, i) => boxAt(`shelf-${i}`, 'cover', 'metal', x, 13.5, [0.6, 1.7, 3.2], KERB)),
    boxAt('shelf-fallen', 'cover', 'metal', -27, 19.5, [3.2, 0.6, 1.7], KERB, { rotation: [0, 0.3, 0] }),
    boxAt('stock-1', 'prop', 'wood', -23.5, 20.5, [0.8, 0.8, 0.8], KERB + 0.2, { dynamic: true }),
    boxAt('stock-2', 'prop', 'wood', -24.2, 21.4, [0.7, 0.7, 0.7], KERB + 0.2, { dynamic: true }),
    // The collapse: a rubble heap open to the sky (kept clear of the stairs).
    ...rubblePile('collapse', -24.5, 29, 4, 12, 2.2, 31, true),
    // Slab chunk on top of the heap lying slightly tilted.
    boxAt('collapse-roof', 'cover', 'concrete', -21, 30.5, [3.5, 0.3, 2.5], 0.6, { rotation: [0.2, 0.3, 0.35] }),
  ];
  return out;
}

// ---------------------------------------------------------------------------------------------
// NE parking structure: open ground level, roof deck via outside ramp and inside stairs
// ---------------------------------------------------------------------------------------------

function parking(): Solid[] {
  const [x0, x1, z0, z1] = [16, 35, -33, -9];
  const gfH = FLOOR2 - KERB - 0.3;
  const open = (from: number, to: number): Gap => ({ from, to, bottom: 1.0, top: gfH });
  const entry = (from: number, to: number): Gap => ({ from, to, top: gfH });
  const stairTop = -16; // stairs climb from z -10 to here, under an opening in the deck
  const out: Solid[] = [
    // Ground level: low parapet walls with wide openings, and drive-in entries.
    ...room('gf', 'concrete', [x0, x1, z0, z1], KERB, gfH, {
      north: [open(16.6, 21), entry(26.6, 31)],
      south: [entry(21.6, 26), open(31.6, 34.6)],
      west: [entry(-32.6, -28), open(-27.4, -22.6), entry(-22, -17.4), open(-16.6, -10)],
      east: [open(-32.6, -28), entry(-27.4, -23), open(-22.4, -17.4), open(-16.8, -9.4)],
    }),
    // Interior columns.
    ...[21.3, 26.3, 31.3].flatMap((x, i) => [-25, -17].map((z, j) => boxAt(`col-${i}-${j}`, 'structure', 'concrete', x, z, [0.6, gfH, 0.6], KERB))),
    // Roof deck, with an opening over the stairs in the north-west corner.
    boxSpan('deck', 'ground', 'concrete', 18.6, x1 + 0.2, z0 - 0.2, z1 + 0.2, FLOOR2 - 0.3, FLOOR2),
    boxSpan('deck-strip', 'ground', 'concrete', x0 - 0.2, 18.6, z0 - 0.2, stairTop, FLOOR2 - 0.3, FLOOR2),
    boxSpan('deck-edge', 'decor', 'lineYellow', 18.62, 18.77, stairTop, z1, FLOOR2 - 0.25, FLOOR2 + 0.01),
    // Deck parapets (chest-high cover), open where the ramp lands.
    boxSpan('par-n', 'cover', 'barrier', 18.6, x1 + 0.2, z1 - 0.1, z1 + 0.2, FLOOR2, FLOOR2 + 1.1),
    boxSpan('par-s', 'cover', 'barrier', x0 - 0.2, x1 + 0.2, z0 - 0.2, z0 + 0.1, FLOOR2, FLOOR2 + 1.1),
    boxSpan('par-w', 'cover', 'barrier', x0 - 0.2, x0 + 0.1, z0 + 0.1, stairTop, FLOOR2, FLOOR2 + 1.1),
    boxSpan('par-e1', 'cover', 'barrier', x1 - 0.1, x1 + 0.2, z0 + 0.1, -22, FLOOR2, FLOOR2 + 1.1),
    boxSpan('par-e2', 'cover', 'barrier', x1 - 0.1, x1 + 0.2, -18, z1 - 0.1, FLOOR2, FLOOR2 + 1.1),
    // Inside stairs along the west wall, climbing south from z -10 to the deck strip.
    ...Array.from({ length: 12 }, (_, i) =>
      boxSpan(`stair-${i}`, 'ground', 'concrete', x0 + 0.2, 18.6, -10 - 0.5 * (i + 1), -10 - 0.5 * i, KERB, KERB + 0.3 * (i + 1)),
    ),
    // Outside ramp on the east side: up from z -11 to a landing level with the deck.
    ramp('ramp', 'concrete', 36.6, -11, 2.8, 7, FLOOR2 - KERB, '-z', KERB),
    boxSpan('landing', 'structure', 'concrete', x1 + 0.2, 38, -22, -18, KERB, FLOOR2),
    boxSpan('ramp-rail', 'decor', 'metal', 37.9, 38, -22, -11, FLOOR2 + 0.9, FLOOR2 + 1.0),
    // Deck markings and wrecks.
    ...[20, 24, 28, 32].map((x, i) => boxAt(`bay-${i}`, 'decor', 'paint', x, -27, [0.12, 0.02, 5], FLOOR2 + 0.005)),
    ...place('deck-car', 26, -28.5, 0.15, car(true)).map((s) => ({ ...s, position: [s.position[0], s.position[1] + FLOOR2, s.position[2]] as Vec3 })),
    ...place('deck-jersey', 27, -15, 0.2, jersey()).map((s) => ({ ...s, position: [s.position[0], s.position[1] + FLOOR2, s.position[2]] as Vec3 })),
    boxAt('deck-crate', 'prop', 'wood', 32, -13, [1, 1, 1], FLOOR2 + 0.1, { dynamic: true }),
    boxAt('deck-crate2', 'prop', 'wood', 32.4, -14.2, [0.8, 0.8, 0.8], FLOOR2 + 0.1, { dynamic: true }),
    // Ground level: parked wrecks.
    ...place('gf-car-1', 23.8, -29, 0, car(false)),
    ...place('gf-car-2', 29, -21.5, Math.PI / 2 + 0.1, car(true)),
    ...place('gf-car-3', 33, -13.5, 0.05, car(false)),
    // Level sign.
    boxSpan('sign', 'decor', 'lineYellow', x0 - 0.38, x0 - 0.22, -30, -20, FLOOR2 + 0.2, FLOOR2 + 0.9),
  ];
  return out;
}

// ---------------------------------------------------------------------------------------------
// Street dressing for the south half; the north half is its point mirror.
// ---------------------------------------------------------------------------------------------

function southHalfDressing(): Solid[] {
  return [
    // Avenue, from the plaza toward the centre: cover roughly every 8 m, staggered side to side.
    ...place('av-car-1', -4.5, 33, 0.3, car(true)),
    ...place('av-jersey-1', 4, 27, 0.15, jersey()),
    ...place('av-jersey-2', 7, 25.6, -0.35, jersey()),
    ...place('av-car-2', 3.5, 18.5, -0.45, car(false)),
    ...place('av-light-fallen', -9.6, 16.5, -0.25, streetLight(true)),
    ...rubblePile('av-rubble', -5.5, 10, 3, 9, 1.8, 11, true),
    // Sidewalk kiosk and a van that block the long views down the avenue's edges.
    ...place('av-kiosk', -11.4, 22, 0, kiosk()),
    ...rubblePile('sw-facade-fall', -14, 31, 2.2, 7, 1.6, 61, true),
    ...place('se-shelter', 13.4, 27, 0, busShelter()),
    ...place('se-car', 14.2, 17.5, 0.1, car(true)),
    ...place('av-van', 8.6, 12.5, -0.2, van()),
    ...place('av-billboard', 9.2, 7.2, 0.08, billboard()),
    // Avenue sidewalks: standing street lights.
    ...place('lamp-w', -12, 30, 0, streetLight()),
    ...place('lamp-e', 12, 22, Math.PI, streetLight()),
    ...place('lamp-e2', 11.8, 6.5, Math.PI, streetLight()),

    // Street clutter (visual only): utility cabinets against walls, dumped tyres.
    model('util-1', 'utility_box_01', 'decor', [-15.57, KERB, 26.4], Math.PI / 2, 1, { castShadow: true }),
    model('util-2', 'utility_box_01', 'decor', [-35.43, KERB, 12], -Math.PI / 2, 1, { castShadow: true }),
    model('util-3', 'utility_box_01', 'decor', [46.77, KERB, 20], -Math.PI / 2, 1, { castShadow: true }),
    model('tyre-1', 'old_tyre', 'decor', [-38.6, 0.083, 18.2], 0, 1, { rotation: [Math.PI / 2, 0, 0.4] }),
    model('tyre-2', 'old_tyre', 'decor', [-38.5, 0.25, 18.3], 0, 1, { rotation: [Math.PI / 2 - 0.15, 0, 1.2] }),
    model('tyre-3', 'old_tyre', 'decor', [6.2, 0.3, 30.4], 0.5, 1, { rotation: [0.2, 0.5, 0] }),
    model('tyre-4', 'old_tyre', 'decor', [41.2, 0.083, 30.8], 0, 1, { rotation: [Math.PI / 2, 0, 0] }),
    // West alley (south half).
    ...place('wa-dumpster-1', -43.5, 31, Math.PI / 2, dumpster()),
    boxAt('wa-crates-1', 'prop', 'wood', -39.5, 22, [1.2, 1.2, 1.2]),
    boxAt('wa-crates-2', 'prop', 'wood', -39.6, 23.3, [1.2, 1.2, 1.2]),
    boxAt('wa-crates-3', 'prop', 'wood', -39.5, 22.6, [1, 1, 1], 1.2, { rotation: [0, 0.4, 0] }),
    boxAt('wa-slab', 'structure', 'concrete', -36.9, 27, [0.5, 4.2, 5], 0, { rotation: [0, 0, -0.32] }),
    boxAt('wa-crate-loose', 'prop', 'wood', -41, 20.5, [0.9, 0.9, 0.9], 0.1, { dynamic: true }),
    ...place('wa-fire', -42, 11, 0, barrelFire()),
    ...place('wa-car', -42.5, 15, 0.15, car(true)),
    // Fire escape on the shop's alley wall (decor; the shop stairs are the real way up).
    ...[4.2, 7.2].flatMap((y) => [
      boxSpan(`wa-escape-${y}`, 'decor', 'metal', -36.6, -35.2, 24, 30, y, y + 0.08),
      boxSpan(`wa-escape-rail-${y}`, 'decor', 'metal', -36.62, -36.56, 24, 30, y + 0.95, y + 1.0),
    ]),
    ...[24.05, 29.95].map((z) => boxSpan(`wa-escape-post-${z}`, 'decor', 'metal', -36.62, -36.54, z - 0.04, z + 0.04, 4.2, 8.2)),
    boxAt('wa-escape-stair', 'decor', 'metal', -35.9, 27.2, [0.9, 0.08, 3.6], 5.6, { rotation: [0.98, 0, 0] }),
    // East alley (south half): scaffolding against the SE tower is mirrored in from the NW one.
    ...place('ea-dumpster', 43.5, 26, Math.PI / 2, dumpster()),
    ...rubblePile('ea-rubble', 40.6, 14, 2.6, 9, 2.4, 21, true),
    ...place('wa-truck', -43.2, 19, 0.12, truck()),
    boxAt('ea-pallets-1', 'prop', 'wood', 37.6, 30, [1.4, 1.2, 1.4]),
    boxAt('ea-pallets-2', 'prop', 'wood', 37.6, 30.1, [1.3, 1.1, 1.3], 1.2, { rotation: [0, 0.3, 0] }),
    barrel('ea-barrel-1', 39.2, 33.5),
    barrel('ea-barrel-2', 39.9, 34.1, 0.1, 0.7),

    // Cross street, east and west of the bus.
    ...place('cs-car-w', -25, 2, Math.PI / 2 - 0.2, car(false)),
    ...place('cs-jersey-w', -15.5, 2.8, 0.1, jersey()),
    ...place('cs-light', 14, 4.2, Math.PI - 0.15, streetLight(true)),
    // Barricade at the west end of the cross street so the invisible wall reads as a dead end.
    boxSpan('cs-barricade', 'structure', 'rubble', -55, -50, -5, 5, 0, 3.2),
    ...rubblePile('cs-barricade-pile', -48.5, 1, 2.4, 7, 1.6, 41),

    // South plaza: low cover ahead of the spawns and a few wrecks.
    ...place('pz-jersey-1', -12, 43.5, 0, jersey()),
    ...place('pz-jersey-2', 12, 43.5, 0, jersey()),
    ...place('pz-jersey-3', -27, 42, 0.2, jersey()),
    ...place('pz-car-1', 24, 44.5, 1.2, car(true)),
    ...place('pz-car-2', -40.5, 42, 0.4, car(false)),
    ...place('pz-dumpster', 0, 47, 0, dumpster()),
    ...place('pz-lamp-1', -20, 39.5, 0, streetLight()),
    ...place('pz-lamp-2', 32, 39.5, Math.PI, streetLight()),

    // Overgrown-city dressing (decor except the thin pole and trunk colliders, each placed clear of the routes).
    // Power poles on the avenue sidewalks, with cables along the street and one span across it.
    ...place('pole-w1', -10.8, 10.5, 0, utilityPole()),
    ...place('pole-w2', -10.8, 26.5, 0, utilityPole(true)),
    ...place('pole-e1', 10.8, 18.5, 0, utilityPole()),
    ...place('pole-e2', 10.8, 33.5, 0, utilityPole()),
    ...[-1, 1].flatMap((side) => [
      ...wire(`wire-w-${side}`, armTip(-10.8, 10.5, side), armTip(-10.8, 26.5, side), 0.7),
      ...wire(`wire-e-${side}`, armTip(10.8, 18.5, side), armTip(10.8, 33.5, side), 0.8),
    ]),
    ...wire('wire-x-1', armTip(-10.8, 26.5, 1), armTip(10.8, 33.5, -1), 1.3, 4),
    ...wire('wire-x-2', armTip(-10.8, 26.5, -1), armTip(10.8, 33.5, 1), 1.5, 4),
    ...cableWeeds('wire-weeds', armTip(-10.8, 26.5, 1), armTip(10.8, 33.5, -1), 1.3, [0.32, 0.47, 0.63]),
    // A wire down to the shop's corner.
    ...wire('wire-shop', armTip(-10.8, 10.5, -1), [-15.8, 6.4, 9.6], 0.4, 3),
    // Dead traffic light on the corner by the plaza crosswalk.
    ...place('signal', -10.9, 37.4, 0, trafficLight()),
    // Street trees: on the alley-side pavements tight to the walls, at the plaza wall and in the collapsed shop.
    ...place('tree-1', -46.55, 12, 0, streetTree(1)),
    ...place('tree-2', -46.55, 44.5, 0, streetTree(2)),
    ...place('tree-3', 46.55, 33, Math.PI, streetTree(3)),
    ...place('tree-4', 20, 54.6, Math.PI / 2, streetTree(4)),
  ];
}

/** Scaffolding on the NW tower's alley face (mirrored to the SE tower). Poles and plank decks block bullets. */
function scaffolding(): Solid[] {
  const out: Solid[] = [];
  const x = -36.4;
  for (const z of [-33, -27.5, -22, -16.5, -11]) {
    out.push(cylinderAt(`pole-o-${z}`, 'prop', 'metal', x - 0.6, z, 0.05, 10.5, KERB));
    out.push(cylinderAt(`pole-i-${z}`, 'prop', 'metal', x + 0.6, z, 0.05, 10.5, KERB));
  }
  for (const y of [3.4, 6.4, 9.4]) {
    out.push(boxSpan(`plank-${y}`, 'prop', 'wood', x - 0.7, x + 0.7, -33.2, -10.8, KERB + y, KERB + y + 0.08));
    out.push(boxSpan(`rail-${y}`, 'decor', 'metal', x - 0.68, x - 0.62, -33, -11, KERB + y + 0.95, KERB + y + 1.0));
  }
  // A brace and a tarp hanging off the top.
  out.push(boxAt('brace', 'decor', 'metal', x - 0.65, -22, [0.06, 0.06, 13], KERB + 4, { rotation: [0.6, 0, 0] }));
  out.push(boxSpan('tarp', 'decor', 'tarp', x - 0.78, x - 0.72, -27.5, -20, KERB + 6.5, KERB + 10.5));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Outer buildings (inside the walls, flanking the alleys) and the skyline beyond the walls
// ---------------------------------------------------------------------------------------------

function outerBuildings(): Solid[] {
  const rand = seededRandom(5);
  const out: Solid[] = [];
  // West side runs; the east side is the point mirror below.
  const runs: [number, number, number][] = [
    [5, 17, 12],
    [17, 29, 16],
    [29, 41, 9],
    [41, 55, 14],
    [-55, -43, 11],
    [-43, -31, 15],
    [-31, -18, 8],
    [-18, -5, 13],
  ];
  // Each building on the row gets its own skin, like the mismatched walk-ups in the concept art.
  const skins = ['mossBrick', 'yellowBrick', 'plaster', 'paintedBrick', 'brick', 'plaster', 'mossBrick', 'yellowBrick'];
  for (const [k, [z0, z1, h]] of runs.entries()) {
    const id = `w-${z0}`;
    out.push(boxSpan(id, 'structure', skins[k], -55, -47, z0, z1, 0, h));
    // Cornice: a deep moulding under a thinner coping; both tops catch moss.
    out.push(boxSpan(`${id}-cornice`, 'decor', 'trim', -47.45, -46.95, z0, z1, h - 0.75, h - 0.3));
    out.push(boxSpan(`${id}-coping`, 'decor', 'trim', -47.25, -46.95, z0, z1, h - 0.3, h + 0.25));
    // Framed sash windows, three metres apart, on every floor above the shops.
    const cols = Math.floor((z1 - z0 - 1) / 3);
    const start = (z0 + z1) / 2 - ((cols - 1) * 3) / 2;
    // Two of the buildings had their windows bricked up: frames and sills only.
    const bricked = k === 3 || k === 7;
    let n = 0;
    for (let y = 3.9; y + 2.4 <= h - 0.8; y += 3.4)
      for (let i = 0; i < cols; i++) out.push(...framedWindow(`${id}-win-${n++}`, '+x', -47, start + i * 3, y).filter((p) => !bricked || !p.id.endsWith('pane')));
    // Ivy under the cornice on every other building.
    if (k % 2 === 0) out.push(...wallGreen(`${id}-ivy`, -46.95, z0 + 3 + rand() * (z1 - z0 - 6), h - 0.75, 2, 2, rand));
    // Shuttered shop fronts at street level: two roller shutters (3.1 m wide, 0.3 m deep; set into the wall so the front is 0.02 m proud).
    const zc = (z0 + z1) / 2;
    for (const [k, dz] of [-1.7, 1.7].entries())
      out.push(model(`${id}-shutter-${k}`, 'rollershutter_door', 'decor', [-47.28, KERB, zc + dz + 1.0], Math.PI / 2, 1, { castShadow: false }));
    out.push(boxSpan(`${id}-shutter-lintel`, 'decor', 'rust', -47.02, -46.95, zc - 3.4, zc + 3.4, KERB + 2.4, KERB + 2.7));
  }
  // A collapsed one: rubble spilling into the alley from the gap.
  out.push(...rubblePile('w-spill', -45.2, -24.5, 2, 6, 1.6, 51, true));
  // A faded vertical blade sign over the shops, like an old hotel or theatre sign.
  out.push(boxSpan('w-blade', 'decor', 'soot', -46.95, -45.75, 22.4, 22.6, 4.2, 9.6));
  out.push(boxSpan('w-blade-face', 'decor', 'rust', -46.9, -45.8, 22.33, 22.67, 4.5, 9.3));
  return out;
}

function skyline(): Solid[] {
  const rand = seededRandom(9);
  const out: Solid[] = [];
  // Near row facing the plazas: facades just behind the north/south walls.
  for (const sz of [-1, 1]) {
    for (let x = -54, i = 0; x < 54; i++) {
      const w = 9 + rand() * 7;
      const h = 12 + rand() * 20;
      const x1 = Math.min(54, x + w);
      const z0 = sz > 0 ? 57.2 : -65;
      const z1 = sz > 0 ? 65 : -57.2;
      const id = `near-${sz}-${i}`;
      const face = sz > 0 ? z0 : z1;
      const normal = sz > 0 ? '-z' : '+z';
      // Three kinds of block: a glazed office slab (window grid in the texture), a brick walk-up with
      // ribbon windows, and a plaster block; all with a cornice whose top catches moss.
      const kind = i % 3;
      out.push(boxSpan(id, 'decor', ['skylineGlass', 'mossBrick', 'plaster'][kind], x, x1, z0, z1, 0, h));
      if (kind !== 0) out.push(...windowBands(`${id}-win`, normal, face, x, x1, 4.4, h - 0.6, 3.8));
      out.push(boxSpan(`${id}-cornice`, 'decor', 'trim', x - 0.2, x1 + 0.2, face - 0.4, face + 0.4, h - 0.5, h));
      x = x1 + 0.3;
    }
  }
  // Distant towers in every direction, some with broken tops, lost in the haze. The facade-tile
  // texture at this scale reads as a grid of windows.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.2;
    const r = 85 + rand() * 45;
    const w = 10 + rand() * 14;
    const h = 35 + rand() * 60;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const d = w * (0.7 + rand() * 0.6);
    const mat = i % 2 ? 'skyline' : 'skylineGlass';
    out.push(boxAt(`far-${i}`, 'decor', mat, x, z, [w, h, d]));
    // Concrete towers get a glass curtain wall inset between corner piers, so they read as offices.
    if (i % 2) out.push(boxAt(`far-${i}-glass`, 'decor', 'officeGlass', x, z, [w * 0.86, h * 0.9, d + 0.3], h * 0.06));
    // Set-back upper storeys on some, broken crowns or masts on others.
    if (i % 3 === 1) out.push(boxAt(`far-${i}-setback`, 'decor', mat, x, z, [w * 0.7, h * 0.25, d * 0.7], h));
    if (i % 3 === 0) out.push(boxAt(`far-${i}-broken`, 'decor', mat, x - w * 0.2, z, [w * 0.5, 6, w * 0.6], h, { rotation: [0, 0, 0.35] }));
    if (i % 4 === 1) out.push(boxAt(`far-${i}-mast`, 'decor', 'metal', x, z, [0.4, 10, 0.4], h * 1.25));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------------

/**
 * Street clutter (decor): hydrants on the kerbs, bins against walls, manhole covers in the roads.
 * Listed for both halves by hand, because the two halves' blocks are not mirror images.
 */
function streetProps(): Solid[] {
  const hydrants: [number, number, number][] = [
    [-10.5, 20.5, KERB], [10.5, 8.6, KERB], [-37.7, 12.6, KERB], [-10.5, 41, 0],
    [10.5, -19, KERB], [-10.5, -8.6, KERB], [37.6, -30, KERB], [10.5, -41, 0],
  ];
  const bins: [number, number, number, number][] = [
    [-15.3, 27.8, KERB, Math.PI / 2], [13.2, 36.6, KERB, 0], [-45.6, 46.5, KERB, Math.PI / 2],
    [15.3, -29.5, KERB, -Math.PI / 2], [-13.2, -36.6, KERB, Math.PI], [45.6, -46.5, KERB, -Math.PI / 2],
  ];
  const manholes: [number, number][] = [[2.4, 22], [-2.2, 44.5], [-41.6, 26], [-26, -0.6], [-2.4, -22], [2.2, -44.5], [41.6, -26], [26, 0.6]];
  return [
    ...hydrants.map(([x, z, y], i) => model(`hydrant-${i}`, 'fire_hydrant', 'decor', [x, y, z], i * 1.3, 1)),
    ...bins.map(([x, z, y, yaw], i) => model(`bins-${i}`, 'metal_trash_can', 'decor', [x, y, z], yaw, 1)),
    ...manholes.map(([x, z], i) => model(`manhole-${i}`, 'water_manhole_cover', 'decor', [x, 0.01, z], i, 1.1)),
  ];
}

const centrepiece: Solid[] = [
  ...place('bus', 0.2, 0.3, 0.22, bus()),
  ...place('bus-jersey', -8, -3.2, 1.3, jersey()),
  boxAt('bus-debris-1', 'prop', 'rubble', 3, 3.4, [0.7, 0.4, 0.6], 0.1, { dynamic: true }),
  boxAt('bus-debris-2', 'prop', 'rubble', -2.6, -3.5, [0.6, 0.5, 0.7], 0.1, { dynamic: true }),
];

const solids: Solid[] = [
  ...streets(),
  ...boundary(SIZE),
  ...prefixAll('nw', officeTower(101)),
  ...mirror('se', officeTower(202)),
  ...prefixAll('nw-scaffold', scaffolding()),
  ...mirror('se-scaffold', scaffolding()),
  ...prefixAll('shop', shop()),
  ...prefixAll('park', parking()),
  ...prefixAll('s', southHalfDressing()),
  ...mirror('n', southHalfDressing()),
  ...prefixAll('outer-a', outerBuildings()),
  ...mirror('outer-b', outerBuildings()),
  ...prefixAll('centre', centrepiece),
  ...prefixAll('props', streetProps()),
  ...skyline(),
];

function prefixAll(prefix: string, parts: Solid[]): Solid[] {
  return parts.map((s) => ({ ...s, id: `${prefix}-${s.id}` }));
}

// Fires: warm, short-range lights that pick out the burning wrecks against the haze.
const fire = (x: number, y: number, z: number, intensity = 28): PointLightDef => ({ position: [x, y, z], color: '#ff7a2e', intensity, distance: 16 });

// ---------------------------------------------------------------------------------------------
// Vegetation and small clutter (instanced scatter, no colliders), effects
// ---------------------------------------------------------------------------------------------

/** The 180° point mirror of a rectangle or a spot, for the north half. */
const mirrorRect = ([x0, z0, x1, z1]: Rect): Rect => [-x1, -z1, -x0, -z0];
const bothRects = (rects: Rect[]) => [...rects, ...rects.map(mirrorRect)];

/** Strips where weeds crowd: kerb lines, building bases, the foot of the plaza walls (south half; mirrored). */
const EDGES: Rect[] = bothRects([
  [-10.9, 5, -9.4, 38], // avenue kerbs
  [9.4, 5, 10.9, 38],
  [-15.8, 9, -14.8, 33], // shop front
  [14.8, 9, 15.8, 35], // SE tower base on the avenue
  [-39, 5, -37.6, 38], // alley kerbs
  [37.6, 5, 39, 38],
  [-47, 5, -45.6, 55], // outer building bases and kerbs
  [-45.4, 5, -44.2, 55],
  [45.6, 5, 47, 55],
  [44.2, 5, 45.4, 55],
  [-38, 4.4, -10, 5.8], // cross-street kerbs
  [10, 4.4, 38, 5.8],
  [-38, 37.6, -10, 39], // block corners on the plaza
  [10, 37.6, 38, 39],
  [-47, 53, 47, 55], // foot of the plaza wall
]);
/** The avenue's centre line, where weeds push up between the painted lines. */
const CENTRE: Rect[] = bothRects([[-0.9, 6, 0.9, 38]]);
/** The plazas behind the spawns. */
const PLAZAS: Rect[] = bothRects([[-47, 39, 47, 53]]);

const LOW_FERNS = ['fern_02#fern_02_d', 'fern_02#fern_02_a'];

// Model scatter is now only accents: low ferns at wall feet and bushes against walls. The green
// carpet is the procedural grass below. Nothing but the wall-side bushes grows above ~0.6 m, so
// plants never hide a player.
const scatter: ScatterDef[] = [
  // Low ferns at the foot of walls and kerbs.
  { model: LOW_FERNS, areas: EDGES, count: 240, seed: 15, scale: [1.6, 2.2], tint: '#d8f0b8', colorJitter: 0.2, maxHeight: 1, maxDistance: 32, cellSize: 16 },
  // Bushes, only where they stand against a wall.
  {
    model: 'shrub_02#shrub_02_d',
    points: [
      [-46.3, 8.5], [-46.3, 40.5], [-15.3, 31.6], [46.3, 13], [46.3, 37], [-30, 33.9],
      [46.3, -8.5], [46.3, -40.5], [15.3, -31.6], [-46.3, -13], [-46.3, -37], [30, -33.9],
    ],
    seed: 18,
    scale: [1, 1.3],
    tint: '#d0e8b0',
    colorJitter: 0.2,
    maxDistance: 50,
    sway: 0.4,
    cellSize: 16,
  },
];

/** Doorways kept clear of grass: shop doors (SW only) and the office towers' lobby doors (both towers). */
const DOORS: Rect[] = [
  [-17, 11, -14.5, 13.6], [-17, 21, -14.5, 23.5], [-24, 7.5, -21.5, 10.5], [-36.5, 15, -33.5, 17.5],
  ...bothRects([[-17, -24, -14.5, -20.5], [-36.5, -20, -33.5, -16.5], [-28, -10.5, -24.5, -7.5]]),
];
/** Wheel tracks down the avenue and along the cross street, worn clear of growth. */
const TRACKS: Rect[] = [...bothRects([[-6.6, 5, -2.4, 38], [2.4, 5, 6.6, 38]]), [-40, -1.6, 40, 1.6]];

/** Overgrown lots and plazas (south half; bothRects mirrors them north). */
const LOTS_S: Rect[] = [[-38, 5, -10, 38], [10, 5, 38, 38], [-47, 39, -16, 53], [-16, 39, 16, 53], [16, 39, 47, 53]];

/** `n` random rectangles `size` m across inside each region, mirrored to the north: overlapping clumps. */
function clumps(regions: Rect[], n: number, size: [number, number], seed: number): Rect[] {
  const rand = seededRandom(seed);
  const out: Rect[] = [];
  for (const [x0, z0, x1, z1] of regions)
    for (let i = 0; i < n; i++) {
      const w = size[0] + rand() * (size[1] - size[0]);
      const d = size[0] + rand() * (size[1] - size[0]);
      const x = x0 + rand() * (x1 - x0 - w);
      const z = z0 + rand() * (z1 - z0 - d);
      out.push([x, z, x + w, z + d]);
    }
  return bothRects(out);
}

// The green carpet is layered so its density varies: a thin open layer everywhere, thick bands along
// kerbs and wall feet, broad overlapping patches in the lots and plazas, and dense, taller cores
// inside them (open ~2, patches ~5, cores ~8-9 tufts/m², more where patches overlap). maxHeight keeps
// it off every roof and the parking deck; under a roof the topmost surface is the roof, so interiors
// stay clear. Doorways stay clear. Nothing grows above ~0.62 m, so grass never hides a player.
const GREEN = { baseColor: '#1f3314', tipColor: '#62803a', colorJitter: 0.4, maxHeight: 0.5, maxDistance: 30, cellSize: 30 };
const grass: GrassFieldDef[] = [
  // Thin open layer over the plazas, block pavements, alley verges and the avenue's centre line.
  {
    ...GREEN,
    areas: [...PLAZAS, ...bothRects([[-38, 5, -10, 38], [10, 5, 38, 38], [-47, 5, -45, 55], [45, 5, 47, 55]]), ...CENTRE],
    avoid: DOORS,
    density: 2.4,
    height: [0.18, 0.42],
    edgeBias: { width: 0.8, strength: 2 },
    tipColor: '#6c8040',
    seed: 1,
  },
  // Thick bands along kerbs and wall feet.
  { ...GREEN, areas: EDGES, avoid: DOORS, density: 5, height: [0.25, 0.52], edgeBias: { width: 0.5, strength: 1 }, seed: 3 },
  // Broad overlapping patches in the lots and plazas.
  { ...GREEN, areas: clumps(LOTS_S, 14, [3, 8], 31), avoid: DOORS, density: 3.5, height: [0.25, 0.5], width: 1.25, seed: 4 },
  // Dense, taller cores inside them.
  {
    ...GREEN,
    areas: clumps(LOTS_S, 22, [1.2, 3.2], 37),
    avoid: DOORS,
    density: 5.5,
    height: [0.38, 0.62],
    width: 1.35,
    baseColor: '#1a2c10',
    tipColor: '#587a30',
    seed: 5,
  },
  // Short, dry weeds in the road cracks: sparse in the open, thick along kerbs; wheel tracks stay clear.
  {
    areas: [...bothRects([[-10, 5, 10, 38], [-45, 5, -38, 55], [38, 5, 45, 55]]), [-47, -5, 47, 5]],
    avoid: TRACKS,
    density: 0.5,
    height: [0.12, 0.3],
    edgeBias: { width: 0.4, strength: 5 },
    baseColor: '#2e3a1a',
    tipColor: '#8a9450',
    colorJitter: 0.35,
    maxHeight: 0.5,
    maxDistance: 25,
    cellSize: 30,
    seed: 2,
  },
];

/** Sun direction (towards the sun), for light shafts that line up with the real shadows. */
const SUN: Vec3 = [-60, 70, 25];
const SUN_DIR = new Vector3(...SUN).normalize();
const shaft = (to: Vec3, length: number, radius: [number, number], intensity = 0.14): EffectDef => ({
  kind: 'lightShaft',
  from: [to[0] + SUN_DIR.x * length, to[1] + SUN_DIR.y * length, to[2] + SUN_DIR.z * length],
  to,
  radius,
  intensity,
  color: '#ffe9c4',
});
const burning = (x: number, y: number, z: number, size: number): EffectDef => ({ kind: 'fire', position: [x, y, z], size, embers: 8 });

const effects: EffectDef[] = [
  // Burning wrecks (their lights are the theme's point lights).
  burning(-4.5, 1.7, 33.3, 1.2),
  burning(4.5, 1.7, -33.3, 1.2),
  burning(7.4, 0, 2.8, 1.3),
  burning(-28.5, KERB, 31.5, 1.3),
  // Sun shafts, each starting below the roofline: into the collapsed shop, and through the gaps where
  // the cross street meets the two alleys (the sun is low in the west, so it pours along the street).
  shaft([-26, KERB + 0.3, 28], 14, [1.4, 2.4], 0.3),
  shaft([-40.5, 0.3, 0], 13, [1.6, 2.6], 0.2),
  shaft([41.5, 0.3, -1], 13, [1.6, 2.6], 0.2),
];


/**
 * Step 2.6 pickup spots: mirrored pairs (one on each team's half) across the lanes, between the bases and the middle;
 * the gear named here sits on its spot at the start, then everything comes back at random free spots.
 */
const pickups: PickupSpot[] = [
  { position: [-36.5, 0.18, 9.5], gear: 'waterBalloons' },
  { position: [-36.5, 0.18, -9.5], gear: 'waterBalloons' },
  { position: [-13.5, 0.18, 9.5], gear: 'bloopPump' },
  { position: [-13.5, 0.18, -9.5], gear: 'hoseSprayer' },
  { position: [36.5, 0.18, 9.5], gear: 'rapidSplatter' },
  { position: [36.5, 0.18, -9.5], gear: 'longDrip' },
  { position: [7.5, 0, 32.5], gear: 'splatMine' },
  { position: [7.5, 0, -32.5], gear: 'popShield' },
  { position: [43.5, 0, 32.5] },
  { position: [43.5, 0, -32.5] },
  { position: [-41.5, 0, 32.5] },
  { position: [-41.5, 0, -32.5] },
];

export const downtownMap: GameMap = {
  id: 'downtown',
  name: 'Downtown Ruins',
  description: 'Overgrown city streets, collapsed shops and a parking deck.',
  size: SIZE,
  levels: [{ from: -10, floor: 0 }, { from: 3.2, floor: 4, label: 'Upstairs' }],
  materials: {
    boundary: { color: '#000000' },
    // Photo textures (Poly Haven, CC0) on every large surface; the theme's moss cover grows over them.
    asphalt: { color: '#c8c4b8', texture: { set: 'asphalt_02', tile: 4 }, cover: false },
    sidewalk: { color: '#bfb8ac', texture: { set: 'concrete_pavement' }, cover: 0.1 },
    paint: { color: '#a8a496', roughness: 0.9 },
    lineYellow: { color: '#a8904a', roughness: 0.9 },
    pothole: { color: '#6e675e', texture: { set: 'rubble', tile: 1.2, normalScale: 2 } },
    concrete: { color: '#e2dbd0', texture: { set: 'concrete_wall_006', tile: 3.5 } },
    brick: { color: '#e6d6c8', texture: { set: 'brick_wall_10' } },
    mossBrick: { color: '#f0eee6', texture: { set: 'mossy_brick', tile: 2.5 } },
    yellowBrick: { color: '#e6dcc4', texture: { set: 'yellow_bricks', tile: 2.2 } },
    plaster: { color: '#e4ddd0', texture: { set: 'worn_mossy_plasterwall', tile: 3 } },
    paintedBrick: { color: '#b4b4ae', texture: { set: 'painted_brick', tile: 2.2 } },
    trim: { color: '#8a837a', texture: { set: 'dirty_concrete', tile: 2 }, cover: 0.35 },
    window: { color: '#1e2226', roughness: 0.3, metalness: 0.4, cover: false },
    // Dark reflective curtain glass; the facade-tile texture at 16 m per repeat gives it a fine mullion grid.
    officeGlass: { color: '#3c464e', texture: { set: 'rectangular_facade_tiles', tile: 16, normalScale: 0.4 }, roughness: 0.12, metalness: 0.8, cover: false },
    bark: { color: '#5a4a40', texture: { set: 'tree_bark_03', tile: 1.2 } },
    rubble: { color: '#b4aa9c', texture: { set: 'rubble', tile: 1.6, normalScale: 1.4 }, cover: 0.25 },
    barrier: { color: '#d4cdc2', texture: { set: 'dirty_concrete' } },
    rust: { color: '#ffffff', texture: { set: 'rusty_painted_metal', tile: 1.8 }, metalness: 0.3 },
    paint2: { color: '#7d8c97', texture: { set: 'rusty_metal_02', tile: 1.5 }, metalness: 0.3 },
    soot: { color: '#2c2724', texture: { set: 'rusty_painted_metal', tile: 1.2 } },
    metal: { color: '#8d8f90', texture: { set: 'rusty_metal_02', tile: 1 }, metalness: 0.4 },
    bus: { color: '#ecd068', texture: { set: 'rusty_metal_02', tile: 3 }, metalness: 0.3 },
    dumpster: { color: '#ffffff', texture: { set: 'green_metal_rust', tile: 1.3 }, metalness: 0.3 },
    wood: { color: '#ffffff', texture: { set: 'weathered_planks', tile: 1.2 } },
    tarp: { color: '#3f5a6e', roughness: 0.95, cover: false },
    skyline: { color: '#8c857a', texture: { set: 'concrete_wall_006', tile: 6 }, cover: false },
    skylineGlass: { color: '#6e767c', texture: { set: 'rectangular_facade_tiles', tile: 7 }, roughness: 0.4, metalness: 0.4, cover: false },
  },
  theme: {
    sky: '#c8cdd0',
    // Warm afternoon haze: exponential fog lets the near streets stay crisp while the skyline fades.
    fog: { color: '#aeb0a4', near: 30, far: 200, density: 0.0035 },
    hemisphere: { sky: '#dadfd8', ground: '#666a4c', intensity: 0.55 },
    sun: { position: SUN, color: '#ffe4bc', intensity: 2.3 },
    environment: { hdri: 'city', intensity: 0.5 },
    physicalSky: { elevation: 47, azimuth: 293, turbidity: 7, rayleigh: 1.4 },
    post: { aoIntensity: 2, bloomIntensity: 0.2, bloomThreshold: 0.95, vignette: 0.3, saturation: 0.05 },
    // Moss on upward faces: none on the roads (the grass carries the green there), patchy on pavements,
    // full on ledges, cornices and rubble.
    cover: { set: 'concrete_moss', amount: 0.07, tint: '#7c8a5a', sharpness: 7, noiseScale: 1.5, models: ['covered_car', 'concrete_road_barrier'] },
    particles: { kind: 'dust', count: 1800, color: '#efe2c4' },
    pointLights: [
      fire(-4.5, 2.6, 33.3),
      fire(4.5, 2.6, -33.3),
      fire(7.4, 1.8, 2.8),
      fire(-28.5, 1.8, 31.5),
    ],
  },
  scatter,
  grass,
  effects,
  solids,
  spawnPoints: [
    { id: 'south-1', position: [-34, 0, 49], yaw: 0, team: 'pink' },
    { id: 'south-2', position: [-12, 0, 50], yaw: 0, team: 'pink' },
    { id: 'south-3', position: [12, 0, 50], yaw: 0, team: 'pink' },
    { id: 'south-4', position: [34, 0, 49], yaw: 0, team: 'pink' },
    { id: 'north-1', position: [34, 0, -49], yaw: Math.PI, team: 'teal' },
    { id: 'north-2', position: [12, 0, -50], yaw: Math.PI, team: 'teal' },
    { id: 'north-3', position: [-12, 0, -50], yaw: Math.PI, team: 'teal' },
    { id: 'north-4', position: [-34, 0, -49], yaw: Math.PI, team: 'teal' },
  ],
  pickups,
  // Capture the Flag: the spawns' centre is behind the plaza dumpsters against the back walls (hidden); in front of
  // them the flags stand in the open.
  flags: { pink: [0, 0, 43], teal: [0, 0, -43] },
};
