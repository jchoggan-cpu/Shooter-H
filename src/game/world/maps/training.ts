import { boundary, boxAt, groundSlab } from '../mapBuilders';
import type { GameMap, Solid, TargetDef, PickupSpot } from '../mapTypes';

/** The original Phase 1 arena: a plain, well-lit box for testing mechanics. */
const SIZE = 40;

const solids: Solid[] = [
  groundSlab('floor', SIZE, 'floor'),
  ...boundary(SIZE),
  // Visible perimeter walls.
  boxAt('wall-north', 'structure', 'wall', 0, -SIZE / 2 + 0.5, [SIZE, 4, 1]),
  boxAt('wall-south', 'structure', 'wall', 0, SIZE / 2 - 0.5, [SIZE, 4, 1]),
  boxAt('wall-east', 'structure', 'wall', SIZE / 2 - 0.5, 0, [1, 4, SIZE - 2]),
  boxAt('wall-west', 'structure', 'wall', -SIZE / 2 + 0.5, 0, [1, 4, SIZE - 2]),
  // Cover.
  boxAt('cover-centre', 'structure', 'cover', 0, 0, [4, 3, 4]),
  boxAt('cover-low-west', 'cover', 'cover', -8, 6, [6, 1.2, 0.6]),
  boxAt('cover-low-east', 'cover', 'cover', 8, 6, [6, 1.2, 0.6]),
  boxAt('cover-low-north', 'cover', 'cover', 0, -10, [8, 1.2, 0.6]),
  boxAt('pillar-nw', 'structure', 'cover', -12, -12, [2, 4, 2]),
  boxAt('pillar-ne', 'structure', 'cover', 12, -12, [2, 4, 2]),
  // Crates: a fixed stack, and three loose ones dropped on load to show physics running.
  boxAt('crate-stack-1', 'prop', 'crate', -14, 4, [1, 1, 1]),
  boxAt('crate-stack-2', 'prop', 'crate', -13, 4, [1, 1, 1]),
  boxAt('crate-stack-3', 'prop', 'crate', -13.5, 4, [1, 1, 1], 1),
  boxAt('crate-drop-1', 'prop', 'crate', 4, 10, [1, 1, 1], 6, { dynamic: true }),
  boxAt('crate-drop-2', 'prop', 'crate', 4.3, 10.2, [1, 1, 1], 8, { dynamic: true }),
  boxAt('crate-drop-3', 'prop', 'crate', 3.8, 9.8, [1, 1, 1], 10, { dynamic: true }),
  { id: 'mcrate-1', role: 'prop', shape: 'model', model: 'wooden_crate_01', position: [3, 0, 12], scale: 1.5 },
  { id: 'mcrate-2', role: 'prop', shape: 'model', model: 'wooden_crate_01', position: [-3, 0, 12], rotation: [0, 0.6, 0], scale: 1.5 },
  { id: 'mcrate-3', role: 'prop', shape: 'model', model: 'wooden_crate_01', position: [-1, 3, 11], dynamic: true, scale: 1.5 },
  // Spawn pad markers.
  { id: 'pad-south', role: 'decor', shape: 'cylinder', material: 'spawn', position: [0, 0.01, 16], radius: 0.8, height: 0.02 },
  { id: 'pad-north', role: 'decor', shape: 'cylinder', material: 'spawn', position: [0, 0.01, -16], radius: 0.8, height: 0.02 },
];

/** Balloons around the yard (some over the cover and pillars) and three practice buddies facing the south spawn. */
const targets: TargetDef[] = [
  { kind: 'balloon', position: [-8, 2.4, 6] },
  { kind: 'balloon', position: [8, 2.4, 6] },
  { kind: 'balloon', position: [0, 4.3, 0] },
  { kind: 'balloon', position: [-12, 5.4, -12] },
  { kind: 'balloon', position: [12, 5.4, -12] },
  { kind: 'balloon', position: [-5, 2.0, -6] },
  { kind: 'balloon', position: [5, 2.6, -6] },
  { kind: 'balloon', position: [0, 2.2, -10] },
  { kind: 'balloon', position: [-15, 2.0, -3] },
  { kind: 'balloon', position: [15, 2.4, -3] },
  { kind: 'buddy', position: [-5, 0, -2], yaw: Math.PI },
  { kind: 'buddy', position: [5, 0, -2], yaw: Math.PI },
  { kind: 'buddy', position: [-8, 0, 10], yaw: Math.PI },
];


/**
 * Step 2.6 pickup spots: mirrored pairs (one on each team's half) across the lanes, between the bases and the middle;
 * the gear named here sits on its spot at the start, then everything comes back at random free spots.
 */
const pickups: PickupSpot[] = [
  { position: [-10.5, 0, 3.5], gear: 'waterBalloons' },
  { position: [-10.5, 0, -3.5], gear: 'waterBalloons' },
  { position: [1.5, 0, 3.5], gear: 'bloopPump' },
  { position: [1.5, 0, -3.5], gear: 'hoseSprayer' },
  { position: [13.5, 0, 3.5], gear: 'rapidSplatter' },
  { position: [13.5, 0, -3.5], gear: 'longDrip' },
  { position: [-15.5, 0, 9.5], gear: 'splatMine' },
  { position: [-15.5, 0, -9.5], gear: 'popShield' },
  { position: [-3.5, 0, 7.5] },
  { position: [-3.5, 0, -7.5] },
];

export const trainingMap: GameMap = {
  id: 'training',
  name: 'Training Ground',
  description: 'A plain walled yard for trying out moving, the blasters and the gear.',
  size: SIZE,
  materials: {
    boundary: { color: '#000000' },
    floor: { color: '#3d4451' },
    wall: { color: '#ffffff', texture: { set: 'brick_wall_001' } },
    cover: { color: '#c2884a' },
    crate: { color: '#b5651d' },
    spawn: { color: '#38d27a', emissive: '#38d27a', emissiveIntensity: 0.6, opacity: 0.7 },
  },
  theme: {
    sky: '#87a8c9',
    fog: { color: '#87a8c9', near: 30, far: 90 },
    hemisphere: { sky: '#dfe9ff', ground: '#3d4451', intensity: 1.0 },
    sun: { position: [15, 25, 10], color: '#ffffff', intensity: 1.6 },
  },
  solids,
  // The first two keep ?spawn=0 / 1 as before; Team Splat puts Pink along the south wall and Teal along the north.
  spawnPoints: [
    { id: 'spawn-south', position: [0, 0, 16], yaw: 0, team: 'pink' },
    { id: 'spawn-north', position: [0, 0, -16], yaw: Math.PI, team: 'teal' },
    { id: 'spawn-south-2', position: [-5, 0, 16.5], yaw: 0, team: 'pink' },
    { id: 'spawn-north-2', position: [5, 0, -16.5], yaw: Math.PI, team: 'teal' },
    { id: 'spawn-south-3', position: [5, 0, 16.5], yaw: 0, team: 'pink' },
    { id: 'spawn-north-3', position: [-5, 0, -16.5], yaw: Math.PI, team: 'teal' },
    { id: 'spawn-south-4', position: [9, 0, 16], yaw: 0, team: 'pink' },
    { id: 'spawn-north-4', position: [-9, 0, -16], yaw: Math.PI, team: 'teal' },
  ],
  targets,
  pickups,
};
