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
import { surfaced } from './surfaces';
import { FACE_CELLS, type FaceCell } from './faceStyle';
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
    furry: surfaced(toy(), detail, { hair: true }),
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
 * it for a lighter or darker shell). One per character instance, so a tint never leaks to another. `hair`: its
 * geometry has hair layers.
 */
export function bodyMaterial(tint = '#ffffff', detail: Detail = CHARACTER_DETAIL.low, hair = false): MeshStandardMaterial {
  const m = surfaced(stylize(new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, color: new Color(tint) }), RIM), detail, { hair });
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

/** Whose screen it is: the paint-bots' calm faces, or Zappy's overexcited ones. */
export type ScreenFaces = 'bot' | 'zappy';
const screenAtlases = new Map<ScreenFaces, CanvasTexture>();

const SCREEN_W = 256;
const SCREEN_H = 128;

/** One expression in glowing lines, in a cell whose left edge is `ox`. */
function drawScreenFace(g: CanvasRenderingContext2D, ox: number, face: FaceCell, who: ScreenFaces): void {
  const zappy = who === 'zappy';
  // Screens are less than twice as wide as tall: drawn wider here, so circles come out round on them.
  g.save();
  g.translate(ox + 128, 0);
  g.scale(1.38, 1);
  g.translate(-ox - 128, 0);
  const line = (...p: number[]) => {
    g.beginPath();
    g.moveTo(ox + p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(ox + p[i], p[i + 1]);
  };
  const curve = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) => {
    g.beginPath();
    g.moveTo(ox + x0, y0);
    g.quadraticCurveTo(ox + cx, cy, ox + x1, y1);
    g.stroke();
  };
  const dot = (x: number, y: number, rx: number, ry: number) => {
    g.beginPath();
    g.ellipse(ox + x, y, rx, ry, 0, 0, Math.PI * 2);
  };
  /** A big open laughing mouth. */
  const laugh = (w: number, y: number, h: number) => {
    line(128 - w, y, 128 + w, y);
    g.quadraticCurveTo(ox + 128 + w * 0.8, y + h, ox + 128, y + h);
    g.quadraticCurveTo(ox + 128 - w * 0.8, y + h, ox + 128 - w, y);
    g.closePath();
    g.fill();
  };
  // Thick strokes so the face reads from across the map.
  g.lineWidth = 17;
  for (const s of [-1, 1]) {
    const x = 128 + s * 48;
    switch (face) {
      case 'happy':
        if (zappy) {
          // Wide-awake square pixels with a glint cut out.
          g.fillRect(ox + x - 17, 24, 34, 44);
          g.fillStyle = '#10131f';
          g.fillRect(ox + x - 11, 31, 12, 13);
          g.fillStyle = '#ffffff';
        } else curve(x - 26, 62, x, 24, x + 26, 62);
        break;
      case 'quirk':
        if (zappy) {
          // > <
          line(x + s * 20, 28, x - s * 16, 48, x + s * 20, 68);
          g.stroke();
        } else if (s < 0) curve(x - 24, 48, x, 60, x + 24, 48);
        else {
          dot(x, 48, 17, 21);
          g.fill();
        }
        break;
      case 'determined':
        // Half-moons under slanted brows.
        g.beginPath();
        g.moveTo(ox + x - s * 24, 50);
        g.lineTo(ox + x + s * 26, 34);
        g.quadraticCurveTo(ox + x + s * 24, 74, ox + x, 74);
        g.quadraticCurveTo(ox + x - s * 22, 74, ox + x - s * 24, 50);
        g.fill();
        g.lineWidth = 12;
        line(x - s * 28, 36, x + s * 28, 16);
        g.stroke();
        g.lineWidth = 17;
        break;
      case 'cheer':
        if (zappy) {
          // Lightning bolts.
          line(x + 10, 12, x - 20, 50, x - 2, 50, x - 10, 78, x + 21, 38, x + 3, 38, x + 10, 12);
          g.fill();
        } else curve(x - 28, 64, x, 8, x + 28, 64);
        break;
      case 'dizzy':
        g.beginPath();
        for (let a = 0; a < Math.PI * 5; a += 0.2) {
          const r = 2 + a * 2.6;
          g.lineTo(ox + x + Math.cos(a) * r, 52 + Math.sin(a) * r);
        }
        g.lineWidth = 7;
        g.stroke();
        g.lineWidth = 17;
        break;
      case 'surprised':
        dot(x, 50, 22, 26);
        g.stroke();
        break;
      default:
        line(x - 20, 50, x + 20, 50);
        g.stroke();
    }
  }
  if (face === 'cheer') laugh(zappy ? 40 : 32, zappy ? 88 : 84, zappy ? 34 : 30);
  else if (face === 'quirk' && zappy) laugh(26, 88, 28);
  else if (face === 'determined') {
    if (zappy) {
      // A zigzag: teeth gritted, charging up.
      g.lineWidth = 10;
      line(84, 104, 98, 92, 112, 110, 128, 92, 144, 110, 158, 92, 172, 104);
      g.stroke();
    } else curve(104, 100, 132, 106, 156, 90);
  } else if (face === 'dizzy') {
    g.beginPath();
    g.moveTo(ox + 92, 100);
    g.bezierCurveTo(ox + 108, 84, ox + 120, 116, ox + 132, 100);
    g.bezierCurveTo(ox + 144, 84, ox + 156, 116, ox + 166, 100);
    g.stroke();
  } else if (face === 'surprised') {
    dot(128, 102, 12, 14);
    g.stroke();
  } else if (zappy) curve(88, 86, 128, 128, 168, 86);
  else curve(96, 88, 128, 118, 160, 88);
  g.restore();
}

/** Glowing line-art faces on a dark screen, drawn on a canvas once: one cell per expression. White lines; the
 *  screen's material tints them. */
function screenAtlas(who: ScreenFaces): CanvasTexture {
  const hit = screenAtlases.get(who);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W * FACE_CELLS.length;
  canvas.height = SCREEN_H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#10131f';
  g.fillRect(0, 0, canvas.width, SCREEN_H);
  g.strokeStyle = g.fillStyle = '#ffffff';
  g.lineCap = g.lineJoin = 'round';
  FACE_CELLS.forEach((face, i) => drawScreenFace(g, i * SCREEN_W, face, who));
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  screenAtlases.set(who, tex);
  return tex;
}

/** A screen's material: the face atlas, glowing in `color`; its own texture copy so each face can differ. */
export function screenMaterial(color: string, who: ScreenFaces = 'bot'): { material: MeshStandardMaterial; map: Texture } {
  const map = screenAtlas(who).clone();
  map.repeat.set(1 / FACE_CELLS.length, 1);
  const material = new MeshStandardMaterial({ color: '#000000', roughness: 0.2, metalness: 0, emissive: color, emissiveMap: map, emissiveIntensity: 1.4 });
  return { material, map };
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
