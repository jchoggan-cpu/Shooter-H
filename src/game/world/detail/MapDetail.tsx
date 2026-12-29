import { useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Box3, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type Material } from 'three';
import { DETAIL, PHYSICS, type QualityTier } from '../../../config/constants';
import { paintSurfaces, type SurfaceMotion } from '../../paint/paintSurfaces';
import type { GameMap, MapDetailDef } from '../mapTypes';
import type { MoverRuntime } from '../moverRuntime';
import { assemble, placeMatrix } from './assemble';
import { paintAtlas } from './atlasPaint';
import { CAROUSEL, carouselAngle, carouselBob, carouselFence, carouselProxy, carouselRider, carouselTurning, RIDERS, type CarouselDef } from './carousel';
import { detailMaterial, detailUniforms, FX_BOB, FX_BOB_STEPS } from './detailMaterial';
import { escalatorKit, stepsKit, stepSize, stepTravel, type EscalatorDef } from './escalator';
import { Pool, type DetailLevel, type Kit } from './geoKit';
import { couldSee, type CullDef } from './seen';

/** Hidden meshes only describe shapes to paint and sight rays; this never draws. */
const unseen = new MeshBasicMaterial();
const surface = (geometry: BufferGeometry, matrices: Matrix4[]): InstancedMesh => {
  const mesh = new InstancedMesh(geometry, unseen, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  return mesh;
};

const shifted = (p: Pool, m: Matrix4): Pool => {
  const out = new Pool();
  out.append(p, m);
  return out;
};

interface Built {
  root: Group;
  /** Merged props with their bounds: the full model for close up, a lighter one from afar (the same on the low tier). */
  chunks: { near: Mesh; far: Mesh; box: Box3; room?: CullDef['rooms'][string] }[];
  turning: { group: Group; def: CarouselDef }[];
  steps: { def: EscalatorDef; travel: { value: number } }[];
  surfaces: { mesh: InstancedMesh; motion: SurfaceMotion | null }[];
  dispose(): void;
}

/**
 * Draws a map's detail props (map.detail): each group of props (a shop, a walkway) is one merged mesh in one shared
 * material, all glass of a storey another; shelf goods and trims are drawn only near the camera. Carousels and
 * escalators move on the elevators' clock (MoverRuntime.time: the match clock, or its own in practice), so they stand
 * at the same place on every device and freeze on pause. Every drawn prop is registered as a paint surface, moving
 * ones with their motion, so splats land on what is seen and ride along.
 */
export function MapDetail({ map, detail, movers, tier }: { map: GameMap; detail: MapDetailDef; movers: MoverRuntime | null; tier: QualityTier }) {
  // Built for the tier the map loads with; a later step down only shortens the close-up distance (no rebuild mid-round).
  const built = useMemo(() => build(detail, tier), [map, detail]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const offs = built.surfaces.map(({ mesh, motion }) => paintSurfaces.register(mesh, Array.from({ length: mesh.count }, (_, i) => i), motion));
    return () => offs.forEach((off) => off());
  }, [built]);
  useLayoutEffect(() => () => built.dispose(), [built]);

  const own = useMemo(() => ({ t: 0 }), []);
  useFrame(({ camera }, dt) => {
    own.t += Math.min(dt, 0.1);
    // The same blend between physics steps as the elevator cabins.
    const t = movers ? movers.time - PHYSICS.timeStep * (1 - (movers.playerAlpha ?? 1)) : own.t;
    detailUniforms.detailTime.value = t;
    for (const c of built.turning) c.group.rotation.y = carouselAngle(t);
    for (const s of built.steps) {
      const d = stepSize(s.def)[0];
      s.travel.value = (((stepTravel(s.def, t) % d) + d) % d) / d;
    }
    const { near, far } = DETAIL.tiers[tier];
    for (const c of built.chunks) {
      const d = c.box.distanceToPoint(camera.position);
      const shown = d < far && (!detail.cull || couldSee(camera.position, c.box, detail.cull, c.room));
      const close = d < near;
      c.near.visible = shown && (close || c.far === c.near);
      if (c.far !== c.near) c.far.visible = shown && !close;
    }
  });

  return <primitive object={built.root} />;
}

function build(detail: MapDetailDef, tier: QualityTier): Built {
  const q = DETAIL.tiers[tier];
  const atlas = paintAtlas(q.atlas);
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
  const solid = own(detailMaterial(atlas));
  const glass = own(detailMaterial(atlas, { glass: true, grime: 0.25 }));
  const { groups, models } = assemble(detail.props, q.level);
  // From afar everything is drawn as the next tier down builds it.
  const below = q.level > 0 ? ((q.level - 1) as DetailLevel) : null;
  const afar = below === null ? null : new Map(assemble(detail.props, below).groups.map((g) => [g.id, g.solid]));
  const out: Built = {
    root,
    chunks: [],
    turning: [],
    steps: [],
    surfaces: [],
    dispose: () => {
      materials.forEach((m) => m.dispose());
      geometries.forEach((g) => g.dispose());
      out.surfaces.forEach((s) => s.mesh.dispose());
      atlas.dispose();
    },
  };
  const add = (pool: Pool, material: Material, shadow = false, parent = root) => {
    const mesh = new Mesh(keep(pool.geometry()), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.geometry.computeBoundingSphere();
    parent.add(mesh);
    return mesh;
  };
  /** A group drawn in full near the camera and from its lighter version further away. */
  const chunk = (pool: Pool, light: Pool | null, shadow = false, id = '', parent = root, bounds?: Box3, material = solid) => {
    if (!pool.vertices) return;
    const near = add(pool, material, shadow, parent);
    near.geometry.computeBoundingBox();
    const thin = light?.afar();
    out.chunks.push({ near, far: thin?.vertices ? add(thin, material, shadow, parent) : near, box: bounds ?? near.geometry.boundingBox!.clone(), room: detail.cull?.rooms[id] });
  };
  const paintable = (pool: Pool, matrices: Matrix4[], motion: SurfaceMotion | null = null) => {
    if (pool.base.length) out.surfaces.push({ mesh: surface(keep(pool.proxy()), matrices), motion });
  };

  const panes = new Map<number, Pool>();
  for (const g of groups) {
    chunk(g.solid, afar?.get(g.id) ?? null, g.shadow && q.shadows, g.id);
    if (!g.glass.vertices) continue;
    const storey = Math.floor((g.glass.pos[1] + 0.5) / 5);
    if (!panes.has(storey)) panes.set(storey, new Pool());
    panes.get(storey)!.append(g.glass, new Matrix4());
  }
  for (const p of panes.values()) add(p, glass);
  for (const m of models) {
    paintable(m.kit.solid, m.matrices);
    paintable(m.kit.glass, m.matrices);
  }

  for (const def of detail.carousels ?? []) {
    const at = placeMatrix(def.position);
    const fence = carouselFence(q.level).solid;
    chunk(shifted(fence, at), below === null ? null : shifted(carouselFence(below).solid, at), q.shadows);
    paintable(fence, [at]);
    const group = new Group();
    group.position.set(...def.position);
    root.add(group);
    out.turning.push({ group, def });
    const reach = new Box3();
    reach.min.set(def.position[0] - CAROUSEL.radius, def.position[1], def.position[2] - CAROUSEL.radius);
    reach.max.set(def.position[0] + CAROUSEL.radius, def.position[1] + CAROUSEL.height, def.position[2] + CAROUSEL.radius);
    chunk(carouselTurning(q.level).solid, below === null ? null : carouselTurning(below).solid, q.shadows, '', group, reach);
    const kits = RIDERS.map((_, i) => carouselRider(q.level, i));
    const herd = (k: Kit[]) => {
      const all = new Pool();
      for (const r of k) all.append(r.solid, new Matrix4());
      return all;
    };
    const bob = own(
      detailMaterial(atlas, {
        vertex: {
          key: 'bob',
          pars: '',
          code: `if ( aSurf.w >= ${FX_BOB}.0 && aSurf.w < ${FX_BOB + FX_BOB_STEPS}.0 ) transformed.y += ${CAROUSEL.bobBy.toFixed(3)} * sin( detailTime * ${((Math.PI * 2) / CAROUSEL.bob).toFixed(6)} + ( aSurf.w - ${FX_BOB}.0 ) * 2.4 );`,
        },
      }),
    );
    chunk(herd(kits), below === null ? null : herd(RIDERS.map((_, i) => carouselRider(below, i))), q.shadows, '', group, reach, bob);

    const spin = new Matrix4();
    const base = new Matrix4().makeTranslation(...def.position);
    /** Where the platform (slot -1) or a rider is now; both the drawn place and the carried one, as a turn has no end. */
    const motion = (slot: number): SurfaceMotion => {
      const carried = (m: Matrix4) => {
        const t = detailUniforms.detailTime.value;
        return m
          .copy(base)
          .multiply(spin.makeRotationY(carouselAngle(t)))
          .multiply(spin.makeTranslation(0, slot < 0 ? 0 : carouselBob(t, slot), 0));
      };
      return { now: () => detailUniforms.detailTime.value, place: carried, carried };
    };
    paintable(carouselProxy(q.level).solid, [at], motion(-1));
    kits.forEach((k, i) => paintable(k.solid, [at], motion(i)));
  }

  for (const def of detail.escalators ?? []) {
    const at = placeMatrix(def.position, def.dir > 0 ? 0 : Math.PI);
    const frame = escalatorKit(def, q.level).solid;
    chunk(shifted(frame, at), below === null ? null : shifted(escalatorKit(def, below).solid, at));
    paintable(frame, [at]);
    const [dx, dy] = stepSize(def);
    const travel = { value: 0 };
    const steps = stepsKit(def, q.level).solid;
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
    const mesh = add(steps, material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(at);
    out.steps.push({ def, travel });

    const slide = new Matrix4();
    const [x0, y0] = def.position;
    out.surfaces.push({
      mesh: surface(keep(steps.proxy()), [at]),
      motion: {
        now: () => travel.value,
        place: (m) => m.copy(at).multiply(slide.makeTranslation(travel.value * dx, travel.value * dy, 0)),
        carried: (m) => {
          const s = stepTravel(def, detailUniforms.detailTime.value);
          return m.makeTranslation(def.dir * s, (s * dy) / dx, 0);
        },
        gone: (p) => (p.x - x0) * def.dir < 0.12 || (p.x - x0) * def.dir > def.run - 0.12 || p.y < y0,
      },
    });
  }
  return out;
}
