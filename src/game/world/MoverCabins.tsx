import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAfterPhysicsStep, useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import { BoxGeometry, type Group, type MeshStandardMaterial } from 'three';
import { PHYSICS } from '../../config/constants';
import { MOVER_FLOOR_GROUPS, PAINT_BLOCK_GROUPS } from '../paint/paintGroups';
import type { GameMap, MoverDef } from './mapTypes';
import { makeMaterial } from './materials';
import type { MoverRuntime } from './moverRuntime';
import { DEFAULT_WALL_HEIGHT, MOVER_FLOOR_SLAB, moverColumn, moverGates, moverHalf } from './movers';

/** Drawn floor depth: the same as its collider's top slab, so paint meets what you see. */
const FLOOR_T = MOVER_FLOOR_SLAB;
const unitBox = new BoxGeometry(1, 1, 1);

interface Part {
  material: 'floor' | 'glass' | 'frame' | 'trim' | 'column';
  position: [number, number, number];
  size: [number, number, number];
}

/** The drawn pieces of one cabin, relative to the top centre of its floor. */
function cabinParts(def: MoverDef): Part[] {
  const [hx, hz] = moverHalf(def);
  const h = def.wallHeight ?? DEFAULT_WALL_HEIGHT;
  const col = moverColumn(def);
  const parts: Part[] = [
    { material: 'floor', position: [0, -FLOOR_T / 2, 0], size: [hx * 2, FLOOR_T, hz * 2] },
    // The column under the floor (frosted glass with a chrome ram in it) fills the shaft below the cabin.
    { material: 'column', position: [0, -FLOOR_T - (col - FLOOR_T) / 2, 0], size: [hx * 2, col - FLOOR_T, hz * 2] },
    { material: 'frame', position: [0, -FLOOR_T - (col - FLOOR_T) / 2, 0], size: [0.35, col - FLOOR_T, 0.35] },
    // A glowing strip round the floor's edge.
    { material: 'trim', position: [0, 0.01, -hz + 0.03], size: [hx * 2, 0.03, 0.06] },
    { material: 'trim', position: [0, 0.01, hz - 0.03], size: [hx * 2, 0.03, 0.06] },
  ];
  // Corner posts and a top ring.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) parts.push({ material: 'frame', position: [sx * (hx - 0.04), h / 2, sz * (hz - 0.04)], size: [0.08, h, 0.08] });
  parts.push({ material: 'frame', position: [0, h, -hz + 0.04], size: [hx * 2, 0.08, 0.08] });
  parts.push({ material: 'frame', position: [0, h, hz - 0.04], size: [hx * 2, 0.08, 0.08] });
  parts.push({ material: 'frame', position: [-hx + 0.04, h, 0], size: [0.08, 0.08, hz * 2] });
  parts.push({ material: 'frame', position: [hx - 0.04, h, 0], size: [0.08, 0.08, hz * 2] });
  for (const side of def.closed) {
    const alongX = side === 'n' || side === 's';
    const sign = side === 'n' || side === 'w' ? -1 : 1;
    const glass: Part = alongX
      ? { material: 'glass', position: [0, h / 2, sign * (hz - 0.04)], size: [hx * 2 - 0.1, h - 0.1, 0.03] }
      : { material: 'glass', position: [sign * (hx - 0.04), h / 2, 0], size: [0.03, h - 0.1, hz * 2 - 0.1] };
    const rail: Part = alongX
      ? { material: 'frame', position: [0, 1.0, sign * (hz - 0.08)], size: [hx * 2 - 0.1, 0.05, 0.05] }
      : { material: 'frame', position: [sign * (hx - 0.08), 1.0, 0], size: [0.05, 0.05, hz * 2 - 0.1] };
    parts.push(glass, rail);
  }
  return parts;
}

/**
 * The map's glass elevators: a kinematic Rapier body per cabin (the floor's top slab, which only the player's
 * controller skips, and the column under it; both stop paint without keeping splats, so no splat is left hanging in
 * the air as the cabin moves on) moved by the runtime each physics step, the landing gates (shut while the cabin is
 * away from their floor), and the drawn cabin, placed between the last two steps with the same blend as the player's camera so
 * a rider and the cabin never drift apart on screen.
 */
export function MoverCabins({ map, runtime }: { map: GameMap; runtime: MoverRuntime }) {
  const { world, rapier } = useRapier();
  const groups = useRef<(Group | null)[]>([]);
  const own = useRef({ sinceStep: 0 });
  const materials = useMemo(() => {
    const made = new Map<string, MeshStandardMaterial>();
    const get = (key: string | undefined, fallback: string) => {
      const k = key ?? fallback;
      if (!made.has(k)) made.set(k, makeMaterial(map.materials[k] ?? { color: '#cccccc' }, true));
      return made.get(k)!;
    };
    return { made, per: runtime.defs.map((d) => ({ floor: get(d.materials.floor, d.materials.floor), glass: get(d.materials.glass, d.materials.glass), frame: get(d.materials.frame, d.materials.frame), trim: get(d.materials.trim, d.materials.frame), column: get(d.materials.column, d.materials.glass) })) };
  }, [map, runtime]);
  useLayoutEffect(() => () => materials.made.forEach((m) => m.dispose()), [materials]);
  const parts = useMemo(() => runtime.defs.map(cabinParts), [runtime]);
  const gateDraws = useMemo(() => runtime.defs.flatMap((d, mover) => moverGates(d).map((g) => ({ ...g, mover }))), [runtime]);
  const gateMeshes = useRef<(Group | null)[]>([]);

  useLayoutEffect(() => {
    const created = runtime.defs.map((d, i) => {
      const [hx, hz] = moverHalf(d);
      const col = moverColumn(d);
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(d.x, runtime.curTop[i], d.z));
      body.userData = { role: 'world', mover: d.id };
      // The floor's top slab only the player's controller skips (MOVER_FLOOR_GROUPS); the column under it, deeper
      // than the controller's snap and step, keeps everyone out of the shaft below the cabin.
      world.createCollider(rapier.ColliderDesc.cuboid(hx, MOVER_FLOOR_SLAB / 2, hz).setTranslation(0, -MOVER_FLOOR_SLAB / 2, 0).setCollisionGroups(MOVER_FLOOR_GROUPS), body);
      world.createCollider(rapier.ColliderDesc.cuboid(hx, (col - MOVER_FLOOR_SLAB) / 2, hz).setTranslation(0, -MOVER_FLOOR_SLAB - (col - MOVER_FLOOR_SLAB) / 2, 0).setCollisionGroups(PAINT_BLOCK_GROUPS), body);
      runtime.bodies[i] = body;
      return body;
    });
    // Landing gates: one fixed body holding a thin panel per open side and stop, switched on while the cabin is away.
    const gateBody = world.createRigidBody(rapier.RigidBodyDesc.fixed());
    // Marked as a mover part: paint bursts into droplets on a gate (no splat: it comes and goes), like on a cabin.
    gateBody.userData = { role: 'world', mover: 'gates' };
    runtime.defs.forEach((d, i) => {
      for (const g of moverGates(d)) {
        const c = world.createCollider(rapier.ColliderDesc.cuboid(...g.half).setTranslation(...g.center).setCollisionGroups(PAINT_BLOCK_GROUPS), gateBody);
        runtime.gates.find((x) => x.mover === i && x.stop === g.stop)?.colliders.push(c);
      }
    });
    runtime.updateGates(true);
    return () => {
      for (const g of runtime.gates) g.colliders.length = 0;
      if (world.getRigidBody(gateBody.handle)) world.removeRigidBody(gateBody);
      created.forEach((body, i) => {
        runtime.bodies[i] = null;
        if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
      });
    };
  }, [world, rapier, runtime]);

  useBeforePhysicsStep(() => runtime.prepare(world));
  useAfterPhysicsStep(() => runtime.endStep());

  useFrame((_, rawDt) => {
    // Same blend as the player's camera (Player.tsx writes it earlier in the frame); with no player (a watching host),
    // the same accumulator mirror the player uses.
    own.current.sinceStep = (own.current.sinceStep + Math.min(Math.max(rawDt, 0), 0.5)) % PHYSICS.timeStep;
    const alpha = runtime.playerAlpha ?? own.current.sinceStep / PHYSICS.timeStep;
    runtime.defs.forEach((d, i) => {
      const g = groups.current[i];
      if (g) g.position.set(d.x, runtime.prevTop[i] + (runtime.curTop[i] - runtime.prevTop[i]) * alpha, d.z);
    });
    gateDraws.forEach((gd, k) => {
      const m = gateMeshes.current[k];
      if (m) m.visible = runtime.gates.find((x) => x.mover === gd.mover && x.stop === gd.stop)?.shut ?? false;
    });
  });

  return (
    <>
      {runtime.defs.map((d, i) => (
        <group key={d.id} ref={(g) => void (groups.current[i] = g)} position={[d.x, runtime.curTop[i], d.z]}>
          {parts[i].map((p, k) => (
            <mesh key={k} geometry={unitBox} material={materials.per[i][p.material]} position={p.position} scale={p.size} castShadow={p.material !== 'glass' && p.material !== 'column'} receiveShadow />
          ))}
        </group>
      ))}
      {gateDraws.map((g, k) => (
        <group key={`gate${k}`} ref={(m) => void (gateMeshes.current[k] = m)} position={g.center} visible={false}>
          <mesh geometry={unitBox} material={materials.per[g.mover].glass} scale={[g.half[0] * 2, g.half[1] * 2, g.half[2] * 2]} />
          <mesh geometry={unitBox} material={materials.per[g.mover].trim} position={[0, g.half[1] - 0.03, 0]} scale={[g.half[0] * 2 + 0.01, 0.06, g.half[2] * 2 + 0.01]} />
          <mesh geometry={unitBox} material={materials.per[g.mover].frame} position={[0, 1.0 - g.half[1], 0]} scale={[g.half[0] * 2 + 0.01, 0.05, g.half[2] * 2 + 0.01]} />
        </group>
      ))}
    </>
  );
}
