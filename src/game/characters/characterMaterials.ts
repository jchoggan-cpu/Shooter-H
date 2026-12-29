import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';
import { stylize } from '../paint/stylize';
import { CHARACTER_DETAIL } from '../../config/constants';
import { surfaced, type ShellUniform } from './surfaces';
import type { BotFace } from './botVariants';
import type { MaterialKind } from './looks';

/**
 * Character materials: glossy toy plastic with the painterly rim light, shared by every character (colours come from
 * vertex colours, so one material serves every accessory). The skinned body uses flat colours per triangle for crisp
 * toy-like seams between the hoodie, the gloves and the shoes.
 */
const RIM = { rimColor: '#ffe6c4', rimStrength: 0.45, rimPower: 2.8 };

type Detail = Parameters<typeof surfaced>[1];
/** `furry` is `toy` with hair layers, for springy parts that have them. */
export type PartMaterials = Record<MaterialKind | 'furry', Material>;
const shared = new Map<Detail, PartMaterials>();

/** The accessory materials (one set per page and level of detail). */
export function partMaterials(detail: Detail = CHARACTER_DETAIL.low): PartMaterials {
  const hit = shared.get(detail);
  if (hit) return hit;
  const toy = () => stylize(new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0, side: DoubleSide }), RIM);
  const set: PartMaterials = {
    toy: surfaced(toy(), detail),
    furry: surfaced(toy(), detail, { shells: { value: 1 } }),
    shiny: surfaced(stylize(new MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.75, envMapIntensity: 1.4 }), RIM), detail),
    eyes: new MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0, envMapIntensity: 1.6 }),
    glow: new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: '#ffffff', emissiveIntensity: 0.45 }),
    glass: stylize(
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 2 }),
      { rimColor: '#ffffff', rimStrength: 0.7, rimPower: 2.2 },
    ),
  };
  // The emissive glow follows the vertex colour (a red antenna ball glows red).
  const glow = set.glow as MeshStandardMaterial;
  glow.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif',
    );
  };
  glow.customProgramCacheKey = () => 'char-glow';
  // Glass is nearly clear seen straight on and thicker toward its edge.
  const glass = set.glass as MeshStandardMaterial;
  const rimmed = glass.onBeforeCompile;
  glass.onBeforeCompile = (shader, renderer) => {
    rimmed.call(glass, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'diffuseColor.a = mix( 0.1, 0.72, pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 2.0 ) );\n#include <opaque_fragment>',
    );
  };
  const glassKey = glass.customProgramCacheKey();
  glass.customProgramCacheKey = () => `${glassKey}:edge`;
  shared.set(detail, set);
  return set;
}

/**
 * The skinned body's material: vertex colours shown flat per triangle (crisp seams), multiplied by `tint` (bots use
 * it for a lighter or darker shell). One per character instance, so a tint (and `shells`, how much of its fur is
 * drawn) never leaks to another.
 */
export function bodyMaterial(tint = '#ffffff', detail: Detail = CHARACTER_DETAIL.low, shells?: ShellUniform): MeshStandardMaterial {
  const m = surfaced(stylize(new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, color: new Color(tint) }), RIM), detail, { shells });
  const patched = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    patched.call(m, shader, renderer);
    const flat = (src: string) => src.replace('#include <color_pars_vertex>', '#if defined( USE_COLOR )\nflat varying vec4 vColor;\n#endif').replace('#include <color_pars_fragment>', '#if defined( USE_COLOR )\nflat varying vec4 vColor;\n#endif');
    shader.vertexShader = flat(shader.vertexShader);
    shader.fragmentShader = flat(shader.fragmentShader);
  };
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => `${key}:flat-body`;
  return m;
}

/** Faces drawn on screens (bots' visors, Zappy): one cell each, left to right. */
export const FACES: readonly BotFace[] = ['happy', 'determined', 'dizzy', 'surprised'];

let faceAtlas: CanvasTexture | null = null;

/**
 * Glowing line-art faces on a dark screen, drawn on a canvas once: happy (^ ^ and a smile), determined (slanted brows,
 * flat eyes), dizzy (spirals and a wobbly mouth), surprised (round eyes, an O). White lines; the screen's material
 * tints them.
 */
export function faceAtlasTexture(): CanvasTexture {
  if (faceAtlas) return faceAtlas;
  const W = 256;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W * FACES.length;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#10131f';
  g.fillRect(0, 0, canvas.width, H);
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  // Thick strokes so the face reads from across the map.
  g.lineWidth = 17;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  FACES.forEach((face, i) => {
    const ox = i * W;
    const eye = (x: number, y: number) => {
      g.beginPath();
      if (face === 'happy') {
        g.moveTo(ox + x - 26, y + 10);
        g.quadraticCurveTo(ox + x, y - 28, ox + x + 26, y + 10);
        g.stroke();
      } else if (face === 'determined') {
        g.ellipse(ox + x, y + 4, 20, 15, 0, 0, Math.PI * 2);
        g.fill();
      } else if (face === 'dizzy') {
        for (let a = 0; a < Math.PI * 5; a += 0.2) {
          const r = 2 + a * 2.6;
          const px = ox + x + Math.cos(a) * r;
          const py = y + Math.sin(a) * r;
          if (a === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.lineWidth = 7;
        g.stroke();
        g.lineWidth = 17;
      } else {
        g.ellipse(ox + x, y, 22, 26, 0, 0, Math.PI * 2);
        g.stroke();
      }
    };
    eye(80, 52);
    eye(176, 52);
    g.beginPath();
    if (face === 'happy') {
      g.moveTo(ox + 96, 88);
      g.quadraticCurveTo(ox + 128, 118, ox + 160, 88);
    } else if (face === 'determined') {
      g.moveTo(ox + 56, 26);
      g.lineTo(ox + 100, 38);
      g.moveTo(ox + 200, 26);
      g.lineTo(ox + 156, 38);
      g.moveTo(ox + 104, 98);
      g.lineTo(ox + 152, 98);
    } else if (face === 'dizzy') {
      g.moveTo(ox + 92, 100);
      g.bezierCurveTo(ox + 108, 84, ox + 120, 116, ox + 132, 100);
      g.bezierCurveTo(ox + 144, 84, ox + 156, 116, ox + 166, 100);
    } else g.ellipse(ox + 128, 100, 12, 14, 0, 0, Math.PI * 2);
    g.stroke();
  });
  faceAtlas = new CanvasTexture(canvas);
  faceAtlas.colorSpace = SRGBColorSpace;
  faceAtlas.anisotropy = 4;
  return faceAtlas;
}

/** A screen's material: the face atlas, glowing in `color`; its own texture copy so each face can differ. */
export function screenMaterial(color: string): { material: MeshStandardMaterial; map: Texture } {
  const map = faceAtlasTexture().clone();
  map.repeat.set(1 / FACES.length, 1);
  const material = new MeshStandardMaterial({ color: '#000000', roughness: 0.2, metalness: 0, emissive: color, emissiveMap: map, emissiveIntensity: 1.4 });
  return { material, map };
}

/** Shows `face` on a screen material made by screenMaterial. */
export function showFace(map: Texture, face: BotFace): void {
  map.offset.x = Math.max(0, FACES.indexOf(face)) / FACES.length;
}

/** The spawn / bubble shield: a soft glowing soap bubble in the team's colour. */
export function bubbleMaterial(color: string): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.6,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: AdditiveBlending,
    roughness: 0.1,
  });
}

/** Glossy wet paint for the blobs that stick to a splatted character. */
export function blobMaterial(color: string): MeshStandardMaterial {
  return stylize(new MeshStandardMaterial({ color, roughness: 0.15, metalness: 0, envMapIntensity: 1.3 }), { rimColor: '#ffffff', rimStrength: 0.3, rimPower: 3 });
}
