import {
  AnimationMixer,
  BufferGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  Object3D,
  OctahedronGeometry,
  Quaternion,
  Raycaster,
  SkinnedMesh,
  Sphere,
  SphereGeometry,
  Vector3,
  type AnimationAction,
  type Bone,
  type Material,
  type MeshStandardMaterial,
  type Texture,
} from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ANIM, CHARACTER_DETAIL, SPRING, type QualityTier } from '../../config/constants';
import { useGameStore } from '../../state/gameStore';
import { raySolid } from './solidRay';
import type { BotFace } from './botVariants';
import { blobMaterial, bodyMaterial, bubbleMaterial, partMaterials, screenMaterial, type PartMaterials, type ScreenFaces } from './characterMaterials';
import { BONES, type BoneKey, type CharacterKit } from './characterKit';
import { applyTwoBone, newTwoBoneResult, solveTwoBone } from './ik';
import { advancePhase, clipSpeeds, crouchPlayRate, ease, easeLimited, hipTwist, locomotionWeights, lookTurn, playRate, shortAngle, stepBodyYaw, waistTwist, type LocoWeights } from './locomotion';
import { faceMaterial, showFaceCell } from './faceDecals';
import { shownFace } from './faceStyle';
import { applyLookPose, bodyView, lookClips, type BuiltLook, type BuiltPart } from './looks';
import { gearParts, HELD_OFFSET, worldGearGeometry, type ModelId } from '../gear/gearModels';
import type { StancePose } from './stances';
import { idleTumble, tumblePoseWeight, type Tumble } from './ragdollState';
import { kickSway, leanFromAcceleration, restSpring, stepSpring, stepSway, toCharacterFrame, type Spring2 } from './springs';

/**
 * One animated character (a roster character or a paint-bot): the shared CC0 rig with its look, driven by layered
 * animation each frame.
 *
 * Layers, bottom to top:
 * 1. Skeletal clips (AnimationMixer, all clips shared): locomotion loops blended by speed with one stride phase
 *    (feet keep pace with the ground), crouch, jump / fall / land, and full-body specials (flop, roll, belly slide,
 *    dance). The upper body has its own layer: holding the blaster in the aim pose, tilted up or down with the aim,
 *    a fire kick per shot, a flinch when splatted.
 * 2. Procedural: hips twist toward a sideways walk while the chest keeps facing the aim, turning in place, a hunch,
 *    hit-reaction sway (spring-damper), recoil, head look-at.
 * 3. Physics: the painted-out ragdoll pose (ragdoll.ts) and its blend back (get-up).
 * 4. Foot planting: two-bone IK puts each foot on the ground under it and lowers the hips (slopes, stairs).
 * 5. Secondary motion: spring bones for ears, tails, antennas, hats and propellers; blinking; screen faces.
 * Front is +z in the rig; the game's yaw (0 faces -z) is turned by π.
 */

export type Special = 'none' | 'pounce' | 'slide' | 'hover' | 'dance' | 'stomp' | 'cast';

/** What the game tells a rig every frame. */
export interface RigInput {
  /** Animation time step (s): 0 while paused, so everything holds still. */
  dt: number;
  /** Feet (bottom of the capsule), blended for this frame. */
  feet: Vector3;
  /** Where it aims: yaw (game convention) and pitch (radians, up positive). */
  yaw: number;
  pitch: number;
  vx: number;
  vz: number;
  vy: number;
  grounded: boolean;
  crouched: boolean;
  /** Paint fired so far (a change kicks the blaster). */
  shots: number;
  /** Holding the blaster up to aim (else it is carried lower while just walking). */
  aiming: boolean;
  out: boolean;
  shielded: boolean;
  stunned: boolean;
  special: Special;
  face: BotFace;
  /** A world point to look at, or null. */
  lookAt: Vector3 | null;
  /** Height of the walkable surface under (x, z) below `ceiling`, for foot planting (null: none). */
  groundAt: ((x: number, z: number, ceiling: number) => number | undefined) | null;
  /** 0 = full detail, 1 = no foot planting / look-at / springs, 2 = also half-rate animation, 3 = quarter rate. */
  detail: number;
  /** A signature stance instead of the aim pose (stances.ts); null or missing: none. Eases in and out. */
  stance?: StancePose | null;
  /** Metres from the camera, when known (0: right here): fur stands up only near it. */
  distance?: number;
}

export const restInput = (): RigInput => ({
  dt: 0,
  feet: new Vector3(),
  yaw: 0,
  pitch: 0,
  vx: 0,
  vz: 0,
  vy: 0,
  grounded: true,
  crouched: false,
  shots: 0,
  aiming: true,
  out: false,
  shielded: false,
  stunned: false,
  special: 'none',
  face: 'happy',
  lookAt: null,
  groundAt: null,
  detail: 0,
});

const BOTH = ['Idle', 'Walk', 'Jog', 'Sprint', 'CrouchIdle', 'CrouchWalk', 'JumpAir', 'JumpLand', 'Flop', 'Roll', 'Swim', 'Dance'] as const;
const UPPER = ['Aim', 'AimUp', 'AimDown', 'AimFire', 'Cast', 'HitChest'] as const;
type BothClip = (typeof BOTH)[number];
type UpperClip = (typeof UPPER)[number];


/** Bones a paint blob may stick to. */
const BLOB_BONES: readonly BoneKey[] = ['hips', 'spine2', 'spine3', 'head', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'thighL', 'thighR', 'shinL', 'shinR'];
const MAX_BLOBS = 6;

/** Bones turned after the clips (procedural layers, ragdoll, foot planting): see `keepClipPose`. */
const POSED_BONES: readonly BoneKey[] = ['hips', 'spine1', 'spine2', 'spine3', 'neck', 'head', 'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

const UP = new Vector3(0, 1, 0);
const tmpQ = new Quaternion();
const tmpQ2 = new Quaternion();
const tmpV = new Vector3();
const tmpV2 = new Vector3();
const tmpS = new Vector3();
const parentQ = new Quaternion();
const axisL = new Vector3();
const axisF = new Vector3();

let blobGeometry: IcosahedronGeometry | null = null;
let starGeometry: OctahedronGeometry | null = null;
let bubbleGeometry: SphereGeometry | null = null;

interface SpringPart {
  group: Group;
  base: Quaternion;
  baseScale: Vector3;
  spring: Spring2;
  opts: NonNullable<BuiltPart['spring']>;
  prev: Vector3;
  vel: Vector3;
  spin: number;
  ready: boolean;
}

/** Rotates a bone about a world axis through its own origin (its parent's world matrix must be current). */
function rotateWorld(bone: Object3D, axis: Vector3, angle: number): void {
  if (Math.abs(angle) < 1e-5 || !bone.parent) return;
  bone.parent.matrixWorld.decompose(tmpV, parentQ, tmpS);
  tmpQ.setFromAxisAngle(axis, angle);
  // local' = parent⁻¹ · q · parent · local
  tmpQ2.copy(parentQ).invert().multiply(tmpQ).multiply(parentQ);
  bone.quaternion.premultiply(tmpQ2);
}

/** The same turn, written the other way (a quaternion and its negative are one turn). */
const negate = (q: Quaternion) => q.set(-q.x, -q.y, -q.z, -q.w);

/** `a` towards `b` by `t`, round the way their signs say: three's own slerp takes the shorter way anew each time. */
export function slerpAsIs(a: Quaternion, b: Quaternion, t: number): Quaternion {
  const angle = Math.acos(Math.max(-1, Math.min(1, a.dot(b))));
  const sin = Math.sin(angle);
  const ka = sin < 1e-3 ? 1 - t : Math.sin((1 - t) * angle) / sin;
  const kb = sin < 1e-3 ? t : Math.sin(t * angle) / sin;
  return a.set(a.x * ka + b.x * kb, a.y * ka + b.y * kb, a.z * ka + b.z * kb, a.w * ka + b.w * kb).normalize();
}

/** Recomputes one bone's world matrix from its parent's (cheaper than updating the whole subtree). */
function refresh(bone: Object3D): void {
  bone.updateMatrix();
  if (bone.parent) bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
  else bone.matrixWorld.copy(bone.matrix);
}

/** Sets a bone's world rotation (parent's world matrix must be current). */
function setWorldQuaternion(bone: Object3D, q: Quaternion): void {
  if (!bone.parent) return;
  bone.parent.matrixWorld.decompose(tmpV, parentQ, tmpS);
  bone.quaternion.copy(parentQ).invert().multiply(q);
}

export class CharacterRig {
  /** Placed at the feet each frame, turned to the body's facing. */
  readonly root = new Group();
  /** Scaled to the character's size. */
  readonly body = new Group();
  readonly mesh: SkinnedMesh;
  readonly bones = {} as Record<BoneKey, Bone>;
  readonly mixer: AnimationMixer;
  readonly scale: number;
  readonly muzzle = new Object3D();
  readonly tumble: Tumble = idleTumble();
  /** Ragdoll pose: local rotation per ragdoll bone and the hips' local position (written by ragdoll.ts). */
  /** Getting up: each bone's animated turn last frame, so the blend keeps going round the same way. */
  private getUpWay = new Map<string, Quaternion>();
  readonly ragdollPose = new Map<string, Quaternion>();
  readonly ragdollHips = new Vector3();
  /** Visual offset of the whole body during a get-up after a tumble (the ragdoll may have rolled away). */
  readonly tumbleOffset = new Vector3();
  /** While a physics ragdoll tumbles: its bodies' world poses (set by the owner from Ragdoll.pose). */
  ragdollSource: Map<BoneKey, { p: Vector3; q: Quaternion }> | null = null;

  private lower = {} as Record<BothClip, AnimationAction>;
  private upper = {} as Record<BothClip | UpperClip, AnimationAction>;
  private durations = { walk: 1, jog: 1, sprint: 1 };
  private crouchDur = 1;
  /** This frame's base clip weights (reused every frame: no allocation in update). */
  private baseW = Object.fromEntries(BOTH.map((n) => [n, 0])) as Record<BothClip, number>;
  private plantOffsets = [0, 0];
  private ht = { twist: 0, reverse: false };
  private legs: [Bone, Bone, Bone][] = [];
  private speeds: { walk: number; jog: number; sprint: number };
  private w: LocoWeights = { idle: 1, walk: 0, jog: 0, sprint: 0 };
  private wantW: LocoWeights = { idle: 1, walk: 0, jog: 0, sprint: 0 };
  private phase = 0;
  private clock = 0;
  private body2 = { yaw: 0, turning: false };
  private twist = 0;
  /** Face the aim at once on the next update (new, or put somewhere else), instead of turning round to it. */
  private snapFacing = true;
  /** How far the aim is off the lower body (radians): what the chest makes up. Kept while painted out. */
  private aimOff = 0;
  private lastFeet = new Vector3();
  /** The clips' own pose of POSED_BONES, before anything was turned on top. */
  private clipPose: Quaternion[] = POSED_BONES.map(() => new Quaternion());
  private clipHips = new Vector3();
  private crouchW = 0;
  private crouchMove = 0;
  private airW = 0;
  private airTime = 0;
  private landW = 0;
  private landT = 9;
  private aimW = 1;
  private pitchW = 0;
  private fireT = 9;
  private fireW = 0;
  private hitT = 9;
  private hitW = 0;
  private castT = 9;
  private castW = 0;
  private specialW = 0;
  private specialClip: BothClip = 'Roll';
  private specialT = 0;
  private lastSpecial: Special = 'none';
  private flopT = 0;
  private recoil = 0;
  private seenShots = -1;
  private sway: Spring2 = restSpring();
  private lookYaw = 0;
  private lookPitch = 0;
  private wasGrounded = true;
  private lastVy = 0;
  private pelvisDrop = 0;
  private skip = 0;
  private skipDt = 0;
  private springs: SpringPart[] = [];
  private eyes: Group[] = [];
  private stanceW = 0;
  private stancePose: StancePose | null = null;
  private armBase = [0, 1, 2].map(() => new Quaternion());
  private quirkOffset = Math.random() * 6;
  private blinkIn = 2;
  private blinkT = 1;
  private screens: { map: Texture; material: Material }[] = [];
  private faces: Texture[] = [];
  private blinking = false;
  private mats: PartMaterials;
  /** Whether the hair layers are drawn now (near the camera, and the graphics tier has them). */
  private hair = true;
  /** Springy parts with hair, and their geometry with and without it. */
  private furryParts: { mesh: Mesh; full: BufferGeometry; bald: BufferGeometry }[] = [];
  private shadows: boolean;
  private shadowsOn = true;
  private skinnedExtras: SkinnedMesh[] = [];
  private partMeshes: Mesh[] = [];
  private stars = new Group();
  private bubble: Mesh;
  private blobs: Mesh[] = [];
  private nextBlob = 0;
  private blobMats = new Map<string, MeshStandardMaterial>();
  private ownMaterials: Material[] = [];
  private ownGeometries: { dispose(): void }[] = [];
  private face: BotFace | null = null;
  private ik = newTwoBoneResult();
  private ikTmp = {
    a: new Vector3(),
    knee: new Vector3(),
    ankle: new Vector3(),
    target: new Vector3(),
    footQ: new Quaternion(),
    thighQ: new Quaternion(),
    shinQ: new Quaternion(),
    newThigh: new Quaternion(),
    newShin: new Quaternion(),
  };
  private basis = new Matrix4();
  private raycaster = new Raycaster();
  private blobFrom = new Vector3();
  /** Step 2.6: pickup gear in the right hand (the starter blaster merged into the body is hidden meanwhile). */
  private held: { pivot: Object3D; mesh: Mesh; id: ModelId | 'none' | null; paint: string };

  constructor(
    readonly kit: CharacterKit,
    /** The look as drawn (the same one in another colour after a `repaint`). */
    public look: BuiltLook,
    opts: { quality?: QualityTier; scale: number; paint: string; tint?: string; screenColor?: string; screenFaces?: ScreenFaces; shadows?: boolean },
  ) {
    this.scale = opts.scale;
    this.speeds = clipSpeeds(opts.scale);
    const scene = cloneSkeleton(kit.gltf.scene);
    let skinned: SkinnedMesh | null = null;
    const extra: Object3D[] = [];
    scene.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) {
        if (!skinned) skinned = o as SkinnedMesh;
        else extra.push(o);
      }
      if ((o as Bone).isBone) {
        const key = (Object.keys(BONES) as BoneKey[]).find((k) => BONES[k] === o.name);
        if (key) this.bones[key] = o as Bone;
      }
    });
    extra.forEach((o) => o.removeFromParent());
    if (!skinned) throw new Error('rig has no skinned mesh');
    this.mesh = skinned;
    const detail = CHARACTER_DETAIL[opts.quality ?? 'low'];
    const bodyMat = bodyMaterial(opts.tint, detail, look.hairIndexCount > 0);
    this.ownMaterials.push(bodyMat);
    // The look's proportions: new rest positions and inverse bind matrices, big hands / feet / head.
    applyLookPose(scene, look);
    this.mesh.skeleton.boneInverses = look.boneInverses;
    this.mesh.geometry = look.body;
    this.mesh.material = bodyMat;
    this.shadows = opts.shadows ?? true;
    this.mesh.castShadow = this.shadows;
    this.mesh.receiveShadow = true;
    // Culled by a fixed sphere round the whole figure (bones never reach outside it except in a ragdoll tumble,
    // when culling is switched off).
    this.mesh.boundingSphere = new Sphere(new Vector3(0, look.top * 0.5, 0), look.top * 0.62 + 0.25);
    this.body.scale.setScalar(opts.scale);
    this.body.add(scene);
    this.root.add(this.body);
    const mats = partMaterials(detail);
    this.mats = mats;
    // Static accessories in special materials: skinned to the same skeleton (one mesh per material).
    for (const ex of look.extras) {
      const m = new SkinnedMesh(ex.geometry, mats[ex.material]);
      m.bind(this.mesh.skeleton, this.mesh.bindMatrix);
      m.boundingSphere = this.mesh.boundingSphere;
      m.castShadow = ex.material !== 'glass' && this.shadows;
      if (ex.material === 'glass') m.renderOrder = 2;
      this.mesh.parent?.add(m);
      this.skinnedExtras.push(m);
    }

    // Animation: every clip as a lower and an upper half, driven by hand (time and weight set each frame).
    this.mixer = new AnimationMixer(scene);
    for (const name of BOTH) {
      this.lower[name] = this.action(`${name}:lower`);
      this.upper[name] = this.action(`${name}:upper`);
    }
    for (const name of UPPER) this.upper[name] = this.action(`${name}:upper`);
    const dur = (n: string) => kit.clips.get(n)?.duration ?? 1;
    this.durations = { walk: dur('Walk'), jog: dur('Jog'), sprint: dur('Sprint') };
    this.crouchDur = dur('CrouchWalk');
    this.legs = [
      [this.bones.thighL, this.bones.shinL, this.bones.footL],
      [this.bones.thighR, this.bones.shinR, this.bones.footR],
    ];

    // Springy accessories, eyes, screens and the painted face.
    const groups: Group[] = [];
    for (const part of look.parts) {
      const g = new Group();
      g.position.copy(part.position);
      g.quaternion.copy(part.quaternion);
      g.scale.copy(part.scale);
      const parent = part.parent >= 0 ? groups[part.parent] : scene.getObjectByName(part.bone);
      (parent ?? scene).add(g);
      groups.push(g);
      if (part.kind === 'face' && part.geometry && part.face) {
        const aspect = 1 / 0.85;
        const { material, map } = faceMaterial(part.face, aspect);
        const m = new Mesh(part.geometry, material);
        m.renderOrder = 1;
        g.add(m);
        this.faces.push(map);
        this.ownMaterials.push(material);
        this.ownGeometries.push(map);
      } else if (part.geometry) {
        const m = new Mesh(part.geometry, part.material === 'toy' && part.geometry.userData.bald ? mats.furry : mats[part.material]);
        m.castShadow = part.material !== 'glass' && this.shadows;
        if (part.material === 'glass') m.renderOrder = 2;
        g.add(m);
        this.partMeshes.push(m);
        const bald = part.geometry.userData.bald as BufferGeometry | undefined;
        if (bald) {
          const furry = { mesh: m, full: part.geometry, bald };
          this.furryParts.push(furry);
          this.baldShadow(m, () => furry.bald);
        }
      }
      if (part.kind === 'spring')
        this.springs.push({ group: g, base: part.quaternion.clone(), baseScale: part.scale.clone(), spring: restSpring(), opts: part.spring ?? {}, prev: new Vector3(), vel: new Vector3(), spin: 0, ready: false });
      if (part.kind === 'eyes') this.eyes.push(g);
      if (part.kind === 'screen' && part.size) {
        const [w, h, r] = part.size;
        const { material, map } = screenMaterial(opts.screenColor ?? '#7df9ff', opts.screenFaces);
        const theta = w / r;
        const geo = new CylinderGeometry(r, r, h, 16, 1, true, -theta / 2, theta);
        // A cylinder's UVs run the other way round; flip so faces read correctly from the front.
        const uv = geo.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
        const m = new Mesh(geo, material);
        m.position.z = -r;
        g.add(m);
        this.screens.push({ map, material });
        this.ownMaterials.push(material);
        this.ownGeometries.push(geo, map);
      }
    }

    // Where paint leaves the toy blaster (drawn as part of the body, in the right hand).
    this.muzzle.position.copy(look.muzzle.position);
    this.muzzle.quaternion.copy(look.muzzle.quaternion);
    this.bones.handR.add(this.muzzle);
    const pivot = new Object3D();
    pivot.matrixAutoUpdate = true;
    look.blasterLocal.decompose(pivot.position, pivot.quaternion, pivot.scale);
    const heldMesh = new Mesh(undefined, bodyMat);
    heldMesh.visible = false;
    heldMesh.castShadow = this.shadows;
    heldMesh.position.set(...HELD_OFFSET);
    pivot.add(heldMesh);
    this.bones.handR.add(pivot);
    this.held = { pivot, mesh: heldMesh, id: null, paint: '' };
    this.showBody();
    this.baldShadow(this.mesh, () => bodyView(this.look, false, !this.held.id));

    // Dizzy stars and the shield bubble.
    starGeometry ??= new OctahedronGeometry(0.06, 0);
    for (let i = 0; i < 3; i++) {
      const star = new Mesh(starGeometry, mats.glow);
      star.position.set(Math.cos((i / 3) * Math.PI * 2) * 0.22, 0, Math.sin((i / 3) * Math.PI * 2) * 0.22);
      star.scale.set(1, 1.4, 0.5);
      this.stars.add(star);
    }
    // Stars are vertex-coloured by nothing, so give them their own yellow glow.
    const starMat = mats.glow.clone() as MeshStandardMaterial;
    starMat.vertexColors = false;
    starMat.color.set('#ffe14d');
    starMat.emissive.set('#ffcc00');
    this.ownMaterials.push(starMat);
    this.stars.children.forEach((c) => ((c as Mesh).material = starMat));
    this.stars.position.y = look.top + 0.12;
    this.stars.visible = false;
    this.body.add(this.stars);
    bubbleGeometry ??= new SphereGeometry(1, 24, 16);
    const bubbleMat = bubbleMaterial(opts.paint);
    this.ownMaterials.push(bubbleMat);
    this.bubble = new Mesh(bubbleGeometry, bubbleMat);
    this.bubble.position.y = look.top * 0.5;
    this.bubble.scale.set(0.62, look.top * 0.6, 0.62);
    this.bubble.renderOrder = 3;
    this.bubble.visible = false;
    this.body.add(this.bubble);

    // Start standing in the idle pose (never a T-pose, even before the first update).
    this.keepClipPose();
    this.update({ ...restInput(), dt: 0 });
    this.snapFacing = true;
  }

  /** Remembers the pose the clips gave, for `restoreClipPose`. */
  private keepClipPose(): void {
    for (let i = 0; i < POSED_BONES.length; i++) this.clipPose[i].copy(this.bones[POSED_BONES[i]].quaternion);
    this.clipHips.copy(this.bones.hips.position);
  }

  /**
   * Undoes last frame's turns before the mixer runs. The mixer writes a bone only when the clips' value for it changed
   * since last frame; with a pose that holds still (a frozen clock, a steady aim) it leaves the bone as it is, and the
   * chest's and head's turns would be added again on top every frame: they spun round.
   */
  private restoreClipPose(): void {
    for (let i = 0; i < POSED_BONES.length; i++) this.bones[POSED_BONES[i]].quaternion.copy(this.clipPose[i]);
    this.bones.hips.position.copy(this.clipHips);
  }

  private action(name: string): AnimationAction {
    // The look's own copy of the clips: hip height scaled to its legs.
    const clip = lookClips(this.kit, this.look.hipRatio).get(name);
    if (!clip) throw new Error(`missing animation ${name}`);
    const a = this.mixer.clipAction(clip);
    a.play();
    a.timeScale = 0;
    a.setEffectiveWeight(0);
    return a;
  }

  /** A splat landed: flinch and sway away from it, with a paint blob where it hit. `dir` is the paint's travel. */
  hit(point: Vector3, dirX: number, dirY: number, dirZ: number, color: string, yaw: number, strength = 1): void {
    const local = toCharacterFrame(dirX, dirZ, yaw);
    kickSway(this.sway, local.x, local.z, strength);
    this.hitT = 0;
    this.addBlob(point, dirX, dirY, dirZ, color);
  }

  /** Knocked off balance (a stomp): a big sway the way it was pushed. */
  stagger(dirX: number, dirZ: number, yaw: number, strength = 2.5): void {
    const local = toCharacterFrame(dirX, dirZ, yaw);
    kickSway(this.sway, local.x, local.z, strength);
    this.hitT = 0;
  }

  /** A one-off arm swing (dropping a bounce pad, a stomp). */
  cast(): void {
    this.castT = 0;
  }

  /** Sticks a glossy paint blob where the paint hit the drawn body (or its accessories). */
  addBlob(point: Vector3, dirX: number, dirY: number, dirZ: number, color: string): void {
    this.root.updateMatrixWorld(true);
    const dir = tmpV.set(dirX, dirY, dirZ);
    if (dir.lengthSq() < 1e-8) dir.set(0, 0, -1);
    dir.normalize();
    const from = this.blobFrom.copy(point).addScaledVector(dir, -0.8);
    // The body and its costume (skinned) by the cheap ray, then the springy parts, screens and held gear.
    let hit = raySolid(this.mesh, from, dir, 1.6, this.look.hairIndexCount, this.look.solidIndexCount);
    for (const m of this.skinnedExtras) hit = raySolid(m, from, dir, hit?.t ?? 1.6) ?? hit;
    this.raycaster.set(from, dir);
    this.raycaster.far = hit?.t ?? 1.6;
    for (const f of this.furryParts) f.mesh.geometry = f.bald;
    const near = this.raycaster.intersectObjects(this.held.mesh.visible ? [...this.partMeshes, this.held.mesh] : this.partMeshes, false)[0];
    if (this.hair) for (const f of this.furryParts) f.mesh.geometry = f.full;
    const hitPoint = near ? near.point : hit ? hit.point : point;
    const normal = near?.face ? near.face.normal.clone().transformDirection(near.object.matrixWorld) : hit ? hit.normal : dir.clone().negate();
    // Nearest bone to stick to.
    let best: Bone = this.bones.spine2;
    let bestD = Infinity;
    for (const key of BLOB_BONES) {
      const b = this.bones[key];
      b.getWorldPosition(tmpV2);
      const d = tmpV2.distanceToSquared(hitPoint);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    let mat = this.blobMats.get(color);
    if (!mat) {
      mat = blobMaterial(color);
      this.blobMats.set(color, mat);
      this.ownMaterials.push(mat);
    }
    blobGeometry ??= new IcosahedronGeometry(1, 1);
    let blob = this.blobs[this.nextBlob % MAX_BLOBS];
    if (!blob) {
      blob = new Mesh(blobGeometry, mat);
      this.blobs[this.nextBlob % MAX_BLOBS] = blob;
    }
    this.nextBlob++;
    blob.material = mat;
    blob.visible = true;
    blob.removeFromParent();
    this.root.add(blob);
    blob.position.copy(hitPoint).addScaledVector(normal, 0.005);
    this.root.worldToLocal(blob.position);
    tmpQ.setFromUnitVectors(tmpV2.set(0, 0, 1), normal);
    this.root.getWorldQuaternion(tmpQ2).invert();
    blob.quaternion.copy(tmpQ2).multiply(tmpQ).multiply(tmpQ.setFromAxisAngle(tmpV2.set(0, 0, 1), Math.random() * Math.PI * 2));
    const size = 0.075 + Math.random() * 0.035;
    blob.scale.set(size * (0.9 + Math.random() * 0.3), size, size * 0.35);
    blob.updateMatrixWorld(true);
    best.attach(blob);
  }

  /** Washes the paint off (coming back in). */
  clearBlobs(): void {
    for (const b of this.blobs) {
      b.visible = false;
      b.removeFromParent();
    }
    this.nextBlob = 0;
  }

  /**
   * Step 2.6: what the right hand holds. `null` (or 'splatShot') is the starter merged into the body, 'none' empty hands (Hide-and-Seek's hiders); any pickup gear
   * hides that (a per-rig view of the body geometry with a shorter draw range, sharing its buffers) and shows the
   * toy's own merged model in `paint`, moving the muzzle to its barrel.
   */
  holdGear(id: ModelId | 'none' | null, paint: string): void {
    const h = this.held;
    const want = id === 'splatShot' ? null : id;
    if (want === h.id && (!want || paint === h.paint)) return;
    h.id = want;
    h.paint = paint;
    if (!want) {
      h.mesh.visible = false;
      this.showBody();
      this.muzzle.position.copy(this.look.muzzle.position);
      return;
    }
    this.showBody();
    if (want === 'none') {
      h.mesh.visible = false;
      return;
    }
    h.mesh.geometry = worldGearGeometry(want, paint);
    h.mesh.visible = true;
    const m = gearParts(want).muzzle;
    this.muzzle.position.set(m[0] + HELD_OFFSET[0], m[1] + HELD_OFFSET[1], m[2] + HELD_OFFSET[2]).applyMatrix4(this.look.blasterLocal);
  }

  /**
   * Hide-and-Seek: someone found changes sides mid-round, so their paint colour does too. `look` is the same look built
   * with the new colour (looks are cached per colour): only geometries with other vertex colours are swapped in.
   */
  repaint(look: BuiltLook, paint: string): void {
    this.look = look;
    // What they hold is put back by the next `holdGear`.
    this.held.id = null;
    this.held.mesh.visible = false;
    this.showBody();
    look.extras.forEach((e, i) => {
      if (this.skinnedExtras[i]) this.skinnedExtras[i].geometry = e.geometry;
    });
    const drawn = look.parts.filter((p) => p.geometry && !(p.kind === 'face' && p.face));
    drawn.forEach((p, i) => {
      const mesh = this.partMeshes[i];
      if (!mesh) return;
      mesh.geometry = p.geometry!;
      const furry = this.furryParts.find((f) => f.mesh === mesh);
      if (furry) {
        furry.full = p.geometry!;
        // (No hair of its own when the graphics have stepped down to low since.)
        furry.bald = (p.geometry!.userData.bald as BufferGeometry | undefined) ?? p.geometry!;
        if (!this.hair) mesh.geometry = furry.bald;
      }
    });
    const bubble = this.bubble.material as MeshStandardMaterial;
    bubble.color.set(paint);
    bubble.emissive.set(paint);
  }

  /** Draws the body with its hair layers or not, and with the starter blaster unless pickup gear is in hand. */
  private showBody(): void {
    this.mesh.geometry = bodyView(this.look, this.hair, !this.held.id);
  }

  /** Shadows are cast by the solid figure: hair layers would only cost their triangles again. */
  private baldShadow(mesh: Mesh, bald: () => BufferGeometry): void {
    let range = mesh.geometry.drawRange;
    mesh.onBeforeShadow = (_r, _o, _c, _s, geometry) => {
      range = geometry.drawRange;
      geometry.drawRange = bald().drawRange;
    };
    mesh.onAfterShadow = (_r, _o, _c, _s, geometry) => {
      geometry.drawRange = range;
    };
  }

  /** The muzzle in world space (where paint leaves the blaster). */
  muzzleWorld(out: Vector3): Vector3 {
    return this.muzzle.getWorldPosition(out);
  }

  /** Animation state for the test hooks. */
  inspect() {
    const r = (x: number) => +x.toFixed(2);
    return {
      loco: { idle: r(this.w.idle), walk: r(this.w.walk), jog: r(this.w.jog), sprint: r(this.w.sprint) },
      phase: r(this.phase),
      crouch: r(this.crouchW),
      air: r(this.airW),
      land: r(this.landW),
      aim: r(this.aimW),
      fire: r(this.fireW),
      hit: r(this.hitW),
      special: this.specialW > 0.05 ? this.specialClip : 'none',
      sway: [r(this.sway.x), r(this.sway.z)],
      twist: r(this.twist),
      turning: this.body2.turning,
      tumble: { phase: this.tumble.phase, t: r(this.tumble.t), physics: this.tumble.physics },
      blobs: this.blobs.filter((b) => b.visible).length,
      face: this.face,
      /** Hips and head height above the root, and how far the head leans forward of the hips (m). */
      pose: this.poseSummary(),
    };
  }

  private poseSummary() {
    this.root.updateMatrixWorld(true);
    const hips = this.bones.hips.getWorldPosition(new Vector3());
    const head = this.bones.head.getWorldPosition(new Vector3());
    const root = this.root.getWorldPosition(new Vector3());
    const fwd = new Vector3(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new Quaternion()));
    const r = (x: number) => +x.toFixed(2);
    return { hipsY: r(hips.y - root.y), headY: r(head.y - root.y), lean: r(head.clone().sub(hips).dot(fwd)) };
  }

  update(inp: RigInput): void {
    // Far away: animate every 2nd or 4th frame with the time gathered meanwhile.
    if (this.lastFeet.distanceToSquared(inp.feet) > ANIM.snapJump * ANIM.snapJump) this.snapFacing = true;
    this.lastFeet.copy(inp.feet);
    if (inp.detail >= 2 && !this.snapFacing) {
      const every = inp.detail >= 3 ? 4 : 2;
      this.skipDt += inp.dt;
      if (++this.skip % every !== 0) {
        this.place(inp);
        return;
      }
    }
    const dt = Math.min(0.25, inp.dt + this.skipDt);
    this.skipDt = 0;
    this.clock += dt;

    // --- State weights.
    const speed = Math.hypot(inp.vx, inp.vz);
    const moving = speed > ANIM.standSpeed;
    const out = inp.out;
    // Painted out, the body keeps the facing it had (it must not swing round its feet as the aim turns).
    if (this.snapFacing) {
      this.snapFacing = false;
      this.body2.yaw = inp.yaw;
      this.body2.turning = false;
      this.aimOff = this.twist = this.lookYaw = this.lookPitch = 0;
      for (const sp of this.springs) sp.ready = false;
    }
    if (!out) {
      stepBodyYaw(this.body2, inp.yaw, moving || inp.special !== 'none', dt);
      this.aimOff = shortAngle(inp.yaw - this.body2.yaw);
    } else this.body2.turning = false;
    const facing = this.body2.yaw;
    // Walking direction relative to facing (positive = to the right).
    const s = Math.sin(facing);
    const c = Math.cos(facing);
    const along = -inp.vx * s - inp.vz * c;
    const side = inp.vx * c - inp.vz * s;
    const ht = this.ht;
    if (moving) hipTwist(Math.atan2(side, along), ANIM, ht);
    else {
      ht.twist = 0;
      ht.reverse = false;
    }
    this.twist = easeLimited(this.twist, ht.twist, 10, ANIM.twistRate, dt);

    // Standing loops blend by speed; crouched, the CrouchWalk loop carries the stride at its own natural speed.
    const want = locomotionWeights(inp.crouched ? 0 : speed, this.speeds, this.wantW);
    if (this.body2.turning && !moving) {
      want.idle = 0.45;
      want.walk = 0.55;
    }
    this.w.idle = ease(this.w.idle, want.idle, ANIM.gaitFade, dt);
    this.w.walk = ease(this.w.walk, want.walk, ANIM.gaitFade, dt);
    this.w.jog = ease(this.w.jog, want.jog, ANIM.gaitFade, dt);
    this.w.sprint = ease(this.w.sprint, want.sprint, ANIM.gaitFade, dt);
    if (inp.crouched) {
      const rate = crouchPlayRate(speed, this.scale);
      const next = this.phase + ((ht.reverse ? -rate : rate) * dt) / Math.max(1e-3, this.crouchDur);
      this.phase = next - Math.floor(next);
    } else {
      const rate = this.body2.turning && !moving ? 0.9 : playRate(speed, this.w, this.speeds);
      this.phase = advancePhase(this.phase, ht.reverse ? -rate : rate, this.w, this.durations, dt);
      if (this.phase < 0) this.phase += 1;
    }
    this.crouchW = ease(this.crouchW, inp.crouched && !out ? 1 : 0, ANIM.fade, dt);
    this.crouchMove = ease(this.crouchMove, inp.crouched && speed > 0.3 ? 1 : 0, ANIM.fade, dt);

    // Air, take-off and landing.
    if (!inp.grounded) this.airTime += dt;
    else {
      if (!this.wasGrounded && this.airTime > 0.15) {
        this.landT = 0;
        this.landW = Math.min(1, Math.max(0.35, -this.lastVy / 9));
      }
      this.airTime = 0;
    }
    this.wasGrounded = inp.grounded;
    this.lastVy = inp.vy;
    this.airW = ease(this.airW, !inp.grounded && this.airTime > 0.1 ? 1 : 0, ANIM.fade, dt);
    this.landT += dt;
    if (this.landT > 0.45) this.landW = Math.max(0, this.landW - dt * 4);

    // Specials (full body).
    let wantSpecial: BothClip | null = null;
    if (out && !this.tumble.physics && this.tumble.phase !== 'off') wantSpecial = 'Flop';
    else if (inp.special === 'pounce') wantSpecial = 'Roll';
    else if (inp.special === 'slide') wantSpecial = 'Swim';
    else if (inp.special === 'dance') wantSpecial = 'Dance';
    if (inp.special !== this.lastSpecial) {
      this.lastSpecial = inp.special;
      this.specialT = 0;
      if (inp.special === 'stomp' || inp.special === 'cast') this.castT = 0;
    }
    if (wantSpecial && wantSpecial !== this.specialClip && this.specialW < 0.05) {
      this.specialClip = wantSpecial;
      this.specialT = 0;
    }
    if (wantSpecial === 'Flop' && this.specialClip !== 'Flop') {
      this.specialClip = 'Flop';
      this.flopT = 0;
    }
    this.specialT += dt;
    if (this.specialClip === 'Flop') this.flopT += dt;
    // The animated flop eases out over the get-up like the ragdoll does.
    const flopHold = this.specialClip === 'Flop' && this.tumble.phase !== 'off' && !this.tumble.physics ? tumblePoseWeight(this.tumble) : 0;
    const specialTarget = wantSpecial && wantSpecial !== 'Flop' ? 1 : 0;
    this.specialW = this.specialClip === 'Flop' ? flopHold : ease(this.specialW, specialTarget, ANIM.fade, dt);

    // Upper body: aim pose with pitch, fire kick, flinch, cast.
    this.aimW = ease(this.aimW, inp.aiming ? 1 : 0.55, 8, dt);
    this.pitchW = ease(this.pitchW, Math.max(-1, Math.min(1, inp.pitch / 0.9)), 14, dt);
    if (inp.stance) this.stancePose = inp.stance;
    this.stanceW = ease(this.stanceW, inp.stance ? 1 : 0, 9, dt);
    if (this.seenShots < 0) this.seenShots = inp.shots;
    if (inp.shots !== this.seenShots) {
      this.seenShots = inp.shots;
      this.fireT = 0;
      this.recoil = Math.min(1.5, this.recoil + 1);
    }
    this.fireT += dt;
    this.fireW = this.fireT < 0.3 ? 1 - this.fireT / 0.3 : 0;
    this.recoil *= Math.exp(-ANIM.recoilRecovery * dt);
    this.hitT += dt;
    this.hitW = this.hitT < 0.33 ? Math.sin((this.hitT / 0.33) * Math.PI) * 0.8 : 0;
    this.castT += dt;
    this.castW = this.castT < 0.5 ? Math.sin((this.castT / 0.5) * Math.PI) : 0;
    stepSway(this.sway, dt);

    // --- Clip weights and times.
    const ground = (1 - this.airW) * (1 - this.landW * 0.8);
    const stand = 1 - this.crouchW;
    const base = this.baseW;
    base.Idle = ground * stand * this.w.idle;
    base.Walk = ground * stand * this.w.walk;
    base.Jog = ground * stand * this.w.jog;
    base.Sprint = ground * stand * this.w.sprint;
    base.CrouchIdle = ground * this.crouchW * (1 - this.crouchMove);
    base.CrouchWalk = ground * this.crouchW * this.crouchMove;
    base.JumpAir = this.airW;
    base.JumpLand = (1 - this.airW) * this.landW * 0.8;
    base.Flop = base.Roll = base.Swim = base.Dance = 0;
    const sp = this.specialW;
    for (const name of BOTH) {
      let wl = base[name] * (1 - sp);
      if (name === this.specialClip) wl += sp;
      this.lower[name].setEffectiveWeight(wl);
      // Upper body: the same mix under the aim layer (specials take it over completely, except hovering).
      const aimShare = this.aimW * (1 - sp) * (1 - this.castW * 0.8) * (1 - this.stanceW);
      let wu = base[name] * (1 - sp) * (1 - aimShare);
      if (name === this.specialClip) wu += sp;
      this.upper[name].setEffectiveWeight(wu * (1 - this.hitW * 0.7));
    }
    const aimShare = this.aimW * (1 - sp) * (1 - this.castW * 0.8) * (1 - this.stanceW);
    const pose = aimShare * (1 - this.fireW * 0.6) * (1 - this.hitW * 0.7);
    const up = Math.max(0, this.pitchW);
    const down = Math.max(0, -this.pitchW);
    this.upper.Aim.setEffectiveWeight(pose * (1 - up - down));
    this.upper.AimUp.setEffectiveWeight(pose * up);
    this.upper.AimDown.setEffectiveWeight(pose * down);
    this.upper.AimFire.setEffectiveWeight(aimShare * this.fireW * 0.6 * (1 - this.hitW * 0.7));
    this.upper.Cast.setEffectiveWeight(this.castW * 0.8 * (1 - sp));
    this.upper.HitChest.setEffectiveWeight(this.hitW * 0.7);

    // Times: the stepping loops share the stride phase; others run on their own clocks or timers.
    const loop = this.loopAt;
    loop('Walk', ((this.phase + ANIM.walkPhase) % 1) * this.durations.walk);
    loop('Jog', ((this.phase + ANIM.jogPhase) % 1) * this.durations.jog);
    loop('Sprint', ((this.phase + ANIM.sprintPhase) % 1) * this.durations.sprint);
    loop('CrouchWalk', ((this.phase + ANIM.crouchPhase) % 1) * this.crouchDur);
    loop('Idle', this.clock);
    loop('CrouchIdle', this.clock);
    loop('JumpAir', this.clock);
    loop('Dance', this.specialClip === 'Dance' ? this.specialT : 0);
    loop('Swim', this.clock * 1.4);
    const once = this.onceAt;
    once('JumpLand', 0.1 + this.landT);
    once('Flop', this.flopT * 1.15);
    once('Roll', this.specialClip === 'Roll' ? this.specialT * 1.6 : 0);
    this.upper.AimFire.time = Math.min(0.6, this.fireT);
    this.upper.Cast.time = Math.min(0.49, this.castT);
    this.upper.HitChest.time = Math.min(0.32, this.hitT);
    this.restoreClipPose();
    this.mixer.update(0);
    this.keepClipPose();

    // --- Procedural layers on top.
    this.place(inp);
    this.root.updateMatrixWorld(true);
    const b = this.bones;
    // Character axes in world space: left (+x rig) and forward (+z rig).
    this.root.getWorldQuaternion(tmpQ);
    axisL.set(1, 0, 0).applyQuaternion(tmpQ);
    axisF.set(0, 0, 1).applyQuaternion(tmpQ);
    const tumbling = this.tumble.phase === 'tumble';
    if (!tumbling) {
      // Hips toward a sideways walk; the chest turns back to the aim (plus whatever the legs lag behind the aim).
      const aimOff = this.aimOff;
      const hipYaw = -waistTwist(this.twist, aimOff) * (1 - sp);
      rotateWorld(b.hips, UP, hipYaw);
      refresh(b.hips);
      refresh(b.spine1);
      // Hunch and hit sway: tip forward (about left) and sideways (about forward).
      rotateWorld(b.spine1, axisL, this.look.hunch * (1 - this.crouchW * 0.5) + this.sway.x * 0.45);
      rotateWorld(b.spine1, axisF, this.sway.z * 0.45);
      refresh(b.spine1);
      refresh(b.spine2);
      const chestYaw = (-hipYaw + aimOff) * (1 - sp);
      rotateWorld(b.spine2, UP, chestYaw * 0.5);
      refresh(b.spine2);
      refresh(b.spine3);
      rotateWorld(b.spine3, UP, chestYaw * 0.5);
      rotateWorld(b.spine3, axisL, this.sway.x * 0.3 - this.recoil * ANIM.recoilKick - this.look.hunch * 0.35);
      rotateWorld(b.spine3, axisF, this.sway.z * 0.3);
      refresh(b.spine3);
      refresh(b.neck);
      // Look-at, limited, shared between neck and head; plus the rest of the sway.
      let ly = 0;
      let lp = 0;
      if (inp.lookAt && inp.detail === 0) {
        b.head.getWorldPosition(tmpV);
        tmpV2.subVectors(inp.lookAt, tmpV);
        const fx = tmpV2.dot(axisF);
        const lx = tmpV2.dot(axisL);
        ly = lookTurn(Math.atan2(lx, fx) - chestYaw - hipYaw, ANIM.lookYaw);
        lp = Math.max(-ANIM.lookPitch, Math.min(ANIM.lookPitch, -Math.atan2(tmpV2.y, Math.hypot(fx, lx))));
      }
      this.lookYaw = ease(this.lookYaw, out ? 0 : ly, 8, dt);
      this.lookPitch = ease(this.lookPitch, out ? 0 : lp - this.pitchW * 0.25, 8, dt);
      rotateWorld(b.neck, UP, this.lookYaw * ANIM.lookNeckShare);
      rotateWorld(b.neck, axisL, this.lookPitch * ANIM.lookNeckShare + this.sway.x * 0.25 + this.look.hunch * -0.4);
      rotateWorld(b.neck, axisF, this.sway.z * 0.25);
      refresh(b.neck);
      refresh(b.head);
      rotateWorld(b.head, UP, this.lookYaw * (1 - ANIM.lookNeckShare));
      rotateWorld(b.head, axisL, this.lookPitch * (1 - ANIM.lookNeckShare));
    }

    const stance = this.stanceW * (1 - sp) * (1 - this.castW);
    if (!tumbling && this.stancePose && stance > 0.01) this.strike(this.stancePose, stance);

    // Ragdoll pose and its blend back to the animation.
    const rw = this.tumble.physics || this.tumble.phase === 'getUp' ? tumblePoseWeight(this.tumble) : 0;
    if (rw === 0 || this.tumble.physics) this.getUpWay.clear();
    if (this.tumble.physics && this.ragdollSource) this.applyWorldPose(this.ragdollSource);
    else if (rw > 0 && this.ragdollPose.size) {
      for (const [name, q] of this.ragdollPose) {
        const bone = this.mesh.skeleton.getBoneByName(name);
        if (!bone) continue;
        // Two poses about half a turn apart: the way round is picked once, or it flips over from one frame to the next.
        const way = this.getUpWay.get(name);
        if (bone.quaternion.dot(way ?? q) < 0) negate(bone.quaternion);
        if (way) way.copy(bone.quaternion);
        else this.getUpWay.set(name, bone.quaternion.clone());
        slerpAsIs(bone.quaternion, q, rw);
      }
      b.hips.position.lerp(this.ragdollHips, rw);
    }

    // Foot planting: each foot on the ground under it, the hips lowered to let the lower foot reach.
    const plant = inp.groundAt && inp.detail === 0 && inp.grounded && rw === 0 && this.airW < 0.3 && sp < 0.3;
    if (plant) this.plantFeet(inp, speed);
    else this.pelvisDrop = ease(this.pelvisDrop, 0, 10, dt);

    // Secondary motion and faces.
    if (inp.detail <= 1) this.stepSprings(dt, inp, speed);
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkT = 0;
      this.blinkIn = 2 + Math.random() * 3.5;
    }
    this.blinkT += dt;
    const lid = out ? 0.25 : this.blinkT < 0.14 ? 0.1 + Math.abs(this.blinkT / 0.07 - 1) * 0.9 : 1;
    for (const e of this.eyes) e.scale.y = e.scale.x * lid;
    const blinking = !out && this.blinkT < 0.14;
    const face = shownFace(inp.face, inp.special !== 'none', this.clock, this.quirkOffset);
    if (face !== this.face || blinking !== this.blinking) {
      this.face = face;
      this.blinking = blinking;
      for (const sc of this.screens) showFaceCell(sc.map, face, blinking);
      for (const map of this.faces) showFaceCell(map, face, blinking);
    }
    // Shadows only near the camera; culling off while a ragdoll may carry the body outside its bounds.
    // Hair only near the camera, by the graphics tier as it is now (a phone may step down in the middle of a round).
    const hair = (inp.distance ?? 0) < CHARACTER_DETAIL[useGameStore.getState().quality].furDistance;
    if (hair !== this.hair) {
      this.hair = hair;
      this.showBody();
      for (const f of this.furryParts) f.mesh.geometry = hair ? f.full : f.bald;
    }
    const shadowsOn = this.shadows && inp.detail <= 1;
    if (shadowsOn !== this.shadowsOn) {
      this.shadowsOn = shadowsOn;
      this.mesh.castShadow = shadowsOn;
      for (const m of this.skinnedExtras) m.castShadow = shadowsOn && m.material !== this.mats.glass;
      for (const m of this.partMeshes) m.castShadow = shadowsOn && m.material !== this.mats.glass;
    }
    const cull = this.tumble.phase === 'off';
    if (this.mesh.frustumCulled !== cull) {
      this.mesh.frustumCulled = cull;
      for (const m of this.skinnedExtras) m.frustumCulled = cull;
    }
    const dizzy = out || inp.stunned;
    this.stars.visible = dizzy;
    if (dizzy) this.stars.rotation.y += dt * 4;
    this.bubble.visible = inp.shielded;
    if (inp.shielded) {
      const pulse = 1 + Math.sin(this.clock * 6) * 0.03;
      this.bubble.scale.set(0.62 * pulse, this.look.top * 0.6 * pulse, 0.62 * pulse);
    }
  }

  /** A signature stance on top of the standing loop, by `k` (0 to 1). */
  private strike(p: StancePose, k: number): void {
    const b = this.bones;
    // Hips swing one way, the chest comes back over the feet.
    const swing = (p.sway ?? 0) * 0.6 * k;
    rotateWorld(b.hips, axisF, -swing);
    refresh(b.hips);
    for (const [thigh] of this.legs) {
      rotateWorld(thigh, axisF, swing);
      refresh(thigh);
    }
    refresh(b.spine1);
    rotateWorld(b.spine1, axisL, (p.lean ?? 0) * k);
    rotateWorld(b.spine1, axisF, (p.sway ?? 0) * 1.3 * k);
    refresh(b.spine1);
    refresh(b.spine2);
    rotateWorld(b.spine2, UP, (p.twist ?? 0) * k);
    refresh(b.spine2);
    refresh(b.spine3);
    refresh(b.neck);
    rotateWorld(b.neck, axisF, -(p.tilt ?? 0) * 0.5 * k);
    refresh(b.neck);
    refresh(b.head);
    rotateWorld(b.head, UP, (p.turn ?? 0) * k);
    rotateWorld(b.head, axisL, (p.nod ?? 0) * k);
    rotateWorld(b.head, axisF, -(p.tilt ?? 0) * 0.5 * k);
    refresh(b.head);
    this.poseArm('L', p, k);
    this.poseArm('R', p, k);
  }

  private poseArm(side: 'L' | 'R', p: StancePose, k: number): void {
    const b = this.bones;
    const t = this.ikTmp;
    const pose = side === 'L' ? p.left : p.right;
    const [upper, fore, hand] = [b[`upperArm${side}`], b[`forearm${side}`], b[`hand${side}`]];
    const base = this.armBase;
    base[0].copy(upper.quaternion);
    base[1].copy(fore.quaternion);
    base[2].copy(hand.quaternion);
    refresh(b[`shoulder${side}`]);
    refresh(upper);
    refresh(fore);
    refresh(hand);
    const own = (out: Vector3, v: readonly [number, number, number]) => out.set(0, v[1], 0).addScaledVector(axisL, v[0]).addScaledVector(axisF, v[2]);
    t.a.setFromMatrixPosition(upper.matrixWorld);
    t.knee.setFromMatrixPosition(fore.matrixWorld);
    t.ankle.setFromMatrixPosition(hand.matrixWorld);
    const reach = t.a.distanceTo(t.knee) + t.knee.distanceTo(t.ankle);
    own(t.target, pose.hand).multiplyScalar(reach).add(t.a);
    upper.getWorldQuaternion(t.thighQ);
    fore.getWorldQuaternion(t.shinQ);
    solveTwoBone(t.a, t.knee, t.ankle, t.target, axisF, this.ik);
    applyTwoBone(this.ik, t.thighQ, t.shinQ, t.newThigh, t.newShin);
    setWorldQuaternion(upper, t.newThigh);
    refresh(upper);
    setWorldQuaternion(fore, t.newShin);
    refresh(fore);
    refresh(hand);
    // Swing the elbow round the line from shoulder to hand until it points the way it should.
    t.knee.setFromMatrixPosition(fore.matrixWorld).sub(t.a);
    const line = t.ankle.setFromMatrixPosition(hand.matrixWorld).sub(t.a).normalize();
    t.knee.addScaledVector(line, -t.knee.dot(line));
    own(t.target, pose.elbow);
    t.target.addScaledVector(line, -t.target.dot(line));
    if (t.knee.lengthSq() > 1e-8 && t.target.lengthSq() > 1e-8) {
      const angle = Math.atan2(t.a.crossVectors(t.knee, t.target).dot(line), t.knee.dot(t.target));
      rotateWorld(upper, t.a.copy(line), angle);
      refresh(upper);
      refresh(fore);
    }
    if (side === 'R') {
      // The hand turns so the barrel points where it should.
      const z = own(t.target, p.barrel).normalize();
      const x = own(t.knee, p.top).cross(z).normalize();
      const y = t.a.crossVectors(z, x);
      t.footQ.setFromRotationMatrix(this.basis.makeBasis(x, y, z)).multiply(t.newShin.copy(this.look.muzzle.quaternion).invert());
      setWorldQuaternion(hand, t.footQ);
    }
    upper.quaternion.copy(base[0].slerp(upper.quaternion, k));
    fore.quaternion.copy(base[1].slerp(fore.quaternion, k));
    hand.quaternion.copy(base[2].slerp(hand.quaternion, k));
    refresh(upper);
    refresh(fore);
    refresh(hand);
  }

  /** Shows this face at once, whatever the last update said (portraits). */
  showFace(face: BotFace): void {
    this.face = face;
    for (const sc of this.screens) showFaceCell(sc.map, face, false);
    for (const map of this.faces) showFaceCell(map, face, false);
  }

  /** Sets a looping clip's time (both halves), wrapped. Arrow fields: made once, not per frame. */
  private loopAt = (name: BothClip, t: number): void => {
    const d = this.lower[name].getClip().duration;
    const tt = ((t % d) + d) % d;
    this.lower[name].time = tt;
    this.upper[name].time = tt;
  };

  /** Sets a one-shot clip's time (both halves), held at its ends. */
  private onceAt = (name: BothClip, t: number): void => {
    const d = this.lower[name].getClip().duration;
    const tt = Math.min(d - 1e-3, Math.max(0, t));
    this.lower[name].time = tt;
    this.upper[name].time = tt;
  };

  /** Poses the ragdoll-driven bones from world poses (parents first) and keeps that as the pose to get up from. */
  private applyWorldPose(pose: Map<BoneKey, { p: Vector3; q: Quaternion }>): void {
    const b = this.bones;
    const set = (key: BoneKey) => {
      const bone = b[key];
      const w = pose.get(key);
      if (!w || !bone.parent) return;
      bone.parent.matrixWorld.decompose(tmpV, parentQ, tmpS);
      bone.quaternion.copy(parentQ.invert().multiply(w.q));
      if (key === 'hips') bone.position.copy(bone.parent.worldToLocal(tmpV.copy(w.p)));
      refresh(bone);
      const kept = this.ragdollPose.get(bone.name);
      if (kept) kept.copy(bone.quaternion);
      else this.ragdollPose.set(bone.name, bone.quaternion.clone());
      if (key === 'hips') this.ragdollHips.copy(bone.position);
    };
    set('hips');
    refresh(b.spine1);
    set('spine2');
    refresh(b.spine3);
    refresh(b.neck);
    set('head');
    refresh(b.shoulderL);
    set('upperArmL');
    set('forearmL');
    refresh(b.shoulderR);
    set('upperArmR');
    set('forearmR');
    set('thighL');
    set('shinL');
    set('thighR');
    set('shinR');
  }

  /**
   * The tumble turns into the get-up: the body is moved (visually) to where the ragdoll landed, keeping its last pose
   * as the pose to blend from.
   */
  beginGetUp(hipsWorld: Vector3, feet: Vector3): void {
    this.tumbleOffset.set(hipsWorld.x - feet.x, 0, hipsWorld.z - feet.z);
    if (this.tumbleOffset.length() > 4) this.tumbleOffset.setLength(4);
    this.root.position.copy(feet).add(this.tumbleOffset);
    this.root.updateMatrixWorld(true);
    const parent = this.bones.hips.parent;
    if (parent) this.ragdollHips.copy(parent.worldToLocal(tmpV.copy(hipsWorld)));
    this.ragdollSource = null;
  }

  /** The physics ragdoll was dropped mid-tumble: forget its pose so the animated flop shows instead (not a body
   *  left posed where the ragdoll sank). The owner also calls fallBackToFlop on the tumble. */
  dropRagdollPose(): void {
    this.ragdollSource = null;
    this.ragdollPose.clear();
    this.tumbleOffset.set(0, 0, 0);
  }

  /** Back in play: no tumble pose, no offset, no paint. */
  resetTumble(): void {
    this.ragdollSource = null;
    this.ragdollPose.clear();
    this.tumbleOffset.set(0, 0, 0);
    this.snapFacing = true;
    this.clearBlobs();
  }

  /** Puts the root at the feet, turned to the body's facing. */
  private place(inp: RigInput): void {
    this.root.position.copy(inp.feet).add(this.tumbleOffset);
    this.root.rotation.set(0, this.body2.yaw + Math.PI, 0);
  }

  private plantFeet(inp: RigInput, speed: number): void {
    const b = this.bones;
    const ground = inp.groundAt!;
    const base = inp.feet.y;
    const reach = 0.45 * this.scale;
    const offsets = this.plantOffsets;
    const legs = this.legs;
    b.hips.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      legs[i][2].getWorldPosition(tmpV);
      const g = ground(tmpV.x, tmpV.z, base + 0.6 * this.scale);
      const off = g === undefined ? 0 : g - base;
      offsets[i] = Math.abs(off) <= reach ? off : 0;
    }
    // Planting matters most standing or walking; running feet are mostly in the air.
    const strength = 1 - Math.min(1, speed / 6) * 0.6;
    const drop = Math.max(0, -Math.min(offsets[0], offsets[1])) * strength;
    this.pelvisDrop = drop;
    if (drop > 1e-3 && b.hips.parent) {
      b.hips.getWorldPosition(tmpV);
      tmpV.y -= drop;
      b.hips.position.copy(b.hips.parent.worldToLocal(tmpV));
      b.hips.updateMatrixWorld(true);
    }
    const hint = axisF;
    const t = this.ikTmp;
    for (let i = 0; i < 2; i++) {
      const [thigh, shin, foot] = legs[i];
      thigh.getWorldPosition(t.a);
      shin.getWorldPosition(t.knee);
      foot.getWorldPosition(t.ankle);
      t.target.copy(t.ankle);
      t.target.y += offsets[i] * strength + drop;
      if (Math.abs(t.target.y - t.ankle.y) < 1e-3) continue;
      const footQ = foot.getWorldQuaternion(t.footQ);
      const thighQ = thigh.getWorldQuaternion(t.thighQ);
      const shinQ = shin.getWorldQuaternion(t.shinQ);
      solveTwoBone(t.a, t.knee, t.ankle, t.target, hint, this.ik);
      const newThigh = t.newThigh;
      const newShin = t.newShin;
      applyTwoBone(this.ik, thighQ, shinQ, newThigh, newShin);
      setWorldQuaternion(thigh, newThigh);
      refresh(thigh);
      setWorldQuaternion(shin, newShin);
      refresh(shin);
      setWorldQuaternion(foot, footQ);
    }
  }

  private stepSprings(dt: number, inp: RigInput, speed: number): void {
    if (dt <= 0) return;
    this.root.getWorldQuaternion(tmpQ2).invert();
    for (const sp of this.springs) {
      sp.group.getWorldPosition(tmpV);
      if (!sp.ready) {
        sp.prev.copy(tmpV);
        sp.vel.set(0, 0, 0);
        sp.ready = true;
      }
      // Velocity and acceleration of the attachment point, turned into the character's frame.
      tmpV2.subVectors(tmpV, sp.prev).divideScalar(dt);
      sp.prev.copy(tmpV);
      const ax = (tmpV2.x - sp.vel.x) / dt;
      const ay = (tmpV2.y - sp.vel.y) / dt;
      const az = (tmpV2.z - sp.vel.z) / dt;
      sp.vel.copy(tmpV2);
      tmpV.set(ax, ay, az).applyQuaternion(tmpQ2);
      // A teleport (respawn) would be a huge kick: ignore anything absurd.
      if (tmpV.lengthSq() > 4e4) tmpV.set(0, 0, 0);
      const o = sp.opts;
      const lean = leanFromAcceleration(tmpV.x, tmpV.y, tmpV.z, o.gain ?? SPRING.gain, o.limit ?? SPRING.maxAngle);
      stepSpring(sp.spring, lean.x + (o.droop ?? 0), lean.z, o.stiffness ?? SPRING.stiffness, o.damping ?? SPRING.damping, dt, o.limit ?? SPRING.maxAngle);
      tmpQ.setFromAxisAngle(tmpV.set(1, 0, 0), sp.spring.x);
      sp.group.quaternion.copy(sp.base).multiply(tmpQ).multiply(tmpQ.setFromAxisAngle(tmpV.set(0, 0, 1), sp.spring.z));
      if (o.spin) {
        const boost = 1 + Math.min(3, speed / 2) + (inp.special === 'hover' ? 4 : 0);
        sp.spin = (sp.spin + o.spin * boost * dt) % (Math.PI * 2);
        sp.group.quaternion.multiply(tmpQ.setFromAxisAngle(UP, sp.spin));
      }
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.ownMaterials.forEach((m) => m.dispose());
    this.ownGeometries.forEach((g) => g.dispose());
    this.root.removeFromParent();
  }
}
