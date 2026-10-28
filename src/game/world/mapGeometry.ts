import { Box3, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Solid, Vec3 } from './mapTypes';

/** Local (unrotated) half-extents of a solid's bounding box. */
export function halfExtents(s: Solid): Vec3 {
  switch (s.shape) {
    case 'box':
      return [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2];
    case 'cylinder':
    case 'cone':
      return [s.radius, s.height / 2, s.radius];
    case 'sphere':
      return [s.radius, s.radius, s.radius];
  }
}

/** World-space axis-aligned bounding box, accounting for rotation (conservative for rotated shapes). */
export function worldAabb(s: Solid): { min: Vec3; max: Vec3 } {
  const [hx, hy, hz] = halfExtents(s);
  const box = new Box3(new Vector3(-hx, -hy, -hz), new Vector3(hx, hy, hz));
  const m = new Matrix4().compose(
    new Vector3(...s.position),
    new Quaternion().setFromEuler(new Euler(...(s.rotation ?? [0, 0, 0]))),
    new Vector3(1, 1, 1),
  );
  box.applyMatrix4(m);
  return { min: box.min.toArray() as Vec3, max: box.max.toArray() as Vec3 };
}
