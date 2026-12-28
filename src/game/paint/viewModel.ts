import { BLASTER } from '../../config/constants';

/**
 * Step 3a: where the first-person blaster sits in camera space for a screen shape. The camera's vertical field of
 * view is fixed, so a tall portrait screen sees far less to the sides: at the blaster's depth the visible half-width
 * is depth * tan(vfov / 2) * aspect. The sideways offset is capped at `maxShare` of that half-width (it never grows
 * past the modelled offset), so the toy stays fully on screen in portrait and is unchanged on wide screens.
 */
export function viewModelOffset(
  aspect: number,
  vfovDeg: number,
  base: readonly [number, number, number] = BLASTER.offset,
  maxShare: number = BLASTER.maxScreenShare,
): [number, number, number] {
  const [x, y, z] = base;
  if (!(aspect > 0) || !(vfovDeg > 0)) return [x, y, z];
  const halfWidth = Math.abs(z) * Math.tan((vfovDeg * Math.PI) / 360) * aspect;
  const capped = Math.min(Math.abs(x), maxShare * halfWidth);
  return [Math.sign(x) * capped, y, z];
}

/** The visible half-width (m) at the blaster's depth, for tests and tuning. */
export const halfWidthAt = (depth: number, aspect: number, vfovDeg: number): number => Math.abs(depth) * Math.tan((vfovDeg * Math.PI) / 360) * aspect;
