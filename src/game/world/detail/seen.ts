import type { Rect } from '../mapTypes';

/** What hides groups of props from the camera (map.detail.cull): floors with their openings, and shops behind fronts. */
export interface CullDef {
  /** Floor slabs between storeys: height of the slab's middle and the openings you can look through. */
  slabs: { y: number; holes: Rect[] }[];
  /** Groups standing in a room open to one side only: the front wall's z, +1 if the room lies toward +z, its floor. */
  rooms: Record<string, { z: number; dir: 1 | -1; floor: number }>;
}

export interface BoxLike {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** Openings count as this much bigger (m), as only a few points of each group are tried. */
const SLACK = 1.6;

/**
 * Whether the camera could see into a group of props: some line to it passes every floor between through an opening,
 * and a room is looked at from its open side (or from inside it). Never hides what a player could see; cheap enough
 * for every group every frame.
 */
export function couldSee(cam: { x: number; y: number; z: number }, box: BoxLike, cull: CullDef, room?: CullDef['rooms'][string]): boolean {
  if (room && room.dir * (cam.z - room.z) > 0.15) return cam.y > room.floor - 0.5 && cam.y < room.floor + 5 && cam.x > box.min.x - 0.6 && cam.x < box.max.x + 0.6;
  // Points tried: across the group, or across a room's front.
  const y0 = room ? room.floor + 0.1 : box.min.y;
  const y1 = room ? room.floor + 3 : box.max.y;
  for (let j = 0; j < 2; j++) {
    const y = j ? y1 : y0;
    for (let i = 0; i < 5; i++) {
      const x = box.min.x + ((box.max.x - box.min.x) * i) / 4;
      for (let k = 0; k < (room ? 1 : 3); k++) {
        const z = room ? room.z : box.min.z + ((box.max.z - box.min.z) * k) / 2;
        let clear = true;
        for (const s of cull.slabs) {
          if (cam.y < s.y === y < s.y) continue;
          const t = (s.y - cam.y) / (y - cam.y);
          const cx = cam.x + (x - cam.x) * t;
          const cz = cam.z + (z - cam.z) * t;
          if (!s.holes.some((h) => cx > h[0] - SLACK && cx < h[2] + SLACK && cz > h[1] - SLACK && cz < h[3] + SLACK)) {
            clear = false;
            break;
          }
        }
        if (clear) return true;
      }
    }
  }
  return false;
}
