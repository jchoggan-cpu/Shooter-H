import type { Vec3Like } from '../paint/ballistics';

/**
 * What the ball pits' drawing and the player share: each pit's trapdoor lid collider (BallPits.tsx makes it; the player's
 * controller skips it while they pass through, everyone else and all paint finds it shut), and how nearly the lid has
 * opened under this device's player (the golden ball over it trembles).
 */
export const pitDoors = {
  handles: [] as number[],
  charge: 0,
  open: 0,
  at: -1,
  /** A lid began to swing open at (x, y, z), under this device's own player (`own`) or somebody else: Soundscape.tsx listens. */
  onOpen: null as ((own: boolean, x: number, y: number, z: number) => void) | null,
};

/** Balls laid out over a pit's surface: a jittered honeycomb, the same on every device. */
export function ballLayout(rect: readonly number[], spacing: number, radius: number, rand: () => number): Vec3Like[] {
  const out: Vec3Like[] = [];
  const [x0, z0, x1, z1] = rect;
  const rowStep = spacing * 0.866;
  let row = 0;
  for (let z = z0 + radius; z <= z1 - radius + 1e-6; z += rowStep, row++)
    for (let x = x0 + radius + (row % 2 ? spacing / 2 : 0); x <= x1 - radius + 1e-6; x += spacing) {
      const j = spacing * 0.16;
      out.push({ x: x + (rand() - 0.5) * j, y: (rand() - 0.5) * 0.13, z: z + (rand() - 0.5) * j });
    }
  return out;
}
