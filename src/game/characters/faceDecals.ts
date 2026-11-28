import { CanvasTexture, DoubleSide, MeshStandardMaterial, SRGBColorSpace, type Texture } from 'three';
import { stylize } from '../paint/stylize';
import { FACE_CELLS, faceCell, type FaceCell, type FaceStyle } from './faceStyle';

/**
 * Painted faces: big, high-contrast cartoon eyes, brows and mouths drawn once per face style on a canvas (one cell
 * per expression), shown on a patch of the head sphere. Switching expression or blinking just moves the texture
 * offset, so it costs nothing per frame. Bold dark outlines and large shapes keep the face readable at 20 m.
 */
const CELL = 256;
const atlases = new Map<string, CanvasTexture>();

type G = CanvasRenderingContext2D;

function ellipse(g: G, x: number, y: number, rx: number, ry: number, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
}

/** One eye centred at (x, y), radius r. `side` is -1 for the viewer's left eye, 1 for the right. */
function drawEye(g: G, st: FaceStyle, cell: FaceCell, x: number, y: number, r: number, side: number) {
  const ink = st.ink ?? '#1b1530';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (cell === 'blink') {
    // Shut: a curved lash line with two little lashes.
    g.strokeStyle = ink;
    g.lineWidth = r * 0.22;
    g.beginPath();
    g.moveTo(x - r * 0.9, y);
    g.quadraticCurveTo(x, y + r * 0.75, x + r * 0.9, y);
    g.stroke();
    g.lineWidth = r * 0.14;
    g.beginPath();
    g.moveTo(x + side * r * 0.8, y + r * 0.1);
    g.lineTo(x + side * r * 1.15, y - r * 0.15);
    g.stroke();
    return;
  }
  if (cell === 'dizzy') {
    g.fillStyle = '#ffffff';
    ellipse(g, x, y, r, r * 1.08);
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = r * 0.14;
    g.stroke();
    g.beginPath();
    for (let a = 0; a < Math.PI * 5.2; a += 0.15) {
      const rr = r * 0.06 + (a / (Math.PI * 5.2)) * r * 0.75;
      const px = x + Math.cos(a * side) * rr;
      const py = y + Math.sin(a * side) * rr;
      if (a === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.lineWidth = r * 0.16;
    g.stroke();
    return;
  }
  const big = cell === 'surprised' ? 1.14 : 1;
  const R = r * big;
  const ry = R * 1.1;
  if (st.eyes === 'emoji') {
    // Tall glossy black ovals.
    g.fillStyle = ink;
    ellipse(g, x, y, R * 0.62, ry);
    g.fill();
  } else {
    // White of the eye with a bold outline.
    g.fillStyle = '#ffffff';
    ellipse(g, x, y, R, ry);
    g.fill();
    // Iris and pupil, looking a little towards the middle.
    const look = -side * R * 0.08;
    const ir = st.eyes === 'bead' ? R * 0.86 : st.eyes === 'cat' ? R * 0.8 : R * 0.68;
    g.save();
    ellipse(g, x, y, R, ry);
    g.clip();
    const grad = g.createRadialGradient(x + look, y + ir * 0.35, ir * 0.1, x + look, y, ir);
    grad.addColorStop(0, lighten(st.iris, 0.45));
    grad.addColorStop(1, st.iris);
    g.fillStyle = grad;
    ellipse(g, x + look, y + R * 0.08, ir, ir * 1.08);
    g.fill();
    g.fillStyle = ink;
    const pr = cell === 'surprised' ? ir * 0.4 : ir * 0.55;
    if (st.eyes === 'cat') ellipse(g, x + look, y + R * 0.08, pr * 0.32, ir * 0.82);
    else ellipse(g, x + look, y + R * 0.08, pr, pr * 1.06);
    g.fill();
    // The determined squint: an eyelid slanting down towards the middle.
    if (cell === 'determined') {
      g.fillStyle = st.lid;
      g.beginPath();
      g.moveTo(x - R * 1.3, y - ry * 1.3);
      g.lineTo(x + R * 1.3, y - ry * 1.3);
      g.lineTo(x - side * R * 1.3, y - ry * 0.05);
      g.lineTo(x + side * R * 1.3, y - ry * 0.55);
      g.closePath();
      g.fill();
    }
    g.restore();
    g.strokeStyle = ink;
    g.lineWidth = R * 0.15;
    ellipse(g, x, y, R, ry);
    g.stroke();
    if (cell === 'determined') {
      g.beginPath();
      g.moveTo(x - side * R * 1.0, y - ry * 0.07);
      g.lineTo(x + side * R * 1.0, y - ry * 0.52);
      g.stroke();
    }
  }
  // Sparkles.
  g.fillStyle = '#ffffff';
  const hy = cell === 'determined' ? y + R * 0.1 : y - R * 0.32;
  ellipse(g, x - R * 0.28, hy, R * 0.24, R * 0.26);
  g.fill();
  ellipse(g, x + R * 0.26, y + R * 0.36, R * 0.11, R * 0.11);
  g.fill();
}

function drawBrow(g: G, st: FaceStyle, cell: FaceCell, x: number, y: number, r: number, side: number) {
  if (!st.brow) return;
  g.strokeStyle = st.brow;
  g.lineCap = 'round';
  g.lineWidth = r * 0.3;
  g.beginPath();
  if (cell === 'determined') {
    // Angled down towards the middle.
    g.moveTo(x + side * r * 0.95, y - r * 1.75);
    g.lineTo(x - side * r * 0.85, y - r * 1.22);
  } else if (cell === 'surprised') {
    g.moveTo(x - r * 0.8, y - r * 1.85);
    g.quadraticCurveTo(x, y - r * 2.4, x + r * 0.8, y - r * 1.85);
  } else if (cell === 'dizzy') {
    g.moveTo(x - r * 0.8, y - r * 1.45);
    g.quadraticCurveTo(x, y - r * 1.75 + side * r * 0.3, x + r * 0.8, y - r * 1.45);
  } else {
    g.moveTo(x - r * 0.75, y - r * 1.5);
    g.quadraticCurveTo(x, y - r * 1.9, x + r * 0.75, y - r * 1.5);
  }
  g.stroke();
}

function drawMouth(g: G, st: FaceStyle, cell: FaceCell, x: number, y: number, w: number) {
  const kind = st.mouth ?? 'grin';
  const ink = st.ink ?? '#1b1530';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (kind === 'none') return;
  if (cell === 'dizzy') {
    g.strokeStyle = ink;
    g.lineWidth = w * 0.12;
    g.beginPath();
    g.moveTo(x - w * 0.5, y);
    for (let i = 1; i <= 8; i++) g.lineTo(x - w * 0.5 + (i / 8) * w, y + (i % 2 ? -1 : 1) * w * 0.1);
    g.stroke();
    return;
  }
  if (cell === 'surprised') {
    g.fillStyle = '#5c1630';
    ellipse(g, x, y + w * 0.08, w * 0.2, w * 0.26);
    g.fill();
    g.fillStyle = '#ff7c98';
    ellipse(g, x, y + w * 0.22, w * 0.13, w * 0.09);
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = w * 0.08;
    ellipse(g, x, y + w * 0.08, w * 0.2, w * 0.26);
    g.stroke();
    return;
  }
  if (kind === 'cat') {
    // A little "w", opening into a happy mouth.
    g.strokeStyle = ink;
    g.lineWidth = w * 0.1;
    if (cell !== 'determined') {
      g.fillStyle = '#5c1630';
      g.beginPath();
      g.moveTo(x - w * 0.22, y + w * 0.06);
      g.quadraticCurveTo(x, y + w * 0.55, x + w * 0.22, y + w * 0.06);
      g.closePath();
      g.fill();
      g.fillStyle = '#ff7c98';
      ellipse(g, x, y + w * 0.3, w * 0.12, w * 0.08);
      g.fill();
    }
    g.beginPath();
    g.moveTo(x - w * 0.42, y - w * 0.02);
    g.quadraticCurveTo(x - w * 0.21, y + w * 0.2, x, y);
    g.quadraticCurveTo(x + w * 0.21, y + w * 0.2, x + w * 0.42, y - w * 0.02);
    g.stroke();
    return;
  }
  if (kind === 'smile' || cell === 'determined') {
    // A confident closed smile (a smirk when determined).
    g.strokeStyle = ink;
    g.lineWidth = w * 0.11;
    g.beginPath();
    if (cell === 'determined') {
      g.moveTo(x - w * 0.4, y + w * 0.06);
      g.quadraticCurveTo(x, y + w * 0.2, x + w * 0.45, y - w * 0.08);
    } else {
      g.moveTo(x - w * 0.45, y - w * 0.05);
      g.quadraticCurveTo(x, y + w * 0.42, x + w * 0.45, y - w * 0.05);
    }
    g.stroke();
    return;
  }
  // The big open grin: a D shape, dark inside, a tongue, a row of teeth along the top.
  const top = y - w * 0.04;
  const shape = () => {
    g.beginPath();
    g.moveTo(x - w * 0.5, top);
    g.quadraticCurveTo(x, top + w * 0.08, x + w * 0.5, top);
    g.quadraticCurveTo(x + w * 0.42, top + w * 0.62, x, top + w * 0.64);
    g.quadraticCurveTo(x - w * 0.42, top + w * 0.62, x - w * 0.5, top);
    g.closePath();
  };
  g.save();
  shape();
  g.fillStyle = '#5c1630';
  g.fill();
  g.clip();
  g.fillStyle = '#ff7c98';
  ellipse(g, x, top + w * 0.6, w * 0.3, w * 0.2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillRect(x - w * 0.5, top - w * 0.05, w, w * 0.15);
  g.restore();
  shape();
  g.strokeStyle = ink;
  g.lineWidth = w * 0.08;
  g.stroke();
}

function lighten(hex: string, k: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * k);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/** The atlas for a face style: one transparent cell per expression. `aspect` = patch width / height (angles). */
export function faceAtlas(style: FaceStyle, aspect: number): CanvasTexture {
  const key = JSON.stringify(style) + aspect.toFixed(3);
  const hit = atlases.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * FACE_CELLS.length;
  canvas.height = CELL;
  const g = canvas.getContext('2d')!;
  const gap = (style.gap ?? 0.2) * CELL;
  const r = (style.size ?? 0.13) * CELL;
  FACE_CELLS.forEach((cell, i) => {
    g.save();
    g.translate(i * CELL, 0);
    g.beginPath();
    g.rect(0, 0, CELL, CELL);
    g.clip();
    // Uniform drawing space: canvas y is squashed so circles stay round on the head.
    g.scale(1, aspect);
    const cx = CELL / 2;
    const ey = ((style.y ?? 0.45) * CELL) / aspect;
    const my = ((style.mouthY ?? 0.72) * CELL) / aspect;
    if (style.muzzle) {
      g.fillStyle = style.muzzle;
      const mw = (style.mouthW ?? 0.36) * CELL;
      for (const s of [-1, 1]) {
        ellipse(g, cx + s * mw * 0.32, my + mw * 0.02, mw * 0.42, mw * 0.34);
        g.fill();
      }
    }
    if (style.freckles) {
      g.fillStyle = style.freckles;
      for (const s of [-1, 1])
        for (const [dx, dy] of [[0.3, 1.25], [0.75, 1.15], [0.55, 1.55], [1.0, 1.45]]) {
          ellipse(g, cx + s * (gap + r * (dx - 0.4)), ey + r * dy, r * 0.09, r * 0.09);
          g.fill();
        }
    }
    if (style.blush) {
      g.fillStyle = style.blush;
      g.globalAlpha = 0.55;
      for (const s of [-1, 1]) {
        ellipse(g, cx + s * (gap + r * 0.55), ey + r * 1.45, r * 0.62, r * 0.36);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    for (const s of [-1, 1]) {
      drawEye(g, style, cell, cx + s * gap, ey, r, s);
      drawBrow(g, style, cell, cx + s * gap, ey, r, s);
    }
    drawMouth(g, style, cell, cx, my, (style.mouthW ?? 0.36) * CELL);
    g.restore();
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  atlases.set(key, tex);
  return tex;
}

/** A face's material (its own texture copy, so each character's expression is its own). */
export function faceMaterial(style: FaceStyle, aspect: number): { material: MeshStandardMaterial; map: Texture } {
  const map = faceAtlas(style, aspect).clone();
  map.repeat.set(1 / FACE_CELLS.length, 1);
  const material = stylize(
    new MeshStandardMaterial({ map, transparent: true, alphaTest: 0.05, roughness: 0.32, metalness: 0, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }),
    { rimColor: '#ffe6c4', rimStrength: 0.3, rimPower: 2.6 },
  );
  return { material, map };
}

/** Shows an expression (or a blink) on a face material made by faceMaterial. */
export function showFaceCell(map: Texture, face: 'happy' | 'determined' | 'dizzy' | 'surprised', blinking: boolean): void {
  map.offset.x = FACE_CELLS.indexOf(faceCell(face, blinking)) / FACE_CELLS.length;
}
