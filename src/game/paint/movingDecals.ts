import { Matrix4, Vector3, type Mesh } from 'three';
import type { SurfaceMotion } from './paintSurfaces';

/** A splat riding a moving surface (carousel, escalator steps): where the surface was when the paint landed. */
interface Ride {
  motion: SurfaceMotion;
  landedInverse: Matrix4;
  at: Vector3;
}
const now = new Matrix4();
const place = new Vector3();

/** Ties a freshly placed splat mesh (its geometry in world space) to what it landed on; `null`: the still world. */
export function rideAlong(mesh: Mesh, motion: SurfaceMotion | null, at: Vector3): void {
  mesh.matrixAutoUpdate = false;
  mesh.matrix.identity();
  mesh.matrixWorldNeedsUpdate = true;
  mesh.visible = true;
  mesh.userData.ride = motion ? ({ motion, landedInverse: motion.carried(new Matrix4()).invert(), at: at.clone() } satisfies Ride) : null;
}

/** Once a frame: carries every riding splat with its surface, and hides those that have left it. */
export function carryDecals(meshes: readonly Mesh[]): void {
  for (const mesh of meshes) {
    const ride = mesh?.userData.ride as Ride | null | undefined;
    if (!ride) continue;
    mesh.matrix.multiplyMatrices(ride.motion.carried(now), ride.landedInverse);
    mesh.matrixWorldNeedsUpdate = true;
    if (ride.motion.gone?.(place.copy(ride.at).applyMatrix4(mesh.matrix))) {
      mesh.visible = false;
      mesh.userData.ride = null;
    }
  }
}
