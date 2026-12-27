import type { GameMap } from '../mapTypes';
import { downtownMap } from './downtown';
import { parkMap } from './park';
import { mallMap } from './mall';
import { stationMap } from './station';
import { trainingMap } from './training';
import { villageMap } from './village';

/** Every playable map, in the order the map picker shows them. */
export const MAPS: GameMap[] = [downtownMap, villageMap, parkMap, mallMap, stationMap, trainingMap];

/** Mountain Pass for now: it has balloons and practice buddies to paint (Splat Squad step 1). */
export const DEFAULT_MAP_ID = villageMap.id;

export function getMap(id: string): GameMap {
  return MAPS.find((m) => m.id === id) ?? villageMap;
}
