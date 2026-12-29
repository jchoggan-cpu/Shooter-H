import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTER_DETAIL, TEAM_COLORS } from '../../config/constants';
import { botVariant } from './botVariants';
import { characterKit } from './characterKit';
import { CHARACTERS } from './characters';
import { buildLook, furLayers, type LookSpec } from './looks';
import { blasterShapes, botLookSpec, CHARACTER_LOOKS } from './lookSpecs';
import { Shapes } from './shapes';
import { detailPixels, isFurry, surfaceId, SURFACES } from './surfaces';

const kitPromise = (async () => {
  const buf = readFileSync(new URL('../../../public/models/ual_mannequin.glb', import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return characterKit(await new Promise<GLTF>((res, rej) => new GLTFLoader().parse(ab, '', res, rej)));
})();
const blaster = { paint: TEAM_COLORS.pink, shapes: blasterShapes };
const specs: LookSpec[] = [...CHARACTERS.map((c) => CHARACTER_LOOKS[c.id]), ...[0, 1, 2, 3, 4, 5].map((i) => botLookSpec(botVariant(i), TEAM_COLORS.teal))];

describe('surfaces', () => {
  it('tags every shape with what it is made of', () => {
    const g = new Shapes().sphere(1, '#fff').as('fur', 0.02).sphere(1, '#fff').build()!;
    const surf = g.getAttribute('surf');
    expect(surf.getX(0)).toBe(surfaceId('plastic'));
    expect(surf.getX(surf.count - 1)).toBe(surfaceId('fur'));
    expect(surf.getZ(surf.count - 1)).toBeCloseTo(0.02);
  });

  it('gives only furry triangles hair, in even layers', () => {
    const g = new Shapes().box(1, 1, 1, 0.1, '#fff').as('fur', 0.02).sphere(1, '#fff', {}, [8, 6]).build()!;
    const only = new Shapes().as('fur', 0.02).sphere(1, '#fff', {}, [8, 6]).build()!;
    const hair = furLayers(g, 4)!;
    expect(hair.index!.count).toBe(only.index!.count * 4);
    const surf = hair.getAttribute('surf');
    expect(new Set(Array.from({ length: surf.count }, (_, i) => surf.getY(i)))).toEqual(new Set([0.25, 0.5, 0.75, 1]));
    expect(furLayers(g, 0)).toBeNull();
    expect(furLayers(new Shapes().sphere(1, '#fff').build()!, 4)).toBeNull();
  });

  it('keeps hair out of the painted faces', () => {
    const g = new Shapes().as('fur', 0.02).sphere(1, '#fff', {}, [24, 18]).build()!;
    const hair = furLayers(g, 2, [{ center: [0, 0, 0], scale: [1, 1, 1], radius: 1, w: 1, h: 0.85, tilt: 0 }])!;
    const p = hair.getAttribute('position');
    const s = hair.getAttribute('surf');
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) > 0.9) expect(s.getZ(i)).toBe(0);
      if (p.getZ(i) < -0.5) expect(s.getZ(i)).toBeCloseTo(0.02);
    }
  });

  it('paints a detail tile that uses its whole range and is the same every time', () => {
    const a = detailPixels(64);
    expect(detailPixels(64)).toEqual(a);
    for (let c = 0; c < 4; c++) {
      const v = Array.from({ length: 64 * 64 }, (_, i) => a[i * 4 + c]);
      expect(Math.min(...v)).toBeLessThan(90);
      expect(Math.max(...v)).toBeGreaterThan(165);
    }
  });

  it('knows every kind it uses, with the body, costume and hair in one mesh within budget', async () => {
    const kit = await kitPromise;
    for (const spec of specs) {
      const tris = (shells: number) => {
        const look = buildLook(kit, spec, blaster, shells);
        const surf = look.body.getAttribute('surf');
        expect(surf.count).toBe(look.body.getAttribute('position').count);
        let bad = 0;
        for (let i = 0; i < surf.count; i++) if (!SURFACES[surf.getX(i)]) bad++;
        // The blaster stays at the end (it is hidden by drawing fewer triangles), and is never furry.
        const idx = look.body.index!;
        for (let k = idx.count - look.blasterIndexCount; k < idx.count; k++) {
          if (isFurry(surf.getX(idx.getX(k))) || surf.getY(idx.getX(k)) > 0) bad++;
        }
        for (let k = look.hairIndexCount; k < look.hairIndexCount + look.solidIndexCount; k++) if (surf.getY(idx.getX(k)) > 0) bad++;
        expect(look.hairIndexCount + look.solidIndexCount + look.blasterIndexCount).toBe(idx.count);
        expect(bad).toBe(0);
        return idx.count / 3;
      };
      expect(tris(CHARACTER_DETAIL.low.shells), spec.id).toBeLessThan(36000);
      expect(tris(CHARACTER_DETAIL.medium.shells), spec.id).toBeLessThan(62000);
      expect(tris(CHARACTER_DETAIL.high.shells), spec.id).toBeLessThan(88000);
    }
  });
});
