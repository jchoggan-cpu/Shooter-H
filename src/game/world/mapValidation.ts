import { PLAYER } from '../../config/constants';
import { BOUNDARY_HEIGHT } from './mapBuilders';
import { isModelId, worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type Solid, type Vec3 } from './mapTypes';
import { isTextureSet } from './textures';

/** Performance budgets; every map must stay within them. */
export const MAP_LIMITS = {
  maxSolids: 1500,
  maxDynamic: 40,
  maxPointLights: 8,
  maxStars: 3000,
} as const;

/** Player body treated as a box for clearance checks. */
function playerBox(feet: Vec3) {
  const r = PLAYER.radius;
  return {
    min: [feet[0] - r, feet[1] + 0.01, feet[2] - r] as Vec3,
    max: [feet[0] + r, feet[1] + PLAYER.height, feet[2] + r] as Vec3,
  };
}

const overlaps = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }, axes = [0, 1, 2]) =>
  axes.every((i) => a.min[i] < b.max[i] && a.max[i] > b.min[i]);

/**
 * Returns a list of human-readable problems; an empty list means the map is valid.
 * Used by the unit tests so every map, present and future, gets the same checks.
 */
export function validateMap(map: GameMap): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(`${map.id}: ${msg}`);
  const half = map.size / 2;

  // Identity and references.
  const ids = new Set<string>();
  for (const s of map.solids) {
    if (ids.has(s.id)) err(`duplicate solid id "${s.id}"`);
    ids.add(s.id);
    if (s.shape === 'model') {
      if (!isModelId(s.model)) err(`solid "${s.id}" uses unknown model "${s.model}"`);
    } else if (!map.materials[s.material]) err(`solid "${s.id}" uses unknown material "${s.material}"`);
    const dims =
      s.shape === 'box' ? s.size
      : s.shape === 'sphere' ? [s.radius]
      : s.shape === 'model' ? [s.scale ?? 1]
      : [s.radius, s.height];
    if (dims.some((d) => !(d > 0))) err(`solid "${s.id}" has a non-positive dimension`);
    if ([...s.position, ...(s.rotation ?? [])].some((v) => !Number.isFinite(v)))
      err(`solid "${s.id}" has a non-finite position or rotation`);
  }

  for (const [name, def] of Object.entries(map.materials)) {
    if (def.texture && !isTextureSet(def.texture.set)) err(`material "${name}" uses unknown texture set "${def.texture.set}"`);
    if (def.texture?.tile !== undefined && !(def.texture.tile > 0)) err(`material "${name}" needs a positive texture tile size`);
  }

  // Budgets.
  if (map.solids.length > MAP_LIMITS.maxSolids) err(`${map.solids.length} solids exceeds ${MAP_LIMITS.maxSolids}`);
  const dynamicCount = map.solids.filter((s) => s.dynamic).length;
  if (dynamicCount > MAP_LIMITS.maxDynamic) err(`${dynamicCount} dynamic solids exceeds ${MAP_LIMITS.maxDynamic}`);
  if ((map.theme.pointLights?.length ?? 0) > MAP_LIMITS.maxPointLights) err('too many point lights');
  if ((map.theme.stars?.count ?? 0) > MAP_LIMITS.maxStars) err('too many stars');

  // Enclosure: four boundary walls, tall enough, hugging the playable square.
  const bounds = map.solids.filter((s) => s.role === 'boundary').map(worldAabb);
  const sides = {
    north: bounds.some((b) => b.max[2] <= -half + 0.01 && b.max[2] >= -half - 0.01 && b.min[0] <= -half && b.max[0] >= half),
    south: bounds.some((b) => b.min[2] >= half - 0.01 && b.min[2] <= half + 0.01 && b.min[0] <= -half && b.max[0] >= half),
    east: bounds.some((b) => b.min[0] >= half - 0.01 && b.min[0] <= half + 0.01 && b.min[2] <= -half && b.max[2] >= half),
    west: bounds.some((b) => b.max[0] <= -half + 0.01 && b.max[0] >= -half - 0.01 && b.min[2] <= -half && b.max[2] >= half),
  };
  for (const [side, ok] of Object.entries(sides)) if (!ok) err(`no boundary wall on the ${side} side`);
  if (bounds.some((b) => b.min[1] > 0 || b.max[1] < BOUNDARY_HEIGHT - 0.01)) err('boundary walls must run from the ground up to BOUNDARY_HEIGHT');

  // Something must cover the whole floor so nobody falls out of the world.
  const grounds = map.solids.filter((s) => s.role === 'ground' && hasCollider(s)).map(worldAabb);
  const fullFloor = grounds.some(
    (g) => g.min[0] <= -half && g.max[0] >= half && g.min[2] <= -half && g.max[2] >= half && g.max[1] <= 0.01 && g.max[1] >= -5,
  );
  if (!fullFloor) err('no ground solid covers the whole playable area near y = 0');

  // Colliding geometry stays inside the walls (decor such as distant mountains may sit outside).
  for (const s of map.solids) {
    if (!hasCollider(s) || s.role === 'boundary' || s.role === 'ground') continue;
    const b = worldAabb(s);
    if (b.min[0] < -half - 0.01 || b.max[0] > half + 0.01 || b.min[2] < -half - 0.01 || b.max[2] > half + 0.01)
      err(`solid "${s.id}" sticks out of the playable area`);
  }

  // Dynamic bodies must not start inside static geometry, or Rapier flings them out on the first step.
  const statics = map.solids.filter((s) => hasCollider(s) && !s.dynamic).map((s) => ({ s, b: worldAabb(s) }));
  for (const d of map.solids.filter((s) => s.dynamic)) {
    const db = worldAabb(d);
    // Shrink slightly so resting contact (touching faces) is allowed.
    const inner = { min: db.min.map((v) => v + 0.02) as Vec3, max: db.max.map((v) => v - 0.02) as Vec3 };
    for (const { s, b } of statics) if (overlaps(inner, b)) err(`dynamic solid "${d.id}" starts inside "${s.id}"`);
  }

  // Spawn points: enough of them, inside, standing on something, and not inside anything.
  if (map.spawnPoints.length < 2) err('needs at least two spawn points');
  const solidBoxes = map.solids.filter(hasCollider).map((s) => ({ s, b: worldAabb(s) }));
  for (const sp of map.spawnPoints) {
    const [x, y, z] = sp.position;
    if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1) err(`spawn "${sp.id}" is outside the playable area`);
    const standsOn = solidBoxes.some(
      ({ s, b }) => !s.dynamic && !s.rotation && s.shape !== 'model' && Math.abs(b.max[1] - y) < 0.05 && x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2],
    );
    if (!standsOn) err(`spawn "${sp.id}" is not standing on a flat solid surface`);
    const body = playerBox(sp.position);
    for (const { s, b } of solidBoxes) {
      // Dynamic solids fall, so only their footprint matters, not their starting height.
      if (overlaps(body, b, s.dynamic ? [0, 2] : [0, 1, 2])) err(`spawn "${sp.id}" overlaps "${s.id}"`);
    }
  }
  map.spawnPoints.forEach((a, i) =>
    map.spawnPoints.slice(i + 1).forEach((b) => {
      if (overlaps(playerBox(a.position), playerBox(b.position))) err(`spawns "${a.id}" and "${b.id}" overlap`);
    }),
  );

  return errors;
}

/** Ids of solids in a list; handy in tests. */
export const idsOf = (solids: Solid[]) => solids.map((s) => s.id);
