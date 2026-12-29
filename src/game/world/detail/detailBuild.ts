import { Box3, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type Material, type Texture } from 'three';
import { DETAIL, type QualityTier } from '../../../config/constants';
import { splitForRays } from '../../paint/rayParts';
import type { SurfaceMotion } from '../../paint/paintSurfaces';
import type { MapDetailDef, Vec3 } from '../mapTypes';
import { buildProp, modelKey, NO_PAINT, placeMatrix } from './assemble';
import { CAROUSEL, carouselFence, carouselPlace, carouselProxy, carouselRider, carouselTurning, RIDERS, type CarouselDef } from './carousel';
import { detailMaterial, detailUniforms, FX_BOB, FX_BOB_STEPS } from './detailMaterial';
import { escalatorKit, stepsKit, stepSize, stepTravel, type EscalatorDef } from './escalator';
import { Pool, type DetailLevel, type Kit } from './geoKit';
import type { PropDef } from './propTypes';
import type { CullDef } from './seen';

export interface LodStep {
  level: DetailLevel;
  to: number;
}

/** Something drawn as one mesh at a time: a merged group of props, finer the nearer the camera is. */
export interface Chunk {
  id: string;
  /** One mesh per step (nearest first); undefined while it is not built yet. */
  meshes: (Mesh | undefined)[];
  /** Distance up to which each step is used. */
  to: number[];
  box: Box3;
  room?: CullDef['rooms'][string];
}

export interface Detail {
  root: Group;
  /** Everything stands in its plainest version, met by paint and sight. */
  standing: boolean;
  chunks: Chunk[];
  turning: { group: Group; def: CarouselDef }[];
  steps: { def: EscalatorDef; travel: { value: number } }[];
  dispose(): void;
}

export type AddSurface = (mesh: InstancedMesh, motion: SurfaceMotion | null) => () => void;

/** Which mesh of a chunk to draw at distance `d`: the step's own, or while it is not there the next plainer (or finer). */
export function pickStep(meshes: readonly unknown[], to: readonly number[], d: number): number {
  const want = to.findIndex((t) => d < t);
  if (want < 0) return -1;
  for (let i = want; i < meshes.length; i++) if (meshes[i]) return i;
  for (let i = want - 1; i >= 0; i--) if (meshes[i]) return i;
  return -1;
}

/** Hidden meshes only describe shapes to paint and sight rays; this never draws. */
const unseen = new MeshBasicMaterial();

/**
 * Builds a map's detail props bit by bit: `build` does a few milliseconds' work per `next()`, so the caller spreads it
 * over frames. Everything appears first in its plainest version, solid to paint and sight (`standing`), then finer ones, the groups nearest `eye` first; each
 * model is dropped as soon as it is merged. Needs no screen (tested in Node with an empty picture).
 */
export function startDetail(detail: MapDetailDef, tier: QualityTier, atlas: Texture, addSurface: AddSurface, eye: () => { x: number; y: number; z: number }): { out: Detail; build: Generator<void> } {
  const q = DETAIL.tiers[tier];
  const lods: readonly LodStep[] = q.steps;
  const finest = lods[0].level;
  const root = new Group();
  const materials: Material[] = [];
  const own = <M extends Material>(m: M) => {
    materials.push(m);
    return m;
  };
  const geometries: BufferGeometry[] = [];
  const keep = <G extends BufferGeometry>(g: G) => {
    geometries.push(g);
    return g;
  };
  /** What paint and sight meet, by model: first the plainest version's shape, later the finest one's in its place. */
  const surfaces = new Map<string, { mesh: InstancedMesh; off: () => void }[]>();
  const clear = (key: string) => {
    for (const s of surfaces.get(key) ?? []) {
      s.off();
      s.mesh.geometry.dispose();
      s.mesh.dispose();
    }
    surfaces.delete(key);
  };
  const solid = own(detailMaterial(atlas));
  const glass = own(detailMaterial(atlas, { glass: true, grime: 0.25 }));
  const out: Detail = {
    root,
    standing: false,
    chunks: [],
    turning: [],
    steps: [],
    dispose: () => {
      [...surfaces.keys()].forEach(clear);
      materials.forEach((m) => m.dispose());
      geometries.forEach((g) => g.dispose());
    },
  };

  const add = (geometry: BufferGeometry, material: Material, shadow = false, parent = root) => {
    const mesh = new Mesh(keep(geometry), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    geometry.computeBoundingSphere();
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  };
  const chunks = new Map<string, Chunk>();
  /** Adds one step's mesh of a chunk (made on first sight). `bounds`: a turning thing's whole reach. */
  const chunk = (id: string, step: number, pool: Pool, o: { shadow?: boolean; parent?: Group; bounds?: Box3; material?: Material } = {}) => {
    // The nearest step has the close-up goods; the others their stand-in pictures.
    const model = step === 0 && finest > 0 ? pool : pool.afar();
    if (!model.vertices) return;
    const mesh = add(model.geometry(), o.material ?? solid, o.shadow, o.parent);
    let c = chunks.get(id);
    if (!c) {
      const cap = tier !== 'high' ? Object.entries(DETAIL.closeUp).find(([word]) => id.includes(word))?.[1] : undefined;
      c = { id, meshes: lods.map(() => undefined), to: lods.map((l, i) => (i || cap === undefined ? l.to : Math.min(l.to, cap))), box: new Box3(), room: detail.cull?.rooms[id] };
      chunks.set(id, c);
      out.chunks.push(c);
    }
    if (o.bounds) c.box.copy(o.bounds);
    else {
      mesh.geometry.computeBoundingBox();
      c.box.union(mesh.geometry.boundingBox!);
    }
    c.meshes[step] = mesh;
  };
  const paintable = (key: string, pools: Pool[], matrices: Matrix4[], motion: SurfaceMotion | null = null) => {
    const list = pools.filter((p) => p.base.length).map((pool) => {
      const mesh = new InstancedMesh(splitForRays(pool.proxy()), unseen, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      return { mesh, off: addSurface(mesh, motion) };
    });
    clear(key);
    surfaces.set(key, list);
  };

  function* build(): Generator<void> {
    const groups = new Map<string, PropDef[]>();
    const places = new Map<string, { kind: string; matrices: Matrix4[] }>();
    for (const p of detail.props) {
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group)!.push(p);
      const key = modelKey(p);
      if (!places.has(key)) places.set(key, { kind: p.kind, matrices: [] });
      places.get(key)!.matrices.push(placeMatrix(p.position, p.yaw));
    }
    const far = (at: Vec3) => {
      const e = eye();
      return Math.hypot(at[0] - e.x, (at[1] - e.y) * 2, at[2] - e.z);
    };
    /** One set of props per storey shares its glass. */
    const panes = new Map<number, Pool>();
    /** One workbench for every merge, so only the biggest group's memory is ever in use. */
    const bench = new Pool();
    for (let step = lods.length - 1; step >= 0; step--) {
      const { level } = lods[step];
      const top = step === 0;
      const first = step === lods.length - 1;
      const order = [...groups].map(([id, list]) => ({ id, list, d: Math.min(...list.map((p) => far(p.position))) })).sort((a, b) => a.d - b.d);
      const left = new Map<string, number>();
      for (const [key, m] of places) left.set(key, m.matrices.length);
      const kits = new Map<string, Kit>();
      for (const g of order) {
        for (const p of g.list) {
          const key = modelKey(p);
          if (kits.has(key)) continue;
          const kit = buildProp(p, level);
          kits.set(key, kit);
          yield;
          if ((first || top) && !NO_PAINT.has(p.kind)) {
            paintable(key, [kit.solid, kit.glass], places.get(key)!.matrices);
            yield;
          }
        }
        bench.clear();
        for (const p of g.list) {
          const key = modelKey(p);
          const kit = kits.get(key)!;
          const m = placeMatrix(p.position, p.yaw);
          bench.append(kit.solid, m);
          if (top && kit.glass.vertices) {
            const storey = Math.floor((p.position[1] + 0.5) / 5);
            if (!panes.has(storey)) panes.set(storey, new Pool());
            panes.get(storey)!.append(kit.glass, m);
          }
          left.set(key, left.get(key)! - 1);
          if (!left.get(key)) kits.delete(key);
        }
        yield;
        chunk(g.id, step, bench, { shadow: q.shadows && g.list.some((p) => p.shadow) });
        yield;
      }
      for (const def of detail.carousels ?? []) yield* carousel(def, step, bench);
      for (const def of detail.escalators ?? []) {
        const at = placeMatrix(def.position, def.dir > 0 ? 0 : Math.PI);
        const frame = escalatorKit(def, level).solid;
        chunk(def.id, step, bench.clear().appended(frame, at));
        if (first || top) paintable(def.id, [frame], [at]);
        yield;
        if (first) escalatorSteps(def, at);
        yield;
      }
      out.standing = true;
    }
    for (const p of panes.values()) {
      add(p.geometry(), glass).visible = true;
      yield;
    }
  }

  const rides = new Map<string, { group: Group; reach: Box3; bob: Material }>();
  function* carousel(def: CarouselDef, step: number, bench: Pool): Generator<void> {
    const { level } = lods[step];
    const solid = step === 0 || step === lods.length - 1;
    const at = placeMatrix(def.position);
    let ride = rides.get(def.id);
    if (!ride) {
      const group = new Group();
      group.position.set(...def.position);
      root.add(group);
      out.turning.push({ group, def });
      const reach = new Box3();
      reach.min.set(def.position[0] - CAROUSEL.radius, def.position[1], def.position[2] - CAROUSEL.radius);
      reach.max.set(def.position[0] + CAROUSEL.radius, def.position[1] + CAROUSEL.height, def.position[2] + CAROUSEL.radius);
      const bob = own(
        detailMaterial(atlas, {
          vertex: {
            key: 'bob',
            pars: '',
            code: `if ( aSurf.w >= ${FX_BOB}.0 && aSurf.w < ${FX_BOB + FX_BOB_STEPS}.0 ) transformed.y += ${CAROUSEL.bobBy.toFixed(3)} * sin( detailTime * ${((Math.PI * 2) / CAROUSEL.bob).toFixed(6)} + ( aSurf.w - ${FX_BOB}.0 ) * 2.4 );`,
          },
        }),
      );
      rides.set(def.id, (ride = { group, reach, bob }));
    }
    const { group, reach, bob } = ride;
    const fence = carouselFence(level).solid;
    chunk(`${def.id}-fence`, step, bench.clear().appended(fence, at), { shadow: q.shadows });
    if (solid) paintable(`${def.id}-fence`, [fence], [at]);
    yield;
    chunk(`${def.id}-roof`, step, carouselTurning(level).solid, { shadow: q.shadows, parent: group, bounds: reach });
    yield;
    /** The platform (slot -1) or a rider: the drawn place is also how far it has been carried, as a turn has no end. */
    const motion = (slot: number): SurfaceMotion => {
      const now = () => detailUniforms.detailTime.value;
      const place = (m: Matrix4) => carouselPlace(m, def.position, now(), slot);
      return { now, place, carried: place };
    };
    if (solid) paintable(`${def.id}-deck`, [carouselProxy(level).solid], [at], motion(-1));
    yield;
    bench.clear();
    for (let i = 0; i < RIDERS.length; i++) {
      const rider = carouselRider(level, i).solid;
      yield;
      bench.append(rider);
      if (solid) paintable(`${def.id}-rider${i}`, [rider], [at], motion(i));
      yield;
    }
    chunk(`${def.id}-riders`, step, bench, { shadow: q.shadows, parent: group, bounds: reach, material: bob });
    yield;
  }

  /** The moving steps: the shader slides them, the paint surface follows. */
  function escalatorSteps(def: EscalatorDef, at: Matrix4) {
    const [dx, dy] = stepSize(def);
    const travel = { value: 0 };
    const steps = stepsKit(def, finest).solid;
    const material = own(
      detailMaterial(atlas, {
        grime: 0.3,
        vertex: {
          key: 'steps',
          pars: 'uniform float stepShare;\nuniform vec4 stepRun;',
          code: `transformed.xy += stepShare * stepRun.xy;
          transformed.x = clamp( transformed.x, 0.0, stepRun.z );
          transformed.y = clamp( transformed.y, 0.004, stepRun.w + 0.004 );`,
          uniforms: { stepShare: travel, stepRun: { value: [dx, dy, def.run, def.rise] } },
        },
      }),
    );
    const mesh = add(steps.geometry(), material);
    mesh.visible = true;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(at);
    out.steps.push({ def, travel });
    const slide = new Matrix4();
    const [x0, y0] = def.position;
    paintable(`${def.id}-steps`, [steps], [at], {
      now: () => travel.value,
      place: (m) => m.copy(at).multiply(slide.makeTranslation(travel.value * dx, travel.value * dy, 0)),
      carried: (m) => {
        const s = stepTravel(def, detailUniforms.detailTime.value);
        return m.makeTranslation(def.dir * s, (s * dy) / dx, 0);
      },
      gone: (p) => (p.x - x0) * def.dir < 0.12 || (p.x - x0) * def.dir > def.run - 0.12 || p.y < y0,
    });
  }

  return { out, build: build() };
}
