import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { carryDecals, rideAlong } from './movingDecals';
import { paintSurfaces, type SurfaceMotion } from './paintSurfaces';

/** A 1 m box sliding along +x at 1 m/s, gone past x 3. */
function slider() {
  let t = 0;
  const motion: SurfaceMotion = { now: () => t, place: (m) => m.makeTranslation(t, 0, 0), carried: (m) => m.makeTranslation(t, 0, 0), gone: (p) => p.x > 3 };
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 1);
  mesh.setMatrixAt(0, new Matrix4());
  return { motion, mesh, set: (v: number) => (t = v) };
}

describe('moving paint surfaces', () => {
  it('are hit where they are now, and say how they move', () => {
    const s = slider();
    const off = paintSurfaces.register(s.mesh, [0], s.motion);
    const down = { x: 0, y: -1, z: 0 };
    expect(paintSurfaces.raycast({ x: 0, y: 5, z: 0 }, down, 10)?.motion).toBe(s.motion);
    s.set(2);
    expect(paintSurfaces.raycast({ x: 0, y: 5, z: 0 }, down, 10)).toBeNull();
    expect(paintSurfaces.raycast({ x: 2, y: 5, z: 0 }, down, 10)?.distance).toBeCloseTo(4.5, 6);
    off();
    expect(paintSurfaces.blocked({ x: 2, y: 5, z: 0 }, down, 10)).toBe(false);
  });

  it('carry a splat along from where it landed, and drop it once it has left', () => {
    const s = slider();
    s.set(1);
    const splat = new Mesh();
    rideAlong(splat, s.motion, new Vector3(1.2, 0.5, 0));
    carryDecals([splat]);
    expect(splat.matrix.elements[12]).toBeCloseTo(0, 9);
    s.set(2);
    carryDecals([splat]);
    expect(splat.matrix.elements[12]).toBeCloseTo(1, 9);
    s.set(3.5);
    carryDecals([splat]);
    expect(splat.visible).toBe(false);
    // The same slot used again for a splat on something still stands where it is put.
    rideAlong(splat, null, new Vector3());
    carryDecals([splat]);
    expect(splat.visible).toBe(true);
    expect(splat.matrix.equals(new Matrix4())).toBe(true);
  });
});
