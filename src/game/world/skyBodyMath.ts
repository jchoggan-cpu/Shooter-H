import { MathUtils, Vector3 } from 'three';
import type { SkyBodyDef, Vec3 } from './mapTypes';

/** Unit direction of a compass azimuth and elevation in degrees, measured like PhysicalSky's sun. */
export const skyDirection = (azimuth: number, elevation: number) =>
  new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - elevation), MathUtils.degToRad(azimuth));

/** Unit direction the sky body is lit from: its own `light` if set, otherwise the map's sun. */
export function skyBodyLight(body: SkyBodyDef, sunPosition: Vec3): Vector3 {
  return body.light ? skyDirection(body.light.azimuth, body.light.elevation) : new Vector3(...sunPosition).normalize();
}

/**
 * Share of the body's visible disc that is lit, 0 (new) to 1 (full): (1 + cos phase) / 2, where the
 * phase angle is between the light and the direction from the body back to the viewer.
 */
export function litFraction(body: SkyBodyDef, light: Vector3): number {
  return (1 - light.dot(skyDirection(body.azimuth, body.elevation))) / 2;
}
