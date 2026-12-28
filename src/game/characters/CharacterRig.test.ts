import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { characterKit, type CharacterKit } from './characterKit';
import { makeBotRig, makeCharacterRig } from './characterRigs';
import { botVariant } from './botVariants';
import { restInput, type CharacterRig, type RigInput } from './CharacterRig';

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

const DEG = 180 / Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const BONES = ['hips', 'spine3', 'head'] as const;

/** Reads how far each bone has turned about the vertical from its rest facing, in the game's yaw. */
function yawReader(rig: CharacterRig) {
  const q = new Quaternion();
  const f = new Vector3();
  const rest = Object.fromEntries(
    BONES.map((k) => {
      const r = new Quaternion();
      kit.rest.get(rig.bones[k].name)!.decompose(new Vector3(), r, new Vector3());
      return [k, r.invert()];
    }),
  );
  return () => {
    rig.root.updateMatrixWorld(true);
    return BONES.map((k) => {
      rig.bones[k].getWorldQuaternion(q).multiply(rest[k]);
      f.set(0, 0, 1).applyQuaternion(q);
      return Math.atan2(-f.x, -f.z);
    });
  };
}

interface Swing {
  speed: number;
  chestHips: number;
  headChest: number;
  chestAim: number;
}

/** Runs the rig and returns the fastest turn (deg/s) of any of the three and their widest angles (deg). */
function run(rig: CharacterRig, seconds: number, drive: (inp: RigInput, t: number) => void, skip = 0): Swing {
  const read = yawReader(rig);
  const inp = { ...restInput(), dt: 1 / 60 };
  const out: Swing = { speed: 0, chestHips: 0, headChest: 0, chestAim: 0 };
  let prev: number[] | null = null;
  for (let i = 0; i < seconds * 60; i++) {
    drive(inp, i / 60);
    rig.update(inp);
    const now = read();
    if (i / 60 >= skip) {
      if (prev) for (let k = 0; k < 3; k++) out.speed = Math.max(out.speed, Math.abs(wrap(now[k] - prev[k])) * 60 * DEG);
      out.chestHips = Math.max(out.chestHips, Math.abs(wrap(now[1] - now[0])) * DEG);
      out.headChest = Math.max(out.headChest, Math.abs(wrap(now[2] - now[1])) * DEG);
      out.chestAim = Math.max(out.chestAim, Math.abs(wrap(now[1] - inp.yaw)) * DEG);
    }
    prev = now;
  }
  return out;
}

/** Walks along `dir` (game yaw), reaching `speed` at the game's acceleration. */
const walk = (inp: RigInput, dir: number, speed: number) => {
  const wx = -Math.sin(dir) * speed - inp.vx;
  const wz = -Math.cos(dir) * speed - inp.vz;
  const d = Math.hypot(wx, wz);
  const k = d > 0.5 ? 0.5 / d : 1;
  inp.vx += wx * k;
  inp.vz += wz * k;
};

/** What once spun or snapped: seconds, what the game told the rig, and from when to measure. */
const CASES: Record<string, [number, (i: RigInput, t: number) => void, number?]> = {
  'get-ready with the clock frozen, aim 40 degrees off': [3, (i, t) => ((i.dt = 0), (i.yaw = t > 0 ? 0.7 : 0)), 0.1],
  'get-ready with the clock frozen, facing half a turn round': [3, (i) => ((i.dt = 0), (i.yaw = Math.PI))],
  'standing still, aim 40 degrees off': [12, (i, t) => (i.yaw = Math.min(0.7, t))],
  'walking sideways with a steady aim': [12, (i) => walk(i, Math.PI / 2, 4)],
  'setting off with the feet 50 degrees behind the aim': [3, (i, t) => ((i.yaw = Math.min(0.87, t * 2)), walk(i, 0.87, t > 1 ? 4 : 0))],
  'walking half backwards, the direction wavering': [6, (i, t) => walk(i, Math.PI * 0.6 + Math.sin(t * 40) * 0.1, 4)],
  'walking straight backwards, the direction wavering': [6, (i, t) => walk(i, Math.PI + Math.sin(t * 40) * 0.1, 4)],
  'turning on the spot across the half-turn seam': [6, (i, t) => (i.yaw = wrap(2.5 + Math.min(t, 1) * 3))],
  'looking at something that circles behind': [8, (i, t) => (i.lookAt = new Vector3(Math.sin(t * 2) * 5, 1.2, Math.cos(t * 2) * 5))],
};

describe('nobody spins (the real rig, 60 frames a second)', () => {
  for (const [name, [seconds, drive, from]] of Object.entries(CASES))
    it(name, () => {
      for (const rig of [makeCharacterRig(kit, 'pip'), makeBotRig(kit, botVariant(3), '#ff2d95')]) {
        const r = run(rig, seconds, drive, from);
        // Bots and turning on the spot go at 400 degrees a second; the spinning went at 2400 and more.
        expect(r.speed).toBeLessThan(720);
        expect(r.chestHips).toBeLessThan(80);
        expect(r.headChest).toBeLessThan(80);
        // The chest (and the blaster) keeps to the aim: the aim pose itself stands about 25-40 degrees side-on.
        expect(r.chestAim).toBeLessThan(50);
        rig.dispose();
      }
    });

  it('faces the aim at once, all together, when put somewhere else', () => {
    const rig = makeCharacterRig(kit, 'pip');
    run(rig, 1, () => undefined);
    const read = yawReader(rig);
    const before = read();
    rig.update({ ...restInput(), dt: 1 / 60, yaw: 2.5, feet: new Vector3(20, 0, 0) });
    read().forEach((y, k) => expect(Math.abs(wrap(y - before[k] - 2.5))).toBeLessThan(0.2));
  });

  it('keeps its pose while paused, however long', () => {
    const rig = makeCharacterRig(kit, 'pip');
    const inp = { ...restInput(), dt: 1 / 60, pitch: 0.4 };
    for (let i = 0; i < 90; i++) {
      walk(inp, Math.PI / 2, 4);
      rig.update(inp);
    }
    const read = yawReader(rig);
    inp.dt = 0;
    rig.update(inp);
    const before = read();
    for (let i = 0; i < 300; i++) rig.update(inp);
    read().forEach((y, k) => expect(Math.abs(wrap(y - before[k]))).toBeLessThan(1e-4));
  });
});
