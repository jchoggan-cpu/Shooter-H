import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  CanvasTexture,
  Color,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { ScreenEffect } from '../mapTypes';
import { drawScreen, SCREEN_H, SCREEN_W, screenColor } from './screenArt';

/** Redraws per second: enough to read as animated, cheap enough to ignore. */
const RATE = 8;

interface ScreenGroup {
  key: string;
  variant: ScreenEffect['variant'];
  color: string;
  screens: ScreenEffect[];
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture;
  material: MeshBasicMaterial;
  /** Stagger so groups don't all redraw on the same frame. */
  phase: number;
}

function ScreenInstances({ group, geometry }: { group: ScreenGroup; geometry: PlaneGeometry }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    group.screens.forEach((s, i) => {
      const m = new Matrix4().compose(
        new Vector3(...s.position),
        new Quaternion().setFromEuler(new Euler(...(s.rotation ?? [0, 0, 0]))),
        new Vector3(s.size[0], s.size[1], 1),
      );
      mesh.setMatrixAt(i, m);
      // Instance colour scales brightness: above ~1.2 the panel blooms.
      mesh.setColorAt(i, new Color(1, 1, 1).multiplyScalar(s.intensity ?? 1.4));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [group]);
  return <instancedMesh ref={ref} args={[geometry, group.material, group.screens.length]} />;
}

/**
 * Animated sci-fi panels: one canvas texture per variant and colour, shared by every panel showing it,
 * redrawn RATE times a second; one instanced draw call per texture.
 */
export function Screens({ screens }: { screens: ScreenEffect[] }) {
  const { groups, geometry } = useMemo(() => {
    const byKey = new Map<string, ScreenEffect[]>();
    for (const s of screens) {
      const key = `${s.variant}|${screenColor(s)}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key)!.push(s);
    }
    const groups: ScreenGroup[] = [...byKey.entries()].map(([key, list], i) => {
      const canvas = document.createElement('canvas');
      canvas.width = SCREEN_W;
      canvas.height = SCREEN_H;
      const ctx = canvas.getContext('2d')!;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      const variant = list[0].variant;
      const color = screenColor(list[0]);
      drawScreen(ctx, variant, color, 0);
      return { key, variant, color, screens: list, ctx, texture, material: new MeshBasicMaterial({ map: texture }), phase: i * 0.37 };
    });
    return { groups, geometry: new PlaneGeometry(1, 1) };
  }, [screens]);

  useEffect(
    () => () => {
      geometry.dispose();
      for (const g of groups) {
        g.texture.dispose();
        g.material.dispose();
      }
    },
    [groups, geometry],
  );

  const lastFrame = useRef(new Map<string, number>());
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (const g of groups) {
      const tick = Math.floor(t * RATE + g.phase);
      if (lastFrame.current.get(g.key) === tick) continue;
      lastFrame.current.set(g.key, tick);
      drawScreen(g.ctx, g.variant, g.color, tick / RATE);
      g.texture.needsUpdate = true;
    }
  });

  return (
    <>
      {groups.map((g) => (
        <ScreenInstances key={g.key} group={g} geometry={geometry} />
      ))}
    </>
  );
}
