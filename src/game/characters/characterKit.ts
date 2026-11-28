import {
  AnimationClip,
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
  type Bone,
  type KeyframeTrack,
  type Object3D,
  type SkinnedMesh,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * The shared character rig (Quaternius' CC0 Universal Animation Library mannequin, public/models/ual_mannequin.glb):
 * prepared once per page from the loaded glTF and shared by every character and bot. It holds
 * - the body geometry (the file's two primitives merged) with each vertex's body region (head, torso, arms, ...) from
 *   the bone that moves it most, which the looks colour and puff up per character;
 * - the animation clips, also split into lower-body and upper-body halves so the upper body can aim while the legs
 *   walk;
 * - the rest pose of every bone, for placing accessories.
 */

/** The bones the game moves or hangs things on, by the names three.js gives them (dots dropped). */
export const BONES = {
  root: 'root',
  hips: 'DEF-hips',
  spine1: 'DEF-spine001',
  spine2: 'DEF-spine002',
  spine3: 'DEF-spine003',
  neck: 'DEF-neck',
  head: 'DEF-head',
  shoulderL: 'DEF-shoulderL',
  shoulderR: 'DEF-shoulderR',
  upperArmL: 'DEF-upper_armL',
  upperArmR: 'DEF-upper_armR',
  forearmL: 'DEF-forearmL',
  forearmR: 'DEF-forearmR',
  handL: 'DEF-handL',
  handR: 'DEF-handR',
  thighL: 'DEF-thighL',
  thighR: 'DEF-thighR',
  shinL: 'DEF-shinL',
  shinR: 'DEF-shinR',
  footL: 'DEF-footL',
  footR: 'DEF-footR',
  toeL: 'DEF-toeL',
  toeR: 'DEF-toeR',
} as const;
export type BoneKey = keyof typeof BONES;

/** Bones a painted-out ragdoll drives, parents first (ragdoll.ts makes one capsule body per bone). */
export const RAGDOLL_BONES: readonly BoneKey[] = ['hips', 'spine2', 'head', 'upperArmL', 'forearmL', 'upperArmR', 'forearmR', 'thighL', 'shinL', 'thighR', 'shinR'];

/** Body regions a look colours (palette) and puffs up (inflate). */
export const REGIONS = ['head', 'torso', 'belly', 'upperArm', 'forearm', 'hand', 'thigh', 'shin', 'foot'] as const;
export type Region = (typeof REGIONS)[number];

function regionOfBone(name: string): Region {
  if (/head|neck/.test(name)) return 'head';
  if (/spine002|spine003|shoulder/.test(name)) return 'torso';
  if (/hips|spine001/.test(name)) return 'belly';
  if (/upper_arm/.test(name)) return 'upperArm';
  if (/forearm/.test(name)) return 'forearm';
  if (/hand|f_|thumb/.test(name)) return 'hand';
  if (/thigh/.test(name)) return 'thigh';
  if (/shin/.test(name)) return 'shin';
  return 'foot';
}

/** Which bones belong to the upper-body animation layer (aiming, firing, hit flinches); the rest are the legs'. */
export const isUpperBody = (name: string) => !/root|hips|spine001|thigh|shin|foot|toe/.test(name);

export interface CharacterKit {
  gltf: GLTF;
  /** Body geometry in the file's (quantized) units: position, normal, skinIndex, skinWeight, index. */
  base: BufferGeometry;
  /** Per vertex: its region index (into REGIONS), whether it faces forward in the rest pose, whether it was on the
   *  file's second primitive (the mannequin's joint pieces). */
  region: Uint8Array;
  front: Uint8Array;
  joint: Uint8Array;
  /** Metres of rest-pose body per unit of the stored positions (the file is quantized). */
  unit: number;
  /** Clips by name; `<name>:lower` and `<name>:upper` hold the two halves. */
  clips: Map<string, AnimationClip>;
  /** Rest-pose world matrix of every bone, relative to the rig's root object (metres, Y up, facing +Z). */
  rest: Map<string, Matrix4>;
}

const kits = new WeakMap<GLTF, CharacterKit>();

function findSkinned(root: Object3D): SkinnedMesh[] {
  const out: SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) out.push(o as SkinnedMesh);
  });
  return out;
}

/** Splits a clip's tracks by body half. */
function splitClip(clip: AnimationClip, upper: boolean): AnimationClip {
  const tracks = clip.tracks.filter((t: KeyframeTrack) => isUpperBody(t.name.split('.')[0]) === upper);
  return new AnimationClip(`${clip.name}:${upper ? 'upper' : 'lower'}`, clip.duration, tracks);
}

export function characterKit(gltf: GLTF): CharacterKit {
  const cached = kits.get(gltf);
  if (cached) return cached;
  const meshes = findSkinned(gltf.scene);
  if (!meshes.length) throw new Error('character model has no skinned mesh');
  gltf.scene.updateMatrixWorld(true);
  const bones = meshes[0].skeleton.bones;

  // Merge the primitives into one float geometry (one draw call per character).
  const parts = meshes.map((m) => m.geometry);
  let vertices = 0;
  let indices = 0;
  for (const g of parts) {
    vertices += g.getAttribute('position').count;
    indices += g.index!.count;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const skinIndex = new Uint16Array(vertices * 4);
  const skinWeight = new Float32Array(vertices * 4);
  const index = new Uint32Array(indices);
  const region = new Uint8Array(vertices);
  const front = new Uint8Array(vertices);
  const joint = new Uint8Array(vertices);
  const normalMatrix = new Matrix3().getNormalMatrix(meshes[0].bindMatrix);
  const n = new Vector3();
  let v0 = 0;
  let i0 = 0;
  parts.forEach((g, part) => {
    const p = g.getAttribute('position');
    const no = g.getAttribute('normal');
    const si = g.getAttribute('skinIndex');
    const sw = g.getAttribute('skinWeight');
    for (let i = 0; i < p.count; i++) {
      const o = v0 + i;
      position[o * 3] = p.getX(i);
      position[o * 3 + 1] = p.getY(i);
      position[o * 3 + 2] = p.getZ(i);
      normal[o * 3] = no.getX(i);
      normal[o * 3 + 1] = no.getY(i);
      normal[o * 3 + 2] = no.getZ(i);
      let best = 0;
      let bestW = -1;
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += sw.getComponent(i, k);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k) / (sum || 1);
        skinIndex[o * 4 + k] = si.getComponent(i, k);
        skinWeight[o * 4 + k] = w;
        if (w > bestW) {
          bestW = w;
          best = si.getComponent(i, k);
        }
      }
      region[o] = REGIONS.indexOf(regionOfBone(bones[best]?.name ?? ''));
      n.set(no.getX(i), no.getY(i), no.getZ(i)).applyMatrix3(normalMatrix).normalize();
      front[o] = n.z > 0.35 ? 1 : 0;
      joint[o] = part > 0 ? 1 : 0;
    }
    const idx = g.index!;
    for (let k = 0; k < idx.count; k++) index[i0 + k] = idx.getX(k) + v0;
    v0 += p.count;
    i0 += idx.count;
  });
  const base = new BufferGeometry();
  base.setAttribute('position', new BufferAttribute(position, 3));
  base.setAttribute('normal', new BufferAttribute(normal, 3));
  base.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  base.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  base.setIndex(new BufferAttribute(index, 1));

  // Metres per stored unit: the bind matrix's scale (uniform: quantization keeps proportions).
  const unit = new Vector3().setFromMatrixScale(meshes[0].bindMatrix).x;

  // Rest pose of every bone relative to the scene root.
  const rest = new Map<string, Matrix4>();
  const inv = new Matrix4().copy(gltf.scene.matrixWorld).invert();
  for (const b of bones) rest.set(b.name, new Matrix4().multiplyMatrices(inv, b.matrixWorld));
  const rootBone = bones.find((b) => b.name === BONES.root) as Bone | undefined;
  if (rootBone && !rest.has(BONES.root)) rest.set(BONES.root, new Matrix4().multiplyMatrices(inv, rootBone.matrixWorld));

  const clips = new Map<string, AnimationClip>();
  for (const clip of gltf.animations) {
    clips.set(clip.name, clip);
    clips.set(`${clip.name}:lower`, splitClip(clip, false));
    clips.set(`${clip.name}:upper`, splitClip(clip, true));
  }
  const kit: CharacterKit = { gltf, base, region, front, joint, unit, clips, rest };
  kits.set(gltf, kit);
  return kit;
}

/** A bone's rest rotation relative to the rig root. */
export function restQuaternion(kit: CharacterKit, bone: string, out = new Quaternion()): Quaternion {
  const m = kit.rest.get(bone);
  if (!m) return out.identity();
  const p = new Vector3();
  const s = new Vector3();
  m.decompose(p, out, s);
  return out;
}

/** A bone's rest position relative to the rig root (metres). */
export const restPosition = (kit: CharacterKit, bone: string, out = new Vector3()) => out.setFromMatrixPosition(kit.rest.get(bone) ?? new Matrix4());
