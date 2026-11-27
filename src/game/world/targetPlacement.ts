import { PLAYER, TARGETS } from '../../config/constants';
import { worldAabb } from './mapGeometry';
import { hasCollider, type GameMap, type TargetDef, type Vec3 } from './mapTypes';
import { surfaceHeightAt } from './surface';

/** Balloons float this high (m, balloon centre above the surface under it) so they are easy to see and reach. */
export const BALLOON_HEIGHT = { min: 1.0, max: 4.5 } as const;

interface Box {
  min: Vec3;
  max: Vec3;
}

const overlaps = (a: Box, b: Box) => [0, 1, 2].every((i) => a.min[i] < b.max[i] && a.max[i] > b.min[i]);

/** The space a target can occupy: a balloon over its whole bob, a buddy as a standing box. */
export function targetBox(t: TargetDef): Box {
  const [x, y, z] = t.position;
  if (t.kind === 'balloon') {
    const r = TARGETS.balloonRadius;
    const h = r * 1.15 + TARGETS.bobHeight;
    return { min: [x - r, y - h, z - r], max: [x + r, y + h, z + r] };
  }
  const w = TARGETS.buddyHalfWidth;
  return { min: [x - w, y + 0.01, z - w], max: [x + w, y + TARGETS.buddyHeight, z + w] };
}

/**
 * Problems with a map's targets (an empty list means they are all fine): each must be inside the playable area
 * with a metre to spare, clear of every colliding solid (bounding boxes, so a rotated solid's corner counts),
 * clear of spawn points and of the other targets; a balloon must float BALLOON_HEIGHT above a walkable surface,
 * and a buddy must stand on one.
 */
export function targetProblems(map: GameMap): string[] {
  const out: string[] = [];
  const half = map.size / 2;
  const targets = map.targets ?? [];
  const solids = map.solids.filter(hasCollider).map((s) => ({ s, b: worldAabb(s) }));
  const spawnBoxes = map.spawnPoints.map((sp) => ({
    id: sp.id,
    b: {
      min: [sp.position[0] - PLAYER.radius, sp.position[1], sp.position[2] - PLAYER.radius] as Vec3,
      max: [sp.position[0] + PLAYER.radius, sp.position[1] + PLAYER.height, sp.position[2] + PLAYER.radius] as Vec3,
    },
  }));
  const boxes = targets.map(targetBox);

  targets.forEach((t, i) => {
    const at = `target[${i}] (${t.kind})`;
    const [x, y, z] = t.position;
    if (!t.position.every(Number.isFinite) || (t.yaw !== undefined && !Number.isFinite(t.yaw))) {
      out.push(`${at} has a non-finite position or yaw`);
      return;
    }
    if (t.color !== undefined && !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t.color)) out.push(`${at} colour must be a #rgb or #rrggbb colour`);
    if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1) out.push(`${at} is outside the playable area`);
    const box = boxes[i];
    for (const { s, b } of solids) if (overlaps(box, b)) out.push(`${at} sits inside "${s.id}"`);
    for (const sp of spawnBoxes) if (overlaps(box, sp.b)) out.push(`${at} blocks spawn "${sp.id}"`);
    boxes.forEach((other, j) => {
      if (j > i && overlaps(box, other)) out.push(`${at} overlaps target[${j}]`);
    });
    if (t.kind === 'balloon') {
      const ground = surfaceHeightAt(map, x, z, y);
      if (ground === undefined) out.push(`${at} has no walkable surface under it`);
      else if (y - ground < BALLOON_HEIGHT.min || y - ground > BALLOON_HEIGHT.max)
        out.push(`${at} floats ${(y - ground).toFixed(2)} m up; keep it ${BALLOON_HEIGHT.min}..${BALLOON_HEIGHT.max} m above the surface`);
    } else {
      const ground = surfaceHeightAt(map, x, z, y + 0.05);
      if (ground === undefined || Math.abs(ground - y) > 0.05) out.push(`${at} is not standing on a walkable surface`);
    }
  });
  return out;
}
