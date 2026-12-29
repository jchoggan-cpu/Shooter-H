import { MINIMAP } from '../../config/constants';
import type { GameMap, MapLevelDef } from '../world/mapTypes';
import { surfaceHeightAt } from '../world/surface';

/** Which level of a map someone is on (pure). Levels are map data (`map.levels`, lowest first); without any there is one. */
const ONE: readonly MapLevelDef[] = [{ from: -1000, floor: 0 }];
export const levelsOf = (map: Pick<GameMap, 'levels'>): readonly MapLevelDef[] => (map.levels?.length ? map.levels : ONE);

/**
 * The level for a height, `prev` being the one so far (-1: none yet): up as soon as a level's `from` is reached, down only
 * `MINIMAP.levelSlack` under it, so nobody flickers between two on a ramp.
 */
export function levelAt(levels: readonly MapLevelDef[], y: number, prev = -1): number {
  let at = 0;
  for (let i = 1; i < levels.length; i++) if (y >= levels[i].from) at = i;
  if (prev > at && prev < levels.length && y >= levels[prev].from - MINIMAP.levelSlack) return prev;
  return at;
}

/** Whether feet at height `y` are down in the map's secret tunnels. */
export const isBelow = (map: Pick<GameMap, 'underground'>, y: number) => !!map.underground && y < map.underground.below;

/**
 * The height that says which level someone is on: what they stand over, not their feet, so a jump or a trampoline changes
 * nothing. In an elevator shaft it is their feet (its cabin is no map solid), and down in the tunnels too. Holes in the lawn
 * never count as being below: standing over a secret way in looks like standing on the ground.
 */
export function levelHeight(map: GameMap, x: number, y: number, z: number): number {
  if (isBelow(map, y)) return y;
  for (const m of map.movers ?? []) if (Math.abs(x - m.x) <= m.size[0] / 2 + 0.1 && Math.abs(z - m.z) <= m.size[1] / 2 + 0.1) return y;
  const under = surfaceHeightAt(map, x, z, y + MINIMAP.standSlack) ?? y;
  return map.underground ? Math.max(under, map.underground.below) : under;
}

/** Problems with a map's levels (validateMap): lowest first, sane heights, one of them secret exactly where the tunnels are. */
export function levelProblems(map: GameMap): string[] {
  const out: string[] = [];
  const l = map.levels;
  const r = map.miniMapArea;
  if (r && !map.spawnPoints.every((s) => s.position[0] > r[0] && s.position[0] < r[2] && s.position[2] > r[1] && s.position[2] < r[3])) out.push('miniMapArea leaves a spawn outside');
  if (!l) return map.underground ? ['a map with tunnels needs levels, or its mini-map would show them'] : out;
  if (l.length < 2 || l.length > 6) out.push('levels needs 2 to 6 entries (leave it out for one)');
  l.forEach((v, i) => {
    const at = `level ${i}${v.label ? ` "${v.label}"` : ''}`;
    if (!Number.isFinite(v.from) || !Number.isFinite(v.floor)) out.push(`${at} has a bad height`);
    if (v.label !== undefined && (!v.label.trim() || v.label.length > MINIMAP.labelMax)) out.push(`${at} needs a label of 1 to ${MINIMAP.labelMax} characters`);
    if (i > 0 && !(v.from > l[i - 1].floor && v.from <= v.floor)) out.push(`${at} must start above the floor below it and at or under its own`);
    if (i > 0 && !(v.floor >= l[i - 1].floor + 2)) out.push(`${at} is less than 2 m above the level below it`);
    if (!!v.secret !== (!!map.underground && v.floor < map.underground.below)) out.push(`${at}: secret must be set exactly on the tunnels' level`);
  });
  if (map.underground && l[1] && Math.abs(l[1].from - map.underground.below) > 1e-6) out.push('the ground level must start where the tunnels end (underground.below)');
  return out;
}
