import { BufferAttribute, BufferGeometry, Euler, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Raycaster, TorusKnotGeometry, Vector3 } from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { describe, expect, it } from 'vitest';
import { paintSurfaces } from './paintSurfaces';
import { nearTriangles, PART_TRIANGLES, rayPartsOf, splitForRays } from './rayParts';

const knot = () => new TorusKnotGeometry(1, 0.3, 160, 14);
const rolls = (n: number, seed = 1) => Array.from({ length: n }, () => (seed = (seed * 16807) % 2147483647) / 2147483647);

describe('big paint surfaces in bunches', () => {
  it('keeps every triangle, each in one bunch, inside its ball', () => {
    const before = knot();
    const g = splitForRays(knot());
    const key = (x: BufferGeometry) => Array.from({ length: x.index!.count / 3 }, (_, t) => [0, 1, 2].map((i) => x.index!.getX(t * 3 + i)).join()).sort();
    expect(key(g)).toEqual(key(before));
    const parts = rayPartsOf(g)!;
    expect(parts.reduce((a, p) => a + p.count, 0)).toBe(g.index!.count);
    const v = new Vector3();
    for (const p of parts) {
      expect(p.count / 3).toBeLessThanOrEqual(PART_TRIANGLES);
      for (let i = p.start; i < p.start + p.count; i++) expect(v.fromBufferAttribute(g.getAttribute('position') as BufferAttribute, g.index!.getX(i)).distanceTo(p.sphere.center)).toBeLessThan(p.sphere.radius + 1e-5);
    }
  });

  it('hits exactly what the whole model would be hit by', () => {
    const at = new Matrix4().compose(new Vector3(3, 1, -2), new Mesh().quaternion.setFromEuler(new Euler(0.3, 1, 0.2)), new Vector3(1.4, 1.4, 1.4));
    const whole = new Mesh(knot(), new MeshBasicMaterial());
    whole.matrixWorld.copy(at);
    const mesh = new InstancedMesh(splitForRays(knot()), new MeshBasicMaterial(), 1);
    mesh.setMatrixAt(0, at);
    const off = paintSurfaces.register(mesh, [0]);
    const r = rolls(400 * 6);
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const [a, b, c, d, e, f] = r.slice(i * 6).map((x) => x * 2 - 1);
      const from = new Vector3(3 + a * 4, 1 + b * 4, -2 + c * 4);
      const dir = new Vector3(3 + d, 1 + e, -2 + f).sub(from).normalize();
      const [truth] = new Raycaster(from, dir, 0, 9).intersectObject(whole);
      const got = paintSurfaces.raycast(from, dir, 9);
      expect(!!got).toBe(!!truth);
      expect(paintSurfaces.blocked(from, dir, 9)).toBe(!!truth);
      if (got) (hits++, expect(got.distance).toBeCloseTo(truth.distance, 5));
    }
    off();
    expect(hits).toBeGreaterThan(80);
    expect(mesh.geometry.drawRange.count).toBe(Infinity);
  });

  it('cuts the same splat from the near triangles as from the whole model', () => {
    const at = new Matrix4().makeRotationY(0.7).setPosition(1, 2, 3).scale(new Vector3(0.8, 0.8, 0.8));
    for (const g of [knot(), splitForRays(knot())]) {
      const pos = g.getAttribute('position');
      for (const i of [0, 333, 1200, 2000]) {
        const p = new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(at);
        const n = new Vector3().fromBufferAttribute(g.getAttribute('normal') as BufferAttribute, i).transformDirection(at);
        const turn = new Euler().setFromRotationMatrix(new Matrix4().lookAt(p.clone().add(n), p, new Vector3(0, 1, 0)));
        const size = new Vector3(0.6, 0.6, 0.3);
        const cut = (x: BufferGeometry) => {
          const m = new Mesh(x);
          m.matrixWorld.copy(at);
          return Array.from(new DecalGeometry(m, p, turn, size).getAttribute('position').array).map((v) => v.toFixed(4));
        };
        const near = nearTriangles(g, at, p, size.length() / 2 + 0.01);
        expect(near.index!.count).toBeLessThan(g.index!.count / 3);
        const some = cut(near);
        expect(some.length).toBeGreaterThan(9);
        expect(some.sort()).toEqual(cut(g).sort());
      }
    }
  });
});
