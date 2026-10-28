import type { GameMap } from '../mapTypes';
import { downtownMap } from './downtown';
import { stationMap } from './station';
import { trainingMap } from './training';
import { villageMap } from './village';

/** Every playable map, in the order the map picker shows them. */
export const MAPS: GameMap[] = [downtownMap, villageMap, stationMap, trainingMap];

export const DEFAULT_MAP_ID = MAPS[0].id;

export function getMap(id: string): GameMap {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}
