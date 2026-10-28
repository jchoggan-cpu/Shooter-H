/**
 * The arena is described as plain data so new maps are just new layouts, and so the
 * layout can be unit-tested without a renderer. Positions are box centres in metres;
 * the floor's top surface sits at y = 0.
 */
export type Vec3 = [number, number, number];

export type BlockKind = 'floor' | 'wall' | 'cover' | 'crate';

export interface Block {
  id: string;
  kind: BlockKind;
  position: Vec3;
  size: Vec3;
  color: string;
  /** Dynamic blocks are pushed around by physics; everything else is fixed in place. */
  dynamic?: boolean;
}

export interface SpawnPoint {
  id: string;
  /** Feet position on the floor. */
  position: Vec3;
  /** Facing direction in radians; 0 looks down -Z. */
  yaw: number;
}

export interface ArenaLayout {
  blocks: Block[];
  spawnPoints: SpawnPoint[];
}

export const COLORS = {
  floor: '#3d4451',
  wall: '#8a93a6',
  cover: '#c2884a',
  crate: '#b5651d',
  spawn: '#38d27a',
} as const;

const box = (id: string, kind: BlockKind, position: Vec3, size: Vec3, dynamic = false): Block => ({
  id,
  kind,
  position,
  size,
  color: COLORS[kind],
  ...(dynamic ? { dynamic } : {}),
});

/** Floor plus four perimeter walls enclosing a square of side `size`. */
export function buildPerimeter(size: number, wallHeight: number, thickness: number): Block[] {
  const half = size / 2;
  const y = wallHeight / 2;
  const span = size + thickness * 2; // walls overlap at the corners so there are no gaps
  return [
    box('floor', 'floor', [0, -0.5, 0], [span, 1, span]),
    box('wall-north', 'wall', [0, y, -half - thickness / 2], [span, wallHeight, thickness]),
    box('wall-south', 'wall', [0, y, half + thickness / 2], [span, wallHeight, thickness]),
    box('wall-east', 'wall', [half + thickness / 2, y, 0], [thickness, wallHeight, span]),
    box('wall-west', 'wall', [-half - thickness / 2, y, 0], [thickness, wallHeight, span]),
  ];
}

export const ARENA_SIZE = 40;

export function createDefaultArena(): ArenaLayout {
  const cover: Block[] = [
    // Centre structure: a tall block to break sightlines across the map.
    box('cover-centre', 'cover', [0, 1.5, 0], [4, 3, 4]),
    // Waist-high walls (crouch cover, CS-style).
    box('cover-low-west', 'cover', [-8, 0.6, 6], [6, 1.2, 0.6]),
    box('cover-low-east', 'cover', [8, 0.6, 6], [6, 1.2, 0.6]),
    box('cover-low-north', 'cover', [0, 0.6, -10], [8, 1.2, 0.6]),
    // Side pillars.
    box('cover-pillar-nw', 'cover', [-12, 2, -12], [2, 4, 2]),
    box('cover-pillar-ne', 'cover', [12, 2, -12], [2, 4, 2]),
  ];

  const crates: Block[] = [
    // Fixed crate stack.
    box('crate-stack-1', 'crate', [-14, 0.5, 4], [1, 1, 1]),
    box('crate-stack-2', 'crate', [-13, 0.5, 4], [1, 1, 1]),
    box('crate-stack-3', 'crate', [-13.5, 1.5, 4], [1, 1, 1]),
    // Loose crates dropped from above on load: a visible proof the physics world is running.
    box('crate-drop-1', 'crate', [4, 6, 10], [1, 1, 1], true),
    box('crate-drop-2', 'crate', [4.3, 8, 10.2], [1, 1, 1], true),
    box('crate-drop-3', 'crate', [3.8, 10, 9.8], [1, 1, 1], true),
  ];

  return {
    blocks: [...buildPerimeter(ARENA_SIZE, 4, 1), ...cover, ...crates],
    spawnPoints: [{ id: 'spawn-south', position: [0, 0, 16], yaw: 0 }],
  };
}
