import { Euler, Quaternion, Vector3 } from 'three';
import { CHARACTER, MATCH, PLAYER } from '../../config/constants';
import { BOUNDARY_HEIGHT } from './mapBuilders';
import { isModelId, scatterVariants, worldAabb } from './mapGeometry';
import { hasCollider, type EffectDef, type GameMap, type Vec3 } from './mapTypes';
import { grassBudget } from './grassMath';
import { scatterBudget } from './scatterMath';
import { bouncePadProblems } from './bouncePadRules';
import { pickupProblems } from './pickupPlacement';
import { flagProblems } from './flagPlacement';
import { ffaSpawnProblems } from './ffaSpawns';
import { targetProblems } from './targetPlacement';
import { moverProblems } from './movers';
import { climbProblems } from './climb';
import { ballPitProblems } from './ballPit';
import { swingerProblems } from './swingers';
import { undergroundProblems } from './tunnels';
import { levelProblems } from '../minimap/levels';
import { isKitKind } from './kitShapes';
import { isTextureSet } from './textures';

/**
 * Performance budgets; every map must stay within them. Scatter numbers are worst-case estimates before
 * culling (instances asked for × their models' triangles), sized for ~60 fps on a mid-range laptop GPU.
 */
export const MAP_LIMITS = {
  maxSolids: 1500,
  maxDynamic: 40,
  /** Theme point lights plus fire effects with a light: every one adds shading cost to every lit pixel. */
  maxPointLights: 8,
  maxStars: 3000,
  maxScatterInstances: 20000,
  /** Scatter and procedural grass together (grass tufts are 12 triangles each). */
  maxScatterTriangles: 5_000_000,
  maxGrassTufts: 150_000,
  maxParticles: 12000,
  maxEffects: 64,
  maxEmbersPerFire: 48,
  /** Balloons and practice buddies: each is a draw or two and a physics body. */
  maxTargets: 24,
} as const;

/** Point lights the map will create: theme lights plus one per fire effect that has a light. */
export const pointLightCount = (map: GameMap) =>
  (map.theme.pointLights?.length ?? 0) + (map.effects ?? []).filter((e) => e.kind === 'fire' && e.light).length;

/** The biggest Team Splat team: every team base needs a spawn point per member. */
const MAX_TEAM_SIZE = Math.max(...MATCH.teamSizes);

const isColor = (c: string | undefined) => c === undefined || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c);
const finite = (...v: number[]) => v.every(Number.isFinite);
const inRange = (v: number | undefined, lo: number, hi: number) => v === undefined || (v >= lo && v <= hi);

/**
 * Slope of a box's own top face (radians from horizontal): how steep a ramp built by tilting a box (see
 * mapBuilders.ramp) is to walk on. An unrotated box, or any other shape, is 0.
 */
export function walkSlope(s: { shape: string; rotation?: Vec3 }): number {
  if (s.shape !== 'box' || !s.rotation) return 0;
  const up = new Vector3(0, 1, 0).applyQuaternion(new Quaternion().setFromEuler(new Euler(...s.rotation)));
  return Math.acos(Math.min(1, Math.abs(up.y)));
}

/** Checks the optional look fields: cover, particles, sky body, fog density, scatter, grass and effects. */
function validateLooks(map: GameMap, err: (msg: string) => void) {
  const { cover, particles, skyBody, fog } = map.theme;
  if (fog.density !== undefined && !(fog.density > 0 && fog.density <= 0.5)) err('fog density must be in (0, 0.5]');
  if (cover) {
    if (!isTextureSet(cover.set)) err(`cover uses unknown texture set "${cover.set}"`);
    if (!inRange(cover.amount, 0, 1)) err('cover amount must be 0..1');
    if (!inRange(cover.sharpness, 0.1, 50) || !inRange(cover.noiseScale, 0.05, 1000) || !inRange(cover.tile, 0.01, 1000))
      err('cover sharpness, noiseScale and tile must be positive and sane');
    if (!isColor(cover.tint)) err('cover tint must be a #rgb or #rrggbb colour');
    if (Array.isArray(cover.models)) for (const m of cover.models) if (!isModelId(m)) err(`cover lists unknown model "${m}"`);
  }
  for (const [name, def] of Object.entries(map.materials))
    if (typeof def.cover === 'number' && !inRange(def.cover, 0, 1)) err(`material "${name}" cover must be false or 0..1`);
  if (particles) {
    if (!['snow', 'dust', 'ash', 'embers'].includes(particles.kind)) err(`unknown particle kind "${particles.kind}"`);
    if (!(Number.isInteger(particles.count) && particles.count > 0 && particles.count <= MAP_LIMITS.maxParticles))
      err(`particle count must be a whole number in 1..${MAP_LIMITS.maxParticles}`);
    if (!inRange(particles.size, 0.001, 2) || !inRange(particles.speed, 0, 20) || !inRange(particles.area, 5, 200))
      err('particle size, speed or area out of range');
    if (particles.wind && !finite(...particles.wind)) err('particle wind must be finite');
    if (!isColor(particles.color)) err('particle colour must be a #rgb or #rrggbb colour');
  }
  if (skyBody) {
    if (!['earth', 'moon', 'gasGiant'].includes(skyBody.kind)) err(`unknown sky body "${skyBody.kind}"`);
    if (!inRange(skyBody.elevation, -90, 90) || !finite(skyBody.azimuth, skyBody.spin ?? 0)) err('sky body angles out of range');
    if (!(skyBody.angularSize > 0 && skyBody.angularSize <= 60)) err('sky body angularSize must be in (0, 60] degrees');
    if (skyBody.light && !(finite(skyBody.light.azimuth, skyBody.light.elevation) && inRange(skyBody.light.elevation, -90, 90)))
      err('sky body light needs a finite azimuth and an elevation in -90..90');
  }

  (map.scatter ?? []).forEach((d, i) => {
    const at = `scatter[${i}]`;
    const variants = scatterVariants(d.model);
    if (!variants.length) err(`${at} names no model`);
    for (const ref of variants) if (!isModelId(ref)) err(`${at} uses unknown model "${ref}"`);
    if (d.count !== undefined && !(Number.isInteger(d.count) && d.count >= 0)) err(`${at} count must be a whole number >= 0`);
    if ((d.count ?? 0) > 0 && !d.areas?.length) err(`${at} has a count but no areas`);
    for (const r of [...(d.areas ?? []), ...(d.avoid ?? [])])
      if (!finite(...r) || !(r[0] < r[2] && r[1] < r[3])) err(`${at} has a rect that is not [x0, z0, x1, z1] with x0 < x1, z0 < z1`);
    if (d.points?.some((p) => !finite(...p))) err(`${at} has a non-finite point`);
    if (d.scale && !(d.scale[0] > 0 && d.scale[0] <= d.scale[1])) err(`${at} scale must be [min, max] with 0 < min <= max`);
    if (!inRange(d.colorJitter, 0, 1) || !inRange(d.sway, 0, 10)) err(`${at} colorJitter must be 0..1 and sway 0..10`);
    if (!inRange(d.maxDistance, 1, 1000) || !inRange(d.cellSize, 2, 200)) err(`${at} maxDistance or cellSize out of range`);
    if (!isColor(d.tint)) err(`${at} tint must be a #rgb or #rrggbb colour`);
    if (d.maxHeight !== undefined && !Number.isFinite(d.maxHeight)) err(`${at} maxHeight must be a finite height`);
    if (d.seed !== undefined && !Number.isInteger(d.seed)) err(`${at} seed must be a whole number`);
  });
  (map.grass ?? []).forEach((g, i) => {
    const at = `grass[${i}]`;
    if (!g.areas?.length) err(`${at} has no areas`);
    for (const r of [...(g.areas ?? []), ...(g.avoid ?? [])])
      if (!finite(...r) || !(r[0] < r[2] && r[1] < r[3])) err(`${at} has a rect that is not [x0, z0, x1, z1] with x0 < x1, z0 < z1`);
    if (!(g.density > 0 && g.density <= 40)) err(`${at} density must be in (0, 40] tufts per m²`);
    if (g.height && !(g.height[0] > 0 && g.height[0] <= g.height[1] && g.height[1] <= 3)) err(`${at} height must be [min, max] with 0 < min <= max <= 3`);
    if (g.width !== undefined && !(g.width > 0 && g.width <= 5)) err(`${at} width must be in (0, 5]`);
    if (g.edgeBias && !(g.edgeBias.width > 0 && g.edgeBias.width <= 5 && inRange(g.edgeBias.strength, 0, 20) && finite(g.edgeBias.strength)))
      err(`${at} edgeBias needs width in (0, 5] and strength 0..20`);
    if (!isColor(g.baseColor) || !isColor(g.tipColor)) err(`${at} baseColor and tipColor must be #rgb or #rrggbb colours`);
    if (!inRange(g.colorJitter, 0, 1) || !inRange(g.sway, 0, 10)) err(`${at} colorJitter must be 0..1 and sway 0..10`);
    if (!inRange(g.maxDistance, 1, 200) || !inRange(g.cellSize, 4, 200)) err(`${at} maxDistance or cellSize out of range`);
    if (g.maxHeight !== undefined && !Number.isFinite(g.maxHeight)) err(`${at} maxHeight must be a finite height`);
    if (g.seed !== undefined && !Number.isInteger(g.seed)) err(`${at} seed must be a whole number`);
  });
  const budget = scatterBudget(map);
  const grass = grassBudget(map);
  if (budget.instances > MAP_LIMITS.maxScatterInstances) err(`${budget.instances} scatter instances exceeds ${MAP_LIMITS.maxScatterInstances}`);
  if (grass.tufts > MAP_LIMITS.maxGrassTufts) err(`up to ${grass.tufts} grass tufts exceeds ${MAP_LIMITS.maxGrassTufts}: lower density or smaller areas`);
  if (budget.triangles + grass.triangles > MAP_LIMITS.maxScatterTriangles)
    err(
      grass.triangles
        ? `scatter (~${budget.triangles}) and grass (~${grass.triangles}) would draw ~${budget.triangles + grass.triangles} triangles, over ${MAP_LIMITS.maxScatterTriangles}: fewer instances, lighter models or less grass`
        : `scatter would draw ~${budget.triangles} triangles, over ${MAP_LIMITS.maxScatterTriangles}: fewer instances or lighter models`,
    );

  const effects = map.effects ?? [];
  if (effects.length > MAP_LIMITS.maxEffects) err(`${effects.length} effects exceeds ${MAP_LIMITS.maxEffects}`);
  effects.forEach((e, i) => {
    const problem = effectProblem(e);
    if (problem) err(`effects[${i}] (${e.kind}) ${problem}`);
  });
}

/** What is wrong with one effect, or undefined. */
function effectProblem(e: EffectDef): string | undefined {
  if (!isColor(e.color)) return 'colour must be a #rgb or #rrggbb colour';
  switch (e.kind) {
    case 'fire':
      if (!finite(...e.position) || !(e.size > 0 && e.size <= 10)) return 'needs a finite position and size in (0, 10]';
      if (e.embers !== undefined && !(Number.isInteger(e.embers) && e.embers >= 0 && e.embers <= MAP_LIMITS.maxEmbersPerFire))
        return `embers must be a whole number 0..${MAP_LIMITS.maxEmbersPerFire}`;
      if (e.light && !(e.light.intensity > 0 && e.light.distance > 0 && isColor(e.light.color))) return 'light needs positive intensity and distance';
      return;
    case 'hologram':
      if (!finite(...e.position) || !(e.radius > 0 && e.radius <= 20)) return 'needs a finite position and a radius in (0, 20]';
      if ((e.rings !== undefined && !(Number.isInteger(e.rings) && e.rings >= 0 && e.rings <= 4)) || !inRange(e.coneHeight, 0, 50))
        return 'rings must be a whole number 0..4 and coneHeight 0..50';
      return;
    case 'lightShaft':
      if (!finite(...e.from, ...e.to) || e.from.every((v, k) => v === e.to[k])) return 'needs distinct, finite from and to';
      if (!(e.radius[0] >= 0 && e.radius[1] >= 0 && e.radius[0] + e.radius[1] > 0)) return 'radius must be non-negative and not both 0';
      if (!inRange(e.intensity, 0, 5) || !inRange(e.sides, 3, 64)) return 'intensity must be 0..5 and sides 3..64';
      return;
    case 'screen':
      if (!finite(...e.position, ...(e.rotation ?? [])) || !(e.size[0] > 0 && e.size[1] > 0)) return 'needs a finite position and positive size';
      if (!['console', 'graph', 'map', 'warning'].includes(e.variant)) return `unknown variant "${e.variant}"`;
      if (!inRange(e.intensity, 0, 20)) return 'intensity must be 0..20';
      return;
    default:
      return `unknown effect kind "${(e as { kind: string }).kind}"`;
  }
}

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
  if (pointLightCount(map) > MAP_LIMITS.maxPointLights)
    err(`${pointLightCount(map)} point lights (theme + fire) exceeds ${MAP_LIMITS.maxPointLights}`);
  if ((map.theme.stars?.count ?? 0) > MAP_LIMITS.maxStars) err('too many stars');

  validateLooks(map, err);
  for (const problem of targetProblems(map)) err(problem);
  for (const problem of pickupProblems(map)) err(problem);
  // Capture the Flag: spots the map gives (derived ones are checked over every map in maps.test.ts).
  if (map.flags) for (const problem of flagProblems(map, map.flags)) err(problem);
  // Free-for-All: spawn spots the map gives (derived ones are checked over every map in maps.test.ts).
  if (map.ffaSpawns) for (const problem of ffaSpawnProblems(map, map.ffaSpawns)) err(problem);
  for (const problem of bouncePadProblems(map)) err(problem);
  for (const problem of moverProblems(map)) err(problem);
  for (const problem of [...climbProblems(map), ...ballPitProblems(map), ...swingerProblems(map), ...undergroundProblems(map), ...levelProblems(map)]) err(problem);
  (map.kit ?? []).forEach((p, i) => {
    if (!isKitKind(p.kind) || (p.low && p.low !== 'none' && !isKitKind(p.low))) err(`kit[${i}] has unknown shape "${p.kind}"`);
    if (!map.materials[p.material]) err(`kit[${i}] uses unknown material "${p.material}"`);
    if (![...p.position, p.yaw ?? 0, ...[p.scale ?? 1].flat()].every(Number.isFinite)) err(`kit[${i}] has a non-finite number`);
  });
  if ((map.targets?.length ?? 0) > MAP_LIMITS.maxTargets) err(`${map.targets!.length} targets exceeds ${MAP_LIMITS.maxTargets}`);
  const rim = map.theme.rimLight;
  if (rim && (!isColor(rim.color) || !inRange(rim.intensity, 0, 5))) err('rimLight needs a #rgb or #rrggbb colour and intensity 0..5');
  const post = map.theme.post ?? {};
  for (const k of ['paintStrength', 'paintTexture', 'paintSplitTone', 'paintInk'] as const)
    if (!inRange(post[k], 0, 1)) err(`post.${k} must be 0..1`);
  if (!inRange(post.paintRadius, 1, 6)) err('post.paintRadius must be 1..6 pixels');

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

  // Climbability, so a map edit cannot silently strand the player: tilted walkable boxes (ramps) must be no steeper
  // than the character controller climbs, and stairs (walkable boxes whose id names a "stair" or "step", numbered
  // per flight) must rise no more than it steps up, from the floor to the first tread and tread to tread.
  // Rubble or rocks marked 'ground' with odd angles would need a different role; other stairs need such an id.
  for (const s of map.solids) {
    if (s.role !== 'ground' || s.shape !== 'box') continue;
    const slope = walkSlope(s);
    if (slope > CHARACTER.maxClimbAngle + 1e-6)
      err(`ramp "${s.id}" is ${((slope * 180) / Math.PI).toFixed(1)}°, steeper than the player can climb`);
  }
  const flights = new Map<string, { bottom: number; top: number }[]>();
  for (const s of map.solids) {
    if (s.role !== 'ground' || s.shape !== 'box' || s.rotation || !/stair|step/i.test(s.id)) continue;
    const key = s.id.replace(/\d+(?=\D*$)/, '#'); // "stair-3" and "stair-4" belong to one flight
    const b = worldAabb(s);
    if (!flights.has(key)) flights.set(key, []);
    flights.get(key)!.push({ bottom: b.min[1], top: b.max[1] });
  }
  for (const [key, treads] of flights) {
    treads.sort((a, b) => a.top - b.top);
    const rises = treads.map((t, i) => t.top - (i === 0 ? t.bottom : treads[i - 1].top));
    const worst = Math.max(...rises);
    if (worst > CHARACTER.stepHeight + 1e-6) err(`stairs "${key}" have a ${worst.toFixed(2)} m riser, taller than the player steps up`);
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
  // Team bases (Team Splat): all spawns or none carry a team; each team has enough spawns for the biggest team,
  // and the bases are well apart so nobody respawns in the other team's face.
  const teamed = map.spawnPoints.filter((sp) => sp.team);
  if (teamed.length && teamed.length !== map.spawnPoints.length) err('either every spawn point has a team or none does');
  if (teamed.length) {
    const centre = (team: string) => {
      const list = teamed.filter((sp) => sp.team === team);
      return { n: list.length, x: list.reduce((a, sp) => a + sp.position[0], 0) / list.length, z: list.reduce((a, sp) => a + sp.position[2], 0) / list.length };
    };
    const pink = centre('pink');
    const teal = centre('teal');
    for (const [name, c] of [['pink', pink], ['teal', teal]] as const)
      if (c.n < MAX_TEAM_SIZE) err(`team ${name} has ${c.n} spawn points, needs at least ${MAX_TEAM_SIZE}`);
    if (pink.n && teal.n && Math.hypot(pink.x - teal.x, pink.z - teal.z) < map.size * 0.4) err('the pink and teal bases are too close together');
  }
  map.spawnPoints.forEach((a, i) =>
    map.spawnPoints.slice(i + 1).forEach((b) => {
      if (overlaps(playerBox(a.position), playerBox(b.position))) err(`spawns "${a.id}" and "${b.id}" overlap`);
    }),
  );

  return errors;
}
