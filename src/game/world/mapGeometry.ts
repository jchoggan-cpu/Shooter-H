import { Box3, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { MODELS } from './assetRegistry.generated';
import type { ModelSolid, PrimitiveSolid, Solid, Vec3 } from './mapTypes';

export const isModelId = (id: string): id is keyof typeof MODELS => id in MODELS;

/**
 * The box a model collides as, expressed as an ordinary box solid: its bounding box at the
 * solid's scale, centred where that box sits relative to the model's origin.
 */
export function modelCollisionBox(s: ModelSolid): PrimitiveSolid & { shape: 'box' } {
  const scale = s.scale ?? 1;
  const bounds = isModelId(s.model) ? MODELS[s.model] : { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] };
  const size = [0, 1, 2].map((i) => (bounds.max[i] - bounds.min[i]) * scale) as Vec3;
  const offset = new Vector3(...[0, 1, 2].map((i) => ((bounds.max[i] + bounds.min[i]) / 2) * scale))
    .applyEuler(new Euler(...(s.rotation ?? [0, 0, 0])));
  return {
    ...s,
    shape: 'box',
    material: '',
    size,
    position: [s.position[0] + offset.x, s.position[1] + offset.y, s.position[2] + offset.z],
  };
}

/** The solid as a primitive for collision purposes (models become their bounding box). */
export const collisionShape = (s: Solid): PrimitiveSolid => (s.shape === 'model' ? modelCollisionBox(s) : s);

/** Local (unrotated) half-extents of a primitive solid's bounding box. */
export function halfExtents(s: PrimitiveSolid): Vec3 {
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
export function worldAabb(solid: Solid): { min: Vec3; max: Vec3 } {
  const s = collisionShape(solid);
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
