import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BOTS, TEAM_COLORS } from '../../config/constants';
import { botVariant } from './botVariants';
import { characterKit, type CharacterKit } from './characterKit';
import { CHARACTERS } from './characters';
import { buildLook } from './looks';
import { blasterShapes, botLookSpec, CHARACTER_LOOKS } from './lookSpecs';

/** The real rig, parsed from the committed file (no WebGL needed to build looks). */
async function loadKit(): Promise<CharacterKit> {
  const buf = readFileSync(new URL('../../../public/models/ual_mannequin.glb', import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  const gltf = await new Promise<GLTF>((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  return characterKit(gltf);
}
const kitPromise = loadKit();
const blaster = { paint: '#ff2d95', shapes: blasterShapes };

describe('looks on the real rig', () => {
  it('draw every character as tall as its hit capsule, with the camera at its drawn eyes', async () => {
    const kit = await kitPromise;
    for (const c of CHARACTERS) {
      const look = buildLook(kit, CHARACTER_LOOKS[c.id], blaster);
      // The hit area covers the drawn figure fairly: hats, ears and antennas included, within 4%.
      expect(Math.abs(look.top * c.scale - c.height), c.id).toBeLessThan(c.height * 0.04);
      expect(Math.abs(look.headY * c.scale - c.eyeHeight), c.id).toBeLessThan(0.08);
    }
  });

  it('give every character toy proportions: a big head and short legs', async () => {
    const kit = await kitPromise;
    for (const c of CHARACTERS) {
      const look = buildLook(kit, CHARACTER_LOOKS[c.id], blaster);
      expect(look.headRadius * 2, c.id).toBeGreaterThan(look.top * 0.28);
      expect(look.hipRatio, c.id).toBeLessThan(0.85);
      expect(look.hipRatio, c.id).toBeGreaterThan(0.6);
    }
  });

  it('match the bots’ eye height and muzzle constants to the drawn medium bot', async () => {
    const kit = await kitPromise;
    for (let seed = 0; seed < 12; seed++) {
      const v = botVariant(seed);
      if (v.size !== 'medium') continue;
      const look = buildLook(kit, botLookSpec(v, TEAM_COLORS.teal), blaster);
      const k = v.height / look.top;
      expect(Math.abs(look.headY * k - BOTS.eyeHeight)).toBeLessThan(0.08);
      const [r, u, f] = BOTS.muzzle;
      // Right is -x in the rig.
      expect(Math.abs(-look.muzzleAim.x * k - r)).toBeLessThan(0.05);
      expect(Math.abs(look.muzzleAim.y * k - u)).toBeLessThan(0.06);
      expect(Math.abs(look.muzzleAim.z * k - f)).toBeLessThan(0.06);
    }
  });

  it('merge every static accessory and the blaster into a few meshes', async () => {
    const kit = await kitPromise;
    for (const c of CHARACTERS) {
      const look = buildLook(kit, CHARACTER_LOOKS[c.id], blaster);
      expect(look.extras.length, c.id).toBeLessThanOrEqual(3);
      expect(look.parts.length, c.id).toBeLessThanOrEqual(9);
    }
  });
});
