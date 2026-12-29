import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { useGameStore } from '../../state/gameStore';
import { characterKit, type CharacterKit } from './characterKit';
import { makeCharacterRig } from './characterRigs';
import { restInput, slerpAsIs, type RigInput } from './CharacterRig';
import { Ragdoll } from './ragdoll';
import { RagdollBudget, startTumble, stepTumble } from './ragdollState';

/** A canvas that draws nothing: the faces are painted on one, which node does not have. */
function fakeCanvas() {
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => t[k] ?? (/Gradient/.test(k) ? () => ({ addColorStop() {} }) : k === 'getImageData' || k === 'createImageData' ? (...a: number[]) => ({ data: new Uint8ClampedArray((a[2] ?? a[0]) * (a[3] ?? a[1]) * 4) }) : () => undefined),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { width: 0, height: 0, getContext: () => ctx };
}

let kit: CharacterKit;
beforeAll(async () => {
  vi.stubGlobal('document', { createElement: fakeCanvas });
  const buf = readFileSync(new URL('../../../public/models/ual_mannequin.glb', import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  kit = characterKit(await new Promise<GLTF>((res, rej) => new GLTFLoader().parse(ab, '', res, rej)));
});

it('gets up from a tumble without the head or body snapping round (the real rig and physics)', async () => {
  await RAPIER.init();
  const fast: string[] = [];
  let gotUp = 0;
  for (const id of ['whiskers', 'bigBonk', 'pip', 'glub', 'zappy', 'bloop', 'waddles'] as const)
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0]]) {
      useGameStore.setState({ quality: 'high' });
      const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
      world.timestep = 1 / 60;
      world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 20).setTranslation(0, -0.5, 0));
      const rig = makeCharacterRig(kit, id);
      const inp: RigInput = { ...restInput(), dt: 1 / 60, feet: new Vector3(), yaw: 0 };
      for (let i = 0; i < 60; i++) rig.update(inp);
      const budget = new RagdollBudget();
      startTumble(rig.tumble, budget, true);
      let doll: Ragdoll | null = new Ragdoll(world, RAPIER as never, rig, { x: dx * 5, y: 2.5, z: dz * 5 }, { x: 0, y: 0, z: 0 });
      rig.ragdollSource = doll.pose;
      const at = new Vector3();
      const bones = (['hips', 'spine2', 'head', 'upperArmL', 'upperArmR', 'thighL', 'thighR'] as const).map((k) => [k, rig.bones[k]] as const);
      let last: Quaternion[] | null = null;
      inp.out = true;
      for (let i = 0; i < 175; i++) {
        world.step();
        if (rig.tumble.phase !== 'off' && stepTumble(rig.tumble, 1 / 60, budget) === 'getUp') {
          rig.beginGetUp(doll!.hipsPosition(at), inp.feet);
          doll!.destroy();
          doll = null;
          rig.ragdollSource = null;
        }
        doll?.sync();
        rig.update(inp);
        rig.root.updateMatrixWorld(true);
        const now = bones.map(([, b]) => b.getWorldQuaternion(new Quaternion()));
        if (rig.tumble.phase === 'getUp') {
          gotUp++;
          if (last) now.forEach((q, k) => q.angleTo(last![k]) > 1 && fast.push(`${id} ${dx},${dz} step ${i} ${bones[k][0]} ${Math.round(q.angleTo(last![k]) * 57.3)}`));
        }
        last = now;
      }
      world.free();
    }
  expect(gotUp).toBeGreaterThan(21 * 10);
  expect(fast).toEqual([]);
}, 120000);

it('slerpAsIs goes round the way the signs say', () => {
  const a = new Quaternion();
  const b = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 3.3); // past half a turn
  expect(slerpAsIs(a.clone(), b, 0.5).angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.65))).toBeLessThan(1e-6);
  expect(slerpAsIs(a.clone(), b, 0).angleTo(a)).toBeLessThan(1e-6);
  expect(slerpAsIs(a.clone(), b, 1).angleTo(b)).toBeLessThan(1e-6);
});
