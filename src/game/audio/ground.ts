import type { GameMap, Solid } from '../world/mapTypes';
import { beltSpeedAt } from '../world/escalatorRide';
import { overMover } from '../world/movers';
import { pitAt } from '../world/ballPit';
import { solidTouching, solidUnder } from '../world/surface';
import { surfaceKindOf, type SurfaceKind } from './surfaceKinds';

/** Places whose sound isn't a solid's (a pool of plastic balls, a puddle): the kind of ground there, or null. */
export type GroundZone = (x: number, y: number, z: number) => SurfaceKind | null;
const zones = new WeakMap<GameMap, GroundZone[]>();
/** Adds a zone to a map (looked at before its solids); returns how to take it away again. */
export function addGroundZone(map: GameMap, zone: GroundZone): () => void {
  const list = zones.get(map) ?? [];
  zones.set(map, list);
  list.push(zone);
  return () => void list.splice(list.indexOf(zone), 1);
}

const kinds = new WeakMap<Solid, SurfaceKind>();
/** What a map's solid sounds like (worked out once per solid). */
export function kindOfSolid(map: GameMap, s: Solid): SurfaceKind {
  let k = kinds.get(s);
  if (!k) {
    // Models carry their own textures: their name says what they are.
    k = s.shape === 'model' ? surfaceKindOf(s.model, { color: '#ffffff', cover: false }) : surfaceKindOf(s.material, map.materials[s.material], map.theme.cover);
    kinds.set(s, k);
  }
  return k;
}

/**
 * What is under the feet at (x, y, z): a zone, the balls of a pit (map.ballPits), a bounce pad's rubber, an elevator's metal floor, an escalator's steps, or the solid they stand
 * on (from the map's data: no ray casts); null in mid-air or on something that moves.
 */
export function groundKindAt(map: GameMap, x: number, y: number, z: number): SurfaceKind | null {
  for (const zone of zones.get(map) ?? NO_ZONES) {
    const k = zone(x, y, z);
    if (k) return k;
  }
  if (map.ballPits && pitAt(map.ballPits, x, y, z) >= 0) return 'balls';
  for (const p of map.bouncePads ?? NO_PADS) if (Math.abs(y - p.position[1]) < 0.4 && Math.hypot(x - p.position[0], z - p.position[2]) <= p.radius) return 'rubber';
  if (map.movers?.length && overMover(map, x, z, 0)) return 'metal';
  if (map.detail?.escalators?.length && beltSpeedAt(map, x, y, z) !== 0) return 'metal';
  const s = solidUnder(map, x, y, z);
  return s ? kindOfSolid(map, s) : null;
}
const NO_ZONES: GroundZone[] = [];
const NO_PADS: NonNullable<GameMap['bouncePads']> = [];

/** What paint just hit at (x, y, z): its kind, and whether it is glass. Null: nothing of the map's own solids. */
export function hitSurfaceAt(map: GameMap, x: number, y: number, z: number): { kind: SurfaceKind; glass: boolean } | null {
  const s = solidTouching(map, x, y, z);
  if (!s) return null;
  found.kind = kindOfSolid(map, s);
  found.glass = s.shape !== 'model' && (/glass|window/i.test(s.material) || (map.materials[s.material]?.opacity ?? 1) < 0.8);
  return found;
}
const found: { kind: SurfaceKind; glass: boolean } = { kind: 'concrete', glass: false };
