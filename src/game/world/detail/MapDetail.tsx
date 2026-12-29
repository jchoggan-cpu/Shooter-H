import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Group } from 'three';
import { DETAIL, PHYSICS, type QualityTier } from '../../../config/constants';
import { matchRunning, useGameStore } from '../../../state/gameStore';
import { paintSurfaces } from '../../paint/paintSurfaces';
import type { GameMap, MapDetailDef } from '../mapTypes';
import { buildBudget, sceneReady } from '../sceneGate';
import type { MoverRuntime } from '../moverRuntime';
import { paintAtlas } from './atlasPaint';
import { carouselAngle } from './carousel';
import { pickStep, startDetail, type Detail } from './detailBuild';
import { detailUniforms } from './detailMaterial';
import { stepSize, stepTravel } from './escalator';
import { couldSee } from './seen';

/**
 * Draws a map's detail props (map.detail): each group of props (a shop, a walkway) is one merged mesh in one shared
 * material, in up to three versions, finer the nearer the camera (DETAIL.tiers); all glass of a storey is another.
 * They are built a few milliseconds per frame, plainest first (detailBuild.ts), so nothing freezes: the start screen
 * shows the map meanwhile. Carousels and escalators move on the elevators' clock (MoverRuntime.time: the match clock,
 * or its own in practice), so they stand at the same place on every device and freeze on pause. Every drawn prop is
 * registered as a paint surface, moving ones with their motion, so splats land on what is seen and ride along.
 */
export function MapDetail({ map, detail, movers, tier }: { map: GameMap; detail: MapDetailDef; movers: MoverRuntime | null; tier: QualityTier }) {
  const holder = useRef<Group>(null);
  const camera = useThree((s) => s.camera);
  const built = useRef<{ out: Detail; work: Generator<void>[]; tier: QualityTier } | null>(null);
  // (not a layout effect: those are undone whenever something beside this waits for a model, which would build it all again)
  useEffect(() => {
    // Built for the tier the map loads with; a later step down only skips the finest version (no rebuild mid-round).
    const { texture, paint } = paintAtlas(DETAIL.tiers[tier].atlas);
    const { out, build } = startDetail(detail, tier, texture, (mesh, motion) => paintSurfaces.register(mesh, Array.from({ length: mesh.count }, (_, i) => i), motion), () => camera.position);
    const parent = holder.current!;
    parent.add(out.root);
    built.current = { out, work: [build, paint], tier };
    // Never keep a round waiting for long, whatever goes wrong here.
    const giveUp = setTimeout(() => useGameStore.getState().setBuiltMap(map.id), DETAIL.readyTimeout * 1000);
    return () => {
      clearTimeout(giveUp);
      if (useGameStore.getState().builtMap === map.id) useGameStore.getState().setBuiltMap(null);
      built.current = null;
      parent.remove(out.root);
      out.dispose();
      texture.dispose();
    };
  }, [map, detail]); // eslint-disable-line react-hooks/exhaustive-deps

  const own = useMemo(() => ({ t: 0 }), []);
  useFrame(({ camera }, dt) => {
    const b = built.current;
    if (!b) return;
    if (b.work.length) {
      const s = useGameStore.getState();
      const until = performance.now() + buildBudget({ ready: sceneReady(s), round: s.phase === 'playing', running: matchRunning(s) }, DETAIL.buildMs);
      // First the plain versions with their paint and sight stand-ins, then the pictures; the finer versions last.
      while (b.work.length && performance.now() < until) {
        const at = b.out.standing && b.work.length > 1 ? 1 : 0;
        if (b.work[at].next().done) b.work.splice(at, 1);
        if (b.out.standing && b.work.length < 2 && s.builtMap !== map.id) {
          s.setBuiltMap(map.id);
          break;
        }
      }
    }
    own.t += Math.min(dt, 0.1);
    // The same blend between physics steps as the elevator cabins.
    const t = movers ? movers.time - PHYSICS.timeStep * (1 - (movers.playerAlpha ?? 1)) : own.t;
    detailUniforms.detailTime.value = t;
    for (const c of b.out.turning) c.group.rotation.y = carouselAngle(t);
    for (const s of b.out.steps) {
      const d = stepSize(s.def)[0];
      s.travel.value = (((stepTravel(s.def, t) % d) + d) % d) / d;
    }
    const far = DETAIL.tiers[tier].steps[DETAIL.tiers[tier].steps.length - 1].to;
    for (const c of b.out.chunks) {
      const d = c.box.distanceToPoint(camera.position);
      const shown = d < far && (!detail.cull || couldSee(camera.position, c.box, detail.cull, c.room));
      // After a step down to a lighter tier the finest version stays in the cupboard.
      const at = shown ? pickStep(c.meshes, c.to, tier === b.tier ? d : Math.max(d, c.to[0])) : -1;
      for (let i = 0; i < c.meshes.length; i++) if (c.meshes[i]) c.meshes[i]!.visible = i === at;
    }
  });

  return <group ref={holder} />;
}
