/**
 * Small helpers that map files compose. They return plain Solid data, so anything built here is
 * checked by the shared map validation tests like hand-written solids.
 */
import { modelInfo } from './mapGeometry';
import type { Solid, SolidRole, Vec3 } from './mapTypes';

export const BOUNDARY_HEIGHT = 30;

/** Invisible walls just outside the playable square so nobody can leave the map. */
export function boundary(size: number, thickness = 2): Solid[] {
  const half = size / 2;
  const y = BOUNDARY_HEIGHT / 2;
  const span = size + thickness * 2;
  const wall = (id: string, position: Vec3, sizeV: Vec3): Solid => ({
    id,
    role: 'boundary',
    shape: 'box',
    position,
    size: sizeV,
    material: 'boundary',
  });
  return [
    wall('boundary-north', [0, y, -half - thickness / 2], [span, BOUNDARY_HEIGHT, thickness]),
    wall('boundary-south', [0, y, half + thickness / 2], [span, BOUNDARY_HEIGHT, thickness]),
    wall('boundary-east', [half + thickness / 2, y, 0], [thickness, BOUNDARY_HEIGHT, span]),
    wall('boundary-west', [-half - thickness / 2, y, 0], [thickness, BOUNDARY_HEIGHT, span]),
  ];
}

/** A ground slab whose top surface is at `top`, covering the whole map plus a margin. */
export function groundSlab(id: string, size: number, material: string, top = 0, thickness = 1): Solid {
  const span = size + 8; // extends under the boundary walls so there is no edge to fall through
  return { id, role: 'ground', shape: 'box', position: [0, top - thickness / 2, 0], size: [span, thickness, span], material };
}

/** Axis-aligned box from its footprint centre (x, z), base height and size. Saves doing y = base + h/2 by hand. */
export function boxAt(
  id: string,
  role: SolidRole,
  material: string,
  x: number,
  z: number,
  size: Vec3,
  base = 0,
  extra: Partial<Pick<Solid, 'rotation' | 'dynamic' | 'collider' | 'castShadow'>> = {},
): Solid {
  return { id, role, shape: 'box', material, position: [x, base + size[1] / 2, z], size, ...extra };
}

/** Upright cylinder standing on `base`. */
export function cylinderAt(
  id: string,
  role: SolidRole,
  material: string,
  x: number,
  z: number,
  radius: number,
  height: number,
  base = 0,
  extra: Partial<Pick<Solid, 'rotation' | 'dynamic' | 'collider' | 'castShadow'>> = {},
): Solid {
  return { id, role, shape: 'cylinder', material, position: [x, base + height / 2, z], radius, height, ...extra };
}

/** Upright cone standing on `base`. */
export function coneAt(
  id: string,
  role: SolidRole,
  material: string,
  x: number,
  z: number,
  radius: number,
  height: number,
  base = 0,
  extra: Partial<Pick<Solid, 'rotation' | 'dynamic' | 'collider' | 'castShadow'>> = {},
): Solid {
  return { id, role, shape: 'cone', material, position: [x, base + height / 2, z], radius, height, ...extra };
}

/**
 * A ramp: a box tilted around X (when it runs along z) or Z (along x) so its top surface rises
 * `rise` metres over `run` metres, starting at ground height `base` at (x, z) on the low end.
 * Keep the slope under ~35° (rise/run < 0.7) so the Phase 2 character controller can climb it.
 */
export function ramp(
  id: string,
  material: string,
  x: number,
  z: number,
  width: number,
  run: number,
  rise: number,
  direction: '+x' | '-x' | '+z' | '-z',
  base = 0,
  thickness = 0.4,
): Solid {
  const length = Math.hypot(run, rise);
  const angle = Math.atan2(rise, run);
  const sign = direction[0] === '+' ? 1 : -1;
  const alongX = direction[1] === 'x';
  // Centre of the top surface is halfway along, half the rise up; drop by half the thickness along the normal.
  const cx = alongX ? x + (sign * run) / 2 : x;
  const cz = alongX ? z : z + (sign * run) / 2;
  const nx = alongX ? -sign * Math.sin(angle) : 0;
  const nz = alongX ? 0 : -sign * Math.sin(angle);
  const cy = base + rise / 2 - (Math.cos(angle) * thickness) / 2;
  return {
    id,
    role: 'ground',
    shape: 'box',
    material,
    position: [cx - (nx * thickness) / 2, cy, cz - (nz * thickness) / 2],
    size: alongX ? [length, thickness, width] : [width, thickness, length],
    // Tilting about Z raises +x when the angle is positive; about X, a negative angle raises -z.
    rotation: alongX ? [0, 0, sign * angle] : [-sign * angle, 0, 0],
  };
}

/** Prefix every id in a group so reused pieces (a house, a container stack) stay unique. */
export function prefixIds(prefix: string, solids: Solid[]): Solid[] {
  return solids.map((s) => ({ ...s, id: `${prefix}-${s.id}` }));
}

/** Seeded pseudo-random generator so scattered props (trees, rubble) land identically on every load. */
export function seededRandom(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mirror solids across z = 0 (a map's second half), prefixing ids with `n-`. Reflection negates z and flips the sense
 * of X and Y rotations (M·R·M for M = diag(1, 1, -1)), which holds for any XYZ Euler combination. A model is turned,
 * not reflected: to yaw PI - yaw, with its origin moved so its bounding-box centre mirrors exactly (so whatever faced
 * +z now faces -z). `material` renames primitive materials on the way (e.g. a team colour to the other team's).
 */
export function mirrorZ(solids: Solid[], material?: (name: string) => string): Solid[] {
  return solids.map((s) => {
    const [x, y, z] = s.position;
    const r = s.rotation;
    const mirrored: Solid = {
      ...s,
      id: `n-${s.id}`,
      position: [x, y, -z] as Vec3,
      ...(r ? { rotation: [-r[0], -r[1], r[2]] as Vec3 } : {}),
    };
    if (mirrored.shape !== 'model' && material) mirrored.material = material(mirrored.material);
    if (s.shape === 'model') {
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
