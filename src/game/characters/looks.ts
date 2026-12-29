import {
  AnimationClip,
  AnimationMixer,
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix3,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Bone,
  type KeyframeTrack,
  type Object3D,
  type SkinnedMesh,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { BONES, REGIONS, type BoneKey, type CharacterKit, type Region } from './characterKit';
import type { FaceStyle } from './faceStyle';
import { Shapes } from './shapes';
import { BodySurface, skinLike, type Spot } from './bodySurface';
import { isFurry, surfaceId, type Surface } from './surfaces';

/**
 * How a look is described (proportions, a palette with patterns, accessories, a painted face) and how it is built
 * into shareable geometry once per look. The looks themselves are in lookSpecs.ts.
 *
 * Proportions are baked into the rest pose ("rebinding"): bone lengths (shorter legs, arms and torso) and segment
 * thickness (chunky limbs, a stocky torso) move the body's vertices and give the skeleton new rest positions and
 * inverse bind matrices. Animations only rotate bones (and move the hips, scaled by `hipRatio` so the feet stay on
 * the ground), so every clip plays on the new proportions; IK, the ragdoll and the blaster read real bone positions.
 * Big hands, feet and heads are live bone scales on top.
 *
 * Draw calls: every static accessory (and the blaster) is skinned to its bone and merged into the body mesh, or into
 * one extra skinned mesh per special material (shiny, glass, glow). Only springy parts, screens and the face decal
 * are separate meshes.
 */
type V3 = readonly [number, number, number];
export type MaterialKind = 'toy' | 'glass' | 'shiny' | 'eyes' | 'glow';

export interface SpringOpts {
  /** Another spring this one hangs from (a tail segment, a propeller on a cap); -1 = the bone itself. */
  parent?: number;
  stiffness?: number;
  damping?: number;
  /** Lean per m/s² of acceleration (see springs.ts) and the most it may lean (radians). */
  gain?: number;
  limit?: number;
  /** Spins about its own up axis at this rate (radians/s; a propeller), faster while moving or hovering. */
  spin?: number;
  /** Droops this far (radians, about its sideways axis) under gravity at rest: tails hang, antennas don't. */
  droop?: number;
}

export interface LookContext {
  /** Rest position (rig space, after the look's proportions) of a bone: author accessories relative to it. */
  bone(bone: BoneKey): V3;
  /** A rigid accessory moving with a bone; shapes are placed in rig space (rest pose, metres, facing +z). */
  part(bone: BoneKey, build: (s: Shapes) => void, material?: MaterialKind): void;
  /**
   * Something worn on the body (a belt, a strap): it bends with the body under it instead of one bone (`rigid`: it
   * keeps its shape, like a buckle, and moves with the body under its middle). It follows the trunk only, or with
   * `limb` the arms and legs of the left (1) or right (-1) side.
   */
  worn(build: (s: Shapes) => void, opts?: { rigid?: boolean; limb?: number; material?: MaterialKind }): void;
  /** The outermost body surface from `from` along `dir` (rig space), past any hair there, on one `side` (1 left, -1
   *  right) if given; null where there is none. */
  skin(from: V3, dir: V3, regions: Region[], side?: number): Spot | null;
  /** A springy accessory: shapes are placed relative to `pivot` (rig space); returns its index for chains. */
  spring(bone: BoneKey, pivot: V3, build: (s: Shapes) => void, opts?: SpringOpts, material?: MaterialKind): number;
  /** Eyes made of shapes (they blink): shapes relative to `pivot`, which should sit at eye height. */
  eyes(bone: BoneKey, pivot: V3, build: (s: Shapes) => void): void;
  /** A glowing screen face (expressions) of width × height (m) centred at `at`, facing +z, curved round a vertical
   *  axis `radius` behind it (a large radius is almost flat). */
  screen(bone: BoneKey, at: V3, width: number, height: number, radius: number): void;
  /**
   * A painted face (eyes, brows, mouth; it changes expression and blinks) on a sphere of `radius` centred at
   * `center`, stretched by `scale`, covering `span` radians across and up/down from straight ahead.
   */
  face(bone: BoneKey, center: V3, radius: number, style: FaceStyle, opts?: { scale?: V3; span?: [number, number]; tilt?: number }): void;
  /** Registers the big head (centre and radius, rig space): the ragdoll's head ball. */
  head(center: V3, radius: number): void;
}

/** Body proportions baked into the rest pose (1 = the mannequin). */
export interface Proportions {
  /** Length of the thighs and shins, the upper arms and forearms, the spine, and the neck. */
  legs?: number;
  arms?: number;
  torso?: number;
  neck?: number;
  /** Thickness (across the bone) of the arms, the legs, and the torso's width and depth; `hips` widens the pelvis. */
  armThick?: number;
  legThick?: number;
  chest?: number;
  hips?: number;
}

/** A pattern painted on body regions (per vertex, in the rest pose): stripes along an axis, or polka spots. */
export type Pattern =
  | { kind: 'stripes'; regions: Region[]; color: string; period: number; duty?: number; axis?: 'x' | 'y' | 'z' | 'bone'; front?: boolean }
  | { kind: 'spots'; regions: Region[]; color: string | string[]; size: number; density?: number; front?: boolean };

export interface LookSpec {
  id: string;
  /** Body colours per region; `front` overrides forward-facing parts (a penguin's belly, a suit's chest plate). */
  palette: Record<Region, string>;
  front?: Partial<Record<Region, string>>;
  patterns?: Pattern[];
  /** What each body region is made of (default: toy plastic), and `front` for its forward-facing parts. */
  surfaces?: Partial<Record<Region, Surface>>;
  frontSurfaces?: Partial<Record<Region, Surface>>;
  /** How long the hair on furry body regions stands (m); shorter in places with `furOf`. */
  fur?: number;
  furOf?: Partial<Record<Region, number>>;
  /** Body regions nothing is drawn of: inside mittens and boots, whose fingers and toes would poke out. The
   *  mannequin's own head is never drawn (every look has its big one). */
  hidden?: Region[];
  /** How much darker the mannequin's joint pieces are (1 = same colour, the default: no visible seams). */
  jointShade?: number;
  /** Puffs regions up along their normals (m, rest pose). */
  inflate?: Partial<Record<Region, number>>;
  body?: Proportions;
  /** Bone scales (uniform or per axis): big hands and feet, a smaller mannequin head hidden in a big one. */
  scales?: Partial<Record<BoneKey, number | V3>>;
  /** Forward lean of the spine (radians): a hunched brute. */
  hunch?: number;
  build(ctx: LookContext): void;
}

export interface BuiltPart {
  kind: 'spring' | 'eyes' | 'screen' | 'face';
  bone: string;
  /** Index of the spring part it hangs from, or -1 for the bone. */
  parent: number;
  /** Transform relative to the bone (or the parent part) at rest. */
  position: Vector3;
  quaternion: Quaternion;
  scale: Vector3;
  geometry: BufferGeometry | null;
  material: MaterialKind;
  spring?: SpringOpts;
  /** Screen size and curvature radius (m). */
  size?: [number, number, number];
  face?: FaceStyle;
}

export interface BuiltLook {
  id: string;
  /** Skinned body geometry with this look's shape and colours, plus every static 'toy' accessory and the blaster. */
  body: BufferGeometry;
  /** Static accessories in other materials, skinned the same way (one mesh each). */
  extras: { material: MaterialKind; geometry: BufferGeometry }[];
  /** The new inverse bind matrices (one per skeleton bone, in skeleton order). */
  boneInverses: Matrix4[];
  /** New local rest positions of bones the proportions moved, and the factor on the animated hips position. */
  boneRest: Map<string, Vector3>;
  hipRatio: number;
  scales: Map<string, Vector3>;
  hunch: number;
  /** Top of the drawn figure (rig space, m, model scale 1; hats included): the hit area must reach it. */
  top: number;
  /** Ragdoll head ball: radius, and how far its centre sits above the head bone (m, model scale 1). */
  headRadius: number;
  headCenter: number;
  /** Height of the big head's centre above the feet (rig space): where the eyes are, roughly. */
  headY: number;
  /** Thickness factors, for the ragdoll's limb capsules. */
  armThick: number;
  legThick: number;
  parts: BuiltPart[];
  /** Where paint leaves the blaster, relative to the right hand bone. */
  muzzle: { position: Vector3; quaternion: Quaternion };
  /** The muzzle in rig space while holding the aim pose (m, model scale 1: right is -x, forward +z). */
  muzzleAim: Vector3;
  /** Step 2.6: where a held toy sits relative to the right hand bone (its grip at the origin, barrel along +z),
   *  and how many indices at the end of `body` are the starter blaster (hidden while holding pickup gear). */
  blasterLocal: Matrix4;
  blasterIndexCount: number;
  /** The index buffer of `body` holds the hair layers, then the solid figure, then the blaster: how many indices the
   *  first two are. `bodyView` draws it without the first or the last. */
  hairIndexCount: number;
  solidIndexCount: number;
  /** Vertex ranges (start, count) of the straps worn on the body, for the test that they lie on it. */
  straps: [number, number][];
}

/** Where paint leaves the blaster in its own frame (barrel along +z). */
export const BLASTER_MUZZLE: V3 = [0, 0.035, 0.36];

const tmpM = new Matrix4();

function skinnedOf(root: Object3D): SkinnedMesh {
  let found: SkinnedMesh | null = null;
  root.traverse((o) => {
    if (!found && (o as SkinnedMesh).isSkinnedMesh) found = o as SkinnedMesh;
  });
  if (!found) throw new Error('rig has no skinned mesh');
  return found;
}

/** Puts a cloned rig into a look's proportions: moved bone rest positions and the big-hand/foot/head scales. */
export function applyLookPose(root: Object3D, look: Pick<BuiltLook, 'boneRest' | 'scales'>): void {
  root.traverse((o) => {
    if (!(o as Bone).isBone) return;
    const p = look.boneRest.get(o.name);
    if (p) o.position.copy(p);
    const s = look.scales.get(o.name);
    if (s) o.scale.copy(s);
  });
}

const clipSets = new WeakMap<CharacterKit, Map<number, Map<string, AnimationClip>>>();

/**
 * The kit's clips with the hips' animated position scaled by `hipRatio` (shorter legs keep the feet on the ground).
 * Only that one track is copied; every other track is shared. Cached per kit and ratio.
 */
export function lookClips(kit: CharacterKit, hipRatio: number): Map<string, AnimationClip> {
  let byRatio = clipSets.get(kit);
  if (!byRatio) clipSets.set(kit, (byRatio = new Map()));
  const key = Math.round(hipRatio * 1e4);
  const hit = byRatio.get(key);
  if (hit) return hit;
  const out = new Map<string, AnimationClip>();
  const scaled = new Map<KeyframeTrack, KeyframeTrack>();
  for (const [name, clip] of kit.clips) {
    const tracks = clip.tracks.map((t) => {
      if (t.name !== `${BONES.hips}.position`) return t;
      let s = scaled.get(t);
      if (!s) {
        s = t.clone();
        for (let i = 0; i < s.values.length; i++) s.values[i] *= hipRatio;
        scaled.set(t, s);
      }
      return s;
    });
    out.set(name, new AnimationClip(clip.name, clip.duration, tracks));
  }
  byRatio.set(key, out);
  return out;
}

/** Rest-pose (or `pose` clip) matrices of a skeleton in a look's proportions (rig space). */
function posedRest(kit: CharacterKit, look: Pick<BuiltLook, 'boneRest' | 'scales' | 'hipRatio'>, pose?: string): Map<string, Matrix4> {
  const root = cloneSkeleton(kit.gltf.scene);
  applyLookPose(root, look);
  const bones = new Map<string, Bone>();
  root.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
  });
  if (pose) {
    const clip = lookClips(kit, look.hipRatio).get(pose);
    if (clip) {
      const mixer = new AnimationMixer(root);
      mixer.clipAction(clip).play();
      mixer.update(0);
    }
  }
  root.updateMatrixWorld(true);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const rest = new Map<string, Matrix4>();
  for (const [name, b] of bones) rest.set(name, new Matrix4().multiplyMatrices(inv, b.matrixWorld));
  return rest;
}

/** A look's skinned geometry as it stands in the rest pose, or at the start of clip `pose` (rig space): vertex positions, for tests and measuring. */
export function restVertices(kit: CharacterKit, look: BuiltLook, g: BufferGeometry, pose?: string): Float32Array {
  const rest = posedRest(kit, look, pose);
  const mats = skinnedOf(kit.gltf.scene).skeleton.bones.map((b, i) => new Matrix4().multiplyMatrices(rest.get(b.name) ?? new Matrix4(), look.boneInverses[i]));
  const pos = g.getAttribute('position');
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const out = new Float32Array(pos.count * 3);
  const v = new Vector3();
  const sum = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    sum.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > 0) sum.addScaledVector(v.fromBufferAttribute(pos, i).applyMatrix4(mats[si.getComponent(i, k)]), w);
    }
    sum.toArray(out, i * 3);
  }
  return out;
}

/** Per bone: the length factor of the link to it from its parent, and its own segment's scale (across, along). */
function boneFactors(name: string, p: Required<Proportions>): { link: number; along: number; across: number } {
  const n = name;
  if (/thigh/.test(n)) return { link: p.hips, along: p.legs, across: p.legThick };
  if (/shin/.test(n)) return { link: p.legs, along: p.legs, across: p.legThick };
  if (/DEF-foot/.test(n)) return { link: p.legs, along: 1, across: 1 };
  if (/upper_arm/.test(n)) return { link: p.chest, along: p.arms, across: p.armThick };
  if (/forearm/.test(n)) return { link: p.arms, along: p.arms, across: p.armThick };
  if (/DEF-hand/.test(n)) return { link: p.arms, along: 1, across: 1 };
  if (/shoulder/.test(n)) return { link: p.torso, along: p.chest, across: p.chest };
  if (/spine00[123]/.test(n)) return { link: p.torso, along: p.torso, across: p.chest };
  if (/DEF-hips/.test(n)) return { link: 1, along: p.torso, across: (p.chest + p.hips) / 2 };
  if (/DEF-neck/.test(n)) return { link: p.torso, along: p.neck, across: 1 };
  if (/DEF-head/.test(n)) return { link: p.neck, along: 1, across: 1 };
  return { link: 1, along: 1, across: 1 };
}

/** A 32-bit hash of a grid cell, 0..1 (for polka spots that look scattered, the same every build). */
function hash3(x: number, y: number, z: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const cache = new Map<string, BuiltLook>();

/**
 * Builds (once per id and blaster paint) a look's body geometry, accessory geometries and attachment transforms.
 * `blaster` adds the toy blaster to the right hand (its hopper in the team's paint); `shells` is how many layers furry
 * parts get above the skin.
 */
export function buildLook(kit: CharacterKit, spec: LookSpec, blaster?: { paint: string; shapes: (s: Shapes, paint: string) => void }, shells = 0): BuiltLook {
  const key = `${spec.id}|${blaster?.paint ?? ''}|${shells}`;
  const hit = cache.get(key);
  if (hit) return hit;

  // --- Proportions: new rest positions of every bone (rig space), keeping rotations.
  const prop: Required<Proportions> = { legs: 1, arms: 1, torso: 1, neck: 1, armThick: 1, legThick: 1, chest: 1, hips: 1, ...spec.body };
  const skinned = skinnedOf(kit.gltf.scene);
  const skel = skinned.skeleton;
  const nb = skel.bones.length;
  // Bone rest matrices in rig space. The file's vertices are stored quantized (the dequantizing transform lives in its
  // inverse bind matrices), so `Q` takes stored positions into rig space first; the new body is built in rig space.
  const G = skel.bones.map((b) => new Matrix4().copy(kit.rest.get(b.name) ?? new Matrix4()));
  const hipsIdx = skel.bones.findIndex((b) => b.name === BONES.hips);
  const Q = new Matrix4().multiplyMatrices(G[hipsIdx], skel.boneInverses[hipsIdx]);
  const QN = new Matrix3().getNormalMatrix(Q);
  const pOld = G.map((m) => new Vector3().setFromMatrixPosition(m));
  const index = new Map(skel.bones.map((b, i) => [b.name, i]));
  const parentOf = skel.bones.map((b) => (b.parent && index.has(b.parent.name) ? index.get(b.parent.name)! : -1));
  const factors = skel.bones.map((b) => boneFactors(b.name, prop));
  const pNew = pOld.map((p) => p.clone());
  // Parents come before children in glTF skeletons as three.js loads them; resolve in order (iterate until stable).
  const done = new Array<boolean>(nb).fill(false);
  for (let pass = 0; pass < nb && done.includes(false); pass++)
    for (let i = 0; i < nb; i++) {
      if (done[i]) continue;
      const pi = parentOf[i];
      if (pi < 0) {
        done[i] = true;
        continue;
      }
      if (!done[pi]) continue;
      pNew[i].copy(pOld[i]).sub(pOld[pi]).multiplyScalar(factors[i].link).add(pNew[pi]);
      done[i] = true;
    }
  // Bone scales (live): big hands, feet, a small mannequin head.
  const scales = new Map<string, Vector3>();
  for (const [k, v] of Object.entries(spec.scales ?? {})) {
    const s = typeof v === 'number' ? new Vector3(v, v, v) : new Vector3(...(v as V3));
    scales.set(BONES[k as BoneKey], s);
  }
  // Lower the hips so the (bigger) feet stand on the ground: the ankle's height above the sole grows with the foot.
  const hipsI = index.get(BONES.hips)!;
  const footI = index.get(BONES.footL)!;
  const footScale = scales.get(BONES.footL)?.y ?? 1;
  const drop = pNew[footI].y - pOld[footI].y * footScale;
  const hipRatio = (pOld[hipsI].y - drop) / pOld[hipsI].y;
  const hipsShift = new Vector3().copy(pOld[hipsI]).multiplyScalar(hipRatio).sub(pOld[hipsI]);
  const underHips = (i: number): boolean => i === hipsI || (parentOf[i] >= 0 && underHips(parentOf[i]));
  for (let i = 0; i < nb; i++) if (underHips(i)) pNew[i].add(hipsShift);
  const Gnew = G.map((m, i) => new Matrix4().makeTranslation(pNew[i].x - pOld[i].x, pNew[i].y - pOld[i].y, pNew[i].z - pOld[i].z).multiply(m));
  const boneInverses = Gnew.map((m) => new Matrix4().copy(m).invert());
  // New local rest positions (the live skeleton's bones are moved to these).
  const boneRest = new Map<string, Vector3>();
  skel.bones.forEach((b, i) => {
    const f = factors[i].link;
    if (Math.abs(f - 1) > 1e-6) boneRest.set(b.name, b.position.clone().multiplyScalar(f));
  });
  // The hips' rest position lowered too (what the animation mixer blends towards when clip weights fall short of 1).
  const hipsBone = skel.bones[hipsI];
  boneRest.set(hipsBone.name, hipsBone.position.clone().multiplyScalar(hipRatio));

  // Per-bone vertex maps: v_new = p_new + R · S · Rᵀ · (v − p_old), S scaling across (x, z) and along (y) the bone.
  const segM = G.map((g, i) => {
    const q = new Quaternion();
    g.decompose(new Vector3(), q, new Vector3());
    const r = new Matrix4().makeRotationFromQuaternion(q);
    const s = new Matrix4().makeScale(factors[i].across, factors[i].along, factors[i].across);
    return new Matrix4()
      .makeTranslation(pNew[i].x, pNew[i].y, pNew[i].z)
      .multiply(r)
      .multiply(s)
      .multiply(new Matrix4().copy(r).transpose())
      .multiply(new Matrix4().makeTranslation(-pOld[i].x, -pOld[i].y, -pOld[i].z));
  });
  const segN = segM.map((m) => new Matrix3().getNormalMatrix(m));

  // --- Body: reshaped positions and normals, colours per region, patterns, puffing up.
  const base = kit.base;
  const n = base.getAttribute('position').count;
  const src = base.getAttribute('position');
  const nor = base.getAttribute('normal');
  const si = base.getAttribute('skinIndex');
  const sw = base.getAttribute('skinWeight');
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const dominant = new Uint16Array(n);
  const inflate = REGIONS.map((r) => spec.inflate?.[r] ?? 0);
  const v = new Vector3();
  const acc = new Vector3();
  const t = new Vector3();
  const nAcc = new Vector3();
  for (let i = 0; i < n; i++) {
    v.set(src.getX(i), src.getY(i), src.getZ(i)).applyMatrix4(Q);
    acc.set(0, 0, 0);
    nAcc.set(0, 0, 0);
    let best = 0;
    let bestW = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w <= 0) continue;
      const b = si.getComponent(i, k);
      acc.addScaledVector(t.copy(v).applyMatrix4(segM[b]), w);
      nAcc.addScaledVector(t.set(nor.getX(i), nor.getY(i), nor.getZ(i)).applyMatrix3(QN).normalize().applyMatrix3(segN[b]), w);
      if (w > bestW) {
        bestW = w;
        best = b;
      }
    }
    dominant[i] = best;
    nAcc.normalize();
    acc.addScaledVector(nAcc, inflate[kit.region[i]]);
    acc.toArray(pos, i * 3);
    nAcc.toArray(nrm, i * 3);
  }
  const palette = REGIONS.map((r) => new Color(spec.palette[r]).convertSRGBToLinear());
  const front = REGIONS.map((r) => (spec.front?.[r] ? new Color(spec.front[r]).convertSRGBToLinear() : null));
  const shade = spec.jointShade ?? 1;
  const colors = new Float32Array(n * 3);
  const c = new Color();
  const patterns = (spec.patterns ?? []).map((p) => ({
    p,
    regions: new Set(p.regions.map((r) => REGIONS.indexOf(r))),
    colors: (Array.isArray(p.color) ? p.color : [p.color]).map((x) => new Color(x).convertSRGBToLinear()),
  }));
  const axisY = new Vector3();
  for (let i = 0; i < n; i++) {
    const r = kit.region[i];
    c.copy((kit.front[i] && front[r]) || palette[r]);
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    for (const { p, regions, colors: cols } of patterns) {
      if (!regions.has(r) || (p.front && !kit.front[i])) continue;
      if (p.kind === 'stripes') {
        let u: number;
        if (p.axis === 'bone') {
          const b = dominant[i];
          axisY.set(0, 1, 0).applyMatrix3(new Matrix3().setFromMatrix4(Gnew[b]));
          u = t.set(x, y, z).sub(pNew[b]).dot(axisY);
        } else u = p.axis === 'x' ? Math.abs(x) : p.axis === 'z' ? z : y;
        const f = (((u / p.period) % 1) + 1) % 1;
        if (f < (p.duty ?? 0.5)) c.copy(cols[0]);
      } else {
        const cell = p.size * 2.2;
        const gx = Math.floor(x / cell);
        const gy = Math.floor(y / cell);
        const gz = Math.floor(z / cell);
        let hitCol: Color | null = null;
        for (let dx = -1; dx <= 1 && !hitCol; dx++)
          for (let dy = -1; dy <= 1 && !hitCol; dy++)
            for (let dz = -1; dz <= 1 && !hitCol; dz++) {
              const h = hash3(gx + dx, gy + dy, gz + dz);
              if (h > (p.density ?? 0.5)) continue;
              const cx = (gx + dx + 0.2 + hash3(gx + dx, gy + dy, gz + dz + 7) * 0.6) * cell;
              const cy = (gy + dy + 0.2 + hash3(gx + dx, gy + dy + 5, gz + dz) * 0.6) * cell;
              const cz = (gz + dz + 0.2 + hash3(gx + dx + 3, gy + dy, gz + dz) * 0.6) * cell;
              if ((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 < p.size * p.size) hitCol = cols[Math.floor(h * 997) % cols.length];
            }
        if (hitCol) c.copy(hitCol);
      }
    }
    if (kit.joint[i]) c.multiplyScalar(shade);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  const surf = new Float32Array(n * 4);
  const kinds = REGIONS.map((r) => surfaceId(spec.surfaces?.[r] ?? 'plastic'));
  const frontKinds = REGIONS.map((r, i) => (spec.frontSurfaces?.[r] ? surfaceId(spec.frontSurfaces[r]) : kinds[i]));
  for (let i = 0; i < n; i++) {
    const r = kit.region[i];
    surf.set([(kit.front[i] ? frontKinds : kinds)[r], 0, spec.furOf?.[REGIONS[r]] ?? spec.fur ?? 0, 1], i * 4);
  }
  const bodyBase = new BufferGeometry();
  bodyBase.setAttribute('surf', new BufferAttribute(surf, 4));
  const hidden = new Set((spec.hidden ?? []).map((r) => REGIONS.indexOf(r)));
  const headBoneIdx = index.get(BONES.head);
  const unseen = (i: number) => hidden.has(kit.region[i]) || dominant[i] === headBoneIdx;
  const shown: number[] = [];
  for (let k = 0; k < base.index!.count; k += 3) {
    const t3 = [base.index!.getX(k), base.index!.getX(k + 1), base.index!.getX(k + 2)];
    if (!t3.every(unseen)) shown.push(...t3);
  }
  const skinSurface = new BodySurface(pos, shown, kit.region);
  bodyBase.setIndex(new BufferAttribute(new Uint32Array(shown), 1));
  bodyBase.setAttribute('position', new BufferAttribute(pos, 3));
  bodyBase.setAttribute('normal', new BufferAttribute(nrm, 3));
  bodyBase.setAttribute('skinIndex', base.getAttribute('skinIndex'));
  bodyBase.setAttribute('skinWeight', base.getAttribute('skinWeight'));
  bodyBase.setAttribute('color', new BufferAttribute(colors, 3));

  // --- Accessories, authored in the posed rest (rig space) of the new proportions.
  const look0 = { boneRest, scales, hipRatio };
  const rest = posedRest(kit, look0);
  const statics = new Map<MaterialKind, BufferGeometry[]>();
  const parts: BuiltPart[] = [];
  const pivots: Vector3[] = [];
  const decompose = (mat: Matrix4) => {
    const position = new Vector3();
    const quaternion = new Quaternion();
    const scale = new Vector3();
    mat.decompose(position, quaternion, scale);
    return { position, quaternion, scale };
  };
  /** Painted faces: no hair stands up inside them. */
  const bald: Bald[] = [];
  let top = 0;
  const head = { y: 0, radius: 0.2 };
  const topOf = (g: BufferGeometry | null, dy = 0) => {
    if (!g) return;
    g.computeBoundingBox();
    top = Math.max(top, g.boundingBox!.max.y + dy);
  };
  const boneInverse = (bone: BoneKey) => new Matrix4().copy(rest.get(BONES[bone]) ?? new Matrix4()).invert();
  /** Skins a static geometry (rig space) to one bone, in the new bind space, and files it under its material. */
  const addStatic = (bone: string, geo: BufferGeometry, material: MaterialKind) => {
    const bi = index.get(bone) ?? 0;
    const toBind = new Matrix4().copy(Gnew[bi]).multiply(new Matrix4().copy(rest.get(bone) ?? new Matrix4()).invert());
    // Hair is laid out where the shapes were placed (faces are given there); a bone drawn smaller or bigger makes its
    // bind space bigger or smaller, so hair length and patterns make up for it.
    geo.userData.placed = new Float32Array(geo.getAttribute('position').array);
    const grow = new Vector3().setFromMatrixScale(toBind).y;
    const sf = geo.getAttribute('surf');
    if (sf) for (let i = 0; i < sf.count; i++) sf.setZ(i, sf.getZ(i) * grow).setW(i, 1 / grow);
    geo.applyMatrix4(toBind);
    const count = geo.getAttribute('position').count;
    const sIdx = new Uint16Array(count * 4);
    const sW = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      sIdx[i * 4] = bi;
      sW[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new BufferAttribute(sIdx, 4));
    geo.setAttribute('skinWeight', new BufferAttribute(sW, 4));
    const kind = material === 'eyes' ? 'toy' : material;
    const list = statics.get(kind) ?? [];
    list.push(geo);
    statics.set(kind, list);
  };
  const attach = (kind: BuiltPart['kind'], bone: BoneKey, pivot: V3, geometry: BufferGeometry | null, material: MaterialKind, opts?: SpringOpts) => {
    const parent = opts?.parent ?? -1;
    const pv = new Vector3(...pivot);
    const local = parent >= 0 ? tmpM.makeTranslation(pv.x - pivots[parent].x, pv.y - pivots[parent].y, pv.z - pivots[parent].z) : boneInverse(bone).multiply(tmpM.makeTranslation(pv.x, pv.y, pv.z));
    parts.push({ kind, bone: BONES[bone], parent, ...decompose(local), geometry, material, spring: opts });
    pivots.push(pv);
    return parts.length - 1;
  };
  const ctx: LookContext = {
    bone(bone) {
      const p = new Vector3().setFromMatrixPosition(rest.get(BONES[bone]) ?? new Matrix4());
      return [p.x, p.y, p.z];
    },
    part(bone, build, material = 'toy') {
      const s = new Shapes();
      build(s);
      const g = s.build();
      topOf(g);
      if (g) addStatic(BONES[bone], g, material);
    },
    worn(build, opts = {}) {
      const s = new Shapes();
      build(s);
      const g = s.build();
      if (!g) return;
      const follow = opts.limb ? new RegExp(`(arm|thigh|shin).*${opts.limb > 0 ? 'L' : 'R'}$`) : /hips|spine/;
      const follows = skel.bones.map((b) => follow.test(b.name));
      skinLike(g, skinSurface, si, sw, !!opts.rigid, (i) => follows[dominant[i]]);
      if (!opts.rigid) g.userData.strap = true;
      const kind = opts.material ?? 'toy';
      const list = statics.get(kind) ?? [];
      list.push(g);
      statics.set(kind, list);
    },
    skin(from, dir, regions, side) {
      const hit = skinSurface.outermost(from, dir, regions, side);
      if (!hit) return null;
      // On hair, sit a good way into it (it parts round a strap) rather than on the skin or on its tips.
      const r = hit.region ?? regions[0];
      const kind = spec.surfaces?.[r];
      const fur = kind === 'fur' || kind === 'tabby' ? (spec.furOf?.[r] ?? spec.fur ?? 0) : 0;
      const lift = shells > 0 ? fur * 0.9 : 0;
      return { p: [hit.p[0] + hit.n[0] * lift, hit.p[1] + hit.n[1] * lift, hit.p[2] + hit.n[2] * lift], n: hit.n, region: r };
    },
    spring(bone, pivot, build, opts = {}, material = 'toy') {
      const s = new Shapes();
      build(s);
      const g = withShells(s.build(), shells);
      topOf(g, pivot[1]);
      return attach('spring', bone, pivot, g, material, opts);
    },
    eyes(bone, pivot, build) {
      const s = new Shapes();
      build(s);
      attach('eyes', bone, pivot, s.build(), 'eyes');
    },
    screen(bone, at, width, height, radius) {
      const i = attach('screen', bone, at, null, 'glow');
      parts[i].size = [width, height, radius];
    },
    face(bone, center, radius, style, opts = {}) {
      const [w, h] = opts.span ?? [1.0, 0.85];
      const g = new SphereGeometry(radius * 1.004, 28, 20, PI / 2 - w, 2 * w, PI / 2 - h, 2 * h);
      if (opts.tilt) g.rotateX(opts.tilt);
      const sc = opts.scale ?? [1, 1, 1];
      g.scale(sc[0], sc[1], sc[2]);
      const i = attach('face', bone, center, g, 'toy');
      parts[i].face = style;
      bald.push({ center, scale: sc, radius, w, h, tilt: opts.tilt ?? 0 });
    },
    head(center, radius) {
      head.y = center[1];
      head.radius = radius;
      top = Math.max(top, center[1] + radius);
    },
  };
  spec.build(ctx);

  // Padding inside the hips, knees and wrists, in the body's own colours: the mannequin is made of separate shells that
  // open up where they are puffed out or bent, and one could see right through.
  const pad = (bone: BoneKey, region: Region, from: Region[], tall: number, k: number, toward?: BoneKey) => {
    const [a, b0] = [ctx.bone(bone), ctx.bone(toward ?? bone)];
    const at: V3 = [a[0] + (b0[0] - a[0]) * 0.8, a[1] + (b0[1] - a[1]) * 0.8, a[2] + (b0[2] - a[2]) * 0.8];
    const side = bone === 'hips' ? 0 : Math.sign(at[0]);
    const reach = (x: number, y: number, z: number) => {
      const s = skinSurface.outermost(at, [x, y, z], from, side);
      return s ? Math.hypot(s.p[0] - at[0], s.p[1] - at[1], s.p[2] - at[2]) : 0;
    };
    // Across the arm (which lies along x in the rest pose), or round the leg and the hips.
    const arm = !!toward;
    const [f, b] = [reach(0, 0, 1), reach(0, 0, -1)];
    const w = arm ? Math.min(reach(0, 1, 0), reach(0, -1, 0)) : Math.min(reach(1, 0, 0) || 9, reach(-1, 0, 0) || 9);
    if (!f || !b || !w || w > 1) return;
    const d = (f + b) / 2;
    const s = new Shapes();
    s.as(spec.surfaces?.[region] ?? 'plastic', 0);
    s.sphere(1, spec.palette[region], { at: [at[0], at[1], at[2] + (f - b) / 2], scale: arm ? [w * k * tall, w * k, d * k] : [w * k, Math.min(w, d) * k * tall, d * k] }, [16, 10]);
    const g = s.build();
    if (g) addStatic(BONES[bone], g, 'toy');
  };
  pad('hips', 'thigh', ['belly', 'thigh'], 0.85, 0.97);
  for (const e of ['L', 'R'] as const) {
    pad(`thigh${e}`, 'thigh', ['thigh', 'belly'], 1, 0.95);
    pad(`shin${e}`, 'shin', ['shin', 'thigh'], 0.9, 0.91);
    pad(`forearm${e}`, 'forearm', ['forearm'], 1.5, 0.94, `hand${e}`);
  }

  // The blaster sits in the right hand as the aim pose holds it: barrel along +z (forward), level, gripped inside
  // the mitten. Merged into the body, skinned to the hand.
  const aim = posedRest(kit, look0, 'Aim');
  const hand = aim.get(BONES.handR) ?? new Matrix4();
  const handPos = new Vector3().setFromMatrixPosition(hand);
  const handS = scales.get(BONES.handR)?.x ?? 1;
  const want = new Matrix4().makeTranslation(handPos.x, handPos.y + 0.02 * handS, handPos.z + 0.04 * handS);
  const blasterLocal = new Matrix4().copy(hand).invert().multiply(want);
  let blasterIndexCount = 0;
  if (blaster) {
    const s = new Shapes();
    blaster.shapes(s, blaster.paint);
    const g = s.build();
    if (g) {
      // Into the rest pose: the hand's rest matrix times the blaster's pose relative to the hand.
      g.applyMatrix4(new Matrix4().copy(rest.get(BONES.handR) ?? new Matrix4()).multiply(blasterLocal));
      addStatic(BONES.handR, g, 'toy');
      // Added last, so it is the end of the merged body's index buffer.
      blasterIndexCount = g.index ? g.index.count : g.getAttribute('position').count;
    }
  }
  const muzzleLocal = new Matrix4().copy(blasterLocal).multiply(new Matrix4().makeTranslation(...BLASTER_MUZZLE));
  const mz = decompose(muzzleLocal);

  // Merge: the body plus its toy statics in one geometry; one geometry per other material.
  const toyParts = statics.get('toy') ?? [];
  const bodyLists = [bodyBase, ...toyParts.map((g) => matchAttributes(g))];
  const solidIndexCount = bodyLists.reduce((sum, g) => sum + g.index!.count, 0) - blasterIndexCount;
  // The hair layers go first and the blaster stays last, so either can be left out by drawing part of the buffer.
  let hairIndexCount = 0;
  if (shells > 0) {
    const furry = bodyLists.slice(0, blasterIndexCount ? -1 : undefined).flatMap((g) => furLayers(g, shells, bald) ?? []);
    bodyLists.unshift(...furry);
    hairIndexCount = furry.reduce((sum, g) => sum + g.index!.count, 0);
  }
  const straps: [number, number][] = [];
  let vertex = 0;
  for (const g of bodyLists) {
    const count = g.getAttribute('position').count;
    if (g.userData.strap) straps.push([vertex, count]);
    vertex += count;
  }
  const body = mergeGeometries(bodyLists, false);
  if (!body) throw new Error(`look ${spec.id}: body did not merge`);
  body.computeBoundingBox();
  body.computeBoundingSphere();
  const extras: BuiltLook['extras'] = [];
  for (const [material, list] of statics) {
    if (material === 'toy') continue;
    const g = mergeGeometries(list.map((x) => matchAttributes(x)), false);
    if (g) {
      g.computeBoundingSphere();
      extras.push({ material, geometry: g });
    }
  }

  const headBone = new Vector3().setFromMatrixPosition(rest.get(BONES.head) ?? new Matrix4());
  const look: BuiltLook = {
    id: spec.id,
    body,
    extras,
    boneInverses,
    boneRest,
    hipRatio,
    scales,
    hunch: spec.hunch ?? 0,
    top,
    headRadius: head.radius,
    headCenter: Math.max(0, head.y - headBone.y),
    headY: head.y,
    armThick: prop.armThick,
    legThick: prop.legThick,
    parts,
    muzzle: { position: mz.position, quaternion: mz.quaternion },
    muzzleAim: new Vector3().setFromMatrixPosition(new Matrix4().copy(hand).multiply(muzzleLocal)),
    blasterLocal,
    blasterIndexCount,
    hairIndexCount,
    solidIndexCount,
    straps,
  };
  cache.set(key, look);
  return look;
}

const PI = Math.PI;

interface Bald {
  center: V3;
  scale: V3;
  radius: number;
  w: number;
  h: number;
  tilt: number;
}

/** 0 on a painted face, 1 well clear of all of them: how much of its length hair at (x, y, z) keeps. */
function hairAt(x: number, y: number, z: number, faces: readonly Bald[]): number {
  let keep = 1;
  for (const f of faces) {
    const dx = (x - f.center[0]) / (f.radius * f.scale[0]);
    const dy = (y - f.center[1]) / (f.radius * f.scale[1]);
    const dz = (z - f.center[2]) / (f.radius * f.scale[2]);
    if (Math.hypot(dx, dy, dz) > 1.4) continue;
    const across = Math.atan2(dx, dz) / f.w;
    const up = Math.atan2(dy - f.tilt, Math.hypot(dx, dz)) / f.h;
    // A rounded patch a little smaller than the decal's square, whose corners are empty.
    const e = Math.pow(Math.abs(across) ** 4 + Math.abs(up) ** 4, 0.25);
    keep = Math.min(keep, Math.max(0, Math.min(1, (e - 0.86) / 0.3)));
  }
  return keep;
}

/**
 * The hair of a geometry: `shells` copies of its furry triangles, each with its layer (1/shells .. 1) in `surf`, all in
 * one geometry; the shader lifts each layer and leaves out what lies between the hairs. Null when nothing is furry.
 */
export function furLayers(g: BufferGeometry, shells: number, faces: readonly Bald[] = []): BufferGeometry | null {
  const surf = g.getAttribute('surf');
  const pos = g.getAttribute('position');
  const idx = g.index;
  if (!surf || !idx || shells <= 0) return null;
  const placed = g.userData.placed as Float32Array | undefined;
  const hair = (i: number) => (placed ? hairAt(placed[i * 3], placed[i * 3 + 1], placed[i * 3 + 2], faces) : hairAt(pos.getX(i), pos.getY(i), pos.getZ(i), faces));
  const remap = new Map<number, number>();
  const tris: number[] = [];
  const hairy = (i: number) => isFurry(surf.getX(i)) && surf.getZ(i) > 0;
  for (let k = 0; k < idx.count; k += 3) {
    const t = [idx.getX(k), idx.getX(k + 1), idx.getX(k + 2)];
    if (!t.every(hairy)) continue;
    if (t.every((i) => hair(i) <= 0)) continue;
    for (const i of t) {
      if (!remap.has(i)) remap.set(i, remap.size);
      tris.push(remap.get(i)!);
    }
  }
  if (!tris.length) return null;
  const from = [...remap.keys()];
  const n = from.length;
  const out = new BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const Arr = a.array.constructor as new (len: number) => Float32Array;
    const data = new Arr(n * shells * a.itemSize);
    for (let l = 0; l < shells; l++)
      for (let v = 0; v < n; v++)
        for (let c = 0; c < a.itemSize; c++) data[(l * n + v) * a.itemSize + c] = a.getComponent(from[v], c);
    if (name === 'surf')
      for (let l = 0; l < shells; l++)
        for (let v = 0; v < n; v++) {
          const o = (l * n + v) * 4;
          data[o + 1] = (l + 1) / shells;
          data[o + 2] *= hair(from[v]);
        }
    out.setAttribute(name, new BufferAttribute(data, a.itemSize));
  }
  const index = new Uint32Array(tris.length * shells);
  for (let l = 0; l < shells; l++) for (let k = 0; k < tris.length; k++) index[l * tris.length + k] = tris[k] + l * n;
  out.setIndex(new BufferAttribute(index, 1));
  return out;
}

/** A view of part of a geometry's index buffer, sharing all its buffers. */
function part(g: BufferGeometry, start: number, count: number): BufferGeometry {
  const v = new BufferGeometry();
  v.setIndex(g.index);
  for (const [name, a] of Object.entries(g.attributes)) v.setAttribute(name, a);
  v.boundingSphere = g.boundingSphere;
  v.boundingBox = g.boundingBox;
  v.setDrawRange(start, count);
  return v;
}

const views = new WeakMap<BuiltLook, Map<number, BufferGeometry>>();

/** The body as drawn with or without its hair layers and its starter blaster (made once per look, shared). */
export function bodyView(look: BuiltLook, hair: boolean, blaster: boolean): BufferGeometry {
  let own = views.get(look);
  if (!own) views.set(look, (own = new Map()));
  const showHair = hair && look.hairIndexCount > 0;
  const key = (showHair ? 1 : 0) + (blaster ? 2 : 0);
  let v = own.get(key);
  if (!v) {
    const start = showHair ? 0 : look.hairIndexCount;
    v = part(look.body, start, look.hairIndexCount + look.solidIndexCount + (blaster ? look.blasterIndexCount : 0) - start);
    own.set(key, v);
  }
  return v;
}

/** A geometry with its own hair merged in (springy parts: ears, tails). */
function withShells(g: BufferGeometry | null, shells: number): BufferGeometry | null {
  const fur = g && furLayers(g, shells);
  if (!g || !fur) return g;
  const merged = mergeGeometries([fur, g], false);
  if (!merged) throw new Error('fur did not merge');
  merged.computeBoundingSphere();
  // The same buffers without the hair, for when it is not drawn.
  merged.userData.bald = part(merged, fur.index!.count, g.index!.count);
  return merged;
}

/** Gives a geometry exactly the body's attributes (index, position, normal, colour, skin) so they merge. */
function matchAttributes(g: BufferGeometry): BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'surf', 'skinIndex', 'skinWeight'].includes(name)) g.deleteAttribute(name);
  if (!g.getAttribute('color')) {
    const col = new Float32Array(g.getAttribute('position').count * 3).fill(1);
    g.setAttribute('color', new BufferAttribute(col, 3));
  }
  if (!g.getAttribute('surf')) g.setAttribute('surf', new BufferAttribute(Float32Array.from({ length: g.getAttribute('position').count * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0)), 4));
  if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  // The kit's skin attributes are Uint16 / Float32 like ours; positions must be Float32 too.
  const pos = g.getAttribute('position');
  if (!(pos.array instanceof Float32Array)) g.setAttribute('position', new BufferAttribute(new Float32Array(pos.array), 3));
  return g;
}
