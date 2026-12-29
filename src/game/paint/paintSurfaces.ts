import { Matrix3, Matrix4, Mesh, Raycaster, Sphere, Vector3, type BufferGeometry, type InstancedMesh, type Intersection, type Material } from 'three';
import { segmentNearSphere, type Vec3Like } from './ballistics';
import { rayPartsOf } from './rayParts';

/** Where a paint ray met a drawn surface. */
export interface SurfaceHit {
  distance: number;
  point: Vector3;
  normal: Vector3;
  /** The hit instance's geometry and world transform, so a decal can be fitted to its real shape. */
  geometry: BufferGeometry | null;
  matrix: Matrix4;
  /** Set when the surface moves: a splat on it travels along. */
  motion: SurfaceMotion | null;
}

/** A drawn surface that moves on the map's shared clock (carousel, escalator steps). */
export interface SurfaceMotion {
  /** The clock it moves on: the same number means it has not moved. */
  now(): number;
  /** Writes where the surface is now. */
  place(out: Matrix4): Matrix4;
  /** Writes how far it has been carried since time 0, never wrapping (a splat moves by the change in this). */
  carried(out: Matrix4): Matrix4;
  /** Whether something riding along at `p` has left the surface (gone under a comb plate). */
  gone?(p: Vector3): boolean;
}

interface Entry {
  mesh: InstancedMesh;
  id: number;
  /** World transform of this instance. */
  matrix: Matrix4;
  sphere: Sphere;
  motion: SurfaceMotion | null;
  /** The motion's clock when `matrix` was written. */
  stamp: number;
}

/** Cut-out or see-through materials (foliage cards, window films): paint flies through them. */
const solidLooking = (m: Material | Material[]) => [m].flat().every((x) => !x.transparent && !(x.alphaTest > 0));

/**
 * The drawn surfaces paint lands on where no collider stands for them exactly: static model instances (whose
 * colliders are bounding boxes that paint passes, see paintGroups.ts) and decor primitives (no collider). The map
 * renderer registers its instanced meshes; each paint segment is checked against every instance's bounding
 * sphere first, and only the few it passes near are ray-cast triangle by triangle.
 */
class PaintSurfaces {
  private readonly sources = new Map<InstancedMesh, { ids: number[]; motion: SurfaceMotion | null }>();
  private entries: Entry[] = [];
  private dirty = false;
  private readonly raycaster = new Raycaster();
  private readonly probe = new Mesh();
  private readonly hits: Intersection[] = [];
  private readonly normalMatrix = new Matrix3();
  private readonly instance = new Matrix4();
  private readonly origin = new Vector3();
  private readonly partAt = new Vector3();
  private readonly direction = new Vector3();
  private readonly result: SurfaceHit = { distance: 0, point: new Vector3(), normal: new Vector3(), geometry: null, matrix: new Matrix4(), motion: null };

  /** Adds these instances of a mesh; returns the function that removes them again. `motion`: they all move that way. */
  register(mesh: InstancedMesh, ids: number[], motion: SurfaceMotion | null = null): () => void {
    if (!solidLooking(mesh.material)) return () => {};
    this.sources.set(mesh, { ids, motion });
    this.dirty = true;
    return () => {
      this.sources.delete(mesh);
      this.dirty = true;
    };
  }

  get size(): number {
    if (this.dirty) this.rebuild();
    return this.entries.length;
  }

  private rebuild() {
    this.entries = [];
    for (const [mesh, { ids, motion }] of this.sources) {
      mesh.updateWorldMatrix(true, false);
      const geometry = mesh.geometry;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      for (const id of ids) {
        if (id >= mesh.count) continue;
        mesh.getMatrixAt(id, this.instance);
        const matrix = new Matrix4().multiplyMatrices(mesh.matrixWorld, this.instance);
        this.entries.push({ mesh, id, matrix, sphere: geometry.boundingSphere!.clone().applyMatrix4(matrix), motion, stamp: NaN });
      }
    }
    this.dirty = false;
  }

  /**
   * Whether any drawn surface crosses the segment (line of sight): stops at the first one found instead of looking
   * for the nearest, and skips the hit details.
   */
  blocked(from: Vec3Like, dir: Vec3Like, length: number): boolean {
    return this.cast(from, dir, length, true) !== null;
  }

  /** The nearest drawn surface along the segment, or null. The returned object is reused by the next call. */
  raycast(from: Vec3Like, dir: Vec3Like, length: number): SurfaceHit | null {
    return this.cast(from, dir, length, false);
  }

  private cast(from: Vec3Like, dir: Vec3Like, length: number, any: boolean): SurfaceHit | null {
    if (this.dirty) this.rebuild();
    let best: Intersection | null = null;
    let bestEntry: Entry | null = null;
    for (const e of this.entries) {
      if (e.motion && e.stamp !== e.motion.now()) {
        e.stamp = e.motion.now();
        e.sphere.copy(e.mesh.geometry.boundingSphere!).applyMatrix4(e.motion.place(e.matrix));
      }
      const c = e.sphere.center;
      if (!segmentNearSphere(from, dir, length, c.x, c.y, c.z, e.sphere.radius)) continue;
      const probe = this.probe;
      probe.geometry = e.mesh.geometry;
      probe.material = e.mesh.material;
      probe.matrixWorld.copy(e.matrix);
      this.raycaster.set(this.origin.set(from.x, from.y, from.z), this.direction.set(dir.x, dir.y, dir.z));
      this.raycaster.near = 0;
      this.raycaster.far = best ? best.distance : length;
      this.hits.length = 0;
      const parts = rayPartsOf(probe.geometry);
      if (parts) {
        // Big models come in bunches of nearby triangles: only those the ray passes are tested.
        const range = probe.geometry.drawRange;
        const [start, count] = [range.start, range.count];
        const stretch = e.matrix.getMaxScaleOnAxis();
        for (const p of parts) {
          const at = this.partAt.copy(p.sphere.center).applyMatrix4(e.matrix);
          if (!segmentNearSphere(from, dir, this.raycaster.far, at.x, at.y, at.z, p.sphere.radius * stretch + 1e-4)) continue;
          range.start = p.start;
          range.count = p.count;
          probe.raycast(this.raycaster, this.hits);
          if (any && this.hits.length) break;
        }
        range.start = start;
        range.count = count;
      } else probe.raycast(this.raycaster, this.hits);
      for (const h of this.hits)
        if (h.distance <= this.raycaster.far && (!best || h.distance < best.distance)) {
          best = h;
          bestEntry = e;
        }
      if (any && best) break;
    }
    if (!best || !bestEntry) return null;
    if (any) return this.result;
    const r = this.result;
    r.distance = best.distance;
    r.geometry = bestEntry.mesh.geometry;
    r.matrix.copy(bestEntry.matrix);
    r.motion = bestEntry.motion;
    r.point.copy(best.point);
    if (best.face) r.normal.copy(best.face.normal).applyNormalMatrix(this.normalMatrix.getNormalMatrix(bestEntry.matrix)).normalize();
    else r.normal.set(-dir.x, -dir.y, -dir.z);
    // Double-sided or inside-out faces: the splat always faces back toward the shooter's side.
    if (r.normal.x * dir.x + r.normal.y * dir.y + r.normal.z * dir.z > 0) r.normal.negate();
    return r;
  }
}

/** One registry for the page's single map scene (the map renderer is keyed per map, so it re-registers on change). */
export const paintSurfaces = new PaintSurfaces();
