import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  type BufferGeometry,
  type Material,
} from 'three';
import { CTF } from '../../config/constants';

/**
 * Capture the Flag toys, built from simple shapes (no downloaded models): a flag (a chunky pole with a golden ball
 * and a waving cloth in the team colour), its base pad (a disc with a glowing ring and a soft beam of light so it
 * reads from far away and on a phone), and the ring that counts down a dropped flag's return.
 */
export interface FlagModel {
  group: Group;
  cloth: Mesh<PlaneGeometry, MeshStandardMaterial>;
  /** The cloth's resting vertex positions, for `waveCloth`. */
  rest: Float32Array;
  clothWidth: number;
  /** The white dot on the cloth (sways with it). */
  dot: Mesh;
  /** `waveCloth` calls so far (normals are worked out on every `NORMALS_EVERY`-th only). */
  waves: number;
}

/** Everything a model owns, so the caller can free it. */
export interface Disposables {
  geometries: BufferGeometry[];
  materials: Material[];
}

const POLE_COLOR = '#f4ead8';
const BALL_COLOR = '#ffd34d';

/** A flag of `team` colour with a pole `pole` m tall (its foot at the group's origin, the cloth on +x). */
export function makeFlagModel(color: string, pole: number, own: Disposables): FlagModel {
  const group = new Group();
  const poleGeo = new CylinderGeometry(0.045, 0.055, pole, 10);
  poleGeo.translate(0, pole / 2, 0);
  const poleMat = new MeshStandardMaterial({ color: POLE_COLOR, roughness: 0.45 });
  const poleMesh = new Mesh(poleGeo, poleMat);
  poleMesh.castShadow = true;
  group.add(poleMesh);
  const ballGeo = new SphereGeometry(0.11, 14, 10);
  ballGeo.translate(0, pole + 0.06, 0);
  const ballMat = new MeshStandardMaterial({ color: BALL_COLOR, roughness: 0.3, metalness: 0.2, emissive: new Color(BALL_COLOR), emissiveIntensity: 0.25 });
  group.add(new Mesh(ballGeo, ballMat));
  const width = pole * 0.5;
  const height = pole * 0.32;
  const clothGeo = new PlaneGeometry(width, height, 12, 6);
  clothGeo.translate(width / 2 + 0.04, pole - height / 2 - 0.08, 0);
  const clothMat = new MeshStandardMaterial({ color, roughness: 0.65, side: DoubleSide, emissive: new Color(color), emissiveIntensity: 0.35 });
  const cloth = new Mesh(clothGeo, clothMat);
  cloth.castShadow = true;
  group.add(cloth);
  // A white star-ish dot on the cloth so it reads as a flag, not a sign.
  const dotGeo = new CylinderGeometry(height * 0.2, height * 0.2, 0.02, 16);
  dotGeo.rotateX(Math.PI / 2);
  dotGeo.translate(width * 0.42 + 0.04, pole - height / 2 - 0.08, 0);
  const dotMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, emissive: new Color('#ffffff'), emissiveIntensity: 0.2 });
  const dot = new Mesh(dotGeo, dotMat);
  dot.name = 'dot';
  group.add(dot);
  own.geometries.push(poleGeo, ballGeo, clothGeo, dotGeo);
  own.materials.push(poleMat, ballMat, clothMat, dotMat);
  return { group, cloth, rest: Float32Array.from(clothGeo.attributes.position.array as Float32Array), clothWidth: width, dot, waves: 0 };
}

/** The cloth's lighting normals are worked out every this many waves (a gentle ripple; it saves most of the cost). */
const NORMALS_EVERY = 4;

/**
 * Waves the cloth: a travelling ripple that grows from the pole to the free edge (`time` in seconds, `strength`
 * 0..1; faster and bigger while carried). The dot on it sways with the middle of the cloth. Call it only for a flag
 * that is drawn (FlagWorld skips hidden ones).
 */
export function waveCloth(m: FlagModel, time: number, strength: number): void {
  const pos = m.cloth.geometry.attributes.position;
  const a = pos.array as Float32Array;
  const r = m.rest;
  const x0 = r[0];
  for (let i = 0; i < a.length; i += 3) {
    const u = Math.max(0, (r[i] - x0) / m.clothWidth);
    a[i + 2] = Math.sin(time * 5.5 - u * 5 + r[i + 1] * 1.5) * 0.11 * u * strength;
    a[i + 1] = r[i + 1] - u * u * 0.05 * (1 - strength * 0.5);
  }
  pos.needsUpdate = true;
  if (m.waves++ % NORMALS_EVERY === 0) m.cloth.geometry.computeVertexNormals();
  m.dot.position.z = Math.sin(time * 5.5 - 0.42 * 5) * 0.11 * 0.42 * strength;
}

/** A team's base pad: a low disc, a glowing ring round it and a soft beam of light straight up. */
export function makeBasePad(color: string, own: Disposables): { group: Group; beam: Mesh } {
  const group = new Group();
  const r = CTF.padRadius;
  const discGeo = new CylinderGeometry(r, r * 1.06, 0.08, 32);
  discGeo.translate(0, 0.04, 0);
  const discMat = new MeshStandardMaterial({ color: '#fff7ec', roughness: 0.6 });
  const disc = new Mesh(discGeo, discMat);
  disc.receiveShadow = true;
  group.add(disc);
  const ringGeo = new RingGeometry(r * 0.72, r * 0.95, 40);
  ringGeo.rotateX(-Math.PI / 2);
  ringGeo.translate(0, 0.085, 0);
  const ringMat = new MeshStandardMaterial({ color, emissive: new Color(color), emissiveIntensity: 0.9, roughness: 0.4 });
  group.add(new Mesh(ringGeo, ringMat));
  const beam = makeBeam(color, own);
  group.add(beam);
  own.geometries.push(discGeo, ringGeo);
  own.materials.push(discMat, ringMat);
  return { group, beam };
}

/** A soft additive beam of light (12 m), fading upwards, to find a flag from far away. */
export function makeBeam(color: string, own: Disposables): Mesh {
  const geo = new CylinderGeometry(0.14, 0.34, 12, 16, 1, true);
  geo.translate(0, 6, 0);
  // Fade towards the top: vertex colours (white at the bottom, black at the top) under additive blending.
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = Math.max(0, 1 - pos.getY(i) / 12) ** 1.5;
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  const mat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, vertexColors: true, fog: false });
  const beam = new Mesh(geo, mat);
  beam.renderOrder = 2;
  own.geometries.push(geo);
  own.materials.push(mat);
  return beam;
}

/** The ring round a dropped flag: `share` (0..1) of a full circle, rebuilt when the share changes by a step. */
export function returnRing(color: string, own: Disposables): { mesh: Mesh; set: (share: number) => void } {
  const mat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false });
  own.materials.push(mat);
  const steps = 48;
  let shown = -1;
  const mesh = new Mesh(new RingGeometry(0.9, 1.15, 4, 1, 0, 0.01), mat);
  mesh.renderOrder = 1;
  return {
    mesh,
    set: (share: number) => {
      const k = Math.max(1, Math.ceil(Math.min(1, Math.max(0, share)) * steps));
      if (k === shown) return;
      shown = k;
      mesh.geometry.dispose();
      // Starts at the top and empties clockwise as seen from above.
      const geo = new RingGeometry(0.9, 1.15, Math.max(4, k), 1, Math.PI / 2, (2 * Math.PI * k) / steps);
      geo.rotateX(-Math.PI / 2);
      mesh.geometry = geo;
    },
  };
}
