import { boundary, groundSlab } from '../mapBuilders';
import type { GameMap } from '../mapTypes';

// Placeholder: replaced by the full map.
const SIZE = 40;

export const downtownMap: GameMap = {
  id: 'downtown',
  name: 'Downtown Ruins',
  description: 'Coming soon.',
  size: SIZE,
  materials: { boundary: { color: '#000000' }, ground: { color: '#555555' } },
  theme: {
    sky: '#87a8c9',
    fog: { color: '#87a8c9', near: 30, far: 90 },
    hemisphere: { sky: '#dfe9ff', ground: '#3d4451', intensity: 1.0 },
    sun: { position: [15, 25, 10], color: '#ffffff', intensity: 1.6 },
  },
  solids: [groundSlab('ground', SIZE, 'ground'), ...boundary(SIZE)],
  spawnPoints: [
    { id: 'spawn-a', position: [0, 0, 10], yaw: 0 },
    { id: 'spawn-b', position: [0, 0, -10], yaw: Math.PI },
  ],
};
